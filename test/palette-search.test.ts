/*
 * Tests for the matcher of the command palette (src/shared/palette-search.ts) on labels as the English interface shows
 * them, read from the English dictionary the renderer uses.
 */
import { describe, expect, it } from 'vitest'
import en from '../src/renderer/src/i18n/en.json'
import { lookupIn } from '../src/renderer/src/i18n/lookup'
import { matchesQuery } from '../src/shared/palette-search'

const english = new Map(Object.entries(en as Record<string, string>))
const label = 'Ukryj dane prywatne na czas udostępniania ekranu'

describe('matchesQuery', () => {
  it('finds a command by the words the English interface shows', () => {
    const shown = lookupIn(english, label)
    expect(shown).toBe('Hide private data while the screen is shared')
    expect(matchesQuery(shown ?? '', 'hide private data')).toBe(true)
    expect(matchesQuery(shown ?? '', 'ukryj dane')).toBe(false)
  })

  it('keeps the order of the characters and lets some be left out', () => {
    expect(matchesQuery('Hide private data', 'hdpriv')).toBe(true)
    expect(matchesQuery('Hide private data', 'privhide')).toBe(false)
  })

  it('does not look at the case and matches everything for an empty query', () => {
    expect(matchesQuery(label, 'UKRYJ DANE')).toBe(true)
    expect(matchesQuery(label, '')).toBe(true)
  })
})
