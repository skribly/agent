/*
 * Tests of what a session file says about the work of an agent (shared/session-work.ts): the messages, the changed
 * files, the permissions and the working time from made-up lines in the shapes of Claude Code, Codex and Copilot CLI,
 * the commits of a folder from its reflog, one local day of a session, the joined changes of one file and the files of
 * two sessions side by side.
 */
import { describe, expect, it } from 'vitest'
import {
  activeMs,
  commitsNear,
  commitsOf,
  compareFiles,
  dayRange,
  joinFacts,
  onDay,
  relativePath,
  sessionOf,
  stackFiles,
  WorkReader,
  workState,
  type WorkEvent
} from '@shared/session-work'
import type { AgentId, HistorySession } from '@shared/types'

const T0 = Date.parse('2026-12-01T10:00:00Z')
const time = (minutes: number): string => new Date(T0 + minutes * 60_000).toISOString()
const ms = (minutes: number): number => T0 + minutes * 60_000

const read = (agent: AgentId, lines: unknown[], side = false) => {
  const reader = new WorkReader(agent, '/repo', side)
  for (const line of lines) reader.add(typeof line === 'string' ? line : JSON.stringify(line))
  return reader.facts()
}

const says = (minute: number, content: unknown, more = {}) => ({
  type: 'user',
  timestamp: time(minute),
  message: { role: 'user', content },
  ...more
})
const answers = (minute: number, content: unknown[], more = {}) => ({
  type: 'assistant',
  timestamp: time(minute),
  message: { role: 'assistant', content },
  ...more
})
const uses = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input })
const result = (minute: number, id: string, part = {}, more = {}) =>
  says(minute, [{ type: 'tool_result', tool_use_id: id, content: 'ok', ...part }], more)

const decided = (decision: string, source: string) => ({ permissionDecision: { decision, source } })
const item = (minute: number, payload: unknown) => ({ type: 'response_item', timestamp: time(minute), payload })
const event = (minute: number, type: string) => ({ type: 'event_msg', timestamp: time(minute), payload: { type } })
const step = (minute: number, type: string, data: unknown) => ({ type, timestamp: time(minute), data })
const moved = (hash: string, minute: number, action: string) => `${hash}\0HEAD@{${ms(minute) / 1000}}\0${action}`

describe('WorkReader: Claude Code', () => {
  it('keeps the message, the changed files with their lines, the working time and the answer', () => {
    const facts = read('claude', [
      says(0, 'Dodaj eksport CSV'),
      answers(1, [
        uses('t1', 'Edit', { file_path: '/repo/src/a.ts' }),
        uses('t2', 'Write', { file_path: '/repo/b.md' })
      ]),
      result(2, 't1', {}, { toolUseResult: { structuredPatch: [{ lines: ['+one', '+two', '-old', ' same'] }] } }),
      result(3, 't2', {}, { toolUseResult: { type: 'create', structuredPatch: [] } }),
      answers(4, [{ type: 'text', text: 'Gotowe.' }])
    ])
    expect(facts.events).toEqual([
      { kind: 'prompt', at: ms(0), text: 'Dodaj eksport CSV' },
      { kind: 'file', at: ms(2), path: 'src/a.ts', change: 'modified', plus: 2, minus: 1 },
      { kind: 'file', at: ms(3), path: 'b.md', change: 'added' }
    ])
    expect(facts.end).toBe('answered')
    expect(facts.answer).toBe('Gotowe.')
    expect(activeMs(facts.spans)).toBe(4 * 60_000)
  })

  it('leaves out a change that failed and takes the files a shell command changed', () => {
    const facts = read('claude', [
      says(0, 'Popraw'),
      answers(1, [
        uses('t1', 'Edit', { file_path: '/repo/a.ts' }),
        uses('t2', 'Bash', { command: 'sed -i s/a/b/ c.ts' })
      ]),
      result(1, 't1', { is_error: true, content: 'String to replace not found' }),
      result(
        2,
        't2',
        {},
        {
          toolUseResult: {
            bashEditDiff: {
              changedFiles: ['/repo/c.ts', '/repo/n.ts'],
              changedLines: [
                { added: 3, removed: 1 },
                { added: 5, removed: 0 }
              ],
              createdFiles: ['/repo/n.ts']
            }
          }
        }
      )
    ])
    expect(facts.events.filter((e) => e.kind !== 'prompt')).toEqual([
      { kind: 'file', at: ms(2), path: 'c.ts', change: 'modified', plus: 3, minus: 1 },
      { kind: 'file', at: ms(2), path: 'n.ts', change: 'added', plus: 5, minus: 0 }
    ])
    expect(facts.end).toBe('open')
  })

  it('tells a permission of the person from one that a setting gave or refused', () => {
    const facts = read('claude', [
      answers(0, [
        uses('a', 'Bash', { command: 'npm publish' }),
        uses('b', 'Bash', { command: 'rm -rf build' }),
        uses('c', 'Bash', { command: 'ls' }),
        uses('d', 'Read', { file_path: '/repo/.env' })
      ]),
      result(1, 'a', {}, decided('accept', 'user_temporary')),
      result(2, 'b', { is_error: true }, decided('reject', 'user_reject')),
      result(3, 'c', {}, decided('accept', 'config')),
      result(4, 'd', { is_error: true }, decided('reject', 'config')),
      result(5, 'e', { is_error: true }, { ...decided('reject', 'config'), toolDenialKind: 'automode-unavailable' })
    ])
    expect(facts.events).toEqual([
      { kind: 'approval', at: ms(1), tool: 'Bash', detail: 'npm publish', given: true },
      { kind: 'approval', at: ms(2), tool: 'Bash', detail: 'rm -rf build', given: false },
      { kind: 'approval', at: ms(4), tool: 'Read', detail: '.env', given: false, rule: true }
    ])
  })

  it('finds the refusal in an older file and an accepted plan', () => {
    const facts = read('claude', [
      answers(0, [uses('a', 'Bash', { command: 'git push' }), uses('b', 'ExitPlanMode', { plan: 'x' })]),
      result(1, 'a', {
        is_error: true,
        content: "The user doesn't want to proceed with this tool use. The tool use was rejected."
      }),
      result(2, 'b')
    ])
    expect(facts.events.map((e) => e.kind === 'approval' && [e.tool, e.given])).toEqual([
      ['Bash', false],
      ['ExitPlanMode', true]
    ])
  })

  it('skips the summary of a compacted session, meta lines and an interruption, which leaves the turn open', () => {
    const facts = read('claude', [
      says(0, 'This session is being continued', { isCompactSummary: true }),
      says(0, 'Caveat: local command', { isMeta: true }),
      says(1, 'Uruchom testy'),
      answers(2, [{ type: 'text', text: 'Uruchamiam.' }, uses('t', 'Bash', { command: 'npm test' })]),
      says(3, [{ type: 'text', text: '[Request interrupted by user]' }]),
      'not json'
    ])
    expect(facts.events.map((e) => e.kind === 'prompt' && e.text)).toEqual(['Uruchom testy'])
    expect(facts.end).toBe('open')
  })

  it('says that a session failed when its last line is an error of the API', () => {
    const facts = read('claude', [
      says(0, 'Cześć'),
      answers(1, [{ type: 'text', text: 'API Error: 529' }], { isApiErrorMessage: true })
    ])
    expect(facts.end).toBe('failed')
  })

  it('does not count a long pause inside a turn, nor the time between the turns', () => {
    const facts = read('claude', [
      says(0, 'Raz'),
      answers(5, [uses('a', 'Bash', { command: 'x' })]),
      result(65, 'a'),
      answers(68, [{ type: 'text', text: 'Koniec' }]),
      says(120, 'Dwa'),
      answers(121, [{ type: 'text', text: 'Koniec' }])
    ])
    expect(activeMs(facts.spans)).toBe((5 + 3 + 1) * 60_000)
  })

  it('masks a key and cuts a long message', () => {
    const key = `ghp_${'a1B2'.repeat(9)}`
    const [first] = read('claude', [says(0, `Użyj ${key}\n${'słowo '.repeat(200)}`)]).events
    expect(first.kind === 'prompt' && first.text).not.toContain(key)
    expect(first.kind === 'prompt' && first.text.length).toBeLessThanOrEqual(400)
  })

  it('takes from the file of a sub agent only its changes and its work', () => {
    const facts = read(
      'claude',
      [
        says(1, 'Zadanie od agenta', { isSidechain: true }),
        answers(2, [uses('t', 'Edit', { file_path: '/repo/x.ts' })], { isSidechain: true }),
        result(3, 't', {}, { isSidechain: true }),
        answers(4, [{ type: 'text', text: 'Raport' }], { isSidechain: true })
      ],
      true
    )
    expect(facts.events.map((e) => e.kind)).toEqual(['file'])
    expect(facts.answer).toBe('')
    const main = read('claude', [says(0, 'Zrób'), answers(2, [{ type: 'text', text: 'Gotowe' }])])
    const joined = joinFacts(main, [facts])
    expect(joined.events.map((e) => e.kind)).toEqual(['prompt', 'file'])
    expect(joined.spans).toEqual([[ms(0), ms(4)]])
    expect(joined.answer).toBe('Gotowe')
  })
})

describe('WorkReader: Codex', () => {
  it('reads the files of a patch from its result, a refusal and a command outside the sandbox', () => {
    const facts = read('codex', [
      item(0, { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Popraw testy' }] }),
      item(1, { type: 'custom_tool_call', name: 'apply_patch', call_id: 'p', input: '*** Begin Patch' }),
      item(2, {
        type: 'custom_tool_call_output',
        call_id: 'p',
        output: JSON.stringify({ output: 'Success. Updated the following files:\nA new.ts\nM src/a.ts\nD old.ts\n' })
      }),
      item(3, {
        type: 'function_call',
        name: 'exec_command',
        call_id: 'e',
        arguments: JSON.stringify({ cmd: 'npm install', sandbox_permissions: 'require_escalated' })
      }),
      item(4, { type: 'function_call_output', call_id: 'e', output: 'added 2 packages' }),
      item(5, {
        type: 'function_call',
        name: 'shell',
        call_id: 'f',
        arguments: JSON.stringify({ command: ['git', 'push'] })
      }),
      item(6, { type: 'function_call_output', call_id: 'f', output: 'exec command rejected by user' }),
      item(7, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Zrobione' }] }),
      event(7, 'task_complete')
    ])
    expect(facts.events).toEqual([
      { kind: 'prompt', at: ms(0), text: 'Popraw testy' },
      { kind: 'file', at: ms(2), path: 'new.ts', change: 'added' },
      { kind: 'file', at: ms(2), path: 'src/a.ts', change: 'modified' },
      { kind: 'file', at: ms(2), path: 'old.ts', change: 'deleted' },
      { kind: 'approval', at: ms(4), tool: 'exec_command', detail: 'npm install', given: true },
      { kind: 'approval', at: ms(6), tool: 'shell', detail: 'git push', given: false }
    ])
    expect(facts.end).toBe('answered')
    expect(facts.answer).toBe('Zrobione')
  })

  it('does not take a log that only quotes the result of a patch for a change', () => {
    const facts = read('codex', [
      item(0, {
        type: 'function_call',
        name: 'shell',
        call_id: 'c',
        arguments: JSON.stringify({ command: ['cat', 'log'] })
      }),
      item(1, { type: 'function_call_output', call_id: 'c', output: 'Success. Updated the following files:\nM a.ts' }),
      event(2, 'turn_aborted')
    ])
    expect(facts.events).toEqual([])
    expect(facts.end).toBe('open')
  })
})

describe('WorkReader: Copilot CLI', () => {
  it('reads messages, created and edited files and a refused tool', () => {
    const facts = read('copilot', [
      step(0, 'user.message', { content: 'Dodaj plik' }),
      step(1, 'tool.execution_start', { toolCallId: '1', toolName: 'create', arguments: { path: '/repo/n.ts' } }),
      step(1, 'tool.execution_complete', { toolCallId: '1', success: true }),
      step(2, 'tool.execution_start', { toolCallId: '2', toolName: 'bash', arguments: { command: 'rm n.ts' } }),
      step(2, 'tool.execution_complete', { toolCallId: '2', success: false, error: { code: 'denied' } }),
      step(3, 'assistant.message', { content: 'Dodałem.' })
    ])
    expect(facts.events).toEqual([
      { kind: 'prompt', at: ms(0), text: 'Dodaj plik' },
      { kind: 'file', at: ms(1), path: 'n.ts', change: 'added' },
      { kind: 'approval', at: ms(2), tool: 'bash', detail: 'rm n.ts', given: false }
    ])
    expect(facts.end).toBe('answered')
  })
})

describe('commits', () => {
  it('takes what was committed in the folder, keeps the last amend and skips the other moves of HEAD', () => {
    const reflog = [
      moved('d4', 9, 'checkout: moving from a to b'),
      moved('c3', 8, 'commit (amend): fix: second try'),
      moved('c2', 7, 'commit: fix: first try'),
      moved('b1', 2, 'commit (initial): feat: start'),
      ''
    ].join('\n')
    expect(commitsOf(reflog)).toEqual([
      { kind: 'commit', at: ms(2), hash: 'b1', subject: 'feat: start' },
      { kind: 'commit', at: ms(8), hash: 'c3', subject: 'fix: second try' }
    ])
  })

  it('gives a session only the commits made while it worked or just after', () => {
    const commits = commitsOf([moved('b', 30, 'commit: later'), moved('a', 6, 'commit: soon')].join('\n'))
    expect(commitsNear(commits, [[ms(0), ms(5)]]).map((c) => c.hash)).toEqual(['a'])
  })
})

describe('one day', () => {
  it('gives the local day from midnight to midnight and refuses a date that does not exist', () => {
    const range = dayRange('2026-12-01')
    expect(range).toEqual([new Date(2026, 11, 1).getTime(), new Date(2026, 11, 2).getTime()])
    expect(dayRange('2026-02-30')).toBeUndefined()
    expect(dayRange('../etc')).toBeUndefined()
  })

  it('cuts a session that ran over midnight', () => {
    const midnight = new Date(2026, 11, 2).getTime()
    const facts = {
      events: [
        { kind: 'prompt', at: midnight - 60_000, text: 'wieczór' },
        { kind: 'prompt', at: midnight + 60_000, text: 'noc' }
      ] satisfies WorkEvent[],
      spans: [[midnight - 60_000, midnight + 120_000] as [number, number]],
      end: 'answered' as const,
      answer: ''
    }
    const range = dayRange('2026-12-02')
    if (!range) throw new Error('no range')
    const day = onDay(facts, range)
    expect(day?.events).toHaveLength(1)
    expect(activeMs(day?.spans ?? [], range)).toBe(120_000)
    expect(onDay(facts, dayRange('2026-12-05') ?? range)).toBeUndefined()
  })
})

describe('sessionOf, stackFiles, workState, compareFiles', () => {
  const base: HistorySession = {
    key: 'claude:1',
    agent: 'claude',
    id: '1',
    cwd: '/repo',
    exists: true,
    project: '/repo',
    projectName: 'repo',
    branch: 'main',
    startedAt: ms(0),
    endedAt: ms(9),
    title: 'Dodaj eksport',
    resume: true,
    tokens: { input: 1, output: 1, cacheWrite: 0, cacheRead: 0 }
  }

  it('counts the messages, files and commits of a session', () => {
    const facts = read('claude', [
      says(0, 'Raz'),
      answers(1, [uses('a', 'Edit', { file_path: '/repo/a.ts' }), uses('b', 'Edit', { file_path: '/repo/a.ts' })]),
      result(2, 'a'),
      result(3, 'b')
    ])
    const session = sessionOf(base, facts, [])
    expect(session).toMatchObject({ prompts: 1, files: ['a.ts'], commits: 0, end: 'open', activeMs: 180_000 })
    expect(session).not.toHaveProperty('tokens')
  })

  it('joins the changes of one file between two other events', () => {
    const file = (minute: number, path: string, change: 'added' | 'modified' = 'modified'): WorkEvent => ({
      kind: 'file',
      at: ms(minute),
      path,
      change,
      plus: 1,
      minus: 0
    })
    const events: WorkEvent[] = [
      file(1, 'a.ts', 'added'),
      file(2, 'b.ts'),
      file(3, 'a.ts'),
      { kind: 'prompt', at: ms(4), text: 'dalej' },
      file(5, 'a.ts')
    ]
    const stacked = stackFiles(events)
    expect(stacked).toHaveLength(4)
    expect(stacked[0]).toMatchObject({ path: 'a.ts', change: 'added', times: 2, plus: 2, at: ms(1) })
    expect(events[0]).not.toHaveProperty('times')
  })

  it('puts the running pane before what the file says', () => {
    expect(workState('open', 'blocked')).toBe('waiting')
    expect(workState('answered', 'done')).toBe('waiting')
    expect(workState('answered', 'working')).toBe('running')
    expect(workState('answered', 'idle')).toBe('finished')
    expect(workState('open')).toBe('stopped')
    expect(workState('failed')).toBe('failed')
  })

  it('splits the files of two sessions', () => {
    expect(compareFiles(['b', 'a', 'c'], ['c', 'd'])).toEqual({ shared: ['c'], onlyA: ['a', 'b'], onlyB: ['d'] })
  })

  it('shortens a path inside the folder and keeps one outside it', () => {
    expect(relativePath('C:\\repo\\src\\a.ts', 'c:\\repo')).toBe('src/a.ts')
    expect(relativePath('/repository/a.ts', '/repo')).toBe('/repository/a.ts')
  })
})
