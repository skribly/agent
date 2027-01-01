/*
 * This test file verifies agent command construction, session event parsing, models, and repository links.
 * It protects agent integration helpers and their IPC data handling.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  frontMatterDescription,
  parseModelList,
  parseTranscript,
  uniqueCommands
} from '../src/main/services/agent-tools'
import { attachmentDirs, withAttachments } from '../src/main/services/chat'
import { parseLine, withOptions } from '../src/main/services/headless'
import { parseRepoLink } from '../src/shared/vcs'
import { formatDuration, matchCommands } from '../src/renderer/src/lib/session'

const usageMsg = (id: string, output: number) => ({
  type: 'assistant',
  message: {
    id,
    model: 'claude-sonnet-5-5',
    usage: {
      input_tokens: 10,
      output_tokens: output,
      cache_creation_input_tokens: 100,
      cache_read_input_tokens: 1000,
      cache_creation: { ephemeral_5m_input_tokens: 40, ephemeral_1h_input_tokens: 60 }
    },
    content: []
  }
})

describe('agent options', () => {
  it('puts the model before the claude prompt flag and after a subcommand', () => {
    expect(withOptions('claude', ['-p', 'hi'], { model: 'opus', effort: 'high' })).toEqual([
      '--model',
      'opus',
      '--effort',
      'high',
      '-p',
      'hi'
    ])
    expect(withOptions('codex', ['exec', '--json', 'hi'], { model: 'gpt' })).toEqual([
      'exec',
      '-m',
      'gpt',
      '--json',
      'hi'
    ])
  })

  it('leaves out flags an agent does not have', () => {
    expect(withOptions('amp', ['-x', 'hi'], { model: 'x', effort: 'high', addDirs: ['/tmp'] })).toEqual(['-x', 'hi'])
  })

  it('lets claude read attachments outside the project', () => {
    expect(withOptions('claude', ['-p', 'hi'], { addDirs: ['/a', '/b'] })).toEqual([
      '--add-dir',
      '/a',
      '/b',
      '-p',
      'hi'
    ])
    expect(withAttachments('look', ['/a/b.png'])).toBe('look\n\nAttached files:\n- /a/b.png')
    expect(withAttachments('look')).toBe('look')
  })

  it('adds an attached project folder itself, and the folder of an attached file', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'skribly-attach-'))
    const file = path.join(folder, 'note.txt')
    writeFileSync(file, 'x')
    expect(attachmentDirs([folder, file, '/missing/file.txt'])).toEqual([folder, '/missing'])
    expect(attachmentDirs()).toEqual([])
    rmSync(folder, { recursive: true, force: true })
  })
})

describe('session events', () => {
  it('reads the init event', () => {
    const line = JSON.stringify({
      type: 'system',
      subtype: 'init',
      model: 'claude-opus-5-5',
      session_id: 's1',
      slash_commands: ['compact'],
      plugins: [{ name: 'a' }]
    })
    expect(parseLine(line)).toEqual([
      { t: 'init', model: 'claude-opus-5-5', sessionId: 's1', commands: ['compact'], plugins: 1 }
    ])
  })

  it('reads tokens and the context window from the result', () => {
    const line = JSON.stringify({
      type: 'result',
      session_id: 's1',
      total_cost_usd: 0.5,
      usage: { input_tokens: 2, cache_read_input_tokens: 10, cache_creation_input_tokens: 8 },
      modelUsage: { m: { contextWindow: 1000 } }
    })
    expect(parseLine(line)).toEqual([{ t: 'done', sessionId: 's1', cost: 0.5, tokens: 20, contextWindow: 1000 }])
  })

  it('counts subagents from a transcript and sees which still run', () => {
    const text = [
      {
        type: 'assistant',
        timestamp: '2026-12-24T10:00:00.000Z',
        message: {
          model: 'claude-opus-5-5',
          usage: { input_tokens: 5, cache_read_input_tokens: 95 },
          content: [
            { type: 'tool_use', id: 'a', name: 'Agent', input: { description: 'Find uses', subagent_type: 'Explore' } },
            { type: 'tool_use', id: 'b', name: 'Task' },
            { type: 'tool_use', id: 'c', name: 'Bash' }
          ]
        }
      },
      {
        type: 'user',
        timestamp: '2026-12-24T10:01:00.000Z',
        message: { content: [{ type: 'tool_result', tool_use_id: 'a' }] }
      }
    ]
      .map((l) => JSON.stringify(l))
      .join('\n')
    expect(parseTranscript(text)).toEqual({
      subagents: 2,
      subagentsRunning: 1,
      subagentList: [
        {
          id: 'a',
          title: 'Find uses',
          kind: 'Explore',
          state: 'done',
          startedAt: Date.parse('2026-12-24T10:00:00.000Z'),
          endedAt: Date.parse('2026-12-24T10:01:00.000Z')
        },
        { id: 'b', title: 'Subagent', state: 'working', startedAt: Date.parse('2026-12-24T10:00:00.000Z') }
      ],
      model: 'claude-opus-5-5',
      contextTokens: 100,
      usage: [{ agent: 'claude', model: 'claude-opus-5-5', input: 5, output: 0, cacheWrite: 0, cacheRead: 95 }]
    })
  })

  it('keeps the last TodoWrite list from the transcript', () => {
    const text = [
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 't1',
              name: 'TodoWrite',
              input: { todos: [{ content: 'Stare', status: 'pending' }] }
            }
          ]
        }
      },
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 't2',
              name: 'TodoWrite',
              input: { todos: [{ content: 'Nowe', status: 'completed' }] }
            }
          ]
        }
      }
    ]
      .map((l) => JSON.stringify(l))
      .join('\n')
    expect(parseTranscript(text).todos).toEqual([{ content: 'Nowe', status: 'completed' }])
  })

  it('sums the session use per message, once per message id, with the 1 hour cache writes', () => {
    const text = [usageMsg('m1', 3), usageMsg('m1', 7), usageMsg('m2', 5)].map((l) => JSON.stringify(l)).join('\n')
    const rows = parseTranscript(text).usage ?? []
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.output).toSorted()).toEqual([5, 7])
    expect(rows.every((r) => r.write1h === 60 && r.cacheWrite === 100)).toBe(true)
  })

  it('survives a transcript cut in the middle of a line', () => {
    expect(parseTranscript('{"type":"assi\n').subagents).toBe(0)
  })
})

describe('commands and models', () => {
  it('reads a description from front matter', () => {
    expect(frontMatterDescription('---\nname: x\ndescription: "Runs tests"\n---\nbody')).toBe('Runs tests')
    expect(frontMatterDescription('# no front matter')).toBeUndefined()
  })

  it('keeps the first command of each name', () => {
    expect(
      uniqueCommands([
        { name: 'a', source: 'project' },
        { name: 'a', source: 'user' }
      ])
    ).toEqual([{ name: 'a', source: 'project' }])
  })

  it('ranks a command by its start, also after a plugin prefix', () => {
    const commands = [
      { name: 'design:review', source: 'plugin' as const },
      { name: 'review', source: 'builtin' as const },
      { name: 'preview', source: 'user' as const }
    ]
    expect(matchCommands(commands, 'rev').map((c) => c.name)).toEqual(['review', 'design:review', 'preview'])
  })

  it('parses a model list without its headers', () => {
    expect(
      parseModelList('Available models\n\n- gpt-5.2\n  sonnet-4.5 (default)\nanthropic/claude-opus\n').map((m) => m.id)
    ).toEqual(['gpt-5.2', 'sonnet-4.5', 'anthropic/claude-opus'])
    expect(parseModelList('gemini-3.8-flash-high\ngemini-3.1-pro-high\n').map((m) => m.id)).toEqual([
      'gemini-3.8-flash-high',
      'gemini-3.1-pro-high'
    ])
  })

  it('formats a session time', () => {
    expect(formatDuration(9_000)).toBe('9s')
    expect(formatDuration(125_000)).toBe('2m 05s')
    expect(formatDuration(3_780_000)).toBe('1h 03m')
  })
})

describe('repository links', () => {
  it('accepts the usual forms', () => {
    expect(parseRepoLink('https://github.com/example/website')).toMatchObject({
      url: 'https://github.com/example/website.git',
      name: 'website',
      host: 'github.com'
    })
    expect(parseRepoLink('example/website')).toMatchObject({
      url: 'https://github.com/example/website.git',
      fullName: 'example/website'
    })
    expect(parseRepoLink('git@gitlab.com:group/sub/app.git')).toMatchObject({
      url: 'git@gitlab.com:group/sub/app.git',
      name: 'app',
      fullName: 'group/sub/app'
    })
    expect(parseRepoLink('ssh://git@host.example/team/app.git')).toMatchObject({ name: 'app', host: 'host.example' })
    expect(parseRepoLink('github.com/a/b')).toMatchObject({ url: 'https://github.com/a/b.git' })
  })

  it('takes the branch from a browser link', () => {
    expect(parseRepoLink('https://github.com/a/b/tree/feature/x')).toMatchObject({
      url: 'https://github.com/a/b.git',
      branch: 'feature/x'
    })
    expect(parseRepoLink('https://gitlab.example/g/s/app/-/tree/dev')).toMatchObject({
      url: 'https://gitlab.example/g/s/app.git',
      branch: 'dev'
    })
  })

  it('refuses what could run a command or leak a password', () => {
    for (const bad of [
      '--upload-pack=touch',
      'ext::sh -c id',
      'file:///etc',
      'http://example.com/a/b',
      'https://example.com/a/../b',
      'https://example.com/onlyone',
      ''
    ])
      expect(() => parseRepoLink(bad)).toThrow('To nie wygląda na adres repozytorium')
    expect(() => parseRepoLink('https://user:token@github.com/a/b')).toThrow(/hasło/)
  })
})

describe('agent list over IPC', () => {
  it('sends only plain data to the window', async () => {
    const { detectAgents } = await import('../src/main/services/agents')
    const list = await detectAgents(true)
    expect(() => structuredClone(list)).not.toThrow()
  })
})
