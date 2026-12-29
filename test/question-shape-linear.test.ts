/*
 * The shape of a question removes final punctuation from each word by reading from the end.
 */
import { describe, expect, it } from 'vitest'
import { questionShape } from '../src/shared/command-shape'

const words = new Set(
  'a access add again agent all allow an and any apply approve attempt change changes chat command commands commit content create delete directory do drop edit edits errors execute execution fetch file files fix folder following for from in install is it lint like make more new of ok on once open or output outside page permission proceed read repo repository run running search session shell task tests that the these this to tool update url use want web with would write yes no you'.split(
    ' '
  )
)

const earlier = (question: string): string =>
  question
    .replace(/"[^"]*"|'[^']*'|`[^`]*`|«[^»]*»|“[^”]*”/g, '…')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const plain = word.replace(/[?:,.]+$/, '')
      return words.has(plain.toLowerCase()) ? word : '…' + word.slice(plain.length)
    })
    .join(' ')
    .replace(/(?:…[:,.]* )+…/g, '…')

describe('punctuation at the end of question words', () => {
  it('keeps the same shape as the earlier pattern', () => {
    const values = [
      '',
      '?',
      '...',
      'do',
      'DO??',
      'open,',
      'file.txt',
      'private?:x',
      'run:,.?',
      'a?b.',
      '"secret"',
      'yes…',
      'İ?'
    ]
    for (const a of values) {
      for (const b of values) {
        const text = `${a} ${b}`
        expect(questionShape(text)).toBe(earlier(text))
      }
    }
    expect(questionShape('Do you want to open "secret"?')).toBe('Do you want to open …?')
  })

  it('reads a long word with many punctuation marks in one pass', () => {
    const word = `${'?'.repeat(100_000)}private...`
    const started = Date.now()
    expect(questionShape(word)).toBe('…...')
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
