/*
 * Chooses GitHub (gh) or GitLab (glab) for a project's origin remote and exposes one set of helpers to view or
 * create a pull request or merge request. The two CLIs keep their own logins; this file only dispatches.
 */
import { forgeOf, parseRemote } from '@shared/merge-request'
import type { Forge } from '@shared/merge-request'
import type { ForgePrInfo, PrResult } from '@shared/types'
import { run } from '../env'
import { ghInfo, ghPrCreate, ghPrView } from './github'
import { glabInfo, glabMrCreate, glabMrView } from './gitlab'
import { getProject } from './projects'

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

export async function forgePrCreate(projectId: string): Promise<PrResult> {
  const forge = await projectForge(projectId)
  return forge === 'gitlab' ? glabMrCreate(projectId) : ghPrCreate(projectId)
}
