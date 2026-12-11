/*
 * Tests of agent state from hooks: the shared event mapping, payload check and settings edit (the person's own hooks
 * stay, removal takes out only Skribly's entries), the service on temporary folders (install backs up and edits
 * Claude Code's settings.json, writes endpoint.json readable by its owner only, remove restores the rest), the local
 * endpoint (wrong secret, foreign Host, Origin, wrong path and an oversized body are refused), the hook script run as
 * a child process against the live endpoint, and the pane verdict that a hook state gives.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'jsonc-parser'
import {
  claudeHooksStatus,
  HOOK_SCRIPT,
  hookCommand,
  hookState,
  parseHookPayload,
  withClaudeHooks,
  withoutClaudeHooks
} from '@shared/agent-hooks'
import {
  hookBase,
  hooksFolder,
  hooksState,
  installClaudeHooks,
  removeClaudeHooks,
  stopHookEndpoint,
  type HooksEnv
} from '../src/main/services/agent-hooks'
import { HOOK_TTL_MS, hookVerdict, withHook } from '../src/main/services/detect'

let root: string
const seen: Array<[string, string]> = []
const onState = (terminal: string, state: string) => void seen.push([terminal, state])

const env = (): HooksEnv => ({
  home: path.join(root, 'home'),
  env: { CLAUDE_CONFIG_DIR: path.join(root, 'claude') },
  dataDir: path.join(root, 'data'),
  hooksSource: path.join(process.cwd(), 'resources', 'hooks'),
  now: () => new Date(Date.UTC(2026, 11, 11, 9, 0, 0)),
  nodeAvailable: () => true
})

const settingsFile = () => path.join(root, 'claude', 'settings.json')
const settings = () => parse(fs.readFileSync(settingsFile(), 'utf8')) as { hooks?: Record<string, unknown> }
const endpoint = () =>
  JSON.parse(fs.readFileSync(path.join(hooksFolder(env()), 'endpoint.json'), 'utf8')) as {
    port: number
    secret: string
  }

function post(body: string, headers: Record<string, string>, target = '/hook'): Promise<number> {
  const { port } = endpoint()
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, method: 'POST', headers }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode ?? 0))
    })
    req.on('error', reject)
    req.end(body)
  })
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-hooks-'))
  seen.length = 0
})

afterEach(async () => {
  await stopHookEndpoint()
  fs.rmSync(root, { recursive: true, force: true })
})

describe('shared agent hooks', () => {
  it('maps hook events to pane states', () => {
    expect(hookState('UserPromptSubmit')).toBe('working')
    expect(hookState('PostToolUse')).toBe('working')
    expect(hookState('Notification', 'attention')).toBe('blocked')
    expect(hookState('Notification', 'idle')).toBeUndefined()
    expect(hookState('Stop')).toBe('done')
  })

  it('accepts only a pane id, a known event and a known kind', () => {
    expect(parseHookPayload({ terminal: 't-1', event: 'Stop' })).toEqual({ terminal: 't-1', event: 'Stop' })
    expect(parseHookPayload({ terminal: 'a/b', event: 'Stop' })).toBeUndefined()
    expect(parseHookPayload({ terminal: 't', event: 'PreToolUse' })).toBeUndefined()
    expect(parseHookPayload({ terminal: 't', event: 'Notification', kind: 'x' })).toBeUndefined()
    expect(parseHookPayload('Stop')).toBeUndefined()
  })

  it('adds and removes only its own entries', () => {
    const own = { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }], PreToolUse: [{ matcher: 'Bash' }] }
    const added = withClaudeHooks(own, 'node "/d/skribly-state.mjs"')
    expect(claudeHooksStatus(added, 'node "/d/skribly-state.mjs"')).toBe('installed')
    expect((added.Stop as unknown[]).length).toBe(2)
    expect(withClaudeHooks(added, 'node "/d/skribly-state.mjs"')).toEqual(added)
    expect(withoutClaudeHooks(added)).toEqual(own)
    expect(withoutClaudeHooks(withClaudeHooks(undefined, 'node skribly-state.mjs'))).toBeUndefined()
    const { Stop: _, ...partial } = added
    expect(claudeHooksStatus(partial, 'node "/d/skribly-state.mjs"')).toBe('partial')
    expect(claudeHooksStatus(own, 'b')).toBe('none')
  })
})

describe('pane verdict from a hook', () => {
  it('holds until the person types or the mark gets old, and an approval on screen wins', () => {
    expect(hookVerdict({ state: 'blocked', at: 100 }, 50, 200)).toEqual({ state: 'blocked', rule: 'hook' })
    expect(hookVerdict({ state: 'done', at: 100 }, 50, 200)).toEqual({ state: 'idle', rule: 'hook' })
    expect(hookVerdict({ state: 'working', at: 100 }, 150, 200)).toBeUndefined()
    expect(hookVerdict({ state: 'working', at: 100 }, 50, 100 + HOOK_TTL_MS + 1)).toBeUndefined()
    expect(hookVerdict(undefined, 0, 0)).toBeUndefined()
    const screen = { state: 'blocked' as const, rule: 'screen' }
    expect(withHook(screen, { state: 'working', rule: 'hook' })).toBe(screen)
    expect(withHook({ state: 'idle', rule: 'screen' }, { state: 'working', rule: 'hook' })?.rule).toBe('hook')
    expect(withHook({ state: 'idle', rule: 'screen' }, undefined)?.rule).toBe('screen')
  })
})

describe('agent hooks service', () => {
  it('installs into settings.json with a backup and removes only its own entries', async () => {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
    fs.writeFileSync(
      settingsFile(),
      '{\n  // mine\n  "model": "opus",\n  "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "say done" }] }] }\n}\n'
    )
    const state = await installClaudeHooks(env(), onState)
    expect(state).toMatchObject({ claude: 'installed', listening: true, nodeAvailable: true })
    const text = fs.readFileSync(settingsFile(), 'utf8')
    expect(text).toContain('// mine')
    expect(settings().hooks?.Stop).toHaveLength(2)
    expect(settings().hooks?.Notification).toEqual([
      { hooks: [{ type: 'command', command: hookCommand(hookBase(env()), 'Notification'), timeout: 5 }] }
    ])
    expect(fs.readdirSync(path.join(root, 'data', 'backups', 'agent-hooks'))).toHaveLength(1)
    expect(fs.existsSync(path.join(hooksFolder(env()), HOOK_SCRIPT))).toBe(true)
    const file = path.join(hooksFolder(env()), 'endpoint.json')
    expect(process.platform === 'win32' || (fs.statSync(file).mode & 0o777) === 0o600).toBe(true)
    expect(endpoint().secret).toMatch(/^[0-9a-f]{64}$/)

    const removed = await removeClaudeHooks(env())
    expect(removed).toMatchObject({ claude: 'none', listening: false })
    expect(settings().hooks).toEqual({ Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] })
    expect(settings()).toMatchObject({ model: 'opus' })
    expect(fs.existsSync(hooksFolder(env()))).toBe(false)
  })

  it('creates settings.json when there is none and refuses without node', async () => {
    await installClaudeHooks(env(), onState)
    expect(hooksState(env()).claude).toBe('installed')
    await removeClaudeHooks(env())
    expect(settings().hooks).toBeUndefined()
    await expect(installClaudeHooks({ ...env(), nodeAvailable: () => false }, onState)).rejects.toThrow(/node/)
  })

  it('refuses requests without the secret, from another host or origin, and oversized bodies', async () => {
    await installClaudeHooks(env(), onState)
    const { secret, port } = endpoint()
    const body = JSON.stringify({ terminal: 't1', event: 'Stop' })
    const ok = { 'content-type': 'application/json', 'x-skribly-hook': secret }
    expect(await post(body, { ...ok, 'x-skribly-hook': 'f'.repeat(64) })).toBe(403)
    expect(await post(body, { ...ok, host: `localhost:${port}` })).toBe(403)
    expect(await post(body, { ...ok, origin: 'http://evil.example' })).toBe(403)
    expect(await post(body, ok, '/other')).toBe(404)
    expect(await post('{"terminal":', ok)).toBe(400)
    expect(await post('x'.repeat(5000), ok).catch(() => 413)).toBe(413)
    expect(seen).toEqual([])
    expect(await post(body, ok)).toBe(204)
    expect(seen).toEqual([['t1', 'done']])
  })

  it('runs the hook script against the live endpoint only inside a pane', async () => {
    await installClaudeHooks(env(), onState)
    const script = path.join(hooksFolder(env()), HOOK_SCRIPT)
    const run = (event: string, input: string, pane?: string) =>
      new Promise<{ code: number | null; out: string }>((resolve) => {
        const child = spawn(process.execPath, [script, event], {
          env: { PATH: process.env.PATH, ...(pane ? { SKRIBLY_TERMINAL: pane } : {}) }
        })
        let out = ''
        child.stdout.on('data', (d) => (out += d))
        child.stderr.on('data', (d) => (out += d))
        child.on('close', (code) => resolve({ code, out }))
        child.stdin.end(input)
      })
    expect(await run('Stop', '{}')).toEqual({ code: 0, out: '' })
    expect(await run('Notification', '{"message":"Claude needs your permission to use Bash"}', 'p1')).toEqual({
      code: 0,
      out: ''
    })
    expect(await run('Notification', '{"message":"Claude is waiting for your input"}', 'p1')).toEqual({
      code: 0,
      out: ''
    })
    expect(await run('Stop', 'not json', 'p1')).toEqual({ code: 0, out: '' })
    expect(await run('Bogus', '{}', 'p1')).toEqual({ code: 0, out: '' })
    expect(seen).toEqual([
      ['p1', 'blocked'],
      ['p1', 'done']
    ])
  })
})
