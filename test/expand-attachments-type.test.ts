/*
 * Tests of the argument of expandAttachments: a value that is not a list, such as a single path given as a text, gives no
 * files. Before, a text was treated as a list of its characters, and when the text held a dot, "." was one of them, so the
 * working directory of the app was walked and its files came back as attachments. Items of a list that are not texts are
 * skipped, and a list of paths still expands.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { expandAttachments } from '../src/main/services/attach-folder'

let dir: string

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-expand-type-'))
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a')
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('expandAttachments argument type', () => {
  it('gives no files for a path given as a text', async () => {
    expect((await expandAttachments(`${dir}/a.txt` as unknown as string[])).files).toEqual([])
  })

  it('gives no files for a value that is not a list', async () => {
    expect((await expandAttachments(undefined as unknown as string[])).files).toEqual([])
    expect((await expandAttachments({ 0: dir } as unknown as string[])).files).toEqual([])
  })

  it('skips items that are not texts and still expands paths', async () => {
    const file = path.join(dir, 'a.txt')
    expect((await expandAttachments([file, 5 as unknown as string, null as unknown as string])).files).toEqual([file])
    expect((await expandAttachments([dir])).files).toEqual([file])
  })
})
