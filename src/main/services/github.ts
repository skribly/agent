/*
 * Integrates projects with the GitHub CLI and pull request and issue workflows, including a snapshot for watching
 * a PR. It detects GitHub repository information, lists and reads pull requests, publishes a local repository
 * after a confirmation, and performs authenticated repository, issue and PR operations. A pull request number must be a
 * positive whole number and a new base a plain branch name (prNumber, baseBranch), checked before gh runs, so a stray
 * value from the window never reaches the command line as a flag; a stack is checked whole before its first merge. It
 * also reads the diff of a pull request for an agent-written review tour, with the same number check.
 */
import type { GhInfo, PrCurrent, PrResult, PrTextDraft } from '@shared/types'
import {
  mergeFlag,
  parsePrDetail,
  parsePrList,
  reviewFlag,
  type PrMergeMethod,
  type PrReviewKind,
  type PullRequestDetail,
  type PullRequestSummary
} from '@shared/pull-request'
import { parseIssue, parseIssueList, type IssueListState, type RepoIssue } from '@shared/github-issues'
import { parsePrRef, parsePrSnapshot, type PrWatchSnapshot } from '@shared/pr-watch'
import { run, which } from '../env'
import { stripTrailers } from './commit'
import { guard } from './network'
import { getProject } from './projects'

const GH_ENV = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' }

async function originUrl(projectId?: string): Promise<string | undefined> {
  if (!projectId) return undefined
  const r = await run('git', ['remote', 'get-url', 'origin'], { cwd: getProject(projectId).path })
  const url = r.code === 0 ? r.stdout.trim() : ''
  return url || undefined
}

export async function ghInfo(projectId?: string): Promise<GhInfo> {
  const origin = await originUrl(projectId)
  const remote = origin ? /github/i.test(origin) : false
  const gh = which('gh')
  if (!gh) return { installed: false, authenticated: false, remote, origin, install: 'https://cli.github.com' }
  guard('pull-requests')
  const auth = await run(gh, ['auth', 'status'], { timeout: 15_000, env: GH_ENV })
  const text = `${auth.stdout}\n${auth.stderr}`
  const user = /account (\S+)/.exec(text)?.[1] || /Logged in to \S+ as (\S+)/.exec(text)?.[1]
  return { installed: true, authenticated: auth.code === 0, user, remote, origin, install: 'https://cli.github.com' }
}

const URL_RE = /https:\/\/\S+\/pull\/\d+/

export async function ghPrView(projectId: string): Promise<string | null> {
  const gh = which('gh')
  if (!gh) return null
  guard('pull-requests')
  const r = await run(gh, ['pr', 'view', '--json', 'url,state', '-q', 'select(.state == "OPEN") | .url'], {
    cwd: getProject(projectId).path,
    timeout: 20_000,
    env: GH_ENV
  })
  return r.code === 0 ? URL_RE.exec(r.stdout)?.[0] || null : null
}

export interface PrSnapshot {
  number: number
  title: string
  state: string
  url: string
  updatedAt?: string
  branch?: string
  project: string
  projectId: string
}

export async function ghPrState(projectId: string): Promise<PrSnapshot | null> {
  const gh = which('gh')
  if (!gh) return null
  guard('pull-requests')
  const project = getProject(projectId)
  const r = await run(gh, ['pr', 'view', '--json', 'number,title,state,url,updatedAt,headRefName'], {
    cwd: project.path,
    timeout: 20_000,
    env: GH_ENV
  })
  if (r.code !== 0) return null
  try {
    const body = JSON.parse(r.stdout) as {
      number?: unknown
      title?: unknown
      state?: unknown
      url?: unknown
      updatedAt?: unknown
      headRefName?: unknown
    }
    if (typeof body.number !== 'number' || typeof body.url !== 'string') return null
    return {
      number: body.number,
      title: typeof body.title === 'string' ? body.title : '',
      state: typeof body.state === 'string' ? body.state : 'OPEN',
      url: body.url,
      updatedAt: typeof body.updatedAt === 'string' ? body.updatedAt : undefined,
      branch: typeof body.headRefName === 'string' ? body.headRefName : undefined,
      project: project.name,
      projectId
    }
  } catch {
    return null
  }
}

export async function ghPrDraft(projectId: string): Promise<PrTextDraft> {
  const project = getProject(projectId)
  const cwd = project.path
  const log = await run('git', ['log', '-1', '--format=%s%n%n%b'], { cwd })
  if (log.code !== 0) throw new Error(log.stderr.trim() || 'Brak commitów.')
  const [title, ...rest] = stripTrailers(log.stdout).split('\n')
  return { title: (title ?? '').trim(), body: rest.join('\n').trim() }
}

export async function ghPrLog(projectId: string): Promise<{ branch: string; base: string; log: string }> {
  const project = getProject(projectId)
  const cwd = project.path
  const base = project.config.baseBranch || 'develop'
  const branchRun = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd })
  const branch = branchRun.stdout.trim()
  const ranged = await run('git', ['log', `${base}..HEAD`, '--no-merges', '--format=%s%n%n%b%n---'], { cwd })
  let log = ranged.code === 0 ? ranged.stdout.trim() : ''
  if (!log) {
    const last = await run('git', ['log', '-5', '--no-merges', '--format=%s%n%n%b%n---'], { cwd })
    log = last.stdout.trim()
  }
  return { branch, base, log }
}

const optionalText = (value: unknown): boolean => value === undefined || value === null || typeof value === 'string'

export async function ghPrCreate(projectId: string, title?: string, body?: string, draft?: boolean): Promise<PrResult> {
  if (!optionalText(title) || !optionalText(body)) throw new Error('Niepoprawny tekst pull requesta.')
  const gh = which('gh')
  if (!gh) throw new Error('Brak GitHub CLI. Zainstaluj z https://cli.github.com, potem `gh auth login`.')
  guard('pull-requests')
  const project = getProject(projectId)
  const cwd = project.path
  const text = title && title.trim() ? { title: title.trim(), body: (body ?? '').trim() } : await ghPrDraft(projectId)
  if (!text.title) throw new Error('Brak tytułu pull requesta.')
  const args = ['pr', 'create', '--title', text.title, '--body', text.body || text.title]
  if (draft) args.push('--draft')
  if (project.config.baseBranch) args.push('--base', project.config.baseBranch)
  const r = await run(gh, args, { cwd, timeout: 60_000, env: GH_ENV })
  const out = `${r.stdout}
${r.stderr}`
  const url = URL_RE.exec(out)?.[0]
  if (r.code === 0 && url) return { url, created: true }
  if (url && /already exists/i.test(out)) return { url, created: false }
  if (/auth login|not logged/i.test(out))
    throw new Error('GitHub CLI nie jest zalogowany. Uruchom w terminalu: gh auth login')
  throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się utworzyć pull requesta.')
}

export async function ghPrCurrent(projectId: string): Promise<PrCurrent | null> {
  const gh = which('gh')
  if (!gh) return null
  guard('pull-requests')
  const r = await run(gh, ['pr', 'view', '--json', 'url,state,title,body,isDraft'], {
    cwd: getProject(projectId).path,
    timeout: 20_000,
    env: GH_ENV
  })
  if (r.code !== 0) return null
  const data = readJson(r.stdout) as
    { url?: unknown; state?: unknown; title?: unknown; body?: unknown; isDraft?: unknown } | undefined
  if (!data || data.state !== 'OPEN' || typeof data.url !== 'string' || !URL_RE.test(data.url)) return null
  return {
    url: data.url,
    title: typeof data.title === 'string' ? data.title : '',
    body: typeof data.body === 'string' ? data.body : '',
    draft: data.isDraft === true
  }
}

export async function ghPrAmend(projectId: string, text: { title: string; body: string }): Promise<void> {
  const title = text.title.trim()
  if (!title) throw new Error('Brak tytułu pull requesta.')
  guard('pull-requests')
  const r = await run(ghBin(), ['pr', 'edit', '--title', title, '--body', text.body.trim() || title], {
    cwd: getProject(projectId).path,
    timeout: 60_000,
    env: GH_ENV
  })
  if (r.code !== 0) throw new Error(r.stderr.trim() || 'Nie udało się zmienić pull requesta.')
}

export async function ghPrReady(projectId: string): Promise<void> {
  guard('pull-requests')
  const r = await run(ghBin(), ['pr', 'ready'], { cwd: getProject(projectId).path, timeout: 60_000, env: GH_ENV })
  if (r.code !== 0) throw new Error(r.stderr.trim() || 'Nie udało się oznaczyć pull requesta jako gotowego.')
}

const LIST_FIELDS =
  'number,title,state,author,headRefName,baseRefName,url,isDraft,reviewDecision,statusCheckRollup,updatedAt,autoMergeRequest'
const VIEW_FIELDS = `${LIST_FIELDS},body,additions,deletions,files,mergeable`

const readJson = (stdout: string): unknown => {
  try {
    return JSON.parse(stdout) as unknown
  } catch {
    return undefined
  }
}

export const prNumber = (n: unknown): string => {
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) throw new Error('Niepoprawny numer pull requesta.')
  return String(n)
}

const BAD_BRANCH = /[\s~^:?*[\\]|\.\.|@\{|^-|^\/|\/$|\.lock$/

export const baseBranch = (name: unknown): string => {
  if (typeof name !== 'string' || !name || name.length > 255 || BAD_BRANCH.test(name))
    throw new Error('Niepoprawna nazwa gałęzi bazowej.')
  return name
}

const ghBin = (): string => {
  const gh = which('gh')
  if (!gh) throw new Error('Brak GitHub CLI. Zainstaluj z https://cli.github.com, potem `gh auth login`.')
  return gh
}

export async function ghPrList(projectId: string): Promise<PullRequestSummary[]> {
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['pr', 'list', '--state', 'open', '--limit', '50', '--json', LIST_FIELDS], {
    cwd: getProject(projectId).path,
    timeout: 30_000,
    env: GH_ENV
  })
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się wczytać listy pull requestów.')
  return parsePrList(readJson(r.stdout) ?? [])
}

export async function ghPrDiff(projectId: string, number: number): Promise<string> {
  const n = prNumber(number)
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['pr', 'diff', n], {
    cwd: getProject(projectId).path,
    timeout: 60_000,
    env: GH_ENV
  })
  if (r.code !== 0) throw new Error(r.stderr.trim() || 'Nie udało się pobrać zmian pull requesta.')
  return r.stdout
}

export async function ghPrGet(projectId: string, number: number): Promise<PullRequestDetail> {
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['pr', 'view', prNumber(number), '--json', VIEW_FIELDS], {
    cwd: getProject(projectId).path,
    timeout: 30_000,
    env: GH_ENV
  })
  const detail = r.code === 0 ? parsePrDetail(readJson(r.stdout)) : undefined
  if (!detail) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się wczytać pull requesta.')
  return detail
}

export async function ghPrReview(projectId: string, number: number, kind: PrReviewKind, body?: string): Promise<void> {
  const gh = ghBin()
  guard('pull-requests')
  const flag = reviewFlag(kind)
  const args = ['pr', 'review', prNumber(number), flag]
  const text = typeof body === 'string' ? body.trim() : ''
  if (text) args.push('--body', text)
  const r = await run(gh, args, { cwd: getProject(projectId).path, timeout: 30_000, env: GH_ENV })
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się wysłać recenzji.')
}

export async function ghPrMerge(
  projectId: string,
  number: number,
  method: PrMergeMethod,
  deleteBranch = false
): Promise<string | undefined> {
  const gh = ghBin()
  guard('pull-requests')
  const flag = mergeFlag(method)
  const args = ['pr', 'merge', prNumber(number), flag]
  if (deleteBranch) args.push('--delete-branch')
  const r = await run(gh, args, { cwd: getProject(projectId).path, timeout: 60_000, env: GH_ENV })
  const out = `${r.stdout}
${r.stderr}`
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się zmergować pull requesta.')
  return URL_RE.exec(out)?.[0]
}

export async function ghPrCheckout(projectId: string, number: number): Promise<void> {
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['pr', 'checkout', prNumber(number)], {
    cwd: getProject(projectId).path,
    timeout: 30_000,
    env: GH_ENV
  })
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się pobrać gałęzi pull requesta.')
}

export async function ghPrAutoMerge(
  projectId: string,
  number: number,
  enable: boolean,
  method: PrMergeMethod = 'squash'
): Promise<void> {
  const gh = ghBin()
  guard('pull-requests')
  const args = enable
    ? ['pr', 'merge', prNumber(number), '--auto', mergeFlag(method)]
    : ['pr', 'merge', prNumber(number), '--disable-auto']
  const r = await run(gh, args, { cwd: getProject(projectId).path, timeout: 30_000, env: GH_ENV })
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się zmienić auto-merge.')
}

export async function ghPrRevert(projectId: string, number: number): Promise<string | undefined> {
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['pr', 'revert', prNumber(number)], {
    cwd: getProject(projectId).path,
    timeout: 60_000,
    env: GH_ENV
  })
  const out = `${r.stdout}\n${r.stderr}`
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się cofnąć pull requesta.')
  return URL_RE.exec(out)?.[0]
}

export async function ghPrListMerged(projectId: string): Promise<PullRequestSummary[]> {
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['pr', 'list', '--state', 'merged', '--limit', '10', '--json', LIST_FIELDS], {
    cwd: getProject(projectId).path,
    timeout: 30_000,
    env: GH_ENV
  })
  if (r.code !== 0)
    throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się wczytać zmergowanych pull requestów.')
  return parsePrList(readJson(r.stdout) ?? [])
}

export async function ghPrSetBase(projectId: string, number: number, base: string): Promise<void> {
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['pr', 'edit', prNumber(number), '--base', baseBranch(base)], {
    cwd: getProject(projectId).path,
    timeout: 30_000,
    env: GH_ENV
  })
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się zmienić bazy pull requesta.')
}

export async function ghPrRebase(projectId: string, number: number): Promise<void> {
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['pr', 'rebase', prNumber(number)], {
    cwd: getProject(projectId).path,
    timeout: 120_000,
    env: GH_ENV
  })
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się zrobić rebase pull requesta.')
}

export async function ghPrMergeStack(
  projectId: string,
  numbers: number[],
  method: PrMergeMethod,
  base: string
): Promise<void> {
  if (!Array.isArray(numbers)) throw new Error('Niepoprawny numer pull requesta.')
  if (!numbers.length) return
  numbers.forEach(prNumber)
  baseBranch(base)
  const mergeNext = async (i: number): Promise<void> => {
    const current = numbers[i]
    if (current === undefined) return
    await ghPrMerge(projectId, current, method, true)
    const next = numbers[i + 1]
    if (next === undefined) return
    await ghPrSetBase(projectId, next, base)
    await ghPrRebase(projectId, next)
    await mergeNext(i + 1)
  }
  await mergeNext(0)
}

export async function ghPrRebaseStack(projectId: string, numbers: number[]): Promise<void> {
  if (!Array.isArray(numbers)) throw new Error('Niepoprawny numer pull requesta.')
  numbers.forEach(prNumber)
  const rebaseNext = async (i: number): Promise<void> => {
    const current = numbers[i]
    if (current === undefined) return
    await ghPrRebase(projectId, current)
    await rebaseNext(i + 1)
  }
  await rebaseNext(0)
}

const REPO_URL_RE = /https:\/\/github\.com\/\S+/

export async function ghRepoPublish(
  projectId: string,
  opts: { name?: string; visibility: 'private' | 'public'; push?: boolean }
): Promise<{ url: string }> {
  const gh = which('gh')
  if (!gh) throw new Error('Brak GitHub CLI. Zainstaluj z https://cli.github.com, potem `gh auth login`.')
  guard('pull-requests')
  const project = getProject(projectId)
  if (await originUrl(projectId)) throw new Error('To repozytorium ma już zdalne origin.')
  const name = (opts.name ?? project.name).trim()
  if (!name) throw new Error('Nazwa repozytorium jest wymagana.')
  const args = [
    'repo',
    'create',
    name,
    '--source=.',
    '--remote=origin',
    opts.visibility === 'public' ? '--public' : '--private'
  ]
  if (opts.push) args.push('--push')
  const r = await run(gh, args, { cwd: project.path, timeout: 60_000, env: GH_ENV })
  const out = `${r.stdout}\n${r.stderr}`
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się opublikować repozytorium.')
  const url = REPO_URL_RE.exec(out)?.[0]
  if (!url) throw new Error('Repozytorium utworzono, ale GitHub CLI nie podał adresu.')
  return { url }
}

function issueCwd(projectId: string): string {
  return getProject(projectId).path
}

function issueFailed(r: { code: number; stdout: string; stderr: string }, fallback: string): Error {
  const out = `${r.stderr}\n${r.stdout}`
  if (/auth login|not logged/i.test(out))
    return new Error('GitHub CLI nie jest zalogowany. Uruchom w terminalu: gh auth login')
  return new Error(r.stderr.trim() || r.stdout.trim() || fallback)
}

export async function ghIssueList(projectId: string, state: IssueListState = 'open'): Promise<RepoIssue[]> {
  const gh = ghBin()
  guard('pull-requests')
  const allowed: IssueListState[] = ['open', 'closed', 'all']
  const filter = allowed.includes(state) ? state : 'open'
  const r = await run(
    gh,
    ['issue', 'list', '--state', filter, '--limit', '50', '--json', 'number,title,state,updatedAt,author,labels,url'],
    { cwd: issueCwd(projectId), timeout: 30_000, env: GH_ENV }
  )
  if (r.code !== 0) throw issueFailed(r, 'Nie udało się pobrać zgłoszeń.')
  try {
    return parseIssueList(JSON.parse(r.stdout) as unknown)
  } catch {
    throw new Error('GitHub CLI zwrócił nieczytelną listę zgłoszeń.')
  }
}

export async function ghIssueView(projectId: string, number: number): Promise<RepoIssue> {
  if (!Number.isInteger(number) || number <= 0) throw new Error('Niepoprawny numer zgłoszenia.')
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(
    gh,
    [
      'issue',
      'view',
      String(number),
      '--comments',
      '--json',
      'number,title,state,body,updatedAt,author,labels,url,comments'
    ],
    { cwd: issueCwd(projectId), timeout: 30_000, env: GH_ENV }
  )
  if (r.code !== 0) throw issueFailed(r, 'Nie udało się otworzyć zgłoszenia.')
  let issue: RepoIssue | undefined
  try {
    issue = parseIssue(JSON.parse(r.stdout) as unknown)
  } catch {
    issue = undefined
  }
  if (issue) return issue
  throw new Error('GitHub CLI zwrócił nieczytelne zgłoszenie.')
}

export async function ghIssueComment(projectId: string, number: number, body: string): Promise<void> {
  if (!Number.isInteger(number) || number <= 0) throw new Error('Niepoprawny numer zgłoszenia.')
  const text = body.trim()
  if (!text) throw new Error('Komentarz jest pusty.')
  if (text.length > 8000) throw new Error('Komentarz jest za długi.')
  const gh = ghBin()
  guard('pull-requests')
  const r = await run(gh, ['issue', 'comment', String(number), '--body', text], {
    cwd: issueCwd(projectId),
    timeout: 30_000,
    env: GH_ENV
  })
  if (r.code !== 0) throw issueFailed(r, 'Nie udało się dodać komentarza.')
}

export async function ghPrSnapshot(projectId: string, ref: string): Promise<PrWatchSnapshot> {
  const parsed = parsePrRef(ref)
  if (!parsed) throw new Error('Niepoprawny numer albo odnośnik pull requesta.')
  const gh = which('gh')
  if (!gh) throw new Error('Brak GitHub CLI. Zainstaluj z https://cli.github.com, potem `gh auth login`.')
  guard('pull-requests')
  const r = await run(gh, ['pr', 'view', parsed, '--json', 'number,title,state,url,updatedAt'], {
    cwd: getProject(projectId).path,
    timeout: 30_000,
    env: GH_ENV
  })
  if (r.code !== 0) {
    const out = `${r.stderr}\n${r.stdout}`
    if (/auth login|not logged/i.test(out))
      throw new Error('GitHub CLI nie jest zalogowany. Uruchom w terminalu: gh auth login')
    throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się odczytać pull requesta.')
  }
  let snapshot: PrWatchSnapshot | undefined
  try {
    snapshot = parsePrSnapshot(JSON.parse(r.stdout) as unknown)
  } catch {
    snapshot = undefined
  }
  if (snapshot) return snapshot
  throw new Error('GitHub CLI zwrócił nieczytelny pull request.')
}

const PROTECTED_BRANCHES = new Set(['main', 'master', 'develop'])

export async function ghPrCreateDraft(
  projectId: string,
  opts: { title: string; body: string }
): Promise<{ url: string; branch: string }> {
  const gh = which('gh')
  if (!gh) throw new Error('Brak GitHub CLI. Zainstaluj z https://cli.github.com, potem `gh auth login`.')
  guard('pull-requests')
  const project = getProject(projectId)
  const cwd = project.path
  const branch = (await run('git', ['branch', '--show-current'], { cwd })).stdout.trim()
  if (!branch || PROTECTED_BRANCHES.has(branch)) {
    throw new Error('Szkic poprawki można otworzyć tylko z gałęzi roboczej, nie z main ani develop.')
  }
  const args = ['pr', 'create', '--draft', '--title', opts.title, '--body', opts.body]
  if (project.config.baseBranch) args.push('--base', project.config.baseBranch)
  const r = await run(gh, args, { cwd, timeout: 60_000, env: GH_ENV })
  const out = `${r.stdout}\n${r.stderr}`
  const url = URL_RE.exec(out)?.[0]
  if (r.code === 0 && url) return { url, branch }
  if (/auth login|not logged/i.test(out))
    throw new Error('GitHub CLI nie jest zalogowany. Uruchom w terminalu: gh auth login')
  throw new Error(r.stderr.trim() || r.stdout.trim() || 'Nie udało się utworzyć szkicu pull requesta.')
}
