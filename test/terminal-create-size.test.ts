/*
 * Tests of the size given to createTerminal: a size that is not a whole number from 1 to 1000 uses the default of 120
 * columns and 32 rows, like a missing size. Before, a size of 1 000 000 000 failed with "Invalid array length", and a size
 * above 1000 was applied and used a large amount of memory (about 1.2 GB for 10 000 x 10 000 cells). A command is
 * typed only once the prompt of bash shows, because a slow start lost what was typed after a fixed wait.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const { createTerminal, killTerminal, writeTerminal, readTerminal } = await import('../src/main/services/pty')

let dir: string
const ids: string[] = []

const waitFor = async (id: string, text: string, until: number): Promise<boolean> => {
  if (
    readTerminal(id, 5000)
      .split('\n')
      .some((l) => l.trim() === text)
  )
    return true
  if (Date.now() >= until) return false
  await new Promise((r) => setTimeout(r, 100))
  return waitFor(id, text, until)
}

const prompted = async (id: string, until: number): Promise<void> => {
  if (/bash-[\d.]+[$#]\s*$/.test(readTerminal(id, 50)) || Date.now() >= until) return
  await new Promise((r) => setTimeout(r, 100))
  return prompted(id, until)
}

const shownSize = async (cols?: unknown, rows?: unknown): Promise<string> => {
  const info = await createTerminal({
    kind: 'shell',
    cwd: dir,
    command: 'bash --norc --noprofile',
    cols,
    rows
  } as Parameters<typeof createTerminal>[0])
  ids.push(info.id)
  await prompted(info.id, Date.now() + 10_000)
  writeTerminal(info.id, 'stty size; echo size-end\r')
  await waitFor(info.id, 'size-end', Date.now() + 5000)
  const lines = readTerminal(info.id, 5000).split('\n')
  const at = lines.findIndex((l) => l.trim() === 'size-end')
  return (lines[at - 1] ?? '').trim()
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-term-create-'))
})

afterAll(() => {
  for (const id of ids) killTerminal(id)
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('createTerminal size', () => {
  it('uses the default size for a size above 1000 or not a whole number', async () => {
    expect(await shownSize(5000, 3000)).toBe('32 120')
    expect(await shownSize(80.5, 24.5)).toBe('32 120')
    expect(await shownSize('90', '30')).toBe('32 120')
  })

  it('keeps a whole size within the limit and the default for a missing size', async () => {
    expect(await shownSize(100, 40)).toBe('40 100')
    expect(await shownSize()).toBe('32 120')
  })
})
