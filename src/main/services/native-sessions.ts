/*
 * Stores and restores native agent session metadata for local projects.
 * It manages session files and identifiers used to reconnect the application to running agents.
 * Native agent sessions, for resuming after a restart (claude --resume <id>, codex resume <id>). Only light reads of folders
 * and of the first line of a file; conversation content is never read. Claude keeps sessions in
 * ~/.claude/projects/<cwd with every char outside [a-zA-Z0-9] replaced by "-">/<uuid>.jsonl and shortens very long paths
 * with a hash, so the folder is found by prefix. Codex keeps ~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<uuid>.jsonl,
 * matched by cwd and time; its first line is `{type:"session_meta", payload:{id, cwd, ...}}` (older versions have the
 * fields at the top level). A failed folder read must never stop a terminal. A chat or a pipeline step in the same folder
 * leaves a session file too, so a headless run claims its id (claimSession) and no terminal takes it. A terminal without
 * a session takes the first file since its start, so two terminals started together in one folder do not swap theirs; one
 * that has a session looks for the last, which a new conversation in it leaves. sessionFile gives the file of a known
 * session, for the services that read it with the person's consent.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AgentId } from '@shared/types'

const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i

export const claudeProjectKey = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9]/g, '-')

const claudeHome = (): string => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
const codexHome = (): string => process.env.CODEX_HOME || path.join(os.homedir(), '.codex')

const birth = (st: fs.Stats): number => (st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs)

function claudeDirs(cwd: string): string[] {
  const root = path.join(claudeHome(), 'projects')
  const key = claudeProjectKey(cwd)
  const dirs = [path.join(root, key)]
  if (key.length > 200) {
    try {
      for (const name of fs.readdirSync(root)) if (name.startsWith(key.slice(0, 200))) dirs.push(path.join(root, name))
    } catch {}
  }
  return dirs
}

export type SessionPick = 'first' | 'last'

export function findClaudeSession(
  cwd: string,
  since: number,
  taken: Set<string>,
  pick: SessionPick = 'last'
): string | undefined {
  let best: { id: string; at: number } | undefined
  for (const dir of claudeDirs(cwd)) {
    let names: string[] = []
    try {
      names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl'))
    } catch {
      continue
    }
    for (const name of names) {
      const id = name.slice(0, -6)
      if (!UUID.test(id) || taken.has(id)) continue
      try {
        const st = fs.statSync(path.join(dir, name))
        const at = birth(st)
        if (at < since - 2000) continue
        if (!best || (pick === 'last' ? at > best.at : at < best.at)) best = { id, at }
      } catch {}
    }
  }
  return best?.id
}

function firstLine(file: string): string {
  let fd: number | undefined
  try {
    fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(16_384)
    const n = fs.readSync(fd, buf, 0, buf.length, 0)
    return buf.subarray(0, n).toString('utf8').split('\n')[0]
  } catch {
    return ''
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

export function parseCodexMeta(line: string, file: string): { id?: string; cwd?: string } {
  try {
    const obj = JSON.parse(line)
    const meta = obj?.payload && typeof obj.payload === 'object' ? obj.payload : obj
    return { id: meta.id || UUID.exec(path.basename(file))?.[1], cwd: meta.cwd }
  } catch {
    return { id: UUID.exec(path.basename(file))?.[1] }
  }
}

const norm = (p: string) => {
  try {
    return fs.realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}

const sameDir = (a: string, b: string): boolean => norm(a) === norm(b)

export function findCodexSession(
  cwd: string,
  since: number,
  taken: Set<string>,
  pick: SessionPick = 'last'
): string | undefined {
  const root = path.join(codexHome(), 'sessions')
  const days = new Set<string>()
  for (const t of [since, Date.now()]) {
    const d = new Date(t)
    days.add(
      path.join(
        String(d.getFullYear()),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0')
      )
    )
    days.add(
      path.join(
        String(d.getUTCFullYear()),
        String(d.getUTCMonth() + 1).padStart(2, '0'),
        String(d.getUTCDate()).padStart(2, '0')
      )
    )
  }
  const candidates: Array<{ file: string; at: number }> = []
  for (const day of days) {
    const dir = path.join(root, day)
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!/^rollout-.*\.jsonl$/.test(name)) continue
        const file = path.join(dir, name)
        const st = fs.statSync(file)
        if (birth(st) >= since - 2000) candidates.push({ file, at: birth(st) })
      }
    } catch {}
  }
  for (const c of candidates.toSorted((a, b) => (pick === 'last' ? b.at - a.at : a.at - b.at))) {
    const meta = parseCodexMeta(firstLine(c.file), c.file)
    if (meta.id && !taken.has(meta.id) && meta.cwd && sameDir(meta.cwd, cwd)) return meta.id
  }
  return undefined
}

function newestDays(dir: string, depth: number): string[] {
  try {
    const names = fs.readdirSync(dir).filter((name) => /^\d+$/.test(name))
    const dirs = names.toSorted((a, b) => b.localeCompare(a)).map((name) => path.join(dir, name))
    return depth ? dirs.flatMap((child) => newestDays(child, depth - 1)) : dirs
  } catch {
    return []
  }
}

export function sessionFile(agent: AgentId, cwd: string, id: string): string | undefined {
  if (!UUID.test(id)) return undefined
  if (agent === 'claude')
    return claudeDirs(cwd)
      .map((dir) => path.join(dir, `${id}.jsonl`))
      .find((file) => fs.existsSync(file))
  if (agent !== 'codex') return undefined
  for (const dir of newestDays(path.join(codexHome(), 'sessions'), 2)) {
    const name = fs.readdirSync(dir).find((file) => file.endsWith(`${id}.jsonl`))
    if (name) return path.join(dir, name)
  }
  return undefined
}

export const DISCOVERABLE: AgentId[] = ['claude', 'codex']

const ownRuns = new Set<string>()

export const claimSession = (id: string): void => void ownRuns.add(id)

export function findSession(
  agent: AgentId,
  cwd: string,
  since: number,
  taken: Set<string>,
  pick: SessionPick = 'last'
): string | undefined {
  try {
    const others = new Set([...taken, ...ownRuns])
    if (agent === 'claude') return findClaudeSession(cwd, since, others, pick)
    if (agent === 'codex') return findCodexSession(cwd, since, others, pick)
  } catch {}
  return undefined
}
