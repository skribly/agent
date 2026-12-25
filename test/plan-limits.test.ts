/*
 * Tests of the subscription limits: the shared parsers (expired windows dropped, stale records marked, bad values
 * ignored), the service on temporary folders (installing the Claude Code recorder backs up and edits settings.json in
 * place, keeps and chains the person's own status line, removing restores it but leaves a status line changed by hand
 * alone, Codex limits come from the newest session file), the pace of a window against an even use of its time, and the recorder script run as a child process with the
 * input Claude Code sends.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'jsonc-parser'
import { limitPace, limitTone, parseClaudeRecord, parseCodexLimits, STALE_AFTER, windowSpan } from '@shared/plan-limits'
import {
  installRecorder,
  limitsDir,
  readCodexLimits,
  readPlanLimits,
  recorderCommand,
  recorderState,
  removeRecorder,
  type LimitsEnv
} from '../src/main/services/plan-limits'

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0)
const sec = (ms: number) => Math.round(ms / 1000)

let root: string
let node = true

const env = (): LimitsEnv => ({
  home: path.join(root, 'home'),
  env: { CLAUDE_CONFIG_DIR: path.join(root, 'claude') },
  dataDir: path.join(root, 'data'),
  hooksSource: path.join(process.cwd(), 'resources', 'hooks'),
  now: () => new Date(NOW),
  nodeAvailable: () => node
})

const settingsFile = () => path.join(root, 'claude', 'settings.json')
const statusLine = () => (parse(fs.readFileSync(settingsFile(), 'utf8')) as { statusLine?: unknown }).statusLine
const backups = () => {
  const dir = path.join(root, 'data', 'backups', 'plan-limits')
  return fs.existsSync(dir) ? fs.readdirSync(dir) : []
}

const runScript = (dir: string, input: string) =>
  spawnSync(process.execPath, [path.join(dir, 'claude-limits-statusline.mjs')], { input, encoding: 'utf8' })

const line = (ts: string, used: number) =>
  JSON.stringify({
    timestamp: ts,
    type: 'event_msg',
    payload: {
      type: 'token_count',
      rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: sec(NOW + 3_600_000) } }
    }
  })

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-limits-'))
  node = true
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('shared parsers', () => {
  it('reads the Claude record and drops a window whose reset has passed', () => {
    const limits = parseClaudeRecord(
      {
        at: NOW - 60_000,
        rate_limits: {
          five_hour: { used_percentage: 42.4, resets_at: sec(NOW - 1000) },
          seven_day: { used_percentage: 18, resets_at: sec(NOW + 86_400_000) }
        }
      },
      NOW
    )
    expect(limits?.agent).toBe('claude')
    expect(limits?.stale).toBe(false)
    expect(limits?.windows).toEqual([
      { id: 'seven_day', minutes: 10_080, usedPercent: 18, resetsAt: sec(NOW + 86_400_000) * 1000 }
    ])
  })

  it('gives nothing when every window has expired or the record is malformed', () => {
    const old = { at: NOW, rate_limits: { five_hour: { used_percentage: 99, resets_at: sec(NOW - 1) } } }
    expect(parseClaudeRecord(old, NOW)).toBeUndefined()
    expect(parseClaudeRecord({ rate_limits: {} }, NOW)).toBeUndefined()
    expect(parseClaudeRecord('x', NOW)).toBeUndefined()
    expect(parseClaudeRecord({ at: NOW, rate_limits: { five_hour: { used_percentage: 'a' } } }, NOW)).toBeUndefined()
  })

  it('marks an old record stale and clamps the percentage', () => {
    const limits = parseClaudeRecord(
      { at: NOW - STALE_AFTER - 1, rate_limits: { five_hour: { used_percentage: 140 } } },
      NOW
    )
    expect(limits?.stale).toBe(true)
    expect(limits?.windows[0].usedPercent).toBe(100)
  })

  it('reads the Codex windows with their own lengths and a safe plan name', () => {
    const limits = parseCodexLimits(
      {
        primary: { used_percent: 10, window_minutes: 300, resets_at: sec(NOW + 3_600_000) },
        secondary: { used_percent: 3, window_minutes: 10_080 },
        plan_type: 'plus'
      },
      NOW - 5000,
      NOW
    )
    expect(limits?.plan).toBe('plus')
    expect(limits?.windows.map((w) => [w.id, w.minutes, w.usedPercent])).toEqual([
      ['primary', 300, 10],
      ['secondary', 10_080, 3]
    ])
    expect(
      parseCodexLimits({ primary: { used_percent: 1, window_minutes: 300 }, plan_type: '<b>' }, NOW, NOW)?.plan
    ).toBeUndefined()
    expect(parseCodexLimits({ primary: null, secondary: null }, NOW, NOW)).toBeUndefined()
  })

  it('names tones and spans', () => {
    expect([limitTone(10), limitTone(80), limitTone(100)]).toEqual(['ok', 'warn', 'full'])
    expect(windowSpan(300)).toEqual({ n: 5, unit: 'h' })
    expect(windowSpan(10_080)).toEqual({ n: 7, unit: 'd' })
    expect(windowSpan(43_200)).toEqual({ n: 30, unit: 'd' })
  })
})

describe('Claude Code recorder', () => {
  it('needs node and changes nothing without it', () => {
    node = false
    expect(recorderState(env()).status).toBe('node-missing')
    expect(() => installRecorder(env())).toThrow(/node/)
    expect(fs.existsSync(settingsFile())).toBe(false)
  })

  it('creates settings.json when there is none and removes the key again', () => {
    const state = installRecorder(env())
    expect(state.status).toBe('installed')
    expect(statusLine()).toEqual({ type: 'command', command: recorderCommand(env()) })
    expect(backups()).toEqual([])
    expect(fs.existsSync(path.join(limitsDir(env()), 'claude-limits-statusline.mjs'))).toBe(true)
    expect(removeRecorder(env()).status).toBe('none')
    expect(statusLine()).toBeUndefined()
    expect(fs.existsSync(limitsDir(env()))).toBe(false)
  })

  it('keeps the person status line, chains it, backs up once and restores it with comments intact', () => {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
    const own = { type: 'command', command: 'bash ~/my-line.sh', padding: 1 }
    const source = `{\n  // mine\n  "model": "opus",\n  "statusLine": ${JSON.stringify(own)}\n}\n`
    fs.writeFileSync(settingsFile(), source)
    const state = installRecorder(env())
    expect(state).toMatchObject({ status: 'installed', chained: 'bash ~/my-line.sh' })
    expect(statusLine()).toEqual({ type: 'command', command: recorderCommand(env()), padding: 1 })
    expect(fs.readFileSync(settingsFile(), 'utf8')).toContain('// mine')
    expect(JSON.parse(fs.readFileSync(path.join(limitsDir(env()), 'chain.json'), 'utf8'))).toEqual({
      command: 'bash ~/my-line.sh'
    })
    installRecorder(env())
    expect(backups()).toHaveLength(1)
    removeRecorder(env())
    expect(statusLine()).toEqual(own)
    expect(fs.readFileSync(settingsFile(), 'utf8')).toContain('// mine')
  })

  it('leaves a status line changed by hand alone', () => {
    installRecorder(env())
    fs.writeFileSync(settingsFile(), '{ "statusLine": { "type": "command", "command": "other" } }\n')
    expect(recorderState(env()).status).toBe('replaced')
    removeRecorder(env())
    expect(statusLine()).toEqual({ type: 'command', command: 'other' })
  })

  it('refuses a settings file that is not JSON', () => {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
    fs.writeFileSync(settingsFile(), '{ nope')
    expect(() => installRecorder(env())).toThrow(/JSON/)
    expect(fs.readFileSync(settingsFile(), 'utf8')).toBe('{ nope')
  })
})

describe('recorder script', () => {
  it('keeps only the limit numbers and prints nothing without a chained status line', () => {
    installRecorder(env())
    const dir = limitsDir(env())
    const res = runScript(
      dir,
      JSON.stringify({
        session_id: 'abc',
        cwd: '/secret/project',
        rate_limits: { five_hour: { used_percentage: 12.5, resets_at: sec(NOW + 1000) }, extra: { x: 1 } }
      })
    )
    expect(res.status).toBe(0)
    expect(res.stdout).toBe('')
    const saved = fs.readFileSync(path.join(dir, 'claude.json'), 'utf8')
    expect(saved).not.toContain('secret')
    expect(saved).not.toContain('abc')
    expect(JSON.parse(saved).rate_limits).toEqual({ five_hour: { used_percentage: 12.5, resets_at: sec(NOW + 1000) } })
    expect(readPlanLimits(env(), []).agents[0]).toMatchObject({ agent: 'claude', windows: [{ usedPercent: 12.5 }] })
  })

  it('passes the input to the chained status line and its output back', () => {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
    const echo = `"${process.execPath}" -e "process.stdin.on('data',d=>process.stdout.write('own:'+JSON.parse(d).model.id))"`
    fs.writeFileSync(settingsFile(), JSON.stringify({ statusLine: { type: 'command', command: echo } }))
    installRecorder(env())
    const res = runScript(limitsDir(env()), JSON.stringify({ model: { id: 'opus' } }))
    expect(res.stdout).toBe('own:opus')
    expect(fs.existsSync(path.join(limitsDir(env()), 'claude.json'))).toBe(false)
  })

  it('stays quiet on broken input', () => {
    installRecorder(env())
    expect(runScript(limitsDir(env()), 'not json')).toMatchObject({ status: 0, stdout: '' })
  })
})

describe('Codex limits', () => {
  it('reads the last rate_limits of the newest session file', () => {
    const sessions = path.join(root, 'codex', 'sessions')
    const older = path.join(sessions, '2026', '12', '06')
    const newer = path.join(sessions, '2026', '12', '07')
    fs.mkdirSync(older, { recursive: true })
    fs.mkdirSync(newer, { recursive: true })
    fs.writeFileSync(path.join(older, 'rollout-a.jsonl'), `${line('2026-12-06T10:00:00Z', 90)}\n`)
    fs.writeFileSync(
      path.join(newer, 'rollout-b.jsonl'),
      `${line('2026-12-07T10:00:00Z', 20)}\n${line('2026-12-07T11:00:00Z', 25)}\n{"type":"other"}\n`
    )
    const limits = readCodexLimits([sessions, path.join(root, 'codex', 'archived_sessions')], NOW)
    expect(limits?.windows[0].usedPercent).toBe(25)
    expect(limits?.at).toBe(Date.parse('2026-12-07T11:00:00Z'))
  })

  it('reads nothing without allowed roots or files', () => {
    expect(readCodexLimits([], NOW)).toBeUndefined()
    expect(readCodexLimits([path.join(root, 'missing')], NOW)).toBeUndefined()
    expect(readPlanLimits(env(), []).agents).toEqual([])
  })
})

describe('limitPace', () => {
  const HOUR = 3_600_000
  const session = (usedPercent: number, hoursLeft: number) => ({
    id: 'five_hour',
    minutes: 300,
    usedPercent,
    resetsAt: NOW + hoursLeft * HOUR
  })

  it('compares the used share with the time that has passed', () => {
    expect(limitPace(session(60, 3), NOW)).toEqual({ state: 'ahead', points: 20 })
    expect(limitPace(session(20, 2), NOW)).toEqual({ state: 'behind', points: 40 })
    expect(limitPace(session(44, 3), NOW)).toEqual({ state: 'even', points: 4 })
    expect(limitPace(session(45, 3), NOW)).toEqual({ state: 'ahead', points: 5 })
  })

  it('judges an old record by the moment it was taken', () => {
    expect(limitPace(session(60, 1), NOW - 2 * HOUR)).toEqual({ state: 'ahead', points: 20 })
  })

  it('has no pace without a reset time, when full, after the reset or with a reset beyond the window', () => {
    expect(limitPace({ id: 'x', minutes: 300, usedPercent: 50 }, NOW)).toBeUndefined()
    expect(limitPace(session(100, 3), NOW)).toBeUndefined()
    expect(limitPace(session(50, -1), NOW)).toBeUndefined()
    expect(limitPace(session(50, 9), NOW)).toBeUndefined()
  })

  it('allows a small clock difference at the start of a window', () => {
    expect(limitPace(session(0, 5.02), NOW)).toEqual({ state: 'even', points: 0 })
  })
})
