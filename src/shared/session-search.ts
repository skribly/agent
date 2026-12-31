/*
 * Searches the message text by exact phrase, words and trigrams, across the messages
 * of every stored agent session, returning ranked sessions with matched snippets.
 */

export interface SearchableMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  text: string
  at: number
}

export interface SearchableSession {
  id: string
  title: string
  project?: string
  branch?: string
  updatedAt: number
  messages: readonly SearchableMessage[]
}

export interface SessionSearchMatch {
  sessionId: string
  title: string
  score: number
  matchKind: 'exact' | 'similar'
  messageId: string
  role: SearchableMessage['role']
  snippet: string
  matchedTerms: string[]
}

export interface SessionSearchOptions {
  limit?: number
  minScore?: number
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'have',
  'are',
  'was',
  'were',
  'not',
  'but',
  'jak',
  'dla',
  'nie',
  'jest',
  'oraz',
  'sie'
])

function normaliseText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function tokenise(value: string): string[] {
  const tokens = normaliseText(value).match(/[a-z0-9_]{2,}/g) ?? []
  const result: string[] = []
  for (const token of tokens) {
    if (!STOP_WORDS.has(token)) result.push(token)
  }
  return result
}

function trigrams(value: string): Set<string> {
  const clean = normaliseText(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const out = new Set<string>()
  if (clean.length < 3) {
    if (clean) out.add(clean)
    return out
  }
  for (let i = 0; i <= clean.length - 3; i += 1) {
    out.add(clean.slice(i, i + 3))
  }
  return out
}

function trigramSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let intersection = 0
  for (const gram of a) {
    if (b.has(gram)) intersection += 1
  }
  return (2 * intersection) / (a.size + b.size)
}

function buildSnippet(text: string, needle: string, radius = 64): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= radius * 2) return clean
  const idx = normaliseText(clean).indexOf(normaliseText(needle))
  if (idx < 0) return `${clean.slice(0, radius * 2).trimEnd()}…`
  const start = Math.max(0, idx - radius)
  const end = Math.min(clean.length, idx + needle.length + radius)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < clean.length ? '…' : ''
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`
}

export function searchSessionMessages(
  sessions: readonly SearchableSession[],
  rawQuery: string,
  options?: SessionSearchOptions
): SessionSearchMatch[] {
  const query = rawQuery.trim()
  if (!query) return []

  const normQuery = normaliseText(query)
  const queryTokens = [...new Set(tokenise(query))]
  const queryGrams = trigrams(query)
  const limit = Math.max(1, options?.limit ?? 20)
  const minScore = options?.minScore ?? 0.15

  const matches: SessionSearchMatch[] = []

  for (const session of sessions) {
    let best: SessionSearchMatch | undefined
    const titleNorm = normaliseText(`${session.title} ${session.project ?? ''} ${session.branch ?? ''}`)
    const titleBonus = titleNorm.includes(normQuery) ? 0.25 : 0

    for (const message of session.messages) {
      const msgNorm = normaliseText(message.text)
      if (!msgNorm) continue

      const exactHit = msgNorm.includes(normQuery)
      const msgTokens = new Set(tokenise(message.text))
      const matchedTerms: string[] = []
      for (const token of queryTokens) {
        if (msgTokens.has(token) || msgNorm.includes(token)) {
          matchedTerms.push(token)
        }
      }

      const tokenScore = queryTokens.length > 0 ? matchedTerms.length / queryTokens.length : 0
      const gramScore = trigramSimilarity(queryGrams, trigrams(message.text))
      const score = Number(((exactHit ? 1 : 0) + tokenScore * 0.75 + gramScore * 0.45 + titleBonus).toFixed(4))

      if (score < minScore) continue
      if (!best || score > best.score) {
        best = {
          sessionId: session.id,
          title: session.title,
          score,
          matchKind: exactHit ? 'exact' : 'similar',
          messageId: message.id,
          role: message.role,
          snippet: buildSnippet(message.text, matchedTerms[0] ?? query),
          matchedTerms
        }
      }
    }

    if (best) matches.push(best)
  }

  return matches
    .toSorted((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return a.sessionId.localeCompare(b.sessionId)
    })
    .slice(0, limit)
}
