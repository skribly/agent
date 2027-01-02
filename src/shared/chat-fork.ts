/*
 * Pure helpers for forking a chat from a chosen message: a new session keeps
 * the earlier turns, including that message, and the original chat is unchanged.
 * forkTitle marks a copied chat or pipeline with a suffix in the interface
 * language and recognises copies made in Polish or another language.
 */
export interface ForkMessage {
  role: 'user' | 'agent' | 'tool' | 'error'
  text: string
  head?: string
}

export interface ForkTitleWords {
  copy?: string
  fallback?: string
  known?: readonly string[]
}

export const KNOWN_COPY_WORDS: readonly string[] = [
  'kopia',
  'copy',
  'kopie',
  'copia',
  'copie',
  'cópia',
  'копія',
  'コピー',
  '副本',
  'نسخة'
]

const PARENS = ['()', '（）'] as const

export function forkMessages(messages: ForkMessage[], index: number): ForkMessage[] | undefined {
  if (index < 0 || index >= messages.length) return undefined
  const copy = messages.slice(0, index + 1).filter((m) => m.text.trim() || m.role === 'user')
  return copy.length ? copy : undefined
}

function stripCopySuffix(title: string, words: readonly string[]): string {
  const trimmed = title.trimEnd()
  for (const raw of words) {
    const word = raw.trim().toLowerCase()
    if (!word) continue
    for (const pair of PARENS) {
      const suffix = `${pair[0]}${word}${pair[1]}`
      const start = trimmed.length - suffix.length
      if (start > 0 && trimmed.slice(start).toLowerCase() === suffix) {
        const before = trimmed.slice(0, start).trimEnd()
        if (before.length < start) return before
      }
    }
  }
  return title
}

export function forkTitle(title: string, words: ForkTitleWords = {}): string {
  const copy = words.copy?.trim() || 'kopia'
  const fallback = words.fallback?.trim() || 'Kopia'
  const rest = stripCopySuffix(title, [copy, ...KNOWN_COPY_WORDS, ...(words.known ?? [])])
  const base = rest.trim() || title.trim()
  return base ? `${base} (${copy})` : fallback
}
