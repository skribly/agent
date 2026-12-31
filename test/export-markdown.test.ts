/*
 * Verifies conversation Markdown export and redaction of bearer tokens, GitHub tokens, and keys.
 */
import { describe, expect, it } from 'vitest'
import { exportConversationMarkdown } from '../src/shared/export-markdown'

describe('exportConversationMarkdown', () => {
  it('renders turns cleanly and redacts leaked credentials before export', () => {
    const md = exportConversationMarkdown({
      title: 'Auth debug',
      project: 'skribly-tracker',
      agent: 'claude',
      model: 'claude-sonnet',
      exportedAt: '2026-12-30T15:00:00Z',
      turns: [
        { role: 'user', text: 'Check Authorization: Bearer eyJhbGciOiJIUzI1NiJ9 and ghp_1234567890abcdef' },
        { role: 'assistant', text: 'Rotated api_key=supersecretvalue123 safely.' }
      ]
    })

    expect(md).toContain('# Auth debug')
    expect(md).toContain('## User')
    expect(md).toContain('## Assistant')
    expect(md).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    expect(md).not.toContain('ghp_1234567890abcdef')
    expect(md).not.toContain('supersecretvalue123')
    expect(md).toContain('[redacted]')
  })
})
