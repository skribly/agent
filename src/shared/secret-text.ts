/*
 * Finds API keys and tokens in a text by the shape their services give them, and masks a value for display. The audit
 * rules use the same shapes. A line such as `SOME_API_KEY=value` counts as well, whatever the value looks like; examples
 * and references to a variable do not. A private key in PEM and the JSON of a Google service account count as one key
 * each, also when the end was cut off; the block has to hold a body, so a mention of its first line is not a key.
 * A web token (JWT) has no pattern here, because token-ranges.ts finds it.
 * A text can come from a guest or a tracker, so no pattern may read a long run of signs again from each of its places.
 * Ranges of private keys that begin at one place are checked for a body only in the part that is new.
 * keysIn reads the first MAX_CHECKED characters of a text and says so when there is more.
 */
import { pemBlocks } from './pem-text'
import { webTokens } from './token-ranges'

export const KEY_SHAPES = {
  AWS: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/,
  GITHUB: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/,
  GITLAB: /\bglpat-[A-Za-z0-9_-]{20,}\b/,
  SLACK: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  STRIPE: /\b(sk|rk)_live_[A-Za-z0-9]{20,}\b/,
  GOOGLE: /\bAIza[0-9A-Za-z_-]{35}\b/,
  OPENAI: /\bsk-(?!ant-)(proj-)?[A-Za-z0-9_-]{32,}\b/,
  ANTHROPIC: /\bsk-ant-[A-Za-z0-9_-]{32,}\b/,
  NPM: /\bnpm_[A-Za-z0-9]{30,}\b/,
  HUGGINGFACE: /\bhf_[A-Za-z0-9]{30,}\b/
} as const

export interface KeyHit {
  start: number
  end: number
  label: string
}

const ASSIGNED =
  /\b([A-Z][A-Z0-9_]{0,60}?(?:KEY|TOKEN|SECRET|PASSWORD))["']?\s*[=:]\s*["']?([^\s"'`$<{(][^\s"'`,;]{15,})/g
const EXAMPLE = /example|placeholder|changeme|your[_-]|xxxx|\*{3}|•{3}/i

const ACCOUNT = /\\{0,3}"type\\{0,3}"\s{0,20}:\s{0,20}\\{0,3}"service_account\\{0,3}"/g
const ACCOUNT_REACH = 10_000
const BODY_LENGTH = 30
const KEY_BODY = new RegExp(`[A-Za-z0-9+/=]{${BODY_LENGTH}}`)

function accountAt(text: string, at: number): [start: number, end: number] | undefined {
  const from = Math.max(0, at - ACCOUNT_REACH)
  const start = text.slice(from, at).lastIndexOf('{')
  if (start < 0) return undefined
  const rest = text.slice(at, at + ACCOUNT_REACH)
  const close = rest.indexOf('}')
  const fence = rest.search(/\n[ \t\r]{0,40}(?:```|\n)/)
  const length = close >= 0 ? close + 1 : fence >= 0 ? fence : rest.length
  return /private_key\\{0,3}"/.test(text.slice(from + start, at + length)) ? [from + start, at + length] : undefined
}

function findBlocks(text: string): KeyHit[] {
  const hits: KeyHit[] = []
  const add = (start: number, end: number, label: string): void => {
    if (!hits.some((h) => start < h.end && end > h.start)) hits.push({ start, end, label })
  }
  for (const m of text.matchAll(ACCOUNT)) {
    const range = accountAt(text, m.index)
    if (range) add(range[0], range[1], 'SERVICE_ACCOUNT')
  }
  const checked = new Map<number, number>()
  for (const [start, end] of pemBlocks(text)) {
    if (hits.some((h) => start < h.end && end > h.start)) continue
    const from = Math.max(start, (checked.get(start) ?? 0) - BODY_LENGTH)
    if (KEY_BODY.test(text.slice(from, end))) hits.push({ start, end, label: 'PRIVATE_KEY' })
    else checked.set(start, end)
  }
  return hits
}

export function findKeys(text: string): KeyHit[] {
  const hits = findBlocks(text)
  const add = (start: number, value: string, label: string): void => {
    const end = start + value.length
    if (EXAMPLE.test(value) || hits.some((h) => start < h.end && end > h.start)) return
    hits.push({ start, end, label })
  }
  for (const [label, shape] of Object.entries(KEY_SHAPES))
    for (const m of text.matchAll(new RegExp(shape.source, 'g'))) add(m.index, m[0], label)
  for (const [start, end] of webTokens(text)) add(start, text.slice(start, end), 'JWT')
  for (const m of text.matchAll(ASSIGNED)) add(m.index + m[0].length - m[2].length, m[2], m[1])
  return hits.toSorted((a, b) => a.start - b.start)
}

export interface FoundKey {
  label: string
  masked: string
}

export const MAX_CHECKED = 200_000

export function keysIn(whole: string): FoundKey[] {
  const text = whole.slice(0, MAX_CHECKED)
  const found = new Map<string, FoundKey>()
  for (const { start, end, label } of findKeys(text)) {
    const value = text.slice(start, end)
    const block = label === 'PRIVATE_KEY' || label === 'SERVICE_ACCOUNT'
    found.set(value, { label, masked: block ? '' : maskKey(value) })
  }
  const rest = whole.length > MAX_CHECKED ? [{ label: 'UNCHECKED', masked: '' }] : []
  return [...found.values(), ...rest]
}

export const maskKey = (value: string): string =>
  value.length <= 8 ? '••••' : `${value.slice(0, 4)}••••${value.slice(-2)}`

export function hideKeys(text: string): string {
  let out = ''
  let from = 0
  for (const { start, end } of findKeys(text)) {
    out += text.slice(from, start) + maskKey(text.slice(start, end))
    from = end
  }
  return out + text.slice(from)
}
