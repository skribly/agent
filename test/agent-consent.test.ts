/*
 * Tests when the app may say that an agent asks a person before it acts, on session files written as Claude Code and Codex
 * write them. Only the agent's own record of the mode counts, and only when it is newer than a key that may have changed
 * the mode. A mode that approves by itself, one the app does not know, a mark on the screen, a missing record, a text that
 * only quotes a mode, and every other agent mean no.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { asksForConsent, type ConsentEvidence } from '../src/main/services/agent-consent'

const ID = '0f0e0d0c-1111-4222-8333-444455556666'
const AT = '2026-12-26T10:00:00.000Z'
const saved = { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME }
let root: string

const write = (file: string, lines: unknown[]): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join('\n') + '\n')
}
const claude = (...lines: unknown[]) => write(path.join(root, 'projects', '-work-app', `${ID}.jsonl`), lines)
const codex = (...lines: unknown[]) =>
  write(path.join(root, 'sessions', '2026', '12', '20', `rollout-2026-12-20T10-00-00-${ID}.jsonl`), lines)
const said = (permissionMode: string) => ({ type: 'user', permissionMode, timestamp: AT, message: { content: 'x' } })
const turn = (approval_policy: unknown, rest: object = {}) => ({
  type: 'turn_context',
  timestamp: AT,
  payload: { approval_policy, sandbox_policy: { type: 'workspace-write' }, approvals_reviewer: 'user', ...rest }
})
const pane = (agent: ConsentEvidence['agent'], more: Partial<ConsentEvidence> = {}): ConsentEvidence => ({
  agent,
  session: ID,
  cwd: '/work/app',
  screen: ['> ', '  ? for shortcuts'],
  typedAt: 0,
  modeAt: 0,
  ...more
})

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-consent-'))
  process.env.CLAUDE_CONFIG_DIR = root
  process.env.CODEX_HOME = root
})

afterEach(() => {
  for (const [name, value] of [
    ['CLAUDE_CONFIG_DIR', saved.claude],
    ['CODEX_HOME', saved.codex]
  ] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  fs.rmSync(root, { recursive: true, force: true })
})

describe('Claude Code', () => {
  it.each([
    ['default', true],
    ['plan', true],
    ['acceptEdits', false],
    ['auto', false],
    ['bypassPermissions', false],
    ['something new', false]
  ])('mode %s', (mode, asks) => {
    claude(said(asks ? 'auto' : 'default'), said(mode))
    expect(asksForConsent(pane('claude'))).toBe(asks)
  })

  it.each(['⏵⏵ bypass permissions on (shift+tab to cycle)', '⏵⏵ accept edits on', '⏵⏵ auto mode on'])(
    'believes the screen: %s',
    (mark) => {
      claude(said('default'))
      expect(asksForConsent(pane('claude', { screen: ['> ', mark] }))).toBe(false)
    }
  )

  it('wants a record newer than the key that changes the mode', () => {
    claude(said('default'))
    expect(asksForConsent(pane('claude', { modeAt: Date.parse(AT) + 1 }))).toBe(false)
    expect(asksForConsent(pane('claude', { typedAt: Date.parse(AT) + 1 }))).toBe(true)
  })

  it('is not taken in by a text that quotes a mode', () => {
    claude(said('bypassPermissions'), { type: 'user', message: { content: '{"permissionMode":"default"}' } })
    expect(asksForConsent(pane('claude'))).toBe(false)
  })

  it('finds the record before a long output', () => {
    claude(said('default'), { type: 'user', message: { content: 'x'.repeat(3_000_000) } })
    expect(asksForConsent(pane('claude'))).toBe(true)
  })
})

describe('Codex', () => {
  it.each([
    ['on-request', turn('on-request'), true],
    ['untrusted', turn('untrusted'), true],
    ['never', turn('never'), false],
    ['a set of rules', turn({ granular: {} }), false],
    ['no sandbox', turn('on-request', { sandbox_policy: { type: 'danger-full-access' } }), false],
    ['another agent that approves', turn('on-request', { approvals_reviewer: 'auto_review' }), false]
  ])('%s', (_name, line, asks) => {
    codex(turn(asks ? 'never' : 'on-request'), line)
    expect(asksForConsent(pane('codex'))).toBe(asks)
  })

  it('wants a record newer than the last key, because the screen does not show the mode', () => {
    codex(turn('on-request'))
    expect(asksForConsent(pane('codex', { typedAt: Date.parse(AT) + 1 }))).toBe(false)
  })
})

it('says no without a record or for another agent', () => {
  expect(asksForConsent(pane('claude'))).toBe(false)
  expect(asksForConsent(pane('codex'))).toBe(false)
  claude(said('default'))
  expect(asksForConsent(pane('claude', { session: undefined }))).toBe(false)
  expect(asksForConsent(pane('claude', { session: '../../x' }))).toBe(false)
  for (const agent of ['gemini', 'opencode', 'cursor', undefined] as const)
    expect(asksForConsent(pane(agent))).toBe(false)
})
