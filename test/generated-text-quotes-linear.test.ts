/*
 * Suggested messages and short titles remove surrounding quotes and marks by reading from both ends.
 */
import { describe, expect, it } from 'vitest'
import { MAX_SUGGESTION, parseSuggestion } from '../src/shared/next-prompt'
import { cleanTitle, TITLE_MAX } from '../src/shared/short-text'

const earlierSuggestion = (text: string): string => {
  const line =
    text
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || ''
  const clean = line
    .replace(/^(?:propozycja|sugestia|suggestion|next message|następna wiadomość)\s*:\s*/i, '')
    .replace(/^["'„“”`]+|["'„“”`]+$/g, '')
    .trim()
  return clean.length > MAX_SUGGESTION ? `${clean.slice(0, MAX_SUGGESTION - 1)}…` : clean
}

const earlierTitle = (text: string): string => {
  const line =
    text
      .replace(/<think>[\s\S]*?<\/think>/g, '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || ''
  const plain = line
    .replace(/^(?:title|tytuł)\s*:\s*/i, '')
    .replace(/^["'„“”`*#]+|["'„“”`*.]+$/g, '')
    .trim()
  return plain.length > TITLE_MAX ? `${plain.slice(0, TITLE_MAX - 1)}…` : plain
}

describe('quotes around generated text', () => {
  it('removes the same surrounding marks as the earlier patterns', () => {
    const parts = ['a', ' ', '"', "'", '„', '“', '”', '`', '*', '#', '.']
    let seed = 122
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(parseSuggestion(`Suggestion: ${text}`)).toBe(earlierSuggestion(`Suggestion: ${text}`))
      expect(cleanTitle(`Title: ${text}`)).toBe(earlierTitle(`Title: ${text}`))
    }
  })

  it('reads long generated text with many quotes in one pass', () => {
    const quotes = '"'.repeat(100_000)
    const started = Date.now()
    expect(parseSuggestion(`${quotes} next ${'"'.repeat(2)}`)).toBe('next')
    expect(cleanTitle(`#${'"'.repeat(3)}title${'*'.repeat(100_000)}end`)).toBe(`title${'*'.repeat(54)}…`)
    expect(parseSuggestion(`next${quotes}end`)).toBe(`${`next${quotes}`.slice(0, MAX_SUGGESTION - 1)}…`)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
