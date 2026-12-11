/*
 * Files that sit next to a task: attachments downloaded from the tracker into `attachments/` and files the person added
 * into `attachments/user/`. The list is kept in `attachments.json` in the task folder so TASK.md can be rebuilt, and the
 * "Załączniki" section of TASK.md is replaced in place. Downloads go through a fetcher passed in by the caller (the
 * tracker HTTP helper with its network switch), so this module touches only the disk and is tested without a network.
 * A failed download is listed with its reason and never stops the task from starting.
 * The task folder may come from a cloned repository, so attachments.json is read as untrusted: an entry whose path is
 * not a plain file name inside attachments/ (or attachments/user/) is dropped, the attachment folders must not be
 * symbolic links, and a link found where a file is written is removed first, so nothing is written or deleted outside
 * the task's attachment folders. The same holds for attachments.json itself (a link there is neither read nor written
 * through) and for TASK.md, whose attachments section is not rewritten when TASK.md is a link.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { TaskAttachment, TaskFile } from '@shared/types'
import { readSection, replaceSection } from '@shared/task-notes'
import {
  isStoredPath,
  ATTACHMENTS_HEADING,
  FILE_COUNT_LIMIT,
  FILE_LIMIT,
  TOTAL_LIMIT,
  attachmentsMarkdown,
  isImage,
  safeFileName,
  sanitizeTaskFile,
  textCopy,
  textCopyName,
  uniqueName
} from '@shared/task-attachments'

export type Fetcher = (attachment: TaskAttachment, maxBytes: number) => Promise<Buffer>

const LIST = 'attachments.json'
const FILES = 'attachments'
const USER = 'user'

export function readTaskFiles(dir: string): TaskFile[] {
  try {
    if (isLink(path.join(dir, LIST))) return []
    const raw = JSON.parse(fs.readFileSync(path.join(dir, LIST), 'utf8')) as unknown
    const list = (Array.isArray(raw) ? raw : []).map(sanitizeTaskFile).filter((f): f is TaskFile => !!f)
    for (const f of list) if (!f.error) f.path = path.join(dir, f.rel)
    return list
  } catch {
    return []
  }
}

function writeTaskFiles(dir: string, files: TaskFile[]): void {
  fs.mkdirSync(dir, { recursive: true })
  writeFresh(
    path.join(dir, LIST),
    JSON.stringify(
      files.map((f) => ({ ...f, path: undefined })),
      null,
      2
    )
  )
}

const isLink = (file: string): boolean => {
  try {
    return fs.lstatSync(file).isSymbolicLink()
  } catch {
    return false
  }
}

function safeFolder(dir: string, folder: string): string {
  const parts = folder.split('/')
  for (let i = 1; i <= parts.length; i++) {
    if (isLink(path.join(dir, ...parts.slice(0, i)))) throw new Error('Folder załączników jest dowiązaniem.')
  }
  return path.join(dir, folder)
}

export function writeFresh(file: string, body: Uint8Array | string): void {
  fs.rmSync(file, { force: true })
  fs.writeFileSync(file, body, { flag: 'wx' })
}

function storeFile(dir: string, folder: string, name: string, bytes: Uint8Array, source: TaskFile['source']): TaskFile {
  safeFolder(dir, folder)
  fs.mkdirSync(path.join(dir, folder), { recursive: true })
  const target = safeFolder(dir, folder)
  writeFresh(path.join(target, name), bytes)
  const rel = `${folder}/${name}`
  let text: string | undefined
  const copy = textCopyName(name)
  if (copy) {
    try {
      const body = textCopy(name, bytes)
      if (body !== undefined) {
        writeFresh(path.join(target, copy), body)
        text = `${folder}/${copy}`
      }
    } catch {}
  }
  return { name, rel, size: bytes.length, source, image: isImage(name), text }
}

function removeStored(dir: string, file: TaskFile): void {
  for (const rel of [file.rel, file.text]) {
    if (!rel || !isStoredPath(rel)) continue
    const folder = path.posix.dirname(rel)
    try {
      fs.rmSync(path.join(safeFolder(dir, folder), path.posix.basename(rel)), { force: true })
    } catch {}
  }
}

export function failureReason(error: unknown): string {
  const e = error as { networkOff?: boolean; message?: string }
  return e.networkOff ? 'pominięto, połączenia sieciowe aplikacji są wyłączone' : (e.message ?? 'nieznany błąd')
}

export async function downloadAttachments(
  dir: string,
  list: TaskAttachment[],
  fetcher: Fetcher,
  limits = { file: FILE_LIMIT, total: TOTAL_LIMIT, count: FILE_COUNT_LIMIT }
): Promise<TaskFile[]> {
  const previous = readTaskFiles(dir)
  const keep = previous.filter((f) => f.source === 'user')
  const old = previous.filter((f) => f.source === 'tracker' && !f.error)
  const taken = new Set<string>()
  const out: TaskFile[] = []
  const reused = new Set<string>()
  let total = 0
  const one = async (a: TaskAttachment, index: number): Promise<void> => {
    const name = uniqueName(safeFileName(a.name), taken)
    taken.add(name.toLowerCase())
    const fail = (error: string): void => {
      out.push({ name, rel: '', size: a.size ?? 0, source: 'tracker', image: false, error })
    }
    if (index >= limits.count) return fail(`ponad limit ${limits.count} plików`)
    if (a.size !== undefined && a.size > limits.file)
      return fail(`plik większy niż ${Math.round(limits.file / 1024 / 1024)} MB`)
    const had = old.find((f) => f.name === name && f.size === a.size && fs.existsSync(path.join(dir, f.rel)))
    if (had) {
      reused.add(had.rel)
      total += had.size
      out.push(had)
      return
    }
    if (total + (a.size ?? 0) > limits.total) return fail('przekroczono łączny limit pobierania')
    try {
      const bytes = await fetcher(a, Math.min(limits.file, limits.total - total))
      total += bytes.length
      out.push(storeFile(dir, FILES, name, bytes, 'tracker'))
    } catch (error) {
      fail(failureReason(error))
    }
  }
  await list.reduce((chain, a, index) => chain.then(() => one(a, index)), Promise.resolve())
  for (const f of old) if (!reused.has(f.rel)) removeStored(dir, f)
  const files = [...out, ...keep]
  writeTaskFiles(dir, files)
  return files
}

export function addUserFiles(
  dir: string,
  sources: string[],
  limit = FILE_LIMIT
): { files: TaskFile[]; rejected: string[] } {
  const current = readTaskFiles(dir)
  const taken = new Set(current.filter((f) => f.source === 'user').map((f) => path.basename(f.rel).toLowerCase()))
  const rejected: string[] = []
  for (const source of sources) {
    const label = path.basename(source)
    try {
      const stat = fs.statSync(source)
      if (!stat.isFile()) throw new Error('not a file')
      if (stat.size > limit) {
        rejected.push(`${label}: większy niż ${Math.round(limit / 1024 / 1024)} MB`)
        continue
      }
      const name = uniqueName(safeFileName(label), taken)
      taken.add(name.toLowerCase())
      current.push(storeFile(dir, `${FILES}/${USER}`, name, fs.readFileSync(source), 'user'))
    } catch {
      rejected.push(`${label}: nie udało się odczytać`)
    }
  }
  writeTaskFiles(dir, current)
  return { files: readTaskFiles(dir), rejected }
}

export function removeUserFile(dir: string, rel: string): TaskFile[] {
  const current = readTaskFiles(dir)
  const file = current.find((f) => f.source === 'user' && f.rel === rel)
  if (!file) return current
  removeStored(dir, file)
  writeTaskFiles(
    dir,
    current.filter((f) => f !== file)
  )
  return readTaskFiles(dir)
}

export function refreshTaskMarkdown(dir: string, prefix: string): void {
  const file = path.join(dir, 'TASK.md')
  if (!fs.existsSync(file) || isLink(file)) return
  const text = fs.readFileSync(file, 'utf8')
  const block = attachmentsMarkdown(readTaskFiles(dir), prefix)
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const next =
    readSection(text, ATTACHMENTS_HEADING) !== null
      ? replaceSection(text, ATTACHMENTS_HEADING, block.split('\n').slice(1).join('\n'))
      : block
        ? `${text.trimEnd()}${eol}${eol}${block.split('\n').join(eol)}${eol}`
        : text
  if (next !== text) fs.writeFileSync(file, next)
}

export interface ProjectProfileContext {
  agentsMd?: string
  profile?: Record<string, unknown>
  workflow?: string
  workflowSource?: '.skribly/workflow.md' | '.tasks/workflow.md'
}

const CONTEXT_MAX_CHARS = 12_000

function readSafeProjectFile(projectPath: string, segments: string[]): string | undefined {
  let cursor = projectPath
  for (const segment of segments) {
    cursor = path.join(cursor, segment)
    if (isLink(cursor)) return undefined
  }
  try {
    const stat = fs.statSync(cursor)
    if (!stat.isFile()) return undefined
    return fs.readFileSync(cursor, 'utf8')
  } catch {
    return undefined
  }
}

export function readProjectProfile(projectPath: string): ProjectProfileContext {
  const agentsMd = readSafeProjectFile(projectPath, ['AGENTS.md'])?.trim() || undefined
  let profile: Record<string, unknown> | undefined
  const rawProfile = readSafeProjectFile(projectPath, ['.skribly', 'project.json'])
  if (rawProfile) {
    try {
      const parsed = JSON.parse(rawProfile) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        profile = parsed as Record<string, unknown>
      }
    } catch {}
  }

  const skriblyWorkflow = readSafeProjectFile(projectPath, ['.skribly', 'workflow.md'])?.trim()
  if (skriblyWorkflow) {
    return { agentsMd, profile, workflow: skriblyWorkflow, workflowSource: '.skribly/workflow.md' }
  }
  const legacyWorkflow = readSafeProjectFile(projectPath, ['.tasks', 'workflow.md'])?.trim()
  if (legacyWorkflow) {
    return { agentsMd, profile, workflow: legacyWorkflow, workflowSource: '.tasks/workflow.md' }
  }
  return { agentsMd, profile }
}

export function buildTaskContextMarkdown(projectPath: string): string {
  const ctx = readProjectProfile(projectPath)
  const sections: string[] = []
  if (ctx.agentsMd) {
    const trimmed =
      ctx.agentsMd.length > CONTEXT_MAX_CHARS
        ? `${ctx.agentsMd.slice(0, CONTEXT_MAX_CHARS).trimEnd()}\n\n_(przycięte do ${CONTEXT_MAX_CHARS} znaków; całość w AGENTS.md)_`
        : ctx.agentsMd
    sections.push(`## Zasady projektu (AGENTS.md)\n\n${trimmed}`)
  }
  if (ctx.profile) {
    sections.push(
      `## Profil projektu (.skribly/project.json)\n\n\`\`\`json\n${JSON.stringify(ctx.profile, null, 2)}\n\`\`\``
    )
  }
  if (ctx.workflow && ctx.workflowSource) {
    sections.push(`## Workflow projektu (${ctx.workflowSource})\n\n${ctx.workflow}`)
  }
  return sections.join('\n\n')
}

export function buildProjectProfilePrompt(projectPath: string, skills: string[]): string {
  const ctx = readProjectProfile(projectPath)
  const parts = [
    `Przygotuj albo zaktualizuj profil projektu w .skribly/project.json oraz .skribly/workflow.md dla wybranych skilli (${skills.join(', ')}).`,
    'Nie przepisuj ani nie modyfikuj zainstalowanych plików skilli (.claude/skills, .agents/skills, .cursor/rules).',
    'Nie twórz ani nie zapisuj żadnych nowych plików w katalogu .tasks/; pliki zadań trzymaj w .skribly/tasks/<KEY>/.',
    'Przeczytaj tylko to, co potrzebne: package.json/composer.json/pyproject, README, ostatnie 30 commitów (git log --oneline), konfigurację lintera i testów.',
    'Na końcu wypisz listę zmian w punktach. Bez commita.'
  ]
  if (ctx.agentsMd) {
    parts.push(`\nZasady projektu (AGENTS.md):\n${ctx.agentsMd.slice(0, CONTEXT_MAX_CHARS)}`)
  }
  if (ctx.workflow && ctx.workflowSource) {
    parts.push(`\nObecny workflow (${ctx.workflowSource}):\n${ctx.workflow.slice(0, CONTEXT_MAX_CHARS)}`)
  }
  return parts.join(' ')
}
