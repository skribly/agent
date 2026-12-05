/*
 * Tests of the optional model-written pull request title and body: a well-shaped answer is split into a title and a
 * body, a fence and a trailer are stripped, and a plain first line is treated as the title.
 */
import { describe, expect, it } from 'vitest'
import { parsePrSuggestion, prPrompt } from '../src/main/services/pr-text'

describe('parsePrSuggestion', () => {
  it('reads a Title and Body block', () => {
    expect(parsePrSuggestion('Title: Add the queue to chat\nBody:\nShow waiting messages in the composer.\n')).toEqual({
      title: 'Add the queue to chat',
      body: 'Show waiting messages in the composer.'
    })
  })

  it('strips a fence and an agent trailer', () => {
    const raw = '```\nTitle: Fix the typo\nBody:\nCorrect the label.\n\nCo-Authored-By: Bot <bot@example.com>\n```'
    expect(parsePrSuggestion(raw)).toEqual({ title: 'Fix the typo', body: 'Correct the label.' })
  })

  it('uses the first line as the title when the labels are missing', () => {
    expect(parsePrSuggestion('Add the queue to chat\n\nShow waiting messages.')).toEqual({
      title: 'Add the queue to chat',
      body: 'Show waiting messages.'
    })
  })
})

describe('prPrompt', () => {
  it('asks for a Title and Body and includes the draft and the log', () => {
    const prompt = prPrompt('feat: add queue\n', 'feat/queue', 'develop', {
      title: 'Add queue',
      body: 'Draft body'
    })
    expect(prompt).toContain('Title: <title>')
    expect(prompt).toContain('Draft to improve:')
    expect(prompt).toContain('Title: Add queue')
    expect(prompt).toContain('Commits:\nfeat: add queue')
    expect(prompt).toContain('Branch: feat/queue')
    expect(prompt).toContain('never Co-Authored-By')
  })
})
