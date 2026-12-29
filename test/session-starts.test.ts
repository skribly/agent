/*
 * Sessions started behind the New session dialog, against a stubbed bridge: they start one after another, one that does
 * not start keeps its plan and stops no other, a second try uses the same plan, two chats made at once get two ids, and
 * a session placed behind leaves the tab on screen, the focus and a maximised pane as they are.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionPlan } from '../src/renderer/src/lib/session-plan'
import type * as Starts from '../src/renderer/src/store/session-starts'
import type { useChats as Chats } from '../src/renderer/src/store/chats'
import type { useLayout as Layout } from '../src/renderer/src/store/layout'

const calls: { method: string; opts: Record<string, unknown> }[] = []
let broken = new Set<string>()
let running = 0
let most = 0
let starts: typeof Starts
let layout: typeof Layout
let chats: typeof Chats

const plan = (branch: string, patch: Partial<SessionPlan> = {}): SessionPlan => ({
  kind: 'claude',
  mode: 'terminal',
  projectId: 'p1',
  tree: { branch, base: 'develop' },
  machine: '',
  name: '',
  prompt: `Work on ${branch}`,
  permissionMode: 'supervised',
  acpAgent: '',
  ...patch
})

const chat = (path: string) => plan('', { mode: 'chat', prompt: '', tree: { path } })

const answer = async (method: string, opts: Record<string, unknown>): Promise<unknown> => {
  calls.push({ method, opts })
  if (method === 'worktreeCreate') {
    running++
    most = Math.max(most, running)
    await new Promise((resolve) => setTimeout(resolve, 5))
    running--
    if (broken.has(String(opts.branch))) throw new Error('fatal: no such base')
    return { path: `/trees/${String(opts.branch)}`, branch: opts.branch, head: '', main: false }
  }
  if (method === 'termCreate') return { id: `t-${calls.filter((c) => c.method === 'termCreate').length}`, ...opts }
  if (method === 'termList' || method === 'worktreeList') return []
  return undefined
}

const states = () => starts.useSessionStarts.getState().starts.map((s) => s.state)
const made = (method: string) => calls.filter((c) => c.method === method).map((c) => c.opts)

beforeEach(async () => {
  vi.resetModules()
  calls.length = 0
  broken = new Set()
  most = 0
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
    skribly: { platform: 'linux', on: () => () => undefined, invoke: answer }
  })
  starts = await import('../src/renderer/src/store/session-starts')
  layout = (await import('../src/renderer/src/store/layout')).useLayout
  chats = (await import('../src/renderer/src/store/chats')).useChats
})

afterEach(() => vi.unstubAllGlobals())

describe('sessions started behind the dialog', () => {
  it('start one after another and get their own worktree, model and title', async () => {
    const choice = { agent: 'claude' as const, model: 'opus', label: 'Claude Code · Opus' }
    const { add } = starts.useSessionStarts.getState()
    const first = add([plan('a', { choice }), plan('b')])
    const second = add([plan('c')])
    expect(states()).toEqual(['waiting', 'waiting', 'waiting'])
    await Promise.all([first, second])
    expect(most).toBe(1)
    expect(states()).toEqual(['running', 'running', 'running'])
    expect(made('termCreate')).toMatchObject([
      { cwd: '/trees/a', worktree: 'a', model: 'opus', title: 'Claude Code · Opus', prompt: 'Work on a' },
      { cwd: '/trees/b', worktree: 'b', prompt: 'Work on b' },
      { cwd: '/trees/c', worktree: 'c', prompt: 'Work on c' }
    ])
  })

  it('go on when one does not start, which keeps its plan and the reason', async () => {
    broken.add('a')
    const done = await starts.useSessionStarts.getState().add([plan('a'), plan('b')])
    expect(done.map((s) => [s.state, s.error, s.ws])).toEqual([
      ['failed', 'fatal: no such base', undefined],
      ['running', undefined, '/trees/b']
    ])
    expect(done[0].plan.prompt).toBe('Work on a')
  })

  it('can be tried again with the same plan', async () => {
    broken.add('a')
    const { add, again } = starts.useSessionStarts.getState()
    const [failed] = await add([plan('a')])
    broken.clear()
    const [start] = await again(failed.id)
    expect(start).toMatchObject({ id: failed.id, state: 'running', ws: '/trees/a' })
    expect(start.error).toBeUndefined()
  })

  it('are forgotten only when they do not start any more', async () => {
    const { add, forget } = starts.useSessionStarts.getState()
    const going = add([plan('a')])
    forget(() => true)
    expect(states()).toHaveLength(1)
    await going
    forget(() => true)
    expect(states()).toEqual([])
  })

  it('get two ids when two chats are made in one millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    await starts.openSession(chat('/one'))
    await starts.openSession(chat('/two'))
    const ids = chats.getState().chats.map((c) => c.id)
    expect(new Set(ids).size).toBe(2)
  })
})

describe('a session placed behind', () => {
  it('leaves the tab on screen, the focus and the maximised pane', async () => {
    const { place, zoom } = layout.getState()
    place({ type: 'term', id: 'front' }, '/work')
    const front = layout.getState().tabs[0].id
    zoom(front, 'front')
    const here = plan('', { tree: { path: '/work' } })
    await starts.useSessionStarts
      .getState()
      .add([here, here, here, here], { ws: '/work', tabId: front, target: 'front' })
    const { tabs, active } = layout.getState()
    expect(tabs.length).toBeGreaterThan(1)
    expect(active['/work']).toBe(front)
    expect(tabs[0]).toMatchObject({ focused: 'front', zoomed: 'front' })
  })

  it('opens the first tab of a workspace that has none', async () => {
    await starts.useSessionStarts.getState().add([plan('a')])
    const { tabs, active, workspace } = layout.getState()
    expect(tabs[0]).toMatchObject({ workspace: '/trees/a', focused: 't-1' })
    expect(active['/trees/a']).toBe(tabs[0].id)
    expect(workspace).toBeUndefined()
  })
})
