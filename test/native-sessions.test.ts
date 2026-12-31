/*
 * Tests discovery and metadata parsing for native Claude Code and Codex sessions.
 * The tests use temporary configuration directories to verify session selection.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  claimSession,
  claudeProjectKey,
  findClaudeSession,
  findCodexSession,
  findSession,
  parseCodexMeta,
  sessionFile
} from '../src/main/services/native-sessions'

let home: string
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-sessions-'))
  process.env.CLAUDE_CONFIG_DIR = path.join(home, '.claude')
  process.env.CODEX_HOME = path.join(home, '.codex')
})
afterEach(() => {
  delete process.env.CLAUDE_CONFIG_DIR
  delete process.env.CODEX_HOME
  fs.rmSync(home, { recursive: true, force: true })
})

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

function write(...parts: string[]): string {
  const file = path.join(home, ...parts)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{}\n')
  return file
}

describe('Claude Code', () => {
  it('klucz katalogu jak w ~/.claude/projects', () => {
    const folder = path.join(home, 'Developer', 'GitHub')
    expect(claudeProjectKey(folder)).toBe(`${claudeProjectKey(home)}-Developer-GitHub`)
    expect(claudeProjectKey(folder)).toMatch(/^[a-zA-Z0-9-]+$/)
    expect(claudeProjectKey('/srv/jan/my.app_v2')).toBe('-srv-jan-my-app-v2')
  })

  it('najnowsza sesja założona po starcie panelu, z pominięciem zajętych', () => {
    const dir = path.join(home, '.claude', 'projects', claudeProjectKey('/repo/app'))
    fs.mkdirSync(dir, { recursive: true })
    const since = Date.now() - 1000
    fs.writeFileSync(path.join(dir, `${A}.jsonl`), '{}\n')
    expect(findClaudeSession('/repo/app', since, new Set())).toBe(A)
    expect(findClaudeSession('/repo/app', since, new Set([A]))).toBeUndefined()
    expect(findClaudeSession('/repo/app', Date.now() + 60_000, new Set())).toBeUndefined()
    expect(findClaudeSession('/repo/other', since, new Set())).toBeUndefined()
  })

  it('two terminals started together in one folder keep their own sessions', async () => {
    const since = Date.now() - 1000
    const folder = ['.claude', 'projects', claudeProjectKey('/repo/app')]
    write(...folder, `${A}.jsonl`)
    await new Promise((resolve) => setTimeout(resolve, 20))
    write(...folder, `${B}.jsonl`)
    expect(findSession('claude', '/repo/app', since, new Set(), 'first')).toBe(A)
    expect(findSession('claude', '/repo/app', since, new Set([A]), 'first')).toBe(B)
    expect(findSession('claude', '/repo/app', since, new Set(), 'last')).toBe(B)
  })

  it('a chat in the same folder does not give its session to a terminal', () => {
    const since = Date.now() - 1000
    write('.claude', 'projects', claudeProjectKey('/repo/app'), `${B}.jsonl`)
    expect(findSession('claude', '/repo/app', since, new Set())).toBe(B)
    claimSession(B)
    expect(findSession('claude', '/repo/app', since, new Set())).toBeUndefined()
  })
})

describe('Codex', () => {
  it('pierwsza linia rollout: session_meta albo stary format', () => {
    expect(
      parseCodexMeta(JSON.stringify({ type: 'session_meta', payload: { id: A, cwd: '/repo' } }), `rollout-x-${A}.jsonl`)
    ).toEqual({ id: A, cwd: '/repo' })
    expect(parseCodexMeta(JSON.stringify({ id: B, cwd: '/r' }), 'x.jsonl')).toEqual({ id: B, cwd: '/r' })
    expect(parseCodexMeta('nie json', `rollout-2025-01-01T10-00-00-${B}.jsonl`)).toEqual({ id: B })
  })

  it('dopasowanie po katalogu roboczym i czasie', () => {
    const d = new Date()
    const dir = path.join(
      home,
      '.codex',
      'sessions',
      String(d.getFullYear()),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0')
    )
    fs.mkdirSync(dir, { recursive: true })
    const repo = fs.mkdtempSync(path.join(home, 'repo-'))
    fs.writeFileSync(
      path.join(dir, `rollout-a-${A}.jsonl`),
      JSON.stringify({ type: 'session_meta', payload: { id: A, cwd: '/somewhere/else' } }) + '\n'
    )
    fs.writeFileSync(
      path.join(dir, `rollout-b-${B}.jsonl`),
      JSON.stringify({ type: 'session_meta', payload: { id: B, cwd: repo } }) + '\n'
    )
    expect(findCodexSession(repo, Date.now() - 5000, new Set())).toBe(B)
    expect(findCodexSession(repo, Date.now() - 5000, new Set([B]))).toBeUndefined()
  })
})

describe('the file of a known session', () => {
  it('is found by folder for Claude Code and by day for Codex, also from an older month', () => {
    const claude = write('.claude', 'projects', claudeProjectKey('/repo/app'), `${A}.jsonl`)
    write('.codex', 'sessions', '2026', '12', '30', `rollout-x-${A}.jsonl`)
    const codex = write('.codex', 'sessions', '2026', '09', '02', `rollout-y-${B}.jsonl`)
    expect(sessionFile('claude', '/repo/app', A)).toBe(claude)
    expect(sessionFile('codex', '/repo/app', B)).toBe(codex)
  })

  it('is nothing for another folder, another agent, an unknown session or an id that is no id', () => {
    write('.claude', 'projects', claudeProjectKey('/repo/app'), `${A}.jsonl`)
    expect(sessionFile('claude', '/repo/other', A)).toBeUndefined()
    expect(sessionFile('claude', '/repo/app', '../x')).toBeUndefined()
    expect(sessionFile('codex', '/repo/app', A)).toBeUndefined()
    expect(sessionFile('gemini', '/repo/app', A)).toBeUndefined()
  })
})
