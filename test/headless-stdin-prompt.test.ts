/*
 * Multi-line prompts on Windows for a batch file that is not an npm shim: cmd.exe cannot carry a line break, so a
 * headless run of Claude Code or Codex sends the prompt through standard input instead. Other agents, single-line
 * prompts and other systems keep the prompt in the arguments. The child process, agents, projects and trackers are
 * stand-ins.
 */
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stdinPromptArgs } from '../src/shared/win-cmd'
import type * as Agents from '../src/main/services/agents'

const calls = vi.hoisted(() => ({
  spawned: [] as { file: string; args: string[] }[],
  stdin: [] as string[],
  agentPath: ''
}))

vi.mock('node:child_process', async (load) => ({
  ...(await load<object>()),
  spawn: (file: string, args: string[]) => {
    calls.spawned.push({ file, args })
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: {
        end: (text?: string) => {
          calls.stdin.push(text ?? '')
          setImmediate(() => {
            child.stdout.end()
            child.emit('close', 0)
          })
        }
      },
      kill: () => undefined
    })
    return child
  }
}))
vi.mock('../src/main/services/agents', async (load) => ({
  ...(await load<typeof Agents>()),
  agentPath: () => calls.agentPath
}))
vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/trackers/env', () => ({ trackerEnv: async () => ({}) }))

const { runHeadless } = await import('../src/main/services/headless')

const platform = Object.getOwnPropertyDescriptor(process, 'platform')
const onWindows = () => Object.defineProperty(process, 'platform', { value: 'win32' })
afterEach(() => {
  if (platform) Object.defineProperty(process, 'platform', platform)
  calls.spawned = []
  calls.stdin = []
})

function batchFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'headless-bat-'))
  const file = path.join(dir, 'claude.cmd')
  fs.writeFileSync(file, '@echo off\r\nmy-agent.exe %*\r\n')
  return file
}

const PROMPT = 'First line & more\nSecond line'

describe('stdinPromptArgs', () => {
  it('moves the Claude Code prompt out and puts -p last', () => {
    expect(stdinPromptArgs('claude', ['-p', 'a\nb', '--output-format', 'stream-json'], 'a\nb')).toEqual([
      '--output-format',
      'stream-json',
      '-p'
    ])
  })

  it('replaces the Codex prompt with -', () => {
    expect(stdinPromptArgs('codex', ['exec', '--json', 'a\nb'], 'a\nb')).toEqual(['exec', '--json', '-'])
  })

  it('leaves other agents and unexpected arguments alone', () => {
    expect(stdinPromptArgs('gemini', ['-p', 'a\nb'], 'a\nb')).toBeUndefined()
    expect(stdinPromptArgs('codex', ['exec', 'a\nb', '--json'], 'a\nb')).toBeUndefined()
    expect(stdinPromptArgs('claude', ['-p', 'other'], 'a\nb')).toBeUndefined()
  })
})

describe('headless runs on Windows', () => {
  it('sends a multi-line Claude Code prompt through stdin when the batch file runs through cmd.exe', async () => {
    calls.agentPath = batchFile()
    onWindows()
    await runHeadless({ agent: 'claude', cwd: os.tmpdir(), prompt: PROMPT, allowEdits: false })
    const [call] = calls.spawned
    expect(call?.file.toLowerCase()).toContain('cmd')
    expect(call?.args.join(' ')).not.toContain('First line')
    expect(call?.args.at(-1)).toMatch(/\^"-p\^""$/)
    expect(calls.stdin).toEqual([PROMPT])
  })

  it('keeps a single-line prompt in the arguments', async () => {
    calls.agentPath = batchFile()
    onWindows()
    await runHeadless({ agent: 'claude', cwd: os.tmpdir(), prompt: 'one line', allowEdits: false })
    expect(calls.spawned[0]?.args.join(' ')).toContain('one^ line')
    expect(calls.stdin).toEqual([''])
  })
})
