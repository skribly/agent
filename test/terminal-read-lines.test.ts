/*
 * Tests of the line count of readTerminal on a real shell pane: a count that is not a finite number (NaN, or text)
 * returns the default of 60 lines, because Math.min and Math.max keep NaN and the screen then returned its whole
 * scrollback. A valid count is kept. The shell gets time to start, because its profile can be slow on a busy computer.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const { createTerminal, killTerminal, readTerminal } = await import('../src/main/services/pty')

let id: string
let dir: string

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-term-lines-'))
  const info = await createTerminal({
    kind: 'shell',
    cwd: dir,
    command: 'for i in $(seq 1 200); do echo "line $i"; done; sleep 30'
  } as Parameters<typeof createTerminal>[0])
  id = info.id
  const waitForOutput = async (until: number): Promise<void> => {
    if (readTerminal(id, 5000).includes('line 200') || Date.now() >= until) return
    await new Promise((r) => setTimeout(r, 100))
    return waitForOutput(until)
  }
  await waitForOutput(Date.now() + 25_000)
}, 30_000)

afterAll(() => {
  killTerminal(id)
  fs.rmSync(dir, { recursive: true, force: true })
})

const count = (text: string) => text.split('\n').filter(Boolean).length

describe('readTerminal line count', () => {
  it('returns the default of 60 lines for a count that is not a finite number', () => {
    expect(count(readTerminal(id, Number.NaN))).toBe(60)
    expect(count(readTerminal(id, 'abc' as unknown as number))).toBe(60)
  })

  it('keeps a valid count', () => {
    expect(count(readTerminal(id, 10))).toBe(10)
    expect(count(readTerminal(id))).toBe(60)
  })
})
