/*
 * saveAccount (src/main/services/trackers/index.ts) reads the tracker accounts, stores the secret, then writes the
 * list back. When two accounts are saved at the same time, both read the list before either writes it, so the second
 * write drops the first account.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TrackerAccountInput } from '../src/shared/types'

vi.mock('electron', () => import('./helpers/electron'))

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-tracker-race-'))

beforeAll(() => {
  process.env.SKRIBLY_DATA_DIR = dataDir
})
afterAll(() => {
  delete process.env.SKRIBLY_DATA_DIR
  fs.rmSync(dataDir, { recursive: true, force: true })
})

const account = (name: string): TrackerAccountInput =>
  ({ kind: 'github', name, url: 'https://api.github.com', secret: `secret-${name}` }) as TrackerAccountInput

describe('saveAccount', () => {
  it('keeps an account saved one after the other', async () => {
    const { saveAccount, listAccounts } = await import('../src/main/services/trackers')
    await saveAccount(account('one'))
    await saveAccount(account('two'))
    expect(
      listAccounts()
        .map((a) => a.name)
        .toSorted()
    ).toEqual(['one', 'two'])
  })

  it('keeps both accounts when two saves overlap', async () => {
    const { saveAccount, listAccounts } = await import('../src/main/services/trackers')
    await Promise.all([saveAccount(account('three')), saveAccount(account('four'))])
    expect(listAccounts().map((a) => a.name)).toEqual(expect.arrayContaining(['three', 'four']))
  })
})
