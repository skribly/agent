/*
 * Tests of the limit of git.log: a limit that is not a whole number from 1 up (NaN, Infinity, a fraction, zero, a
 * negative number or text) uses the default of 300 commits instead of reaching git as `-nNaN`, which git refuses and
 * which made the history come back empty. A valid limit is passed on as given.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const { log } = await import('../src/main/services/git')

let dir: string
const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-log-limit-'))
  git('init', '-q')
  git('config', 'user.email', 't@example.com')
  git('config', 'user.name', 't')
  for (let i = 1; i <= 3; i++) git('commit', '-q', '--allow-empty', '-m', `commit ${i}`)
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('git.log limit', () => {
  it('uses the default for a limit that is not a whole number from 1 up', async () => {
    const bad = [Number.NaN, Number.POSITIVE_INFINITY, 1.5, 0, -1, '5' as unknown as number]
    const counts = await Promise.all(bad.map(async (limit) => (await log(dir, limit)).length))
    expect(counts).toEqual([3, 3, 3, 3, 3, 3])
  })

  it('keeps a valid limit', async () => {
    expect((await log(dir, 2)).length).toBe(2)
    expect((await log(dir)).length).toBe(3)
  })
})
