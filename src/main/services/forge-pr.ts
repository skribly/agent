/*
 * Chooses GitHub (gh) or GitLab (glab) for a project's origin remote and exposes one set of helpers to view or
 * create a pull request or merge request (also as a draft), read the open one, change its title and description and
 * mark a draft ready. The two CLIs keep their own logins; this file only dispatches, and
 * tells tracker-work-links.ts about a pull request it created or read.
 */
import { forgeOf, parseRemote } from '@shared/merge-request'
import type { Forge } from '@shared/merge-request'
import type { ForgePrInfo, PrCurrent, PrResult } from '@shared/types'
import { run } from '../env'
import { ghInfo, ghPrAmend, ghPrCreate, ghPrCurrent, ghPrReady, ghPrView } from './github'
import { glabInfo, glabMrAmend, glabMrCreate, glabMrCurrent, glabMrReady, glabMrView } from './gitlab'
import { getProject } from './projects'
import { checkedPrText } from './pr-text'
import { notePullRequest } from './tracker-work-links'

export async function projectForge(projectId?: string): Promise<Forge | undefined> {
  if (!projectId) return
  const result = await run('git', ['remote', 'get-url', 'origin'], { cwd: getProject(projectId).path })
  if (result.code !== 0) return
  const ref = parseRemote(result.stdout)
  return ref ? forgeOf(ref.host) : undefined
}

export async function forgePrInfo(projectId?: string): Promise<ForgePrInfo> {
  const forge = await projectForge(projectId)
  if (forge === 'gitlab') {
    const info = await glabInfo(projectId)
    return Object.assign({}, info, { forge, tool: 'glab' as const })
  }
  const info = await ghInfo(projectId)
  return Object.assign({}, info, { forge: 'github' as const, tool: 'gh' as const })
}

export async function forgePrView(projectId: string): Promise<string | null> {
  const forge = await projectForge(projectId)
  return forge === 'gitlab' ? glabMrView(projectId) : ghPrView(projectId)
}

export async function forgePrCreate(projectId: string, draft?: boolean): Promise<PrResult> {
  const forge = await projectForge(projectId)
  const created =
    forge === 'gitlab' ? await glabMrCreate(projectId, draft) : await ghPrCreate(projectId, undefined, undefined, draft)
  return notePullRequest(projectId, created)
}

export async function forgePrCurrent(projectId: string): Promise<PrCurrent | null> {
  const forge = await projectForge(projectId)
  return notePullRequest(projectId, forge === 'gitlab' ? await glabMrCurrent(projectId) : await ghPrCurrent(projectId))
}

export async function forgePrAmend(projectId: string, text: { title: string; body: string }): Promise<void> {
  checkedPrText(text)
  const forge = await projectForge(projectId)
  return forge === 'gitlab' ? glabMrAmend(projectId, text) : ghPrAmend(projectId, text)
}

export async function forgePrReady(projectId: string): Promise<void> {
  const forge = await projectForge(projectId)
  return forge === 'gitlab' ? glabMrReady(projectId) : ghPrReady(projectId)
}
