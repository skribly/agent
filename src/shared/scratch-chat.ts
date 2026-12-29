/*
 * Scratch chats: a thread that is not tied to a project, run in an empty folder under the app data folder, that can be
 * attached to a project later. It is used by the agent panel, the chat composer and the main process.
 *
 * Attaching moves the chat to the project folder. The agent's own session belongs to the scratch folder, so the session
 * id is dropped and the next message carries the earlier turns, the same way a rewound chat does.
 */

export const SCRATCH_DIR = 'scratch'

const pad = (n: number): string => String(n).padStart(2, '0')

export function scratchName(now: Date, rand: string): string {
  const day = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `${day}-${time}-${rand.replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'x'}`
}

export function scratchTitle(n: number): string {
  return `Szkic ${n}`
}

export interface AttachTarget {
  id: string
  path: string
}

export function attachPatch(project: AttachTarget): {
  projectId: string
  cwd: string
  scratch: false
  sessionId: undefined
  forked: true
} {
  return { projectId: project.id, cwd: project.path, scratch: false, sessionId: undefined, forked: true }
}

export const SCRATCH_NAME = /^\d{8}-\d{6}-[a-z0-9]{1,6}$/i

function withoutFinalSeparators(path: string): string {
  let end = path.length
  while (end > 0 && (path[end - 1] === '/' || path[end - 1] === '\\')) end -= 1
  return path.slice(0, end)
}

export function unusedScratch(names: string[], inUse: string[], root: string): string[] {
  const used = new Set(inUse.map((p) => withoutFinalSeparators(p)))
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/'
  return names.filter((n) => SCRATCH_NAME.test(n) && !used.has(`${withoutFinalSeparators(root)}${sep}${n}`))
}
