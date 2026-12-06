/*
 * Integrates projects with the GitLab CLI (glab) for merge requests. It detects a GitLab origin remote and, when
 * glab is installed and logged in, views or creates a merge request titled from the last commit, without agent
 * footers, also as a draft; it reads the open merge request of the branch, changes its title and description, and
 * marks a draft ready. Credentials never go through this file; glab uses its own login.
 */
import { forgeOf, mrUrl, parseRemote } from '@shared/merge-request'
import type { GhInfo, PrCurrent, PrResult } from '@shared/types'
import { run, which } from '../env'
import { stripTrailers } from './commit'
import { guard } from './network'
import { getProject } from './projects'

const GLAB_ENV = { GLAB_NO_PROMPT: '1', NO_COLOR: '1' }

export async function gitlabRemote(projectId?: string): Promise<boolean | undefined> {
  if (!projectId) return undefined
  const result = await run('git', ['remote', 'get-url', 'origin'], { cwd: getProject(projectId).path })
  if (result.code !== 0) return undefined
  const ref = parseRemote(result.stdout)
  return ref ? forgeOf(ref.host) === 'gitlab' : false
}

export async function glabInfo(projectId?: string): Promise<GhInfo> {
  const remote = await gitlabRemote(projectId)
  const glab = which('glab')
  if (!glab) return { installed: false, authenticated: false, remote, install: 'https://gitlab.com/gitlab-org/cli' }
  guard('pull-requests')
  const auth = await run(glab, ['auth', 'status'], { timeout: 15_000, env: GLAB_ENV })
  const text = `${auth.stdout}\n${auth.stderr}`
  const user = /Logged in to \S+ as (\S+)/i.exec(text)?.[1] || /account (\S+)/i.exec(text)?.[1]
  return { installed: true, authenticated: auth.code === 0, user, remote, install: 'https://gitlab.com/gitlab-org/cli' }
}

export async function glabMrView(projectId: string): Promise<string | null> {
  const glab = which('glab')
  if (!glab) return null
  guard('pull-requests')
  const result = await run(glab, ['mr', 'view'], {
    cwd: getProject(projectId).path,
    timeout: 20_000,
    env: GLAB_ENV
  })
  return result.code === 0 ? mrUrl(`${result.stdout}\n${result.stderr}`, 'gitlab') || null : null
}

export async function glabMrCreate(projectId: string, draft?: boolean): Promise<PrResult> {
  const glab = which('glab')
  if (!glab)
    throw new Error('Brak GitLab CLI. Zainstaluj z https://gitlab.com/gitlab-org/cli, potem `glab auth login`.')
  guard('pull-requests')
  const project = getProject(projectId)
  const cwd = project.path
  const log = await run('git', ['log', '-1', '--format=%s%n%n%b'], { cwd })
  if (log.code !== 0) throw new Error(log.stderr.trim() || 'Brak commitów.')
  const [title, ...rest] = stripTrailers(log.stdout).split('\n')
  const body = rest.join('\n').trim()
  const args = ['mr', 'create', '--yes', '--title', title.trim(), '--description', body || title.trim()]
  if (draft) args.push('--draft')
  if (project.config.baseBranch) args.push('--target-branch', project.config.baseBranch)
  const result = await run(glab, args, { cwd, timeout: 60_000, env: GLAB_ENV })
  const out = `${result.stdout}\n${result.stderr}`
  const url = mrUrl(out, 'gitlab')
  if (result.code === 0 && url) return { url, created: true }
  if (url && /already exists|already exists/i.test(out)) return { url, created: false }
  if (/auth login|not logged|no token/i.test(out))
    throw new Error('GitLab CLI nie jest zalogowany. Uruchom w terminalu: glab auth login')
  throw new Error(result.stderr.trim() || result.stdout.trim() || 'Nie udało się utworzyć merge requesta.')
}

const glabBin = (): string => {
  const glab = which('glab')
  if (!glab)
    throw new Error('Brak GitLab CLI. Zainstaluj z https://gitlab.com/gitlab-org/cli, potem `glab auth login`.')
  return glab
}

export async function glabMrCurrent(projectId: string): Promise<PrCurrent | null> {
  const glab = which('glab')
  if (!glab) return null
  guard('pull-requests')
  const result = await run(glab, ['mr', 'view', '--output', 'json'], {
    cwd: getProject(projectId).path,
    timeout: 20_000,
    env: GLAB_ENV
  })
  if (result.code !== 0) return null
  let data: { web_url?: unknown; state?: unknown; title?: unknown; description?: unknown; draft?: unknown }
  try {
    data = JSON.parse(result.stdout) as typeof data
  } catch {
    return null
  }
  if (data.state !== 'opened' || typeof data.web_url !== 'string') return null
  return {
    url: data.web_url,
    title: typeof data.title === 'string' ? data.title : '',
    body: typeof data.description === 'string' ? data.description : '',
    draft: data.draft === true
  }
}

export async function glabMrAmend(projectId: string, text: { title: string; body: string }): Promise<void> {
  const title = text.title.trim()
  if (!title) throw new Error('Brak tytułu merge requesta.')
  guard('pull-requests')
  const result = await run(
    glabBin(),
    ['mr', 'update', '--yes', '--title', title, '--description', text.body.trim() || title],
    { cwd: getProject(projectId).path, timeout: 60_000, env: GLAB_ENV }
  )
  if (result.code !== 0) throw new Error(result.stderr.trim() || 'Nie udało się zmienić merge requesta.')
}

export async function glabMrReady(projectId: string): Promise<void> {
  guard('pull-requests')
  const result = await run(glabBin(), ['mr', 'update', '--yes', '--ready'], {
    cwd: getProject(projectId).path,
    timeout: 60_000,
    env: GLAB_ENV
  })
  if (result.code !== 0) throw new Error(result.stderr.trim() || 'Nie udało się oznaczyć merge requesta jako gotowego.')
}
