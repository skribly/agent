/*
 * Tests version control identity matching, Git parsing, activity calendars, and repository discovery.
 * The tests cover GitHub, GitLab, and Gitea data mapping plus temporary authentication settings.
 *
 * Calendar cases cover a range across the end of February and 2026-10-01 being a Thursday; discovery covers a depth of 4 being out of reach.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  countByDay,
  dayKey,
  dayRange,
  dedupeCommits,
  githubNoreply,
  heatLevel,
  heatmapWeeks,
  makeIdentities,
  mapGiteaHeatmap,
  mapGithubCalendar,
  mapGitlabCalendar,
  mapGitlabEvents,
  matchesIdentity,
  mergeActivity,
  normalizeInstanceUrl,
  parseGitLog,
  streaks,
  sumLast,
  sumYear,
  tokenPageUrl
} from '../src/shared/vcs'

vi.mock('electron', () => import('./helpers/electron'))

describe('vcs — tożsamości', () => {
  const ids = makeIdentities(['Anna.Nowak@Example.com', 'anna@firma.pl', '', undefined, 'bez-malpy'], ['AnnaNowak'])

  it('dopasowuje e-maile bez względu na wielkość liter i spacje', () => {
    expect(matchesIdentity('anna.nowak@example.com', ids)).toBe(true)
    expect(matchesIdentity('  ANNA@FIRMA.PL ', ids)).toBe(true)
    expect(matchesIdentity('ktos@example.com', ids)).toBe(false)
    expect(matchesIdentity('', ids)).toBe(false)
    expect(ids.emails.has('bez-malpy')).toBe(false)
  })

  it('dopasowuje adresy noreply GitHuba po loginie (z id i bez)', () => {
    expect(matchesIdentity('5821934+annanowak@users.noreply.github.com', ids)).toBe(true)
    expect(matchesIdentity('annanowak@users.noreply.github.com', ids)).toBe(true)
    expect(matchesIdentity('123+inny@users.noreply.github.com', ids)).toBe(false)
  })

  it('buduje adresy noreply z id i loginu', () => {
    expect(githubNoreply(42, 'Octo')).toEqual(['42+octo@users.noreply.github.com', 'octo@users.noreply.github.com'])
  })
})

const line = (hash: string, date: string, email: string, subject: string) => [hash, date, email, subject].join('\x1f')

describe('vcs — git log i deduplikacja', () => {
  const ids = makeIdentities(['me@example.com'], ['me'])

  it('parsuje log i zostawia tylko moje commity', () => {
    const out = [
      line('a1', '2026-10-01T10:00:00+02:00', 'me@example.com', 'Pierwszy'),
      line('b2', '2026-10-02T10:00:00+02:00', 'obcy@example.com', 'Cudzy'),
      line('c3', '2026-10-03T23:30:00-07:00', '1+me@users.noreply.github.com', 'Z\x1fseparatorem'),
      ''
    ].join('\n')
    const commits = parseGitLog(out, '/repo', ids)
    expect(commits.map((c) => c.hash)).toEqual(['a1', 'c3'])
    expect(commits[1].subject).toBe('Z\x1fseparatorem')
    expect(commits[0].repo).toBe('/repo')
  })

  it('ten sam commit z dwóch klonów liczy się raz', () => {
    const a = parseGitLog(line('x', '2026-10-01T10:00:00Z', 'me@example.com', 's'), '/a', ids)
    const b = parseGitLog(
      [
        line('x', '2026-10-01T10:00:00Z', 'me@example.com', 's'),
        line('y', '2026-10-02T10:00:00Z', 'me@example.com', 't')
      ].join('\n'),
      '/b',
      ids
    )
    const all = dedupeCommits([...a, ...b])
    expect(all.map((c) => `${c.hash}@${c.repo}`)).toEqual(['x@/a', 'y@/b'])
  })
})

const daysOf = (totals: number[]) =>
  totals.map((total, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, total }))

describe('vcs — kalendarz', () => {
  it('dayRange: kolejne dni lokalne, ostatni to „end”', () => {
    const days = dayRange(new Date(2026, 2, 1, 0, 30), 3)
    expect(days).toEqual(['2026-02-27', '2026-02-28', '2026-03-01'])
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })

  it('łączy źródła: max(lokalne, suma platform), z rozbiciem na źródła', () => {
    const days = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04']
    const local = countByDay(['2026-10-01', '2026-10-01', '2026-10-01', '2026-10-03'])
    const merged = mergeActivity(days, local, [
      {
        id: 'gh',
        days: new Map([
          ['2026-10-01', 2],
          ['2026-10-02', 4]
        ])
      },
      {
        id: 'gl',
        days: new Map([
          ['2026-10-02', 1],
          ['2026-10-03', 5]
        ])
      }
    ])
    expect(merged.map((d) => d.total)).toEqual([3, 5, 5, 0])
    expect(merged[1].counts).toEqual({ gh: 4, gl: 1 })
    expect(merged[0].counts).toEqual({ local: 3, gh: 2 })
    expect(merged[3].counts).toEqual({})
  })

  it('serie: bieżąca liczy się do wczoraj, gdy dziś jeszcze nic', () => {
    expect(streaks(daysOf([1, 1, 0, 1, 1, 1, 0]))).toEqual({ current: 3, longest: 3 })
    expect(streaks(daysOf([1, 0, 1, 1]))).toEqual({ current: 2, longest: 2 })
    expect(streaks(daysOf([0, 0]))).toEqual({ current: 0, longest: 0 })
    expect(streaks([])).toEqual({ current: 0, longest: 0 })
  })

  it('sumy: ostatnie n dni i bieżący rok', () => {
    const days = [
      { date: '2025-12-31', total: 4 },
      { date: '2026-01-01', total: 2 },
      { date: '2026-01-02', total: 3 }
    ]
    expect(sumLast(days, 2)).toBe(5)
    expect(sumYear(days)).toBe(5)
  })

  it('heatmapa: tygodnie od poniedziałku, puste komórki przed i po', () => {
    const days = dayRange(new Date(2026, 9, 7), 7).map((date) => ({ date }))
    const weeks = heatmapWeeks(days)
    expect(weeks).toHaveLength(2)
    expect(weeks[0].slice(0, 3)).toEqual([null, null, null])
    expect(weeks[0][3]?.date).toBe('2026-10-01')
    expect(weeks[1][2]?.date).toBe('2026-10-07')
    expect(weeks[1].slice(3)).toEqual([null, null, null, null])
    expect(heatmapWeeks([])).toEqual([])
  })

  it('poziomy koloru', () => {
    expect([0, 1, 3, 6, 10].map((n) => heatLevel(n, 10))).toEqual([0, 1, 2, 3, 4])
    expect(heatLevel(5, 0)).toBe(0)
  })
})

const t = (y: number, m: number, d: number, h: number) => new Date(y, m - 1, d, h).getTime() / 1000

describe('vcs — odpowiedzi platform', () => {
  it('GitHub GraphQL: kalendarz wkładów viewer → mapa dni (bez zer)', () => {
    const json = {
      data: {
        viewer: {
          contributionsCollection: {
            contributionCalendar: {
              totalContributions: 7,
              weeks: [
                {
                  contributionDays: [
                    { date: '2026-10-04', contributionCount: 0 },
                    { date: '2026-10-05', contributionCount: 3 }
                  ]
                },
                { contributionDays: [{ date: '2026-10-11', contributionCount: 4 }] }
              ]
            }
          }
        }
      }
    }
    expect([...mapGithubCalendar(json)]).toEqual([
      ['2026-10-05', 3],
      ['2026-10-11', 4]
    ])
  })

  it('GitHub GraphQL: błąd z odpowiedzi trafia do komunikatu', () => {
    expect(() => mapGithubCalendar({ errors: [{ message: 'Bad credentials' }] })).toThrow(/Bad credentials/)
    expect(() => mapGithubCalendar({})).toThrow(/kalendarza/)
  })

  it('GitLab: zdarzenia i calendar.json', () => {
    expect([
      ...mapGitlabEvents([
        { created_at: '2026-10-01T08:00:00.000Z' },
        { created_at: '2026-10-01T09:00:00.000Z' },
        { created_at: '2026-10-02T09:00:00.000Z' },
        {}
      ])
    ]).toEqual([
      ['2026-10-01', 2],
      ['2026-10-02', 1]
    ])
    expect([...mapGitlabCalendar({ '2026-10-01': 3, '2026-10-02': 0 })]).toEqual([['2026-10-01', 3]])
  })

  it('Gitea: heatmapa z timestampów sumuje się do dni', () => {
    expect([
      ...mapGiteaHeatmap([
        { timestamp: t(2026, 10, 1, 9), contributions: 2 },
        { timestamp: t(2026, 10, 1, 15), contributions: 1 }
      ])
    ]).toEqual([['2026-10-01', 3]])
  })
})

describe('vcs — adresy', () => {
  it('normalizuje adres instancji', () => {
    expect(normalizeInstanceUrl('github')).toBe('https://github.com')
    expect(normalizeInstanceUrl('github', 'https://api.github.com/')).toBe('https://github.com')
    expect(normalizeInstanceUrl('gitlab', 'gitlab.firma.pl/')).toBe('https://gitlab.firma.pl')
    expect(normalizeInstanceUrl('gitea', '')).toBe('')
  })

  it('strony tokenów z uzupełnionymi zakresami', () => {
    expect(tokenPageUrl('github')).toBe(
      'https://github.com/settings/tokens/new?scopes=repo,read:user,user:email&description=Skribly'
    )
    expect(tokenPageUrl('gitlab', 'https://git.firma.pl')).toBe(
      'https://git.firma.pl/-/user_settings/personal_access_tokens?name=Skribly&scopes=read_api,read_user,read_repository'
    )
    expect(tokenPageUrl('gitea')).toBeUndefined()
  })
})

describe('vcs — proces główny', () => {
  it('token do klonowania tylko w zmiennych GIT_CONFIG_* procesu, zawężony do hosta', async () => {
    const { transientAuthEnv } = await import('../src/main/services/vcs')
    const env = transientAuthEnv('https://github.com/firma/tablica.git', 'x-access-token', 'ghp_secret')
    expect(env.GIT_CONFIG_COUNT).toBe('1')
    expect(env.GIT_CONFIG_KEY_0).toBe('http.https://github.com/.extraHeader')
    expect(env.GIT_CONFIG_VALUE_0).toBe(
      `Authorization: Basic ${Buffer.from('x-access-token:ghp_secret').toString('base64')}`
    )
    expect(env.GIT_TERMINAL_PROMPT).toBe('0')
    expect(JSON.stringify(env)).not.toContain('ghp_secret')
  })

  it('znajduje repozytoria do głębokości 3, bez wchodzenia w repozytoria i node_modules', async () => {
    const { discoverRepos } = await import('../src/main/services/activity')
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-vcs-'))
    const mk = (...p: string[]) => fs.mkdirSync(path.join(root, ...p), { recursive: true })
    mk('a', '.git')
    mk('a', 'nested', '.git')
    mk('grupa', 'b', '.git')
    mk('x', 'y', 'z', 'c', '.git')
    mk('node_modules', 'pkg', '.git')
    fs.mkdirSync(path.join(root, 'grupa', 'wt'), { recursive: true })
    fs.writeFileSync(path.join(root, 'grupa', 'wt', '.git'), 'gitdir: /elsewhere')
    try {
      const found = (await discoverRepos([root])).map((p) => path.relative(root, p)).toSorted()
      expect(found).toEqual(['a', path.join('grupa', 'b'), path.join('grupa', 'wt')])
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
