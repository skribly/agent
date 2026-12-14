/*
 * Tests of the query of docsSearch: a query that is not a text, such as a list or a number, finds nothing, the same as an
 * empty query, instead of throwing "query.trim is not a function". A text query still finds the document.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { docsSearch } from '../src/main/services/documents'

let dir: string

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-docs-query-'))
  fs.mkdirSync(path.join(dir, 'docs'))
  fs.writeFileSync(path.join(dir, 'docs', 'a.md'), '# Needle\nneedle in the text\n')
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('docsSearch query type', () => {
  it('finds nothing for a query that is a list', () => {
    expect(docsSearch(dir, ['needle'] as unknown as string)).toEqual([])
  })

  it('finds nothing for a query that is a number', () => {
    expect(docsSearch(dir, 12 as unknown as string)).toEqual([])
  })

  it('still finds a text query', () => {
    const hits = docsSearch(dir, 'needle')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((h) => h.path === 'docs/a.md')).toBe(true)
  })
})
