/*
 * Pure helper that finds the issues a pull request closes or mentions, from its title and description.
 * A closing keyword (close, fix or resolve with their forms) before #12, owner/repo#12 or a GitHub issue address marks
 * the issue as closed by the pull request; any other #12 or issue address is a mention. Issues of another repository
 * keep their owner/repo. Code in backticks is skipped. Each issue is listed once, closed ones first.
 */
export interface LinkedIssue {
  repo?: string
  number: number
  closes: boolean
  url?: string
}

const REF =
  /(?:\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b\s*:?\s+)?(?:([\w.-]+\/[\w.-]+))?#(\d{1,9})\b|(?:\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b\s*:?\s+)?https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d{1,9})\b/gi

const REF_AT = new RegExp(REF.source, 'iy')
const CLOSING_AT = /(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)/iy
const ISSUE_URL_AT = /https:\/\/github\.com\//iy
const REPO_CHAR = /[\w.-]/
const WORD_CHAR = /\w/

const innerReferenceStart = (text: string, at: number): boolean => {
  const char = (text[at] ?? '').toLowerCase()
  if (char === 'h') {
    ISSUE_URL_AT.lastIndex = at
    return ISSUE_URL_AT.test(text)
  }
  if (char !== 'c' && char !== 'f' && char !== 'r') return false
  if (WORD_CHAR.test(text[at - 1] ?? '')) return false
  CLOSING_AT.lastIndex = at
  if (!CLOSING_AT.exec(text)) return false
  const next = text[CLOSING_AT.lastIndex] ?? ''
  return next === ':' || /\s/.test(next)
}

function* issueReferences(text: string): Generator<RegExpExecArray> {
  let at = 0
  while (at < text.length) {
    REF_AT.lastIndex = at
    const match = REF_AT.exec(text)
    if (match) {
      yield match
      at = REF_AT.lastIndex
      continue
    }
    at += 1
    while (at < text.length && REPO_CHAR.test(text[at] ?? '') && REPO_CHAR.test(text[at - 1] ?? '')) {
      if (innerReferenceStart(text, at)) break
      at += 1
    }
  }
}

export function linkedIssues(title: string, body: string, prUrl: string): LinkedIssue[] {
  const own = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\//.exec(prUrl)?.[1]?.toLowerCase()
  const text = `${title}\n${body}`.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ')
  const found = new Map<string, LinkedIssue>()
  for (const m of issueReferences(text)) {
    const closes = Boolean(m[1] ?? m[4])
    const repoRaw = m[2] ?? m[5]
    const number = Number(m[3] ?? m[6])
    if (!number) continue
    const repo = repoRaw && repoRaw.toLowerCase() !== own ? repoRaw : undefined
    const key = `${(repo ?? own ?? '').toLowerCase()}#${number}`
    const prev = found.get(key)
    if (prev) {
      prev.closes = prev.closes || closes
      continue
    }
    const base = repo ?? own
    found.set(key, {
      ...(repo ? { repo } : {}),
      number,
      closes,
      ...(base ? { url: `https://github.com/${base}/issues/${number}` } : {})
    })
  }
  return [...found.values()].toSorted((a, b) => Number(b.closes) - Number(a.closes))
}
