/*
 * Files pasted into the chat composer: a file from this computer is attached by its path, an image within the limit is
 * saved as a copy, a too large file is given by its path and refused only when it has none.
 */
import { describe, expect, it } from 'vitest'
import { ATTACHMENT_LIMIT_BYTES } from '../src/shared/large-attachment'
import { pastedFiles } from '../src/renderer/src/lib/pasted-files'

const file = (name: string, type: string, size?: number): File => {
  const made = new File([new Uint8Array([0, 127, 128, 255])], name, { type })
  if (size !== undefined) Object.defineProperty(made, 'size', { value: size })
  return made
}
const over = ATTACHMENT_LIMIT_BYTES + 1

const run = async (files: File[], paths: Record<string, string> = {}) => {
  const saved: { name: string; base64: string }[] = []
  const result = await pastedFiles(
    files,
    (f) => paths[f.name] ?? '',
    async (name, base64) => {
      saved.push({ name, base64 })
      return `/copies/${name}`
    }
  )
  return { ...result, saved }
}

describe('files pasted into the composer', () => {
  it('attaches a file of this computer by its path without copying it', async () => {
    const result = await run([file('a.zip', 'application/zip'), file('b', '')], { 'a.zip': '/x/a.zip', b: '/x/b' })
    expect(result).toEqual({ paths: ['/x/a.zip', '/x/b'], refused: 0, saved: [] })
  })

  it('saves an image and a file without a path as copies, byte for byte', async () => {
    const result = await run([file('shot.png', 'image/png'), file('note.txt', 'text/plain')], {
      'shot.png': '/x/shot.png'
    })
    expect(result.paths).toEqual(['/copies/shot.png', '/copies/note.txt'])
    expect(Buffer.from(result.saved[0].base64, 'base64')).toEqual(Buffer.from([0, 127, 128, 255]))
  })

  it('gives the path of any file over the limit and refuses one without a path', async () => {
    const files = [
      file('big.png', 'image/png', over),
      file('big.mp4', 'video/mp4', over),
      file('x.png', 'image/png', over)
    ]
    const result = await run(files, { 'big.png': '/x/big.png', 'big.mp4': '/x/big.mp4' })
    expect(result).toEqual({ paths: ['/x/big.png', '/x/big.mp4'], refused: 1, saved: [] })
  })
})
