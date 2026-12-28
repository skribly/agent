/*
 * Tests the folder service of the main process with a fake terminal: missing folders are found without reporting
 * unreadable ones, and a pane that started without its folder is started again under the same id with its name and pin,
 * in the restored folder, in another one or in an empty one. The agent's session is resumed where it can be, a wrong
 * choice leaves the pane running, and the end of the replaced process does not end the new one.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalCreate } from '../src/shared/types'

interface FakePty {
  cwd: string
  written: string
  killed: boolean
  say: (text: string) => void
  end: () => void
}
const quiet = () => undefined
const ptys: FakePty[] = []
const emitted: { name: string; payload: { id?: string } }[] = []
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-folder-'))
const data = path.join(root, 'data')
const files = new Map<string, unknown>()

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/bus', () => ({
  emit: (name: string, payload: { id?: string }) => void emitted.push({ name, payload })
}))
vi.mock('../src/main/store', () => ({
  dataDir: () => data,
  readJson: <T>(name: string, fallback: T): T => (files.has(name) ? (files.get(name) as T) : fallback),
  writeJson: <T>(name: string, value: T): T => (files.set(name, JSON.parse(JSON.stringify(value))), value)
}))
vi.mock('../src/main/services/projects', () => ({
  listProjects: () => [{ id: 'shop', name: 'Shop', path: path.join(root, 'shop'), config: {} }]
}))
vi.mock('@lydell/node-pty', () => ({
  spawn: (_file: string, _args: string[], opts: { cwd: string }) => {
    let onData: (text: string) => void = quiet
    let onExit: (e: { exitCode: number }) => void = quiet
    const fake: FakePty = {
      cwd: opts.cwd,
      written: '',
      killed: false,
      say: (text) => onData(text),
      end: () => onExit({ exitCode: 0 })
    }
    ptys.push(fake)
    return {
      pid: 1,
      process: 'bash',
      onData: (fn: typeof onData) => void (onData = fn),
      onExit: (fn: typeof onExit) => void (onExit = fn),
      write: (text: string) => void (fake.written += text),
      resize: () => undefined,
      kill: () => void (fake.killed = true)
    }
  }
}))

const { createTerminal, getTerminal, killTerminal, terminalBuffer } = await import('../src/main/services/pty')
const { listParks, setPark } = await import('../src/main/services/session-park')
const { missingFolders, repairFolder } = await import('../src/main/services/session-folder')

const gone = path.join(root, 'gone')
const shop = path.join(root, 'shop')
const output = (id: string) =>
  terminalBuffer(id)
    .map((part) => JSON.stringify(part))
    .join('')
const start = async (opts: Partial<TerminalCreate>) => {
  const t = await createTerminal({ kind: 'shell', cwd: gone, title: 'Import', ...opts })
  return t.id
}
const typed = async (text: string) => {
  ptys.at(-1)?.say('$ ')
  await vi.waitFor(() => expect(ptys.at(-1)?.written).toContain(text), { timeout: 4000 })
}

beforeEach(() => {
  ptys.length = 0
  emitted.length = 0
  fs.rmSync(gone, { recursive: true, force: true })
  fs.mkdirSync(shop, { recursive: true })
})

afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('missing folders', () => {
  it('are the ones that do not exist or are not folders, each named once', async () => {
    const file = path.join(root, 'note.txt')
    fs.writeFileSync(file, 'x')
    expect(await missingFolders([shop, gone, gone, file, path.join(file, 'in')])).toEqual([
      gone,
      file,
      path.join(file, 'in')
    ])
  })

  it('ignores anything that is not a list of paths', async () => {
    expect(await missingFolders('x')).toEqual([])
    expect(await missingFolders([1, null, ''])).toEqual([])
  })
})

describe('the repair of a pane without its folder', () => {
  it('starts the pane in its restored folder with the same id, name, task and pin, and resumes the session', async () => {
    const id = await start({ kind: 'claude', name: 'import', resume: 'abc-1', taskKey: 'SH-1', worktree: 'w1' })
    expect(ptys[0].cwd).toBe(os.homedir())
    setPark(id, { pinned: true })
    await expect(repairFolder(id, { action: 'retry' })).rejects.toThrow(`Folderu nadal nie ma: ${gone}`)
    expect(ptys[0].killed).toBe(false)

    fs.mkdirSync(gone)
    const next = await repairFolder(id, { action: 'retry' })
    expect(next).toMatchObject({ id, cwd: gone, name: 'import', title: 'Import', taskKey: 'SH-1', worktree: 'w1' })
    expect(next.cwdMissing).toBeUndefined()
    expect(ptys[0].killed).toBe(true)
    expect(ptys[1].cwd).toBe(gone)
    expect(listParks()[id]).toEqual({ pinned: true })
    await typed('--resume abc-1')
    killTerminal(id)
  })

  it('starts a new session in another folder when the conversation belongs to the old one, and says so', async () => {
    const id = await start({ kind: 'claude', resume: 'abc-2', projectId: 'old', worktree: 'w1' })
    const next = await repairFolder(id, { action: 'folder', path: path.join(shop) })
    expect(next).toMatchObject({ id, cwd: shop, projectId: 'shop' })
    expect(next.worktree).toBeUndefined()
    expect(next.agentSession).toBeUndefined()
    expect(output(id)).toMatch(/Claude Code/)
    await typed('claude')
    expect(ptys[1].written).not.toContain('abc-2')
    killTerminal(id)
  })

  it('resumes a Codex session in another folder and keeps the project when the folder is in none', async () => {
    const other = path.join(root, 'other')
    fs.mkdirSync(other, { recursive: true })
    const id = await start({ kind: 'codex', resume: 'abc-3', projectId: 'old' })
    const next = await repairFolder(id, { action: 'folder', path: other })
    expect(next).toMatchObject({ cwd: other, projectId: 'old', agentSession: 'abc-3' })
    await typed('abc-3')
    killTerminal(id)
  })

  it('goes on in an empty folder of the app without the project, its task and its worktree', async () => {
    const id = await start({ projectId: 'shop', taskKey: 'SH-1', worktree: 'w1' })
    const next = await repairFolder(id, { action: 'detach' })
    expect(next.cwd.startsWith(path.join(data, 'scratch'))).toBe(true)
    expect(fs.readdirSync(next.cwd)).toEqual([])
    expect([next.projectId, next.taskKey, next.worktree]).toEqual([undefined, undefined, undefined])
    killTerminal(id)
  })

  it('leaves the pane running after a wrong choice', async () => {
    const id = await start({})
    await expect(repairFolder(id, { action: 'folder', path: 'shop' })).rejects.toThrow('Nie ma takiego folderu: shop')
    await expect(repairFolder(id, { action: 'folder', path: gone })).rejects.toThrow('Nie ma takiego folderu')
    await expect(repairFolder(id, { action: 'other' })).rejects.toThrow('nie wymaga naprawy')
    expect(ptys).toHaveLength(1)
    expect(ptys[0].killed).toBe(false)
    killTerminal(id)
    await expect(repairFolder(id, { action: 'detach' })).rejects.toThrow('Terminal został zamknięty.')
  })

  it('does not restart a pane that has its folder', async () => {
    const id = await start({ cwd: shop })
    await expect(repairFolder(id, { action: 'detach' })).rejects.toThrow('nie wymaga naprawy')
    expect(ptys).toHaveLength(1)
    killTerminal(id)
  })

  it('drops the late output and end of the replaced process', async () => {
    const id = await start({})
    await repairFolder(id, { action: 'folder', path: shop })
    emitted.length = 0
    ptys[0].say('late words')
    ptys[0].end()
    expect(output(id)).not.toContain('late words')
    expect(emitted.filter((e) => e.name === 'term:exit' || e.name === 'term:data')).toEqual([])
    expect(getTerminal(id)?.status).not.toBe('exited')
    killTerminal(id)
  })
})
