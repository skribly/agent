/*
 * Tests of the query of searchText: a query that is not a text, such as an empty list, finds nothing, the same as an empty
 * query. Before, an empty list was passed to rg as an empty pattern, which matched at every position of every line.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { searchText } from '../src/main/services/search'

let dir: string

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-search-type-'))
  fs.writeFileSync(path.join(dir, 'a.txt'), 'needle\nhaystack\n')
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('search query type', () => {
  it('finds nothing for an empty list', async () => {
    expect(await searchText(dir, [] as unknown as string)).toEqual([])
  })

  it('finds nothing for a number', async () => {
    expect(await searchText(dir, 12 as unknown as string)).toEqual([])
  })

  it('still finds a text query', async () => {
    const found = await searchText(dir, 'needle')
    expect(found.map((m) => [m.file, m.line, m.col])).toEqual([['a.txt', 1, 1]])
  })
})
