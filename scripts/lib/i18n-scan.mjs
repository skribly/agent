/*
 * Interface string scanner shared by scripts/i18n-extract.mjs and test/i18n-coverage.test.ts.
 *
 * Renderer: collects Polish interface text from JSX text, JSX attributes, object fields such as
 * label or hint, plural() and tr() words, toast and error messages, and any literal that contains
 * Polish letters, and quoted sentences without them (a label with a colon after its first word too, but not product
 * names made only of capitalised words). A plural() call also records its three forms joined with "|", the key of its ICU plural entry.
 * Templates with ${...} become dictionary keys with {0}, {1} placeholders. The i18n folder is
 * skipped except the language picker, which is ordinary translated interface.
 *
 * Main process and shared code: collects the literal passed to mt('...') and the Polish literal
 * passed to new Error('...'), also as the fallback of `new Error(x || '...')` and as a template literal (its values
 * become {0}, {1}). These are the strings that never reach the DOM translator on their own.
 *
 * A regular expression also catches code between two tags, so a text with the signs of code is left out. In a text with
 * Polish letters, or one that starts a hint with "np." or "puste =", a semicolon before a word, an equals sign between
 * words, a question mark right after a bracket and a placeholder in a path (/<repo>) are ordinary writing and do not
 * count as code. A long text is read like a short one.
 *
 * en.json keys are the Polish sentences themselves, so a string found here must exist there.
 */
import fs from 'node:fs'
import path from 'node:path'
import { lookupStrictIn } from '../../src/renderer/src/i18n/lookup.ts'
import { isPluralKey } from '../../src/shared/i18n-plural.ts'

const walkFiles = (dir, accept, skipDirs = []) => {
  const out = []
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name)
      if (entry.isDirectory()) {
        if (!skipDirs.includes(entry.name)) walk(full)
      } else if (accept(entry.name)) out.push(full)
    }
  }
  walk(dir)
  return out
}

const TRANSLATED_I18N_FILES = ['src/renderer/src/i18n/LanguagePicker.tsx']
const translatedI18nFiles = (root) =>
  TRANSLATED_I18N_FILES.map((f) => path.join(root, f)).filter((f) => fs.existsSync(f))

const NOISE =
  /\?\.|\s[?:]\s*$|^[|}?]|`|\.current\b|\.length\b|\bOmit<|\[\]\s*\)|^\w+\s+\.\w+|=>|(?<!\/)<[A-Za-z]+ ?\/?>|\w\.\w+\(|\{\w+\.\w+|\(\w+: /

const isNoise = (s) => NOISE.test(s)
const capitalised = (t) => Boolean(t) && /^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(t)

const norm = (s) => s.replace(/\s+/g, ' ').trim()
const PROSE_SIGN = /;(?=\s+[„(]?\p{L})|(?<=[\p{L}\d”])(?:\s?=\s?)(?=[\p{L}\d~])/gu
const PROSE = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]|(?:^|\()(?:np\. |puste = )/i
const withoutProse = (s) => (PROSE.test(s) ? s.replace(PROSE_SIGN, ',') : s)
const looksPolish = (s) => {
  if (!/[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]/.test(s)) return false
  let end = s.length
  while (end > 0 && ':.…'.includes(s.charAt(end - 1))) end -= 1
  const word = s.slice(0, end)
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

export function scanRenderer(root) {
  const srcDir = path.join(root, 'src/renderer/src')
  const files = [
    ...walkFiles(srcDir, (n) => /\.tsx?$/.test(n) && !/mock(-[\w]+)?\.ts$/.test(n), ['i18n']),
    ...translatedI18nFiles(root)
  ]

  const found = new Map()
  const add = (raw, file) => {
    const s = norm(raw)
    if (!s || s.length > 4000) return
    let n = 0
    const asTemplate = s.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, () => `{${n++}}`)
    if (isNoise(asTemplate)) return
    let tplRecorded = false
    if (s.includes('${')) {
      const tpl = asTemplate
      const literal = tpl.replace(/\{\d+\}/g, ' ')
      if (
        !tpl.includes('${') &&
        /[A-Za-ząćęłńóśźż]{3}/.test(literal) &&
        looksPolish(literal.trim()) &&
        !/\b(const|return|await)\b|=>|[;=]/.test(withoutProse(literal))
      ) {
        const entry = found.get(tpl) || { count: 0, files: new Set() }
        entry.count++
        entry.files.add(path.relative(srcDir, file))
        found.set(tpl, entry)
        tplRecorded = true
      }
    }
    if (!looksPolish(s.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, ' '))) return
    if (tplRecorded) return
    for (const part of s.split(/\$\{[^}]*\}/)) {
      const p = norm(part.replace(/^[\s·—–:,()]+|[\s·—–:,(]+$/g, ''))
      if (p && !isNoise(p) && looksPolish(p) && /[a-ząćęłńóśźż]{2}/i.test(p)) {
        const entry = found.get(p) || { count: 0, files: new Set() }
        entry.count++
        entry.files.add(path.relative(srcDir, file))
        found.set(p, entry)
      }
    }
  }

  const addWord = (raw, file) => {
    const w = norm(raw)
    if (!w) return
    const entry = found.get(w) || { count: 0, files: new Set() }
    entry.count++
    entry.files.add(path.relative(srcDir, file))
    found.set(w, entry)
  }

  const PROP = '(?:role|title|placeholder|aria-label|data-tip|label|text|hint|description|empty|success|message)'
  const NAMED =
    '[a-z][A-Za-z]*(?:Label|Text|Title|Hint|Tip|Tooltip|Message|Placeholder|Heading|Caption|Description|Empty|Confirm)'
  const QUOTED = `(?:'((?:[^'\\\\\\n]|\\\\.)*)'|"([^"\\n]*)")`
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8')
    const jsx = code.replace(/\{' '\}/g, ' ')
    for (const m of jsx.matchAll(/([>}])([^<>{}]*[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż][^<>{}]*)([<{])/g)) {
      const text = m[2]
      if (/=>|&&|\|\|/.test(text)) continue
      if (
        (m[1] === '}' || m[3] === '{') &&
        (/\)\s*$/.test(text) ||
          /\b(from|import|export|function|interface|else|try|if|type|const|await|return)\b|[`$*'"[\];]|\/\/|\?\s*$|^\s*[.,)]?\s*[a-z]\w*\s*[(:,]/.test(
            text
          ) ||
          /\n\s*\n/.test(text))
      )
        continue
      add(text, file)
    }
    for (const m of code.matchAll(new RegExp(`\\b${PROP}=(?:"([^"]*)"|\\{'([^']*)'\\}|\\{\`([^\`]*)\`\\})`, 'g')))
      add(m[1] ?? m[2] ?? m[3], file)
    for (const m of code.matchAll(
      new RegExp(`\\b${PROP}:\\s*(?:'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)"|\`([^\`]*)\`)`, 'g')
    ))
      add(m[1] ?? m[2] ?? m[3], file)
    for (const m of code.matchAll(new RegExp(`\\b${NAMED}=(?:"([^"]*)"|\\{'([^']*)'\\}|\\{\`([^\`]*)\`\\})`, 'g')))
      add(m[1] ?? m[2] ?? m[3], file)
    for (const m of code.matchAll(new RegExp(`\\b${NAMED}:\\s*${QUOTED}`, 'g'))) add(m[1] ?? m[2], file)
    for (const m of code.matchAll(new RegExp(`\\?\\s*${QUOTED}\\s*:\\s*${QUOTED}`, 'g')))
      for (const t of [m[1] ?? m[2], m[3] ?? m[4]]) if (capitalised(t)) add(t.replace(/\\'/g, "'"), file)
    for (const m of code.matchAll(/plural\([^,]+,\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',?\s*\)/g))
      [m[1], m[2], m[3], [m[1], m[2], m[3]].join('|')].forEach((w) => addWord(w, file))
    for (const m of code.matchAll(/\btr\('((?:[^'\\]|\\.)*)'\)/g)) addWord(m[1], file)
    for (const m of code.matchAll(
      /'((?:[^'\\\n]|\\.)*[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ](?:[^'\\\n]|\\.)*)'|"([^"\n]*[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ][^"\n]*)"/g
    )) {
      const t = m[1] ?? m[2]
      if (/\s/.test(t) || /^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(t)) add(t.replace(/\\'/g, "'"), file)
    }
    for (const m of code.matchAll(
      /'([A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+(?: [a-ząćęłńóśźż][\wąćęłńóśźż.,…-]*)+|\([a-ząćęłńóśźż]+(?: [a-ząćęłńóśźż]+)*\))'/g
    ))
      addWord(m[1], file)
    for (const m of code.matchAll(/'([A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]*:?(?: [\wąćęłńóśźżĄĆĘŁŃÓŚŹŻ.,…:-]+)+)'/g))
      if (/ [a-ząćęłńóśźż]|[.:]$/.test(m[1])) add(m[1], file)
    for (const m of code.matchAll(/'(np\. [^'\n]+)'|"(np\. [^"\n]+)"/g)) addWord(m[1] ?? m[2], file)
    for (const m of code.matchAll(/`([A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+ [^`\n]*\$\{[^`\n]*)`/g)) add(m[1], file)
    for (const m of code.matchAll(/`([^`\n]*[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ][^`\n]*)`/g)) if (m[1].includes('${')) add(m[1], file)
    for (const m of code.matchAll(
      /(?:toast\([^,]+,\s*|attempt\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*?,\s*|new Error\()(?:'((?:[^'\\]|\\.)*)'|`([^`]*)`)/g
    ))
      add(m[1] ?? m[2], file)
  }

  return { files: files.length, found }
}

const POLISH_LETTER = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/

export function scanMain(root) {
  const found = new Map()
  const files = [
    ...walkFiles(path.join(root, 'src/main'), (n) => n.endsWith('.ts')),
    ...walkFiles(path.join(root, 'src/shared'), (n) => n.endsWith('.ts'))
  ]
  const add = (raw, file) => {
    const s = raw.replace(/\\'/g, "'").replace(/\s+/g, ' ').trim()
    if (!s) return
    const entry = found.get(s) || { count: 0, files: new Set() }
    entry.count++
    entry.files.add(path.relative(root, file))
    found.set(s, entry)
  }
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8')
    for (const m of code.matchAll(/\bmt\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"([^"\n]*)"|`([^`$]*)`)/g))
      add(m[1] ?? m[2] ?? m[3], file)
    for (const m of code.matchAll(/new Error\(\s*'((?:[^'\\\n]|\\.)*)'/g)) if (POLISH_LETTER.test(m[1])) add(m[1], file)
    for (const m of code.matchAll(/new Error\([^'`\n()]*(?:\([^()\n]*\)[^'`\n()]*)*\|\|\s*'((?:[^'\\\n]|\\.)*)'\s*\)/g))
      if (POLISH_LETTER.test(m[1])) add(m[1], file)
    for (const m of code.matchAll(/new Error\(\s*`((?:[^`\\]|\\.)*)`\s*\)/g)) {
      let n = 0
      if (POLISH_LETTER.test(m[1]))
        add(
          m[1].replace(/\$\{[^}]*\}/g, () => `{${n++}}`),
          file
        )
    }
  }
  return { files: files.length, found }
}

export function readDictionary(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'src/renderer/src/i18n/en.json'), 'utf8'))
}

export function missingFrom(found, dict) {
  const lookup = new Map(Object.entries(dict))
  return [...found.keys()].filter((k) => lookupStrictIn(lookup, k) === undefined)
}

export function unusedKeys(root, dict) {
  const files = [
    ...walkFiles(path.join(root, 'src'), (n) => /\.(tsx?|mjs)$/.test(n), ['i18n']),
    ...translatedI18nFiles(root),
    ...walkFiles(path.join(root, 'resources'), (n) => n.endsWith('.mjs'))
  ]
  const corpus = files
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n')
    .replace(/\\'/g, "'")
    .replace(/\s+/g, ' ')
  return Object.keys(dict).filter((key) => {
    const parts = key
      .split(isPluralKey(key) ? '|' : /\{\d+\}/)
      .map((s) => s.trim())
      .filter((s) => s.length > 1)
    return parts.length > 0 && !parts.every((p) => corpus.includes(p))
  })
}
