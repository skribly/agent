/*
 * Machine translation of the interface: shared, pure functions for the main process, the demo mode and the tests.
 * The source language is Polish. Texts go to the free Google Translate endpoint (client=gtx) and, when that fails,
 * to MyMemory. Fragments the translator must not touch (placeholders, keyboard shortcuts, paths, code) are replaced
 * with markers {0}, {1} and so on, and put back after the translation.
 *
 * The language code ("de", "pt-BR", "zh-CN") also guards the cache file name against paths. A dictionary key is the text
 * without outer whitespace and with single spaces. A text is worth translating only if it has letters and does not look
 * like code, a path or an address. Protected fragments are matched in this order, larger structures first: placeholders
 * {name}, code in backticks, addresses, paths (/a/b, ~/x), files, shortcuts, CLI flags and e-mails; a CLI flag catches a
 * leading space, which stays outside the marker. When restoring markers the result is null if the translator lost or
 * duplicated one, because the translation is then unreliable. Texts are split into batches for one request (at most
 * maxChars characters after URL encoding and at most maxItems entries); a POST is used so a batch need not fit in an
 * address. The response of translate_a/single (dt=t) is joined from its segments. A fetch throws on a network error, a
 * status other than 2xx or a timeout, and is retried once after a moment, because the free endpoint sometimes answers 429
 * on a series of requests. The translator likes to turn an ellipsis into three dots and to lose a trailing one, which is
 * fixed. When it merges or splits lines, the texts are translated one by one so no translation lands on the wrong text.
 * Translation returns only the successes: the missing keys are those that could not be fetched (network, limit), so the
 * caller may retry later. Fetch with a time limit serves as FetchJson.
 */

export const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,4})?$/

export const isLangCode = (code: string): boolean => LANG_RE.test(code)

export const normalizeKey = (s: string): string => s.replace(/\s+/g, ' ').trim()

export function shouldTranslate(key: string): boolean {
  if (!key || key.length > 1500) return false
  if (!/\p{L}{2}/u.test(key)) return false
  if (/^(https?:\/\/|www\.|~\/|\.{0,2}\/)\S*$/.test(key)) return false
  if (!/\s/.test(key) && /[/\\_@=<>{}$#|]|\.\w/.test(key)) return false
  if (/^[\w.-]+@[\w.-]+$/.test(key)) return false
  return true
}

const PROTECT: RegExp[] = [
  /\{[^{}\s][^{}]*\}/g,
  /`[^`]+`/g,
  /\bhttps?:\/\/[^\s)»”"]+/g,
  /(?:~|\.{1,2})?\/[\w.\-/]+/g,
  /\b[\w-]+\.(?:json|ts|tsx|js|mjs|md|yml|yaml|toml|txt|png|jpg|sh|py|env|lock)\b/g,
  /(?:⌘|⌥|⇧|⌃|\b(?:Ctrl|Cmd|Alt|Shift|Option|Meta)\b)(?:\s*\+?\s*(?:⌘|⌥|⇧|⌃|\b(?:Ctrl|Cmd|Alt|Shift|Option|Meta)\b|[A-Z0-9]\b|F\d{1,2}\b|Enter\b|Esc\b|Tab\b|[↑↓←→]))+/g,
  /(?:^|\s)--?[a-z][\w-]*/g,
  /\b[\w-]+@[\w.-]+\.\w+\b/g
]

export interface Protected {
  text: string
  tokens: string[]
}

export function protect(input: string): Protected {
  const tokens: string[] = []
  let text = input
  for (const re of PROTECT) {
    text = text.replace(re, (m) => {
      const lead = /^\s*/.exec(m)?.[0] ?? ''
      tokens.push(m.slice(lead.length))
      return `${lead}{${tokens.length - 1}}`
    })
  }
  return { text, tokens }
}

export function restore(text: string, tokens: string[]): string | null {
  if (!tokens.length) return text
  const seen = new Set<number>()
  let broken = false
  const out = text.replace(/\{\s*(\d+)\s*\}/g, (m, d: string) => {
    const i = Number(d)
    if (i >= tokens.length || seen.has(i)) {
      broken = true
      return m
    }
    seen.add(i)
    return tokens[i]
  })
  if (broken || seen.size !== tokens.length) return null
  return out
}

export function batches(texts: string[], maxChars = 8000, maxItems = 40): string[][] {
  const out: string[][] = []
  let cur: string[] = []
  let size = 0
  for (const t of texts) {
    const len = encodeURIComponent(t).length + 3
    if (cur.length && (size + len > maxChars || cur.length >= maxItems)) {
      out.push(cur)
      cur = []
      size = 0
    }
    cur.push(t)
    size += len
  }
  if (cur.length) out.push(cur)
  return out
}

export function parseGoogle(data: unknown): string {
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('Nieoczekiwana odpowiedź tłumacza')
  return (data[0] as unknown[]).map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('')
}

export const googleUrl = (lang: string, q?: string): string =>
  `https://translate.googleapis.com/translate_a/single?client=gtx&sl=pl&tl=${encodeURIComponent(lang)}&dt=t${q === undefined ? '' : `&q=${encodeURIComponent(q)}`}`

export const myMemoryUrl = (lang: string, q: string): string =>
  `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=pl|${encodeURIComponent(lang)}`

export type FetchJson = (url: string, form?: Record<string, string>) => Promise<unknown>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function withRetry<T>(run: () => Promise<T>, delayMs = 700): Promise<T> {
  try {
    return await run()
  } catch {
    await sleep(delayMs)
    return run()
  }
}

export async function pool<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    if (next >= items.length) return
    await run(items[next++])
    await worker()
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

const keepEdges = (source: string, translated: string): string => {
  let out = translated.trim()
  if (source.endsWith('…') && out.endsWith('...')) out = out.slice(0, -3) + '…'
  return out
}

async function viaGoogle(lang: string, items: string[], fetchJson: FetchJson): Promise<Record<string, string>> {
  const prepared = items.map(protect)
  const joined = prepared.map((p) => p.text.replace(/\n/g, ' ')).join('\n')
  const out: Record<string, string> = {}
  const lines = parseGoogle(await withRetry(() => fetchJson(googleUrl(lang), { q: joined }))).split('\n')
  if (lines.length === items.length) {
    items.forEach((src, i) => {
      const back = restore(lines[i], prepared[i].tokens)
      if (back !== null && back.trim()) out[src] = keepEdges(src, back)
    })
    return out
  }
  if (items.length === 1) return out
  await pool(items, 3, async (src) => {
    Object.assign(out, await viaGoogle(lang, [src], fetchJson).catch(() => ({})))
  })
  return out
}

async function viaMyMemory(lang: string, src: string, fetchJson: FetchJson): Promise<string | undefined> {
  const p = protect(src)
  if (encodeURIComponent(p.text).length > 1500) return undefined
  const data = (await fetchJson(myMemoryUrl(lang, p.text))) as {
    responseStatus?: number
    responseData?: { translatedText?: string }
  }
  const text = data?.responseData?.translatedText
  if (!text || (data.responseStatus && data.responseStatus !== 200) || /MYMEMORY WARNING|INVALID LANGUAGE/i.test(text))
    return undefined
  const back = restore(text, p.tokens)
  return back === null ? undefined : keepEdges(src, back)
}

export async function translateTexts(
  lang: string,
  texts: string[],
  fetchJson: FetchJson,
  opts: { concurrency?: number } = {}
): Promise<Record<string, string>> {
  const unique = [...new Set(texts.map(normalizeKey))].filter(shouldTranslate)
  const out: Record<string, string> = {}
  if (!unique.length || !isLangCode(lang)) return out
  let googleDown = false
  await pool(batches(unique), opts.concurrency ?? 4, async (batch) => {
    if (googleDown) return
    try {
      Object.assign(out, await viaGoogle(lang, batch, fetchJson))
    } catch {
      googleDown = true
    }
  })
  const rest = unique.filter((t) => !(t in out))
  if (rest.length) {
    let failures = 0
    await pool(rest, 3, async (src) => {
      if (failures >= 3) return
      try {
        const t = await viaMyMemory(lang, src, fetchJson)
        if (t) out[src] = t
      } catch {
        failures++
      }
    })
  }
  return out
}

export const fetchJsonWith =
  (fetchFn: typeof fetch, timeoutMs = 10_000): FetchJson =>
  async (url, form) => {
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(timeoutMs),
      ...(form
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            body: new URLSearchParams(form).toString()
          }
        : {})
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  }
