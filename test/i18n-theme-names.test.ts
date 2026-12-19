/*
 * The names of the Ink and Parchment themes were copied from English into the German, French and Arabic locale files,
 * while the other locales and the high contrast theme in these three are translated. A copied English name fails here.
 */
import { describe, expect, it } from 'vitest'
import en from '../src/renderer/src/i18n/en.json'
import ar from '../src/renderer/src/i18n/locales/ar.json'
import de from '../src/renderer/src/i18n/locales/de.json'
import fr from '../src/renderer/src/i18n/locales/fr.json'

const source = en as Record<string, string>
const locales: Record<string, Record<string, string>> = { ar, de, fr }
const KEYS = ['Skribly · Atrament', 'Skribly · Pergamin']

describe('the Ink and Parchment theme names', () => {
  it('are translated in German, French and Arabic', () => {
    const copied: string[] = []
    for (const [loc, strings] of Object.entries(locales)) {
      for (const key of KEYS) if (strings[key] === source[key]) copied.push(`${loc}: ${key}`)
    }
    expect(copied).toEqual([])
  })
})
