/*
 * Tests of the result limit of searchText: a limit in opts.max that is not a finite number (NaN, or text that is not a
 * number) uses the default limit, because `opts.max || DEFAULT_MAX` keeps NaN and `results.length >= NaN` is never
 * true, so the search returned every match. A valid limit is kept.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const { searchText } = await import('../src/main/services/search')

let dir: string

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-search-max-'))
  const lines = Array.from({ length: 5000 }, (_, i) => `needle ${i + 1}`).join('\n')
  fs.writeFileSync(path.join(dir, 'many.txt'), `${lines}\n`)
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('searchText result limit', () => {
  it('uses the default limit for a limit that is not a finite number', async () => {
    const all = await searchText(dir, 'needle', { max: 20_000 })
    expect(all.length).toBe(5000)
    const nan = await searchText(dir, 'needle', { max: Number.NaN })
    const text = await searchText(dir, 'needle', { max: 'abc' as unknown as number })
    const fallback = await searchText(dir, 'needle')
    expect(nan.length).toBe(fallback.length)
    expect(text.length).toBe(fallback.length)
    expect(fallback.length).toBeLessThan(5000)
  })

  it('keeps a valid limit', async () => {
    expect((await searchText(dir, 'needle', { max: 10 })).length).toBe(10)
  })
})
