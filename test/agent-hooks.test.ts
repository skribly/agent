/*
 * Tests of agent state from hooks: the shared event mapping, payload check and settings edit (the person's own hooks
 * stay, removal takes out only Skribly's entries; Gemini CLI events, name and millisecond timeout; Codex events in
 * hooks.json, run in the background), the service on temporary folders (install backs up and edits Claude Code's
 * and Gemini CLI's settings.json and Codex's hooks.json, writes endpoint.json readable by its owner only, remove
 * restores the rest and stops the endpoint only after the last agent), the local endpoint
 * (wrong secret, foreign Host, Origin, wrong path and an oversized body are refused), the hook script run as a child
 * process against the live endpoint, and the pane verdict that a hook state gives.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'jsonc-parser'
import {
  agentHooksStatus,
  HOOK_SCRIPT,
  hookCommand,
  hookState,
  parseHookPayload,
  withAgentHooks,
  withoutAgentHooks
} from '@shared/agent-hooks'
import {
  hookBase,
  hooksFolder,
  hooksState,
  hookFile,
  installAgentHooks,
  removeAgentHooks,
  stopHookEndpoint,
  type HooksEnv
} from '../src/main/services/agent-hooks'
import { HOOK_TTL_MS, hookVerdict, withHook } from '../src/main/services/detect'

let root: string
const seen: Array<[string, string]> = []
const onState = (terminal: string, state: string) => void seen.push([terminal, state])

const env = (): HooksEnv => ({
  home: path.join(root, 'home'),
  env: { CLAUDE_CONFIG_DIR: path.join(root, 'claude'), GEMINI_CLI_HOME: path.join(root, 'gemini') },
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
    expect(hookState('BeforeAgent')).toBe('working')
    expect(hookState('AfterTool')).toBe('working')
    expect(hookState('AfterAgent')).toBe('done')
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
    const added = withAgentHooks('claude', own, 'node "/d/skribly-state.mjs"')
    expect(agentHooksStatus('claude', added, 'node "/d/skribly-state.mjs"')).toBe('installed')
    expect((added.Stop as unknown[]).length).toBe(2)
    expect(withAgentHooks('claude', added, 'node "/d/skribly-state.mjs"')).toEqual(added)
    expect(withoutAgentHooks(added)).toEqual(own)
    expect(withoutAgentHooks(withAgentHooks('claude', undefined, 'node skribly-state.mjs'))).toBeUndefined()
    const { Stop: _, ...partial } = added
    expect(agentHooksStatus('claude', partial, 'node "/d/skribly-state.mjs"')).toBe('partial')
    expect(agentHooksStatus('claude', own, 'b')).toBe('none')
  })
})

describe('Gemini CLI hooks', () => {
  it('uses Gemini events with a millisecond timeout and a name', () => {
    const added = withAgentHooks('gemini', undefined, 'node "/d/skribly-state.mjs"')
    expect(Object.keys(added)).toEqual(['BeforeAgent', 'AfterTool', 'Notification', 'AfterAgent'])
    expect(added.AfterAgent).toEqual([
      {
        hooks: [
          { type: 'command', command: 'node "/d/skribly-state.mjs" AfterAgent', name: 'skribly-state', timeout: 5000 }
        ]
      }
    ])
    expect(agentHooksStatus('gemini', added, 'node "/d/skribly-state.mjs"')).toBe('installed')
    expect(agentHooksStatus('claude', added, 'node "/d/skribly-state.mjs"')).toBe('partial')
  })

  it('installs into Gemini settings.json next to Claude Code and keeps the endpoint until both are removed', async () => {
    const file = hookFile('gemini', env())
    expect(file).toBe(path.join(root, 'gemini', '.gemini', 'settings.json'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '{ "theme": "dark" }\n')
    await installAgentHooks('claude', env(), onState)
    const both = await installAgentHooks('gemini', env(), onState)
    expect(both.agents).toMatchObject({ claude: { status: 'installed' }, gemini: { status: 'installed' } })
    expect(fs.readdirSync(path.join(root, 'data', 'backups', 'agent-hooks')).map((n) => n.split('-')[0])).toEqual([
      'gemini'
    ])
    const gemini = await removeAgentHooks('gemini', env())
    expect(gemini).toMatchObject({ agents: { gemini: { status: 'none' } }, listening: true })
    expect(parse(fs.readFileSync(file, 'utf8'))).toEqual({ theme: 'dark' })
    const none = await removeAgentHooks('claude', env())
    expect(none.listening).toBe(false)
    expect(fs.existsSync(hooksFolder(env()))).toBe(false)
  })
})

describe('Codex hooks', () => {
  it('uses Codex events in hooks.json, in the background with a 3 s timeout', async () => {
    const added = withAgentHooks('codex', undefined, 'node "/d/skribly-state.mjs"')
    expect(Object.keys(added)).toEqual(['UserPromptSubmit', 'PostToolUse', 'PermissionRequest', 'Stop', 'Interrupt'])
    expect(added.Interrupt).toEqual([
      { hooks: [{ type: 'command', command: 'node "/d/skribly-state.mjs" Interrupt', timeout: 3, async: true }] }
    ])
    expect(hookState('PermissionRequest')).toBe('blocked')
    expect(hookState('Interrupt')).toBe('done')
    const file = hookFile('codex', { ...env(), env: { CODEX_HOME: path.join(root, 'codex') } })
    expect(file).toBe(path.join(root, 'codex', 'hooks.json'))
    expect(hookFile('codex', { ...env(), env: {} })).toBe(path.join(root, 'home', '.codex', 'hooks.json'))
    const g = { ...env(), env: { CODEX_HOME: path.join(root, 'codex') } }
    expect((await installAgentHooks('codex', g, onState)).agents.codex.status).toBe('installed')
    expect(Object.keys((parse(fs.readFileSync(file, 'utf8')) as { hooks: object }).hooks)).toHaveLength(5)
    expect((await removeAgentHooks('codex', g)).listening).toBe(false)
    expect(parse(fs.readFileSync(file, 'utf8'))).toEqual({})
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
    const state = await installAgentHooks('claude', env(), onState)
    expect(state).toMatchObject({ agents: { claude: { status: 'installed' } }, listening: true, nodeAvailable: true })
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

    const removed = await removeAgentHooks('claude', env())
    expect(removed).toMatchObject({ agents: { claude: { status: 'none' } }, listening: false })
    expect(settings().hooks).toEqual({ Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] })
    expect(settings()).toMatchObject({ model: 'opus' })
    expect(fs.existsSync(hooksFolder(env()))).toBe(false)
  })

  it('creates settings.json when there is none and refuses without node', async () => {
    await installAgentHooks('claude', env(), onState)
    expect(hooksState(env()).agents.claude.status).toBe('installed')
    await removeAgentHooks('claude', env())
    expect(settings().hooks).toBeUndefined()
    await expect(installAgentHooks('claude', { ...env(), nodeAvailable: () => false }, onState)).rejects.toThrow(/node/)
  })

  it('refuses requests without the secret, from another host or origin, and oversized bodies', async () => {
    await installAgentHooks('claude', env(), onState)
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
    await installAgentHooks('claude', env(), onState)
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
    expect(await run('Notification', '{"notification_type":"ToolPermission"}', 'p2')).toEqual({ code: 0, out: '' })
    expect(await run('AfterAgent', '{"prompt":"x"}', 'p2')).toEqual({ code: 0, out: '' })
    expect(await run('PermissionRequest', '{"tool_name":"Bash"}', 'p3')).toEqual({ code: 0, out: '' })
    expect(await run('Interrupt', '{}', 'p3')).toEqual({ code: 0, out: '' })
    expect(seen).toEqual([
      ['p1', 'blocked'],
      ['p1', 'done'],
      ['p2', 'blocked'],
      ['p2', 'done'],
      ['p3', 'blocked'],
      ['p3', 'done']
    ])
  })

  it('installs, re-installs idempotently, and removes hooks for Cursor in ~/.cursor/hooks.json', async () => {
    const file = path.join(env().home, '.cursor', 'hooks.json')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const original = '{\n  "version": 1\n}\n'
    fs.writeFileSync(file, original)

    await installAgentHooks('cursor', env(), onState)
    const afterFirst = fs.readFileSync(file, 'utf8')
    expect(hooksState(env()).agents.cursor.status).toBe('installed')
    expect(afterFirst).toContain(HOOK_SCRIPT)

    await installAgentHooks('cursor', env(), onState)
    expect(fs.readFileSync(file, 'utf8')).toBe(afterFirst)

    await removeAgentHooks('cursor', env())
    expect(hooksState(env()).agents.cursor.status).toBe('none')
    expect(fs.readFileSync(file, 'utf8')).toBe(original)
  })

  it('restores exact original bytes on uninstall both with and without a pre-existing hooks key', async () => {
    const claudeFile = hookFile('claude', env())
    fs.mkdirSync(path.dirname(claudeFile), { recursive: true })
    const withoutHooks = '{\n  "theme": "dark",\n  "model": "sonnet"\n}\n'
    fs.writeFileSync(claudeFile, withoutHooks)

    await installAgentHooks('claude', env(), onState)
    await removeAgentHooks('claude', env())
    expect(fs.readFileSync(claudeFile, 'utf8')).toBe(withoutHooks)

    const withOwnHooks =
      '{\n  "theme": "dark",\n  "hooks": {\n    "Stop": [\n      {\n        "hooks": [\n          {\n            "type": "command",\n            "command": "echo done"\n          }\n        ]\n      }\n    ]\n  }\n}\n'
    fs.writeFileSync(claudeFile, withOwnHooks)

    await installAgentHooks('claude', env(), onState)
    await removeAgentHooks('claude', env())
    expect(fs.readFileSync(claudeFile, 'utf8')).toBe(withOwnHooks)
  })

  it('leaves a malformed user settings file untouched and throws a clear error', async () => {
    const claudeFile = hookFile('claude', env())
    fs.mkdirSync(path.dirname(claudeFile), { recursive: true })
    const malformed = '{ "theme": "dark", "hooks": [ broken'
    fs.writeFileSync(claudeFile, malformed)

    await expect(installAgentHooks('claude', env(), onState)).rejects.toThrow(/settings\.json/)
    expect(fs.readFileSync(claudeFile, 'utf8')).toBe(malformed)
  })

  it('falls back to screen reading when no hook event exists and prefers hook state per pane', () => {
    const now = Date.now()
    const screenWorking = { state: 'working' as const, rule: 'spinner' }
    const screenBlocked = { state: 'blocked' as const, rule: 'approval' }

    expect(withHook(screenWorking, hookVerdict(undefined, 0, now))).toEqual(screenWorking)

    const hookDone = hookVerdict({ state: 'done', at: now - 1_000 }, now - 5_000, now)
    expect(withHook(screenWorking, hookDone)).toEqual({ state: 'idle', rule: 'hook' })
    expect(withHook(screenBlocked, hookDone)).toEqual(screenBlocked)
  })
})
