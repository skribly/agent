/*
 * Saved tracker accounts, their session environment and tracker session requests remove outer slashes in one pass.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TrackerAccount, TrackerAccountInput } from '../src/shared/types'

vi.mock('electron', () => import('./helpers/electron'))

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-tracker-slashes-'))

beforeAll(() => {
  process.env.SKRIBLY_DATA_DIR = dataDir
})
afterAll(() => {
  delete process.env.SKRIBLY_DATA_DIR
  fs.rmSync(dataDir, { recursive: true, force: true })
})

const values = ['', '/', '///', 'a', '/a', 'a/', '//a//b//', 'a//b', ' /a/ ', '//', 'a\\/']

describe('slashes in tracker accounts and sessions', () => {
  it('removes the same slashes as the earlier patterns', async () => {
    const { saveAccount } = await import('../src/main/services/trackers')
    const { accountEnv } = await import('../src/main/services/trackers/env')
    const sessions = await import('../src/main/services/tracker-sessions')
    sessions.registerTrackerSessionStore(
      sessions.createFileToggleStore(path.join(dataDir, 'toggle.json')),
      sessions.createFileToggleStore(path.join(dataDir, 'messages.json'))
    )
    sessions.setTrackerSessionReporting('proj-1', true)
    await Promise.all(
      values.map(async (value, index) => {
        const requested: string[] = []
        const transport = async (input: string | URL): Promise<Response> => {
          requested.push(String(input))
          return new Response(JSON.stringify({ data: { id: 'sess-01' } }), { status: 201 })
        }
        const saved = await saveAccount({
          id: `account-${index}`,
          kind: 'redmine',
          name: 'Redmine',
          url: value,
          scope: values
        } as TrackerAccountInput)
        expect(saved.url).toBe(value.replace(/\/+$/, ''))
        expect(saved.scope).toEqual(values.map((x) => x.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean))
        expect(
          accountEnv(
            { id: 'a', kind: 'redmine', name: 'Redmine', url: value, hasSecret: false } as TrackerAccount,
            'tok'
          )
        ).toEqual({
          REDMINE_URL: value.replace(/\/+$/, ''),
          REDMINE_API_KEY: 'tok'
        })
        requested.length = 0
        const baseUrl = `https://tracker.example/${value}`
        await sessions.startTrackerAgentSession(
          { baseUrl, token: '1|test', projectId: 'proj-1', transport },
          'DOCS-12',
          'claude-code'
        )
        expect(requested).toEqual([`${baseUrl.replace(/\/+$/, '')}/api/v1/issues/DOCS-12/agent-sessions`])
      })
    )
    expect((await saveAccount({ id: 'same', kind: 'github', name: 'GitHub' } as TrackerAccountInput)).url).toBe(
      'https://api.github.com'
    )
  })

  it('reads long tracker addresses and scopes with many slashes in one pass', async () => {
    const { saveAccount } = await import('../src/main/services/trackers')
    const { accountEnv } = await import('../src/main/services/trackers/env')
    const long = `https://tracker.example/${'/'.repeat(5000)}x`
    const started = Date.now()
    const saved = await saveAccount({
      id: 'same',
      kind: 'redmine',
      name: 'Redmine',
      url: `${long}///`,
      scope: [`//${'/'.repeat(5000)}x///y///`]
    } as TrackerAccountInput)
    expect(saved.url === long).toBe(true)
    expect(saved.scope).toEqual([`x///y`])
    const env = accountEnv(
      { id: 'a', kind: 'redmine', name: 'Redmine', url: long, hasSecret: false } as TrackerAccount,
      'tok'
    )
    expect(env.REDMINE_URL === long).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
