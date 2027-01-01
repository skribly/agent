/*
 * This test file verifies headless agent stream parsing for Claude, Cursor, and Codex events.
 * It protects the textual output and session metadata used by noninteractive agent runs.
 *
 * parseLine starts no agents, so the agents module (PATH, install detection) is mocked out.
 */

import { describe, expect, it, vi } from 'vitest'
import { parseLine } from '../src/main/services/headless'

vi.mock('../src/main/services/agents', () => ({
  agentPath: vi.fn<(...args: unknown[]) => unknown>(),
  agentSpec: vi.fn<(...args: unknown[]) => unknown>()
}))

const line = (value: unknown) => JSON.stringify(value)

describe('parseLine — zwykły tekst', () => {
  it('pusta linia nic nie daje', () => {
    expect(parseLine('')).toEqual([])
    expect(parseLine('   ')).toEqual([])
  })

  it('tekst, który nie jest JSON-em, przechodzi z nową linią', () => {
    expect(parseLine('Working on it...')).toEqual([{ t: 'text', text: 'Working on it...\n' }])
  })

  it('JSON, który nie jest obiektem, to też tekst (a nie wyjątek)', () => {
    expect(parseLine('null')).toEqual([{ t: 'text', text: 'null\n' }])
    expect(parseLine('42')).toEqual([{ t: 'text', text: '42\n' }])
    expect(parseLine('"quoted"')).toEqual([{ t: 'text', text: '"quoted"\n' }])
    expect(parseLine('[1, 2]')).toEqual([{ t: 'text', text: '[1, 2]\n' }])
  })
})

describe('parseLine — Claude Code (stream-json)', () => {
  it('tekst i narzędzia z wiadomości asystenta', () => {
    const events = parseLine(
      line({
        type: 'assistant',
        message: {
          content: [
            { type: 'thinking', thinking: 'hmm' },
            { type: 'text', text: 'Sprawdzam pliki.' },
            { type: 'tool_use', name: 'Bash', input: { command: 'ls -la' } },
            { type: 'tool_use', name: 'Read', input: { file_path: 'src/main.ts' } },
            { type: 'tool_use', name: 'Grep', input: { pattern: 'TODO' } },
            { type: 'tool_use', name: 'TodoWrite', input: { todos: [] } },
            { type: 'text', text: '' }
          ]
        }
      })
    )
    expect(events).toEqual([
      { t: 'text', text: 'Sprawdzam pliki.' },
      { t: 'tool', name: 'Bash', detail: 'ls -la' },
      { t: 'tool', name: 'Read', detail: 'src/main.ts' },
      { t: 'tool', name: 'Grep', detail: 'TODO' },
      { t: 'tool', name: 'TodoWrite', detail: '{"todos":[]}' }
    ])
  })

  it('keeps a long TodoWrite list whole, so the session bar can read it', () => {
    const todos = Array.from({ length: 12 }, (_, i) => ({
      content: `Zadanie numer ${i} o dłuższym opisie, żeby przekroczyć skrót narzędzia`,
      status: 'pending'
    }))
    const [event] = parseLine(
      line({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'TodoWrite', input: { todos } }] }
      })
    )
    expect(event).toEqual({ t: 'tool', name: 'TodoWrite', detail: JSON.stringify({ todos }) })
    expect((event as { detail: string }).detail.length).toBeGreaterThan(160)
  })

  it('długie polecenie jest skracane do 160 znaków', () => {
    const [event] = parseLine(
      line({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'x'.repeat(300) } }] }
      })
    )
    expect(event).toEqual({ t: 'tool', name: 'Bash', detail: 'x'.repeat(160) + '…' })
  })

  it('wynik kończy turę z id sesji i kosztem', () => {
    expect(
      parseLine(
        line({ type: 'result', subtype: 'success', session_id: 'abc-123', total_cost_usd: 0.0123, result: 'ok' })
      )
    ).toEqual([{ t: 'done', sessionId: 'abc-123', cost: 0.0123 }])
  })

  it('reads from the last line of Claude Code what every model used', () => {
    const [event] = parseLine(
      line({
        type: 'result',
        session_id: 's',
        usage: { input_tokens: 5, cache_read_input_tokens: 90 },
        modelUsage: {
          'claude-opus-5': {
            inputTokens: 5,
            outputTokens: 40,
            cacheReadInputTokens: 90,
            cacheCreationInputTokens: 30,
            contextWindow: 200_000
          },
          'claude-haiku-5-5': { inputTokens: 0, outputTokens: 0 }
        }
      })
    )
    expect(event).toEqual({
      t: 'done',
      sessionId: 's',
      tokens: 95,
      contextWindow: 200_000,
      usage: [{ agent: 'claude', model: 'claude-opus-5', input: 5, output: 40, cacheWrite: 30, cacheRead: 90 }]
    })
  })

  it('reads the end of a Codex turn, whose input counts the cached part too and names no model', () => {
    expect(
      parseLine(
        line({
          type: 'turn.completed',
          usage: { input_tokens: 24_763, cached_input_tokens: 24_448, output_tokens: 122 }
        })
      )
    ).toEqual([
      {
        t: 'done',
        usage: [{ agent: 'codex', model: '', input: 315, output: 122, cacheWrite: 0, cacheRead: 24_448 }]
      }
    ])
    expect(parseLine(line({ type: 'turn.completed' }))).toEqual([])
  })

  it('inne zdarzenia systemowe i wyniki narzędzi są pomijane', () => {
    expect(parseLine(line({ type: 'system', subtype: 'status' }))).toEqual([])
    expect(
      parseLine(line({ type: 'user', message: { content: [{ type: 'tool_result', content: 'files' }] } }))
    ).toEqual([])
  })
})

describe('parseLine — Cursor Agent', () => {
  it('start narzędzia z nazwą bez przyrostka ToolCall', () => {
    expect(
      parseLine(
        line({ type: 'tool_call', subtype: 'started', tool_call: { shellToolCall: { args: { command: 'npm test' } } } })
      )
    ).toEqual([{ t: 'tool', name: 'shell', detail: 'npm test' }])
    expect(
      parseLine(
        line({ type: 'tool_call', subtype: 'started', tool_call: { readToolCall: { args: { path: 'a.ts' } } } })
      )
    ).toEqual([{ t: 'tool', name: 'read', detail: 'a.ts' }])
    expect(parseLine(line({ type: 'tool_call', subtype: 'started', tool_call: {} }))).toEqual([
      { t: 'tool', name: 'narzędzie', detail: '""' }
    ])
  })

  it('zakończenie narzędzia nic nie dodaje', () => {
    expect(
      parseLine(
        line({
          type: 'tool_call',
          subtype: 'completed',
          tool_call: { shellToolCall: { args: { command: 'npm test' } } }
        })
      )
    ).toEqual([])
  })
})

describe('parseLine — Codex (exec --json)', () => {
  it('start wątku i tury bez zdarzeń', () => {
    expect(parseLine(line({ type: 'thread.started', thread_id: '0199-abc' }))).toEqual([])
    expect(parseLine(line({ type: 'turn.started' }))).toEqual([])
  })

  it('wiadomość agenta', () => {
    expect(
      parseLine(line({ type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: 'Gotowe.' } }))
    ).toEqual([{ t: 'text', text: 'Gotowe.' }])
    expect(
      parseLine(line({ type: 'item.completed', item: { id: 'item_0', type: 'reasoning', text: '**Plan**' } }))
    ).toEqual([])
  })

  it('polecenie powłoki pokazane raz — przy starcie, nie przy zakończeniu', () => {
    const command = { id: 'item_1', type: 'command_execution', command: 'bash -lc ls' }
    expect(parseLine(line({ type: 'item.started', item: { ...command, status: 'in_progress' } }))).toEqual([
      { t: 'tool', name: 'shell', detail: 'bash -lc ls' }
    ])
    expect(parseLine(line({ type: 'item.updated', item: { ...command, status: 'in_progress' } }))).toEqual([])
    expect(
      parseLine(line({ type: 'item.completed', item: { ...command, status: 'completed', exit_code: 0 } }))
    ).toEqual([])
  })

  it('zmiany plików i błędy', () => {
    expect(
      parseLine(
        line({
          type: 'item.completed',
          item: {
            type: 'file_change',
            changes: [
              { path: 'a.ts', kind: 'update' },
              { path: 'b.ts', kind: 'add' }
            ]
          }
        })
      )
    ).toEqual([{ t: 'tool', name: 'edycja', detail: 'a.ts, b.ts' }])
    expect(parseLine(line({ type: 'item.completed', item: { type: 'error', message: 'sandbox denied' } }))).toEqual([
      { t: 'error', message: 'sandbox denied' }
    ])
    expect(parseLine(line({ type: 'error', message: 'stream disconnected' }))).toEqual([
      { t: 'error', message: 'stream disconnected' }
    ])
  })

  it('błąd skracany do 400 znaków', () => {
    const [event] = parseLine(line({ type: 'error', message: 'e'.repeat(500) }))
    expect(event).toEqual({ t: 'error', message: 'e'.repeat(400) + '…' })
  })

  it('starszy format z polem msg', () => {
    expect(parseLine(line({ id: '0', msg: { type: 'agent_message', message: 'Cześć' } }))).toEqual([
      { t: 'text', text: 'Cześć' }
    ])
    expect(parseLine(line({ id: '1', msg: { type: 'exec_command_begin', command: ['bash', '-lc', 'ls'] } }))).toEqual([
      { t: 'tool', name: 'shell', detail: '["bash","-lc","ls"]' }
    ])
  })
})
