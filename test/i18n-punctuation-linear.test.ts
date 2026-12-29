/*
 * The translation scanner removes final punctuation from a word by reading from the end.
 */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = fs.readFileSync(new URL('../scripts/lib/i18n-scan.mjs', import.meta.url), 'utf8')
const looksPolish = new Function(
  `${source.slice(source.indexOf('const PROSE_SIGN'), source.indexOf('export function scanRenderer'))}
return looksPolish`
)() as (text: string) => boolean

const PROSE_SIGN = /;(?=\s+[„(]?\p{L})|(?<=[\p{L}\d”])(?:\s?=\s?)(?=[\p{L}\d~])/gu
const PROSE = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]|(?:^|\()(?:np\. |puste = )/i
const withoutProse = (s: string): string => (PROSE.test(s) ? s.replace(PROSE_SIGN, ',') : s)
const earlier = (s: string): boolean => {
  if (!/[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]/.test(s)) return false
  const word = s.replace(/[:.…]+$/, '')
  if (
    /^[\w.\-/\\@:#~=]+$/.test(word) &&
    !/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(word) &&
    !/^[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+$/.test(word)
  )
    return false
  if (/[{}]|=>|\(\)|^\s*[.#]/.test(s) && !/[ąćęłńóśźż]/.test(s)) return false
  if (
    /\b(const|let|useState|useEffect|void|Promise|Partial|Record|return|typeof|keyof|string|number|boolean)\b|[;=]|\)\s+\?|\)\?\.|!\w|\)\)/.test(
      withoutProse(s)
    )
  )
    return false
  return true
}

describe('final punctuation in the translation scanner', () => {
  it('classifies the same texts as the earlier pattern', () => {
    const values = ['', 'abc', 'Zapisz', 'Zapisano plik', 'plik', 'zapisz', 'const x', 'ą', '{x}', 'a b', ':;']
    const endings = ['', ':', '...', '…', ':…', '..x', ': x', '…:…']
    for (const value of values) {
      for (const ending of endings) {
        expect(looksPolish(value + ending)).toBe(earlier(value + ending))
      }
    }
  })

  it('reads a long text with many punctuation marks in one pass', () => {
    const text = `Zapisz ${':'.repeat(100_000)} plik...`
    const started = Date.now()
    expect(looksPolish(text)).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
