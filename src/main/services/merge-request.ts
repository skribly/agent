/*
 * The "new merge request" address of a task: the origin remote of the project, the branch the task recorded in its
 * meta.json and the draft the person has in front of them. It only builds an address (shared/merge-request.ts); the
 * renderer opens it on a click and the forge asks for the final press. Nothing is posted from here.
 */
import type { MergeRequestInfo } from '@shared/types'
import { mergeRequestLink } from '@shared/merge-request'
import { git } from './git'
import { getProject } from './projects'
import { readTaskMeta, taskDir } from './tasks'

export async function taskMergeRequest(opts: {
  projectId: string
  key: string
  text: string
}): Promise<MergeRequestInfo> {
  const project = getProject(opts.projectId)
  const branch = readTaskMeta(taskDir(project.path, opts.key))?.branch
  if (!branch) return { reason: 'no-branch' }
  const remote = (await git(project.path, ['remote', 'get-url', 'origin']).catch(() => '')).trim()
  if (!remote) return { reason: 'no-remote' }
  const link = mergeRequestLink({ remote, branch, base: project.config.baseBranch, draft: opts.text })
  return link ? link : { reason: 'unknown-forge' }
}
