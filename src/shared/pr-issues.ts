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

export function linkedIssues(title: string, body: string, prUrl: string): LinkedIssue[] {
  const own = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\//.exec(prUrl)?.[1]?.toLowerCase()
  const text = `${title}\n${body}`.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ')
  const found = new Map<string, LinkedIssue>()
  for (const m of text.matchAll(REF)) {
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
