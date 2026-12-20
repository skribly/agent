/*
 * renameTerminal (src/main/services/pty.ts) keeps the first 80 UTF-16 units of a new title. A title with an emoji at
 * the cut must not end in half of a surrogate pair, which shows as a replacement character.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('@lydell/node-pty', () => ({
  spawn: () => ({
    pid: 1,
    onData: () => ({ dispose() {} }),
    onExit: () => ({ dispose() {} }),
    write() {},
    resize() {},
    kill() {}
  })
}))

const { createTerminal, renameTerminal, killTerminal } = await import('../src/main/services/pty')

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

describe('renameTerminal', () => {
  const dir = mkdtempSync(`${tmpdir()}/skribly-title-`)
  afterAll(() => undefined)

  it('keeps short titles and cuts long ones to 80 characters', async () => {
    const info = await createTerminal({ cwd: dir, kind: 'shell' } as never)
    expect(renameTerminal(info.id, '  Build  ').title).toBe('Build')
    expect(renameTerminal(info.id, 'x'.repeat(100)).title).toBe('x'.repeat(80))
    killTerminal(info.id, true)
  })

  it('does not cut an emoji in half at the 80th unit', async () => {
    const info = await createTerminal({ cwd: dir, kind: 'shell' } as never)
    const title = renameTerminal(info.id, `${'a'.repeat(79)}😀tail`).title
    expect(LONE_SURROGATE.test(title)).toBe(false)
    killTerminal(info.id, true)
  })
})
