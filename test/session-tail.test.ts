/*
 * Tests of reading what was added to a session file: whole lines only, once, a limit from the end, and a file that
 * became shorter.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readTail } from '../src/main/services/session-tail'

let dir = ''
let file = ''

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-tail-'))
  file = path.join(dir, 's.jsonl')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

it('gives each whole line once and waits for a line that is still being written', async () => {
  const tail = { file, offset: 0 }
  fs.writeFileSync(file, 'one\nzażółć\nhal')
  expect(await readTail(tail)).toEqual(['one', 'zażółć'])
  expect(await readTail(tail)).toEqual([])
  fs.appendFileSync(file, 'f\n')
  expect(await readTail(tail)).toEqual(['half'])
})

it('starts at a whole line near the end of a long file', async () => {
  const tail = { file, offset: 0 }
  fs.writeFileSync(file, `${'x'.repeat(40)}\nlast\n`)
  expect(await readTail(tail, 10)).toEqual(['last'])
  fs.appendFileSync(file, `${'y'.repeat(40)}`)
  expect(await readTail(tail, 10)).toEqual([])
})

it('reads a file that was written anew from its start', async () => {
  const tail = { file, offset: 0 }
  fs.writeFileSync(file, 'a long first line\n')
  await readTail(tail)
  fs.writeFileSync(file, 'new\n')
  expect(await readTail(tail)).toEqual(['new'])
})

it('fails for a file that is gone', async () => {
  await expect(readTail({ file, offset: 0 })).rejects.toThrow('ENOENT')
})
