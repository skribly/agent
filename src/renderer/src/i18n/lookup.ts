/*
 * Looks a translation up in the dictionary. The interface often joins dictionary texts with values, such as a
 * label with a shortcut, a count with a noun, or a name with a hint. Such a text is translated part by part, and
 * the values (numbers, shortcuts, proper names) are left as they are.
 *
 * Parts that have no letters, or are proper names and identifiers (no Polish characters, with every word of a
 * multi-word name starting with an uppercase letter or symbol), need no translation. Handled shapes: values inside a
 * text (an address in a sentence matches an entry with {0}), template entries with {0}, {1}, a number at the start
 * (3 sesji), shortcuts and counters in parentheses glued on, punctuation at the edges (including a leading edge kept
 * off a sentence that ends with a period), and texts joined by a separator. A template must have some fixed text,
 * since a bare {0} {1} would match everything. Templates are compiled once per dictionary (again when it
 * grows), longest fixed text first. A value that is itself in the dictionary is translated too.
 *
 * lookupStrictIn is the same lookup for the coverage check: a template takes a value only when it is a value (no
 * letters, a proper name, an identifier, a path or a number) or a text of the dictionary, so "Zamknij bez zapisu"
 * is not covered by "Zamknij {0}" and "Gdy agent czeka na decyzję" is not covered by "{0} czeka na decyzję".
 */

const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/
const SEPARATOR = /( (?:—|–|·|\||→) |: )/

const isValue = (part: string): boolean =>
  !/\p{L}{2}/u.test(part) ||
  (!POLISH.test(part) && part.length <= 41 && /^[A-Z0-9@#][\w.\-+@#/]*(?: [A-Z0-9@#][\w.\-+@#/]*){0,2}$/.test(part))

const isIdentifier = (part: string): boolean => !POLISH.test(part) && /^[\w-]*[./\\@:#~\d][\w.\-/\\@:#~]*$/.test(part)

const LETTER = /\p{L}/u
const LEADING_EDGE = /[\s·—–:,)(]/u
const TRAILING_EDGE = /[\s:.…(·—–,]/u

export function parenSuffix(key: string): [string, string] | null {
  if (!key.endsWith(')')) return null
  const open = key.lastIndexOf('(')
  if (open < 0 || key.slice(open + 1, -1).includes(')')) return null
  let start = open
  while (start > 0 && /\s/.test(key[start - 1])) start -= 1
  const head = key.slice(0, start)
  if (!LETTER.test(head)) return null
  return [head, key.slice(start)]
}

export function edgeParts(key: string): [string, string, string] | null {
  let start = 0
  while (start < key.length && LEADING_EDGE.test(key[start])) start += 1
  let end = key.length
  while (end > start && TRAILING_EDGE.test(key[end - 1])) end -= 1
  const middle = key.slice(start, end)
  if (!LETTER.test(middle)) return null
  return [key.slice(0, start), middle, key.slice(end)]
}

export function lookupIn(dict: Map<string, string>, key: string, depth = 0): string | undefined {
  return find(dict, key, depth, false)
}

export function lookupStrictIn(dict: Map<string, string>, key: string): string | undefined {
  return find(dict, key, 0, true)
}

function find(dict: Map<string, string>, key: string, depth: number, strict: boolean): string | undefined {
  const direct = dict.get(key)
  if (direct !== undefined) return direct
  if (depth > 3 || !key) return undefined
  const sub = (k: string) => find(dict, k, depth + 1, strict)

  const values: string[] = []
  const template = key.replace(/https?:\/\/\S+|\d+(?:[.,:]\d+)*/g, (m) => `{${values.push(m) - 1}}`)
  if (values.length) {
    const t = dict.get(template)
    if (t !== undefined) return t.replace(/\{(\d+)\}/g, (m, i: string) => values[Number(i)] ?? m)
  }
  const tpl = matchTemplate(dict, key, strict)
  if (tpl !== undefined) return tpl
  const num = key.match(/^([\d][\d\s.,]*)\s+(\D.*)$/)
  if (num) {
    const t = sub(num[2])
    if (t !== undefined) return `${num[1]} ${t}`
  }
  const paren = parenSuffix(key)
  if (paren) {
    const t = sub(paren[0])
    if (t !== undefined) return t + paren[1]
  }
  const edges = edgeParts(key)
  if (edges && (edges[0] || edges[2])) {
    if (edges[0] && edges[2]) {
      const lead = sub(edges[1] + edges[2])
      if (lead !== undefined) return edges[0] + lead
      const trail = sub(edges[0] + edges[1])
      if (trail !== undefined) return trail + edges[2]
    }
    const t = sub(edges[1])
    if (t !== undefined) return edges[0] + t + edges[2]
  }
  if (SEPARATOR.test(key)) {
    const parts = key.split(SEPARATOR)
    let translated = 0
    let ok = true
    const out = parts.map((p, i) => {
      if (i % 2) return p
      const t = sub(p)
      if (t !== undefined) {
        translated++
        return t
      }
      if (!isValue(p)) ok = false
      return p
    })
    if (ok && translated) return out.join('')
  }
  return undefined
}

interface Template {
  re: RegExp
  order: number[]
  out: string
}

const templates = new WeakMap<Map<string, string>, { size: number; list: Template[] }>()
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function templatesOf(dict: Map<string, string>): Template[] {
  const cached = templates.get(dict)
  if (cached && cached.size === dict.size) return cached.list
  const list: Template[] = []
  for (const [key, out] of dict) {
    if (!/\{\d+\}/.test(key)) continue
    const literal = key.replace(/\{\d+\}/g, '')
    if (!/\p{L}{2}/u.test(literal)) continue
    const order: number[] = []
    const re = new RegExp(
      '^' +
        key
          .split(/(\{\d+\})/)
          .map((part, i) => (i % 2 ? (order.push(Number(part.slice(1, -1))), '(.+?)') : escapeRe(part)))
          .join('') +
        '$',
      'u'
    )
    list.push({ re, order, out })
  }
  list.sort((a, b) => b.re.source.length - a.re.source.length)
  templates.set(dict, { size: dict.size, list })
  return list
}

function matchTemplate(dict: Map<string, string>, key: string, strict: boolean): string | undefined {
  for (const t of templatesOf(dict)) {
    const m = key.match(t.re)
    if (!m) continue
    if (strict && !m.slice(1).every((v) => dict.has(v) || isValue(v) || isIdentifier(v))) continue
    const values: string[] = []
    t.order.forEach((n, i) => (values[n] = dict.get(m[i + 1]) ?? m[i + 1]))
    return t.out.replace(/\{(\d+)\}/g, (all, n: string) => values[Number(n)] ?? all)
  }
  return undefined
}
