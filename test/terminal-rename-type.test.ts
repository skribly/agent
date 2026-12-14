/*
 * Tests of the title of renameTerminal on a real shell pane: a title that is not a text, such as a number or an object,
 * keeps the current title, the same as a blank title, instead of throwing "title.trim is not a function". A text title is
 * still applied.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const { createTerminal, killTerminal, renameTerminal } = await import('../src/main/services/pty')

let id: string
let dir: string

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-term-rename-'))
  const info = await createTerminal({
    kind: 'shell',
    cwd: dir,
    command: 'sleep 60'
  } as Parameters<typeof createTerminal>[0])
  id = info.id
})

afterAll(() => {
  killTerminal(id)
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('renameTerminal title type', () => {
  it('keeps the title for a title that is not a text', () => {
    const before = renameTerminal(id, 'Pierwszy').title
    expect(renameTerminal(id, 12 as unknown as string).title).toBe(before)
    expect(renameTerminal(id, {} as unknown as string).title).toBe(before)
  })

  it('still applies a text title and keeps it for a blank one', () => {
    expect(renameTerminal(id, 'Drugi').title).toBe('Drugi')
    expect(renameTerminal(id, '   ').title).toBe('Drugi')
  })
})
