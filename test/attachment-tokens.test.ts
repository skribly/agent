/*
 * Tests of the rough token count of attached files (src/main/services/attachment-tokens.ts) on real files in a
 * temporary folder: a short and a long text, an image, and the files that are counted apart instead of guessed.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { attachmentTokens } from '../src/main/services/attachment-tokens'
import { IMAGE_TOKENS } from '../src/shared/cost-estimate'

let dir = ''
const write = (name: string, data: string | Buffer): string => {
  const file = path.join(dir, name)
  fs.writeFileSync(file, data)
  return file
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-attach-tokens-'))
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('attachmentTokens', () => {
  it('adds up the text files', () => {
    const files = [write('a.txt', 'a'.repeat(400)), write('empty.md', ''), write('b.ts', 'b'.repeat(4000))]
    expect(attachmentTokens(files)).toEqual({ tokens: 1100, uncounted: 0 })
  })

  it('counts a long file from its beginning', () => {
    const { tokens } = attachmentTokens([write('long.log', 'x'.repeat(1_000_000))])
    expect(tokens).toBe(250_000)
  })

  it('counts an image as one picture, whatever its size on disk', () => {
    expect(attachmentTokens([write('shot.png', Buffer.alloc(300_000, 7))]).tokens).toBe(IMAGE_TOKENS)
  })

  it('counts apart what it cannot judge', () => {
    const folder = path.join(dir, 'folder')
    fs.mkdirSync(folder)
    const files = [
      folder,
      write('plan.pdf', 'text'),
      write('talk.mp3', 'text'),
      write('pack.zip', 'text'),
      write('data.bin', Buffer.from([1, 0, 2, 0])),
      path.join(dir, 'gone.txt'),
      'relative.txt',
      7
    ]
    expect(attachmentTokens(files)).toEqual({ tokens: 0, uncounted: files.length })
    expect(attachmentTokens(undefined)).toEqual({ tokens: 0, uncounted: 0 })
  })
})
