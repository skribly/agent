/*
 * Verifies bringing side-chat results into the main thread via both direct
 * draft appending and `@side-chat:<id>` mention expansion.
 */

import { describe, expect, it } from 'vitest'
import { appendSideChatToDraft, expandSideChatMentions, type SideChatResult } from '../src/shared/side-chat-merge'

const sideChat: SideChatResult = {
  id: 'sc-auth',
  title: 'Check JWT expiry',
  summary: 'Access tokens expire after 15 minutes.',
  answer: 'Verified in src/gateway/tokens.ts.',
  referencedFiles: ['src/gateway/tokens.ts']
}

describe('side-chat-merge', () => {
  it('appends a formatted side-chat block to the main composer draft', () => {
    const next = appendSideChatToDraft('Apply this fix:', sideChat)
    expect(next).toContain('Apply this fix:')
    expect(next).toContain('### Side chat: Check JWT expiry')
    expect(next).toContain('Referenced files: src/gateway/tokens.ts')
  })

  it('expands known @side-chat mentions and leaves unknown ones intact', () => {
    const result = expandSideChatMentions('Use findings from @side-chat:sc-auth and keep @side-chat:unknown', [
      sideChat
    ])

    expect(result.expandedIds).toEqual(['sc-auth'])
    expect(result.text).toContain('Access tokens expire after 15 minutes.')
    expect(result.text).toContain('@side-chat:unknown')
  })
})
