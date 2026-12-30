/*
 * Verifies custom chat title instruction prompt building and single-line title
 * sanitisation for model-generated chat titles.
 */

import { describe, expect, it } from 'vitest'
import { buildChatTitlePrompt, cleanGeneratedChatTitle } from '../src/shared/chat-title-instructions'

describe('chat-title-instructions', () => {
  it('embeds user title instructions and locale into the title prompt', () => {
    const prompt = buildChatTitlePrompt({
      firstMessage: 'Fix OAuth token refresh on mobile',
      customInstruction: 'Prefix with [area] tag',
      locale: 'pl'
    })

    expect(prompt).toContain('Write the title in Polish')
    expect(prompt).toContain('User instruction: Prefix with [area] tag')
    expect(prompt).toContain('First message: Fix OAuth token refresh on mobile')
  })

  it('strips quotes, markdown prefixes, extra lines, and truncates long titles', () => {
    expect(cleanGeneratedChatTitle('"# [auth] Fix token refresh"\nExtra line')).toBe('[auth] Fix token refresh')
    expect(cleanGeneratedChatTitle('A very long title that exceeds the limit easily', 20)).toBe('A very long title t…')
  })
})
