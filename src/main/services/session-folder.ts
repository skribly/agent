/*
 * The working folders of sessions in the main process: which folders are gone, a fresh empty folder for work without a
 * project, and the repair of a pane whose folder was missing when it started.
 *
 * - A folder counts as missing only when the system says it does not exist or is not a folder. A folder that cannot be
 *   read, for example for lack of rights, is not reported.
 * - A repair starts the pane again under the same id, so its name, pin and label stay: in the same folder once it
 *   is back, in a folder the person chose, or in an empty folder without the project. The agent resumes its session in
 *   the same folder; in another one only when its sessions do not belong to a folder (src/shared/session-folder.ts),
 *   and the pane says when it starts a new one.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { SessionKind, TerminalInfo } from '@shared/types'
import { SCRATCH_DIR, scratchName } from '@shared/scratch-chat'
import { parseFolderFix, projectAt, resumesAnywhere } from '@shared/session-folder'
import { dataDir } from '../store'
import { agentSpec, customAgent, isCustomKind } from './agents'
import { listProjects } from './projects'
import { getTerminal, restartTerminal } from './pty'
import { mt } from './ui-language'

const MAX_FOLDERS = 50

async function isMissing(folder: string): Promise<boolean> {
  try {
    return !(await fs.promises.stat(folder)).isDirectory()
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR'
  }
}

export async function missingFolders(folders: unknown): Promise<string[]> {
  const list = (Array.isArray(folders) ? folders : []).filter((f): f is string => typeof f === 'string' && f !== '')
  const checked = await Promise.all(
    [...new Set(list)].slice(0, MAX_FOLDERS).map(async (folder) => ((await isMissing(folder)) ? folder : undefined))
  )
  return checked.filter((folder) => folder !== undefined)
}

export function newScratchDir(): string {
  const dir = path.join(dataDir(), SCRATCH_DIR, scratchName(new Date(), Math.random().toString(36).slice(2)))
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

const knownAgent = (kind: SessionKind): { name: string; resumes: boolean } | undefined => {
  if (kind === 'shell') return undefined
  if (!isCustomKind(kind)) return { name: agentSpec(kind).name, resumes: Boolean(agentSpec(kind).resumeArgs) }
  const custom = customAgent(kind)
  return custom && { name: custom.name, resumes: Boolean(custom.resumeArgs?.length) }
}

export async function repairFolder(id: string, wanted: unknown): Promise<TerminalInfo> {
  const fix = parseFolderFix(wanted)
  const t = getTerminal(id)
  if (!t) throw new Error('Terminal został zamknięty.')
  if (!fix || !t.cwdMissing) throw new Error('Ten panel nie wymaga naprawy folderu.')
  if (fix.action === 'retry' && (await isMissing(t.cwd))) throw new Error(`Folderu nadal nie ma: ${t.cwd}`)
  if (fix.action === 'folder' && (!path.isAbsolute(fix.path) || (await isMissing(fix.path))))
    throw new Error(`Nie ma takiego folderu: ${fix.path}`)

  const agentKind = t.agent || t.kind
  const agent = knownAgent(agentKind)
  const same = fix.action === 'retry'
  const known = agent?.resumes ? t.agentSession : undefined
  const resume = same || resumesAnywhere(agentKind) ? known : undefined
  const kind = resume ? agentKind : knownAgent(t.kind) ? t.kind : 'shell'
  const place =
    fix.action === 'detach'
      ? { cwd: newScratchDir() }
      : fix.action === 'folder'
        ? { cwd: fix.path, taskKey: t.taskKey, projectId: projectAt(fix.path, listProjects())?.id ?? t.projectId }
        : { cwd: t.cwd, taskKey: t.taskKey, projectId: t.projectId, worktree: t.worktree }
  const hint =
    agent && resume
      ? mt('Skribly: wznawiam sesję {0} w folderze {1}.', agent.name, place.cwd)
      : agent && known
        ? mt('Skribly: rozmowa {0} należy do starego folderu, więc tu zaczyna się nowa sesja.', agent.name)
        : mt('Skribly: panel uruchomiony ponownie w folderze {0}.', place.cwd)
  return restartTerminal(id, { ...place, kind, title: t.title, name: t.name, resume }, hint)
}
