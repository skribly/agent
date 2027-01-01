/*
 * Tests for the colon list of the composer (src/shared/skill-colon-expand.ts): a colon opens it only at the start of a
 * word, a time, an address and a face in the text do not take a skill on Enter, the name counts more than the
 * description, and the text of a skill takes the place of the typed name without breaking the sentence around it.
 */
import { describe, expect, it } from 'vitest'
import { colonItems, colonMarked, colonTrigger, insertSkill, type LocalSkill } from '../src/shared/skill-colon-expand'

const skills: LocalSkill[] = [
  { name: 'review-pr', description: 'Review a pull request.', source: 'user' },
  { name: 'review', description: 'Review the changed files.', source: 'project' },
  { name: 'code-review', description: 'Look for bugs.', source: 'user' },
  { name: 'deploy-check', description: 'Verify migrations before a review.', source: 'user' }
]
const names = (query: string) => colonItems(skills, query).map((s) => s.insert)
const at = (text: string, caret = text.length) => colonTrigger(text, caret)

describe('the colon in the text', () => {
  it('opens the list at the start of the message, after a space, a line break and an open bracket', () => {
    expect(at(':rev')).toEqual({ start: 0, end: 4, query: 'rev' })
    expect(at('Zrób :rev')).toEqual({ start: 5, end: 9, query: 'rev' })
    expect(at('Zrób\n:')).toEqual({ start: 5, end: 6, query: '' })
    expect(at('(:review')).toEqual({ start: 1, end: 8, query: 'review' })
  })

  it('opens nothing in a time, an address, a pair of words or after a space', () => {
    for (const text of [
      'o 10:30',
      'http://localhost:3000',
      'foo:bar',
      'uwaga: rev',
      'std::vector',
      'bez dwukropka',
      ''
    ])
      expect([text, at(text)]).toEqual([text, undefined])
  })

  it('reads the name at the caret and takes the rest of the word with it', () => {
    expect(at('a :review b', 6)).toEqual({ start: 2, end: 9, query: 'rev' })
    expect(at('a :review b', 11)).toBeUndefined()
    expect(at(':rev', 9)).toBeUndefined()
  })
})

describe('the list of skills', () => {
  it('puts the exact name first, then its beginning, then a part of it, then the description', () => {
    expect(names('review')).toEqual(['review', 'review-pr', 'code-review', 'deploy-check'])
    expect(names('REVIEW-')).toEqual(['review-pr'])
    expect(names('zzz')).toEqual([])
  })

  it('lists every skill by name after a bare colon', () => {
    expect(names('')).toEqual(['code-review', 'deploy-check', 'review', 'review-pr'])
    expect(colonItems(skills, '', 2)).toHaveLength(2)
  })

  it('says which skill belongs to the project', () => {
    expect(colonItems(skills, 'review').slice(0, 2)).toEqual([
      {
        id: 'colon:review',
        kind: 'skill',
        label: ':review',
        detail: 'Review the changed files.',
        insert: 'review',
        scope: 'project'
      },
      {
        id: 'colon:review-pr',
        kind: 'skill',
        label: ':review-pr',
        detail: 'Review a pull request.',
        insert: 'review-pr',
        scope: 'global'
      }
    ])
  })

  it('marks no row after a bare colon or one letter, so Enter still sends a message that ends with a face', () => {
    expect([colonMarked(''), colonMarked('D'), colonMarked('re')]).toEqual([false, false, true])
  })
})

const put = (text: string, body: string) => {
  const trigger = colonTrigger(text, text.indexOf(':rev') + 4)
  if (!trigger) throw new Error('no trigger')
  return insertSkill(text, trigger, body)
}

describe('the text of a skill in the message', () => {
  it('puts one line inside the sentence and leaves the caret after it', () => {
    expect(put('Run :rev now', ' Check the diff. ')).toEqual({ text: 'Run Check the diff. now', caret: 19 })
    expect(put('Run :rev, now', 'Check it')).toEqual({ text: 'Run Check it , now', caret: 12 })
  })

  it('puts several lines on their own lines', () => {
    const body = '# Review\n\n1. Read the diff.\n'
    expect(put('Najpierw :rev potem commit', body)).toEqual({
      text: 'Najpierw\n\n# Review\n\n1. Read the diff.\n\npotem commit',
      caret: 'Najpierw\n\n# Review\n\n1. Read the diff.'.length
    })
    expect(put(':rev', body).text).toBe('# Review\n\n1. Read the diff.')
  })
})
