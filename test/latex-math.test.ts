/*
 * Verifies inline and display LaTeX formula parsing while leaving code blocks,
 * inline code spans, and escaped currency signs untouched.
 */

import { describe, expect, it } from 'vitest'
import { hasLatexMath, parseLatexMathSegments } from '../src/shared/latex-math'

describe('latex-math', () => {
  it('parses inline and display formulas and ignores code spans', () => {
    const input = 'Energy $E = mc^2$ and code `$not_math$` plus\n$$\\sum_{i=1}^n i$$'
    const segments = parseLatexMathSegments(input)

    expect(hasLatexMath(input)).toBe(true)
    expect(segments.filter((s) => s.kind === 'math')).toEqual([
      { kind: 'math', formula: 'E = mc^2', display: false },
      { kind: 'math', formula: '\\sum_{i=1}^n i', display: true }
    ])
  })

  it('ignores escaped dollar signs in prose', () => {
    expect(hasLatexMath('Cost is \\$10 or \\$20.')).toBe(false)
  })
})
