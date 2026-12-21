/*
 * readJson keeps the shape its caller asked for: a data file that holds another kind of JSON (a list where an object
 * is expected, an object or text where a list is expected, `null`, a number) gives the fallback, not keys copied from
 * the list or an object a caller then calls `.map` on.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-store-'))
vi.mock('electron', () => ({ app: { getPath: () => dir }, safeStorage: {} }))

const { readJson } = await import('../src/main/store')

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const put = (name: string, text: string) => fs.writeFileSync(path.join(dir, `${name}.json`), text)

describe('readJson with a file of another shape', () => {
  it('gives the fallback object for a list, text, a number or null', () => {
    const fallback = { quiet: false }
    put('s-list', '[1,2]')
    put('s-text', '"abc"')
    put('s-number', '7')
    put('s-null', 'null')
    expect(readJson('s-list', fallback)).toEqual({ quiet: false })
    expect(readJson('s-text', fallback)).toEqual({ quiet: false })
    expect(readJson('s-number', fallback)).toEqual({ quiet: false })
    expect(readJson('s-null', fallback)).toEqual({ quiet: false })
  })

  it('gives the fallback list for an object, text or null', () => {
    put('l-object', '{"a":1}')
    put('l-text', '"abc"')
    put('l-null', 'null')
    expect(readJson<string[]>('l-object', [])).toEqual([])
    expect(readJson<string[]>('l-text', [])).toEqual([])
    expect(readJson<string[]>('l-null', [])).toEqual([])
  })

  it('still merges an object over the fallback and returns a list as it is', () => {
    put('ok-object', '{"b":2}')
    put('ok-list', '["x"]')
    expect(readJson('ok-object', { a: 1 })).toEqual({ a: 1, b: 2 })
    expect(readJson<string[]>('ok-list', [])).toEqual(['x'])
  })
})
