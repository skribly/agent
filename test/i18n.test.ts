/*
 * This test file verifies protected translation markers, filtering, batching, providers, and dictionary lookup.
 * It protects the internationalization helpers used to render translated interface text.
 *
 * A fake Google translates each line word by word and returns segments like the real endpoint; a word that looks like a name stays as is.
 */

import { describe, expect, it } from 'vitest'
import {
  batches,
  isLangCode,
  normalizeKey,
  parseGoogle,
  protect,
  restore,
  shouldTranslate,
  translateTexts,
  type FetchJson
} from '../src/shared/i18n'
import { renderText } from '../src/renderer/src/i18n/dom'
import en from '../src/renderer/src/i18n/en.json'

const FAKE: Record<string, string> = {
  'Dodaj projekt': 'Add project',
  'Zamknij kartę': 'Close tab',
  'Naciśnij {0}, żeby otworzyć paletę.': 'Press {0} to open the palette.',
  'Otwórz {0}': 'Open {0}'
}
const qOf = (url: string) => new URL(url).searchParams.get('q') || ''
const google =
  (map: (line: string) => string = (l) => FAKE[l] ?? `EN:${l}`): FetchJson =>
  async (url, form) => {
    if (!url.includes('translate.googleapis.com')) throw new Error('unexpected')
    const lines = (form?.q ?? qOf(url)).split('\n')
    return [lines.map((l, i) => [map(l) + (i < lines.length - 1 ? '\n' : ''), l]), null, 'pl']
  }

describe('i18n — znaczniki', () => {
  it('chroni placeholdery, skróty, ścieżki, pliki i flagi', () => {
    const src = 'Naciśnij ⌘ K albo Ctrl+Shift+P, uruchom {name} z --force w ~/projekty/app i otwórz package.json'
    const p = protect(src)
    expect(p.text).not.toContain('⌘')
    expect(p.text).not.toContain('{name}')
    expect(p.text).not.toContain('package.json')
    expect(p.text).not.toContain('--force')
    expect(p.text).not.toContain('~/projekty/app')
    expect(p.tokens).toEqual(
      expect.arrayContaining(['{name}', '⌘ K', 'Ctrl+Shift+P', '--force', '~/projekty/app', 'package.json'])
    )
    expect(restore(p.text, p.tokens)).toBe(src)
  })

  it('przywraca znaczniki z dodatkowymi spacjami i w innej kolejności', () => {
    const p = protect('Otwórz {a} i {b}')
    expect(restore('Open { 1 } and {0}', p.tokens)).toBe('Open {b} and {a}')
  })

  it('odrzuca tłumaczenie, które zgubiło albo zdublowało znacznik', () => {
    const p = protect('Otwórz {a} i {b}')
    expect(restore('Open {0}', p.tokens)).toBeNull()
    expect(restore('Open {0} {0} {1}', p.tokens)).toBeNull()
    expect(restore('Open {7}', p.tokens)).toBeNull()
  })

  it('tekst bez znaczników zostaje bez zmian', () => {
    expect(protect('Zamknij kartę')).toEqual({ text: 'Zamknij kartę', tokens: [] })
  })
})

describe('i18n — filtrowanie i paczki', () => {
  it('pomija kod, ścieżki, adresy i liczby', () => {
    expect(shouldTranslate('Dodaj projekt')).toBe(true)
    expect(shouldTranslate('Agenci')).toBe(true)
    for (const s of [
      '',
      '42',
      '—',
      'src/main/index.ts',
      'https://github.com/x/y',
      'feature/ABC-12',
      'user@example.com',
      'a.b'
    ])
      expect(shouldTranslate(s)).toBe(false)
  })

  it('normalizuje białe znaki w kluczu', () => {
    expect(normalizeKey('  Dodaj\n   projekt ')).toBe('Dodaj projekt')
  })

  it('kody języków', () => {
    for (const c of ['en', 'de', 'pt-BR', 'zh-CN', 'zh-TW', 'fil']) expect(isLangCode(c)).toBe(true)
    for (const c of ['', 'english', '../x', 'en_US', 'e']) expect(isLangCode(c)).toBe(false)
  })

  it('dzieli teksty według długości i liczby pozycji', () => {
    const texts = Array.from({ length: 95 }, (_, i) => `tekst ${i}`)
    const b = batches(texts, 100000, 40)
    expect(b.map((x) => x.length)).toEqual([40, 40, 15])
    expect(b.flat()).toEqual(texts)
    const long = batches(['a'.repeat(50), 'b'.repeat(50), 'c'.repeat(50)], 110, 40)
    expect(long.map((x) => x.length)).toEqual([2, 1])
  })

  it('czyta odpowiedź Google', () => {
    expect(
      parseGoogle([
        [
          ['Add project\n', 'Dodaj projekt\n'],
          ['Close', 'Zamknij']
        ],
        null,
        'pl'
      ])
    ).toBe('Add project\nClose')
    expect(() => parseGoogle({})).toThrow('Nieoczekiwana odpowiedź tłumacza')
  })
})

const fallbackFetch: FetchJson = async (url) => {
  if (url.includes('googleapis')) throw new Error('HTTP 429')
  const q = qOf(url)
  return { responseStatus: 200, responseData: { translatedText: q === 'Otwórz {0}' ? 'Open {0}' : `MM:${q}` } }
}

describe('i18n — translateTexts', () => {
  it('tłumaczy paczkami przez Google, zachowując znaczniki', async () => {
    const calls: string[] = []
    const fetchJson: FetchJson = async (url, form) => (calls.push(url), google()(url, form))
    const out = await translateTexts(
      'en',
      ['Dodaj projekt', 'Zamknij kartę', 'Naciśnij ⌘ K, żeby otworzyć paletę.', 'Dodaj projekt'],
      fetchJson
    )
    expect(out).toEqual({
      'Dodaj projekt': 'Add project',
      'Zamknij kartę': 'Close tab',
      'Naciśnij ⌘ K, żeby otworzyć paletę.': 'Press ⌘ K to open the palette.'
    })
    expect(calls).toHaveLength(1)
  })

  it('gdy Google skleja linie, tłumaczy pojedynczo', async () => {
    let n = 0
    const fetchJson: FetchJson = async (url, form) => {
      n++
      const q = form?.q ?? qOf(url)
      if (q.includes('\n')) return [[['Add project Close tab', q]], null, 'pl']
      return google()(url, form)
    }
    const out = await translateTexts('en', ['Dodaj projekt', 'Zamknij kartę'], fetchJson)
    expect(out).toEqual({ 'Dodaj projekt': 'Add project', 'Zamknij kartę': 'Close tab' })
    expect(n).toBe(3)
  })

  it('gdy Google nie działa, używa MyMemory', async () => {
    const out = await translateTexts('de', ['Otwórz {plik}', 'Zamknij kartę'], fallbackFetch)
    expect(out).toEqual({ 'Otwórz {plik}': 'Open {plik}', 'Zamknij kartę': 'MM:Zamknij kartę' })
  })

  it('bez sieci zwraca pusty wynik zamiast rzucać', async () => {
    const out = await translateTexts('fr', ['Dodaj projekt'], async () => {
      throw new Error('offline')
    })
    expect(out).toEqual({})
  })

  it('nie wysyła tekstów, których nie warto tłumaczyć, ani złego kodu języka', async () => {
    let n = 0
    const fetchJson: FetchJson = async (url, form) => (n++, google()(url, form))
    expect(await translateTexts('en', ['42', 'src/index.ts'], fetchJson)).toEqual({})
    expect(await translateTexts('../../etc', ['Dodaj projekt'], fetchJson)).toEqual({})
    expect(n).toBe(0)
  })

  it('przywraca „…” zamienione przez tłumacza na „...”', async () => {
    const out = await translateTexts(
      'en',
      ['Dodaj projekt…'],
      google(() => 'Add project...')
    )
    expect(out['Dodaj projekt…']).toBe('Add project…')
  })
})

describe('i18n — renderText i słownik', () => {
  const dict = new Map([['Dodaj projekt', 'Add project']])
  const lookup = (k: string) => dict.get(k)

  it('zachowuje skrajne spacje oryginału', () => {
    expect(renderText('  Dodaj  projekt ', lookup)).toBe('  Add project ')
  })

  it('zgłasza brakujące klucze i zostawia oryginał', () => {
    const missing: string[] = []
    expect(renderText('Zamknij kartę', lookup, (k) => missing.push(k))).toBe('Zamknij kartę')
    expect(missing).toEqual(['Zamknij kartę'])
  })

  it('nie rusza kodu i liczb', () => {
    const missing: string[] = []
    expect(renderText(' 42 ', lookup, (k) => missing.push(k))).toBe(' 42 ')
    expect(missing).toEqual([])
  })

  it('angielski słownik obejmuje nawigację i nie ma pustych wartości', () => {
    const dictEn = en as Record<string, string>
    for (const k of [
      'Pulpit',
      'Agenci',
      'Zadania',
      'Kod i git',
      'Potoki',
      'Skille',
      'Audyty',
      'Przeglądarka',
      'Wtyczki i MCP',
      'Wygląd',
      'Pomoc',
      'Ustawienia'
    ])
      expect(dictEn[k]).toBeTruthy()
    for (const v of Object.values(dictEn)) expect(v.trim()).not.toBe('')
  })
})

describe('i18n — lookupIn (teksty sklejane)', async () => {
  const { lookupIn } = await import('../src/renderer/src/i18n/lookup')
  const dict = new Map([
    ['Pulpit', 'Dashboard'],
    ['sesji', 'sessions'],
    ['Zmiany', 'Changes'],
    ['pracuje', 'working'],
    ['Dodaj projekt', 'Add project'],
    ['kliknij, aby zainstalować', 'click to install'],
    ['Agenci', 'Agents'],
    ['Terminale i czaty z agentami', 'Terminals and chats with agents']
  ])
  const l = (k: string) => lookupIn(dict, k)
  it('nawias ze skrótem, liczba, interpunkcja', () => {
    expect(l('Pulpit (⌘1)')).toBe('Dashboard (⌘1)')
    expect(l('3 sesji')).toBe('3 sessions')
    expect(l('Zmiany (')).toBe('Changes (')
    expect(l('pracuje ·')).toBe('working ·')
  })
  it('separatory i nazwy własne', () => {
    expect(l('Dodaj projekt: Dodaj projekt')).toBe('Add project: Add project')
    expect(l('OpenCode — kliknij, aby zainstalować')).toBe('OpenCode — click to install')
    expect(l('Agenci (⌘2) — Terminale i czaty z agentami')).toBe('Agents (⌘2) — Terminals and chats with agents')
  })
  it('nie zgaduje, gdy polskiej części brak w słowniku', () => {
    expect(l('Zadania — kliknij, aby zainstalować')).toBe('Zadania — click to install')
    expect(l('Coś zupełnie nowego')).toBeUndefined()
    expect(l('Łączę — kliknij, aby zainstalować')).toBeUndefined()
  })
})

describe('i18n — szablony z wartościami', async () => {
  const { lookupIn } = await import('../src/renderer/src/i18n/lookup')
  it('podstawia adresy i liczby do wpisu z {0}', () => {
    const dict = new Map([['Otwórz {0} w przeglądarce Skribly', 'Open {0} in the Skribly browser']])
    expect(lookupIn(dict, 'Otwórz http://localhost:8080 w przeglądarce Skribly')).toBe(
      'Open http://localhost:8080 in the Skribly browser'
    )
  })
})

describe('i18n — szablony {0} ze słownika', async () => {
  const { lookupIn } = await import('../src/renderer/src/i18n/lookup')
  const dict = new Map([
    ['Krok {0} z {1}', 'Step {0} of {1}'],
    ['Wiadomość commita ({0} zapisuje)', 'Commit message ({0} commits)'],
    ['Nowa sesja: {0}', 'New session: {0}'],
    ['{1} czeka na {0}', '{1} is waiting for {0}'],
    ['{0} {1}', 'never'],
    ['z', 'of'],
    ['Auto', 'Auto'],
    ['noc', 'night']
  ])
  const l = (k: string) => lookupIn(dict, k)
  it('dopasowuje wartości i skróty w dowolnym miejscu', () => {
    expect(l('Krok 3 z 15')).toBe('Step 3 of 15')
    expect(l('Wiadomość commita (⌘↵ zapisuje)')).toBe('Commit message (⌘↵ commits)')
    expect(l('Wiadomość commita (Ctrl+Enter zapisuje)')).toBe('Commit message (Ctrl+Enter commits)')
    expect(l('Nowa sesja: Claude Code')).toBe('New session: Claude Code')
    expect(l('reviewer czeka na Ciebie')).toBe('reviewer is waiting for Ciebie')
  })
  it('nie używa szablonu bez stałego tekstu, a krótkie kawałki bierze ze słownika', () => {
    expect(l('Coś innego')).toBeUndefined()
    expect(renderText(' z ', (k) => lookupIn(dict, k))).toBe(' of ')
    expect(l('Auto · noc')).toBe('Auto · night')
  })
})

describe('i18n — wartości szablonu ze słownika', async () => {
  const { lookupIn, lookupStrictIn } = await import('../src/renderer/src/i18n/lookup')
  it('tłumaczy wartość wstawioną w szablon', () => {
    const dict = new Map([
      ['Auto · {0}', 'Auto · {0}'],
      ['noc', 'night']
    ])
    expect(lookupIn(dict, 'Auto · noc')).toBe('Auto · night')
  })

  it('nie uznaje wielowyrazowego tekstu z małymi literami za nazwę własną w lookupStrictIn', () => {
    const dict = new Map([['{0} czeka na decyzję', '{0} is waiting for your decision']])
    expect(lookupStrictIn(dict, 'Gdy agent czeka na decyzję')).toBeUndefined()
    expect(lookupStrictIn(dict, 'Claude Code czeka na decyzję')).toBe('Claude Code is waiting for your decision')
  })

  it('zachowuje kropkę na końcu klucza przy zdejmowaniu znaków z początku', () => {
    const dict = new Map([['przechodzi do katalogu.', 'changes to the folder.']])
    expect(lookupIn(dict, ', przechodzi do katalogu.')).toBe(', changes to the folder.')
    expect(lookupIn(dict, '(przechodzi do katalogu.')).toBe('(changes to the folder.')
  })
})
