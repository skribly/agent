/*
 * Finds API keys and tokens in a text by the shape their services give them, and masks a value for display. The audit
 * rules use the same shapes. A line such as `SOME_API_KEY=value` counts as well, whatever the value looks like; examples
 * and references to a variable do not.
 */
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
  HUGGINGFACE: /\bhf_[A-Za-z0-9]{30,}\b/,
  JWT: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/
} as const

export interface KeyHit {
  start: number
  end: number
  label: string
}

const ASSIGNED =
  /\b([A-Z][A-Z0-9_]{0,60}?(?:KEY|TOKEN|SECRET|PASSWORD))["']?\s*[=:]\s*["']?([^\s"'`$<{(][^\s"'`,;]{15,})/g
const EXAMPLE = /example|placeholder|changeme|your[_-]|xxxx|\*{3}|•{3}/i

export function findKeys(text: string): KeyHit[] {
  const hits: KeyHit[] = []
  const add = (start: number, value: string, label: string): void => {
    const end = start + value.length
    if (EXAMPLE.test(value) || hits.some((h) => start < h.end && end > h.start)) return
    hits.push({ start, end, label })
  }
  for (const [label, shape] of Object.entries(KEY_SHAPES))
    for (const m of text.matchAll(new RegExp(shape.source, 'g'))) add(m.index, m[0], label)
  for (const m of text.matchAll(ASSIGNED)) add(m.index + m[0].length - m[2].length, m[2], m[1])
  return hits.toSorted((a, b) => a.start - b.start)
}

export const maskKey = (value: string): string =>
  value.length <= 8 ? '••••' : `${value.slice(0, 4)}••••${value.slice(-2)}`
