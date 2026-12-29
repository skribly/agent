/*
 * Tests of finding LaTeX formulas in a text: the four ways to write one, the prices, shell variables and code that are
 * not formulas, the stricter reading of escaped brackets in Markdown, and that no character of an answer is lost.
 */
import { describe, expect, it } from 'vitest'
import { mathAt, splitMath, type MathPart } from '../src/shared/math-text'

const formulas = (text: string) =>
  splitMath(text)
    .filter((part) => typeof part !== 'string')
    .map(({ tex, display }) => (display ? `block ${tex}` : tex))
const joined = (parts: MathPart[]) => parts.map((part) => (typeof part === 'string' ? part : part.raw)).join('')

describe('splitMath', () => {
  it('finds a formula in each of the ways it is written', () => {
    expect(formulas('The energy $E = mc^2$, so \\(m\\) grows.')).toEqual(['E = mc^2', 'm'])
    expect(formulas('So:\n$$\na \\\\\n- b\n$$\nand \\[ x_1 \\] end')).toEqual(['block a \\\\\n- b', 'block x_1'])
    expect(formulas('```math\n\\frac{1}{2}\n```\nafter')).toEqual(['block \\frac{1}{2}'])
    expect(formulas('($n$, $k$). For $a, b$ and $$c$$')).toEqual(['n', 'k', 'a, b', 'block c'])
  })

  it('leaves prices and shell variables as text', () => {
    for (const text of [
      'It costs $5 and $10 a month.',
      'Between $5-$10, US$5 or 5$.',
      'Use $HOME/$USER or $HOME/bin:$PATH, then ${A}${B} and $(a)$(b).',
      'I paid $5 (or 5$) for it.',
      'kill -9 $$ and echo $?',
      'an escaped \\$x$ sign',
      'open $x without an end'
    ])
      expect(splitMath(text)).toEqual([text])
  })

  it('leaves code as text, also when its fence is still open', () => {
    for (const text of [
      'Run `echo $a$` or ``a ` $b$``.',
      '```sh\necho $a$ \\(b\\)\n```',
      '~~~\n$$x$$\n~~~',
      'text\n```tex\n$$\nx'
    ])
      expect(splitMath(text)).toEqual([text])
    expect(formulas('`$a$` but $b$')).toEqual(['b'])
    expect(formulas('a lone ` tick and $b$')).toEqual(['b'])
  })

  it('does not join a formula across an empty line', () => {
    expect(formulas('$$ a\n\nb $$')).toEqual([])
    expect(formulas('$a\n\nb$')).toEqual([])
  })

  it('takes the line breaks around a formula on its own line into it and loses no character', () => {
    const text = 'So:\n\n$$\nx\n$$\n\nand $y$ then\n```sh\n$z$\n```\n\\[w\\]\n\\[v\\]'
    const parts = splitMath(text)
    expect(joined(parts)).toBe(text)
    expect(parts.slice(0, 3)).toEqual(['So:', { raw: '\n\n$$\nx\n$$\n\n', tex: 'x', display: true }, 'and '])
    expect(formulas(text)).toEqual(['block x', 'y', 'block w', 'block v'])
  })

  it('stays quick on a long text full of signs that open nothing', () => {
    const started = Date.now()
    for (const sign of ['\\(', '\\[', '$a ', '$$ ', '`', '``` '])
      expect(joined(splitMath(sign.repeat(20_000)))).toBe(sign.repeat(20_000))
    expect(Date.now() - started).toBeLessThan(10_000)
  })
})

const found = (text: string) => mathAt(text, 0, '', true)?.tex

describe('mathAt in Markdown', () => {
  it('reads escaped brackets as a formula only when they hold LaTeX', () => {
    expect(found('\\(x^2\\)')).toBe('x^2')
    expect(found('\\[ \\frac{a}{b} \\]')).toBe('\\frac{a}{b}')
    expect(found('\\[TASK_12\\] done')).toBeUndefined()
    expect(found('\\(see below\\)')).toBeUndefined()
    expect(found('$x$')).toBe('x')
  })
})
