/*
 * The About and authors section and the permission modes were added to en.json with their English text copied into
 * every locale file. Each of these strings must differ from English in the locales where the language has its own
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

const source = en as Record<string, string>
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

const KEYS = [
  'O aplikacji i autorzy',
  'Zgłoszenia',
  'Skribly Agent tworzy pięciu współautorów. Aplikacja jest wydana na licencji MIT.',
  'Kanał aktualizacji',
  'stabilny',
  'Wydania',
  'Autorzy',
  'Linki',
  'Licencja',
  'Pięciu współautorów · licencja MIT',
  'Wersja, autorzy, licencja, linki',
  'Akceptuj edycje',
  'Auto (recenzja agenta)',
  'Pełny dostęp',
  'Agent czyta i odpowiada, ale niczego nie zmienia.',
  'Agent edytuje pliki bez pytania, a polecenia może odrzucić.',
  'Agent sam ocenia każdą czynność: bezpieczne wykonuje, ryzykowne odrzuca.',
  'Agent działa bez pytań o uprawnienia.',
  'Tryb uprawnień',
  'Domyślny tryb uprawnień',
  'Pull requesty i merge requesty przez gh i glab',
  'github.com (przez GitHub CLI) albo serwer GitLab (przez GitLab CLI)'
]

const SAME_AS_ENGLISH = new Set([
  'de:Zgłoszenia',
  'cs:Zgłoszenia',
  'pt-BR:Zgłoszenia',
  'de:Wydania',
  'de:Linki',
  'pt-BR:Linki',
  'fr:stabilny'
])

describe('About and permission mode strings', () => {
  it('are translated in every locale', () => {
    const copied: string[] = []
    for (const [loc, strings] of Object.entries(locales)) {
      for (const key of KEYS) {
        if (SAME_AS_ENGLISH.has(`${loc}:${key}`)) continue
        if (strings[key] === source[key]) copied.push(`${loc}: ${key}`)
      }
    }
    expect(copied).toEqual([])
  })
})
