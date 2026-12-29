/*
 * Tests that the search in the messages of past sessions leaves out an archived session, as the list of the history
 * does, and finds it again once it is restored.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-search-archive-'))
const kept = '11111111-1111-4111-8111-111111111111'
const archived = '22222222-2222-4222-8222-222222222222'
let chats: unknown[] = [{ sessionId: archived, archived: { at: 1 } }]

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() }, BrowserWindow: vi.fn<() => void>(), dialog: {} }))
vi.mock('../src/main/store', () => ({
  readJson: <T>(name: string, fallback: T): T => (name === 'chats' ? (chats as T) : fallback),
  writeJson: <T>(_name: string, value: T): T => value
}))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: async () => ({}), getTerminal: () => undefined }))
vi.mock('../src/main/services/history-consent', () => ({
  ensureHistoryConsent: async () => ({ claude: true }),
  getHistoryConsent: () => ({ claude: true })
}))
vi.mock('../src/main/services/usage', () => ({
  claudeRoots: () => [root],
  codexRoots: () => [],
  copilotRoots: () => [],
  usageSessionTotals: async () => new Map()
}))

const { historyList, historySearch } = await import('../src/main/services/session-history')

beforeAll(() => {
  fs.mkdirSync(path.join(root, 'work'))
  for (const id of [kept, archived])
    fs.writeFileSync(
      path.join(root, 'work', `${id}.jsonl`),
      `${JSON.stringify({ type: 'user', cwd: root, message: { content: 'where is the cookie' } })}\n`
    )
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const search = async () => {
  const { matches, total } = await historySearch({ query: 'cookie', agent: 'all', project: '' })
  return { keys: matches.map((m) => m.key).toSorted(), total }
}

it('does not read an archived session until it is restored', async () => {
  await historyList()
  expect(await search()).toEqual({ keys: [`claude:${kept}`], total: 1 })
  chats = []
  expect(await search()).toEqual({ keys: [`claude:${kept}`, `claude:${archived}`], total: 2 })
})
