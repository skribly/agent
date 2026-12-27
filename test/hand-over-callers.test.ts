/*
 * Reads the sources of the interface: every component that hands a text to an agent without a chat composer has to ask
 * mayHandOver (src/renderer/src/store/hand-over.ts) first. The bars under a terminal are left out: they send the app's own
 * commands and the names of attached files.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('texts handed to an agent', () => {
  it('is asked wherever the interface hands a text to an agent', () => {
    const root = path.resolve(import.meta.dirname, '../src/renderer/src')
    const own = new Set(['TerminalBar.tsx', 'ApprovalBar.tsx'])
    const files = fs
      .readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx') && !own.has(path.basename(f)))
    const senders = files.filter((f) =>
      /api\.(?:termBroadcast|termSend|acpPrompt|acpStart|termMessage|guestProposalResolve)\(/.test(
        fs.readFileSync(path.join(root, f), 'utf8')
      )
    )
    expect(senders.length).toBeGreaterThan(5)
    const silent = senders.filter((f) => !fs.readFileSync(path.join(root, f), 'utf8').includes('mayHandOver('))
    expect(silent).toEqual([])
  })
})
