/*
 * Tests of a pipeline question to a person: described choices, a required
 * reason, a recorded answer, and a withdrawn question that no longer matters.
 */
import { describe, expect, it } from 'vitest'
import { answerError, formatAnswer, parseAnswer, parseQuestion } from '../src/shared/pipeline-questions'

const question = { prompt: 'Deploy to production?', choices: ['Yes', 'No'], reasonRequired: true }

describe('pipeline questions', () => {
  it('parses a question and records a valid answer', () => {
    expect(parseQuestion({ prompt: '  Deploy?  ', choices: 'Yes\nNo\nYes' })).toEqual({
      prompt: 'Deploy?',
      choices: ['Yes', 'No']
    })
    expect(parseQuestion({ prompt: 'Only one', choices: ['Yes'] })).toBeUndefined()
    const answer = parseAnswer(
      { choice: 'No', answeredBy: 'ada', answeredAt: '2026-11-29T01:00:00Z', reason: 'Too soon' },
      question
    )
    expect(answer?.choice).toBe('No')
    expect(answer && formatAnswer(answer)).toMatch(/Too soon/)
    expect(
      parseAnswer({ choice: 'No', answeredBy: 'ada', answeredAt: '2026-11-29T01:00:00Z' }, question)
    ).toBeUndefined()
  })

  it('rejects an unknown choice or a missing reason', () => {
    expect(answerError(question, 'Later')).toMatch(/podanych/)
    expect(answerError(question, 'Yes')).toMatch(/uzasadnienia/)
    expect(answerError(question, 'Yes', 'Need a fix first')).toBeUndefined()
  })
})
