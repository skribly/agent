/*
 * Tests for the number formats of the renderer: the full count with a thousands separator for every length
 * (Polish skips it for four digits by default) and the short token count with a decimal comma in Polish,
 * including the step from thousands to millions at the rounding edge.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { setCurrent } from '../src/renderer/src/i18n/current'
import { count, tokens } from '../src/renderer/src/lib/format'

afterEach(() => setCurrent('pl', (t) => t))

const nbsp = (s: string) => s.replace(/\s/g, ' ')

describe('count', () => {
  it('groups four-digit numbers in Polish like longer ones', () => {
    setCurrent('pl', (t) => t)
    expect(nbsp(count(1778))).toBe('1 778')
    expect(nbsp(count(888825))).toBe('888 825')
    expect(count(863)).toBe('863')
  })

  it('groups four-digit numbers in English', () => {
    setCurrent('en', (t) => t)
    expect(count(1778)).toBe('1,778')
  })
})

describe('tokens in Polish', () => {
  it('writes millions with a decimal comma', () => {
    expect(tokens(2_200_000)).toBe('2,2 mln')
    expect(tokens(3_000_000)).toBe('3,0 mln')
  })

  it('writes thousands in whole tys. and never "1000 tys."', () => {
    expect(tokens(550_000)).toBe('550 tys.')
    expect(tokens(999_600)).toBe('1,0 mln')
    expect(tokens(999)).toBe('999')
  })
})
