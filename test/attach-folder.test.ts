/*
 * Expanding a mixed list of files and folders for a chat attachment: skipped directories, the cap, a folder dropped
 * next to a file, and the files over the size limit, which are also remembered for a message that names them.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ATTACH_FOLDER_LIMIT, isAttachSkipped } from '../src/shared/attach-folder'
import { ATTACHMENT_LIMIT_BYTES } from '../src/shared/large-attachment'
import { expandAttachments, namedLargeFiles } from '../src/main/services/attach-folder'

let dir: string
const write = (rel: string, text = 'x\n') => {
  const full = path.join(dir, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text)
  return full
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-attach-'))
  write('keep/a.ts')
  write('keep/sub/b.ts')
  write('keep/node_modules/pkg/index.js')
  write('keep/.git/HEAD', 'ref: refs/heads/main\n')
  write('keep/.env', 'SECRET=1\n')
  write('keep/dist/out.js')
  write('loose.txt')
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('attach folder', () => {
  it('skips dependency, build, hidden and cache names', () => {
    expect(isAttachSkipped('node_modules')).toBe(true)
    expect(isAttachSkipped('.env')).toBe(true)
    expect(isAttachSkipped('.git')).toBe(true)
    expect(isAttachSkipped('a.ts')).toBe(false)
  })

  it('lists the files of a folder and leaves a file as itself', async () => {
    const loose = path.join(dir, 'loose.txt')
    const { files, truncated } = await expandAttachments([path.join(dir, 'keep'), loose])
    expect(truncated).toBeUndefined()
    expect(files).toEqual([path.join(dir, 'keep/a.ts'), path.join(dir, 'keep/sub/b.ts'), loose])
  })

  it('names the files over the size limit, also inside a folder, and finds them in a message', async () => {
    const big = write('large/big.log')
    fs.truncateSync(big, ATTACHMENT_LIMIT_BYTES + 1)
    const limit = write('large/limit.log')
    fs.truncateSync(limit, ATTACHMENT_LIMIT_BYTES)
    expect(namedLargeFiles(`read ${big}`)).toEqual([])
    expect(await expandAttachments([path.join(dir, 'large')])).toEqual({ files: [big, limit], large: [big] })
    expect(namedLargeFiles(`read ${big} and ${limit}`)).toEqual([big])
    expect(namedLargeFiles('read something else')).toEqual([])
  })

  it('ignores a missing path and an empty folder', async () => {
    const empty = path.join(dir, 'empty')
    fs.mkdirSync(empty)
    expect(await expandAttachments([path.join(dir, 'missing'), empty])).toEqual({ files: [] })
  })

  it('stops at the cap and marks the rest as truncated', async () => {
    const many = path.join(dir, 'many')
    fs.mkdirSync(many)
    for (let i = 0; i < ATTACH_FOLDER_LIMIT + 5; i++)
      fs.writeFileSync(path.join(many, `${String(i).padStart(3, '0')}.txt`), 'x\n')
    const { files, truncated } = await expandAttachments([many])
    expect(truncated).toBe(true)
    expect(files).toHaveLength(ATTACH_FOLDER_LIMIT)
    expect(files[0]).toBe(path.join(many, '000.txt'))
    expect(files[ATTACH_FOLDER_LIMIT - 1]).toBe(
      path.join(many, `${String(ATTACH_FOLDER_LIMIT - 1).padStart(3, '0')}.txt`)
    )
  })
})
