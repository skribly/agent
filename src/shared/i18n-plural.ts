/*
 * Plural forms of the interface, with the plural rules of each language from Intl.PluralRules.
 *
 * The code names a counted noun by its three Polish forms (1 plik, 2 pliki, 5 plików). A language file keys that noun
 * by the three forms joined with "|" and holds an ICU plural message, a subset of ICU MessageFormat:
 * "{n, plural, one {# file} other {# files}}". The variable name is free, "#" is the number formatted for the
 * language, "=0" style exact matches win over categories, and "other" is the fallback. The categories a language
 * needs are the ones its rules select for whole numbers 0 to 1000 (Arabic six, Czech three, Japanese one); a
 * language file must give each of them. Polish itself uses the same rules on the three forms of the code.
 */

export const PLURAL_SEPARATOR = '|'

export const pluralKey = (one: string, few: string, many: string): string => [one, few, many].join(PLURAL_SEPARATOR)

export const isPluralKey = (key: string): boolean => {
  const forms = key.split(PLURAL_SEPARATOR)
  return forms.length === 3 && forms.every((f) => /^\p{L}[\p{L} -]*$/u.test(f))
}

const SELECTOR = /^(=\d+|zero|one|two|few|many|other)\s*\{/

export function parsePlural(message: string): Record<string, string> | null {
  const m = /^\{\s*\w+\s*,\s*plural\s*,([\s\S]*)\}$/.exec(message.trim())
  if (!m) return null
  const body = m[1]
  const forms: Record<string, string> = {}
  let i = 0
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i++
    if (i >= body.length) break
    const sel = SELECTOR.exec(body.slice(i))
    if (!sel) return null
    i += sel[0].length
    const start = i
    let depth = 1
    while (i < body.length && depth) {
      if (body[i] === '{') depth++
      else if (body[i] === '}') depth--
      i++
    }
    if (depth) return null
    forms[sel[1]] = body.slice(start, i - 1)
  }
  return 'other' in forms ? forms : null
}

const rulesCache = new Map<string, Intl.PluralRules>()
const rulesFor = (lang: string): Intl.PluralRules => {
  let rules = rulesCache.get(lang)
  if (!rules) {
    try {
      rules = new Intl.PluralRules(lang)
    } catch {
      rules = new Intl.PluralRules('en')
    }
    rulesCache.set(lang, rules)
  }
  return rules
}

export function requiredCategories(lang: string): string[] {
  const rules = rulesFor(lang)
  const seen = new Set<string>(['other'])
  for (let n = 0; n <= 1000; n++) seen.add(rules.select(n))
  const order = ['zero', 'one', 'two', 'few', 'many', 'other']
  return order.filter((c) => seen.has(c))
}

export const pluralCategory = (lang: string, n: number): string => rulesFor(lang).select(n)

export function formatPlural(
  message: string,
  n: number,
  lang: string,
  formatNumber?: (n: number) => string
): string | undefined {
  const forms = parsePlural(message)
  if (!forms) return undefined
  const form = forms[`=${n}`] ?? forms[pluralCategory(lang, n)] ?? forms.other
  const shown = formatNumber ? formatNumber(n) : String(n)
  return form.replace(/#/g, shown).trim()
}

export function polishPlural(n: number, one: string, few: string, many: string): string {
  const category = pluralCategory('pl', n)
  return category === 'one' ? one : category === 'few' ? few : many
}
