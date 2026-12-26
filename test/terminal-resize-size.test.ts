/*
 * Tests of the size given to resizeTerminal on a real shell pane: a size that is not a whole number, such as 80.5,
 * is ignored like a size of 0 or less, instead of throwing "This API only accepts integers" from the screen tracker.
 * A size above 1000 columns or rows is capped at 1000, because a pane of 10 000 x 10 000 cells took about 1.2 GB of
 * memory and a size of 1 000 000 000 ended the process. A whole size within the cap is still applied. The commands wait for
 * the prompt of bash, because a slow start lost what was typed after a fixed wait.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const { createTerminal, killTerminal, resizeTerminal, writeTerminal, readTerminal } =
  await import('../src/main/services/pty')

let id: string
let dir: string

const waitFor = async (text: string, until: number): Promise<boolean> => {
  if (
    readTerminal(id, 5000)
      .split('\n')
      .some((l) => l.trim() === text)
  )
    return true
  if (Date.now() >= until) return false
  await new Promise((r) => setTimeout(r, 100))
  return waitFor(text, until)
}

const prompted = async (until: number): Promise<void> => {
  if (/bash-[\d.]+[$#]\s*$/.test(readTerminal(id, 50)) || Date.now() >= until) return
  await new Promise((r) => setTimeout(r, 100))
  return prompted(until)
}

const shownSize = async (mark: string): Promise<string> => {
  writeTerminal(id, `stty size; echo ${mark}-end\r`)
  await waitFor(`${mark}-end`, Date.now() + 5000)
  const lines = readTerminal(id, 5000).split('\n')
  const at = lines.findIndex((l) => l.trim() === `${mark}-end`)
  return (lines[at - 1] ?? '').trim()
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-term-resize-'))
  const info = await createTerminal({
    kind: 'shell',
    cwd: dir,
    command: 'bash --norc --noprofile'
  } as Parameters<typeof createTerminal>[0])
  id = info.id
  await prompted(Date.now() + 10_000)
})

afterAll(() => {
  killTerminal(id)
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('resizeTerminal size', () => {
  it('ignores a size that is not a whole number', async () => {
    expect(() => resizeTerminal(id, 80.5, 24.5)).not.toThrow()
    expect(await shownSize('mark-frac')).toBe('32 120')
  })

  it('caps a size above 1000', async () => {
    resizeTerminal(id, 5000, 3000)
    expect(await shownSize('mark-huge')).toBe('1000 1000')
  })

  it('applies a whole size within the cap', async () => {
    resizeTerminal(id, 100, 40)
    expect(await shownSize('mark-ok')).toBe('40 100')
  })
})
