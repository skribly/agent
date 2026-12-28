/*
 * Tests of the runner of shell commands from the chat, with a stand-in for the terminals: it runs in the chat's folder
 * in a brief pane, refuses a missing folder and control characters before any pane starts, masks keys in the output and
 * in the pane's title, stops at the time limit, and ends with its chat, also when the chat closes while the pane starts.
 */
import { EventEmitter, once } from 'node:events'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

interface Pane {
  options: { cwd: string; command?: string; title: string }
  extra: Record<string, unknown>
  exitCode?: number
  status: string
}
const panes = new Map<string, Pane>()
const killed: string[] = []
const events = new EventEmitter()
let screen = ''
let opened = Promise.resolve()

vi.mock('../src/main/services/pty', () => ({
  terminalEvents: events,
  createTerminal: async (options: Pane['options'], extra: Pane['extra']) => {
    await opened
    const id = `t${panes.size + 1}`
    panes.set(id, { options, extra, status: 'working' })
    return { id }
  },
  getTerminal: (id: string) => (killed.includes(id) ? undefined : panes.get(id)),
  settleTerminal: async () => undefined,
  readTerminal: () => screen,
  killTerminal: (id: string) => {
    if (killed.includes(id)) return
    killed.push(id)
    events.emit('exit', { id })
  }
}))
const { runChatShell, stopChatShells } = await import('../src/main/services/chat-shell')

const folder = os.tmpdir()
const exit = (id: string, exitCode: number) => {
  Object.assign(panes.get(id) ?? {}, { exitCode, status: 'exited' })
  events.emit('exit', { id })
}
const started = () => vi.waitFor(() => expect(panes.size).toBeGreaterThan(0))

beforeEach(() => {
  panes.clear()
  killed.length = 0
  screen = ''
  opened = Promise.resolve()
})

describe('running a shell command of a chat', () => {
  it('runs in the folder of the chat and masks keys', async () => {
    const key = `ghp_${'a1B2'.repeat(10)}`
    screen = `\n${key}\n\n`
    const result = runChatShell('c', folder, `echo ${key}`)
    await started()
    const pane = panes.get('t1')
    expect(pane?.options.cwd).toBe(folder)
    expect(pane?.extra.script ?? pane?.options.command).toContain(`echo ${key}`)
    expect(pane?.options.title).not.toContain(key)
    expect(pane?.extra.brief).toBe(true)
    exit('t1', 3)
    expect(await result).toEqual({ output: 'ghp_••••B2', exitCode: 3 })
    expect(killed).toEqual(['t1'])
  })

  it('starts nothing without the folder or with control characters', async () => {
    await expect(runChatShell('c', path.join(folder, 'no-such-folder-here'), 'rm -rf build')).rejects.toThrow(
      'Folder tego czatu nie istnieje'
    )
    await expect(runChatShell('c', folder, `ls${String.fromCharCode(27)}[A`)).rejects.toThrow('znaki sterujące')
    await expect(runChatShell('c', folder, 5 as unknown as string)).rejects.toThrow('Niepoprawne polecenie')
    expect(panes.size).toBe(0)
  })

  it('stops at the time limit', async () => {
    screen = 'half'
    expect(await runChatShell('c', folder, 'sleep 9', undefined, 10)).toMatchObject({ output: 'half', timedOut: true })
    expect(killed).toEqual(['t1'])
  })

  it('ends with its chat, and leaves the commands of other chats running', async () => {
    const mine = runChatShell('c', folder, 'sleep 9')
    await started()
    stopChatShells('other')
    expect(killed).toEqual([])
    stopChatShells('c')
    expect((await mine).output).toBe('')
    expect(killed).toEqual(['t1'])
  })

  it('ends a pane that was still starting when the chat closed', async () => {
    const gate = new EventEmitter()
    opened = once(gate, 'open').then(() => undefined)
    const mine = runChatShell('c', folder, 'sleep 9')
    stopChatShells('c')
    gate.emit('open')
    await mine
    expect(killed).toEqual(['t1'])
  })
})
