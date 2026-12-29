/*
 * Tests what the rest of the app does with archived sessions, called through the IPC dispatcher on a temporary data
 * folder: the search in messages reads no session of the archive, and cleaning the scratch folders keeps the folder an
 * archived terminal session comes back to.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const base = await import('./helpers/electron')
  return {
    ...base,
    ipcMain: {
      handle: (_name: string, fn: unknown) => {
        ;(globalThis as Record<string, unknown>).testInvoke = fn
      },
      on: () => undefined
    }
  }
})
vi.mock('electron-updater', () => ({
  default: { autoUpdater: { on: () => undefined } },
  autoUpdater: { on: () => undefined }
}))

const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'archive-ipc-'))
const scratch = (name: string) => path.join(temp, 'scratch', name)
const session = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const invoke = <T>(method: string, args: unknown[]) =>
  ((globalThis as Record<string, unknown>).testInvoke as (e: unknown, m: string, a: unknown[]) => Promise<T>)(
    { senderFrame: { url: 'file:///app/index.html' } },
    method,
    args
  )
const save = (name: string, value: unknown) => fs.writeFileSync(path.join(temp, name), JSON.stringify(value))

beforeAll(async () => {
  vi.stubEnv('SKRIBLY_DATA_DIR', temp)
  vi.stubEnv('CLAUDE_CONFIG_DIR', path.join(temp, 'claude'))
  save('settings.json', { historyConsent: { claude: true, codex: false, copilot: false } })
  save('session-archive.json', [
    { id: 't1', kind: 'claude', cwd: scratch('20261228-100000-abc'), title: 'Old', agentSession: session(1), at: 1000 }
  ])
  for (const name of ['20261228-100000-abc', '20261228-110000-def']) fs.mkdirSync(scratch(name), { recursive: true })
  const folder = path.join(temp, 'claude', 'projects', '-work')
  fs.mkdirSync(folder, { recursive: true })
  for (const n of [1, 2]) {
    const line = { cwd: '/work', sessionId: session(n), timestamp: new Date().toISOString() }
    const text = [
      { ...line, type: 'user', message: { role: 'user', content: 'Fix the login' } },
      { ...line, type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'A cookie.' }] } }
    ]
    fs.writeFileSync(path.join(folder, `${session(n)}.jsonl`), text.map((x) => `${JSON.stringify(x)}\n`).join(''))
  }
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc('file:///app/index.html')
})

afterAll(() => {
  vi.unstubAllEnvs()
  fs.rmSync(temp, { recursive: true, force: true })
})

it('searches in the messages of the listed sessions only', async () => {
  const { sessions } = await invoke<{ sessions: { id: string }[] }>('historyList', [])
  expect(sessions.map((s) => s.id)).toEqual([session(2)])
  const found = await invoke<{ matches: { key: string }[] }>('historySearch', [
    { query: 'cookie', agent: 'all', project: '' }
  ])
  expect(found).toMatchObject({ searched: 1, total: 1 })
  expect(found.matches.map((m) => m.key)).toEqual([`claude:${session(2)}`])
})

it('keeps the scratch folder of an archived session', async () => {
  expect(await invoke('scratchClean', [[]])).toBe(1)
  expect(fs.readdirSync(path.join(temp, 'scratch'))).toEqual(['20261228-100000-abc'])
})
