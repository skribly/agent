/*
 * The "Supervised" permission mode label was copied from English into most locale files. Every locale has its own
 * word for it, so a copied English value fails here.
 */
import { describe, expect, it } from 'vitest'
import en from '../src/renderer/src/i18n/en.json'
import ar from '../src/renderer/src/i18n/locales/ar.json'
import cs from '../src/renderer/src/i18n/locales/cs.json'
import de from '../src/renderer/src/i18n/locales/de.json'
import es from '../src/renderer/src/i18n/locales/es.json'
import fr from '../src/renderer/src/i18n/locales/fr.json'
import itLocale from '../src/renderer/src/i18n/locales/it.json'
import ja from '../src/renderer/src/i18n/locales/ja.json'
import ptBR from '../src/renderer/src/i18n/locales/pt-BR.json'
import uk from '../src/renderer/src/i18n/locales/uk.json'
import zhCN from '../src/renderer/src/i18n/locales/zh-CN.json'

const locales: Record<string, Record<string, string>> = {
  ar,
  cs,
  de,
  es,
  fr,
  it: itLocale,
  ja,
  'pt-BR': ptBR,
  uk,
  'zh-CN': zhCN
}

describe('the Supervised permission mode', () => {
  it('is translated in every locale', () => {
    const english = (en as Record<string, string>)['Nadzorowany']
    const copied = Object.entries(locales)
      .filter(([, strings]) => strings['Nadzorowany'] === english)
      .map(([loc]) => loc)
    expect(copied).toEqual([])
  })
})
