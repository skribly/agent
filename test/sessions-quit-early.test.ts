/*
 * Tests of the saved panes of an app that quits while it starts, on real shells and a data folder of its own: quitting
 * before the restore, or between two panes of it, keeps every pane in the saved list; once the restore is done, a pane
 * the person closes leaves the list.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Children from '../src/main/children'
import type * as Pty from '../src/main/services/pty'

const h = vi.hoisted(() => ({ onEmit: undefined as (() => void) | undefined }))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/bus', () => ({ emit: () => h.onEmit?.() }))

const IDS = ['pane-a', 'pane-b', 'pane-c']
const before = process.env.SKRIBLY_DATA_DIR
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-quit-early-'))
let dir = ''
let pty: typeof Pty
let children: typeof Children

const savedIds = () =>
  (JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8')) as Array<{ id: string }>)
    .map((s) => s.id)
    .toSorted()

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(tmp, 'data-'))
  process.env.SKRIBLY_DATA_DIR = dir
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ restoreSessions: true, keepSessions: false }))
  fs.writeFileSync(
    path.join(dir, 'sessions.json'),
    JSON.stringify(IDS.map((id) => ({ id, kind: 'shell', cwd: tmp, title: id })))
  )
  vi.resetModules()
  children = await import('../src/main/children')
  pty = await import('../src/main/services/pty')
  pty.holdSavedSessions()
})

afterEach(() => {
  h.onEmit = undefined
  pty.killAll()
})

afterAll(() => {
  if (before === undefined) delete process.env.SKRIBLY_DATA_DIR
  else process.env.SKRIBLY_DATA_DIR = before
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
})

describe('the saved panes of an app that quits while it starts', () => {
  it('stay when it quits before the restore', () => {
    children.endChildren()
    pty.killAll()
    expect(savedIds()).toEqual(IDS)
  })

  it('stay when it quits between two panes of the restore', async () => {
    h.onEmit = () => {
      if (children.isQuitting() || pty.listTerminals().length !== 1) return
      children.endChildren()
      pty.killAll()
    }
    expect(await pty.restoreSessions()).toBe(1)
    expect(savedIds()).toEqual(IDS)
  })

  it('lose the one the person closes after the restore', async () => {
    expect(await pty.restoreSessions()).toBe(IDS.length)
    pty.killTerminal('pane-b')
    pty.killAll()
    expect(savedIds()).toEqual(['pane-a', 'pane-c'])
  })
})
