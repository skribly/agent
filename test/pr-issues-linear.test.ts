/*
 * Pull requests find linked issues without reading the same word again from every character.
 */
import { describe, expect, it } from 'vitest'
import { type LinkedIssue, linkedIssues } from '../src/shared/pr-issues'

const REF =
  /(?:\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b\s*:?\s+)?(?:([\w.-]+\/[\w.-]+))?#(\d{1,9})\b|(?:\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b\s*:?\s+)?https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d{1,9})\b/gi

const earlier = (title: string, body: string, prUrl: string): LinkedIssue[] => {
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

const PR = 'https://github.com/owner/repo/pull/5'

describe('linked issues of pull requests', () => {
  it('finds the same issues as the earlier search', () => {
    const parts = [
      'a',
      '-',
      '/',
      '#',
      '1',
      '2',
      ' ',
      'fix',
      'FIXES',
      'closes',
      'resolved',
      ':',
      'https://github.com/',
      'HTTPS://GITHUB.COM/',
      '/issues/',
      '.',
      '_',
      '\n',
      '`',
      'İ'
    ]
    let seed = 139
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 5000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(linkedIssues('', text, PR)).toEqual(earlier('', text, PR))
    }
    expect(linkedIssues('Fixes #12', 'See other/project#3', PR).map((issue) => [issue.number, issue.closes])).toEqual([
      [12, true],
      [3, false]
    ])
  })

  it('reads a long word without starting again at every character', () => {
    const started = Date.now()
    expect(linkedIssues('', `${'a'.repeat(100_000)} #7`, PR).map((issue) => issue.number)).toEqual([7])
    expect(linkedIssues('', `${'fix-'.repeat(25_000)} #8`, PR).map((issue) => issue.number)).toEqual([8])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
