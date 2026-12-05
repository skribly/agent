/*
 * Reads the findings files the agent-skills skills leave in a project: every `.skribly/findings/<skill>.json` of the
 * project folder, at most 20 files of at most 256 KB each, parsed and checked by `sanitizeFindings`. A file that is
 * too big, not JSON or of another shape is skipped with its reason, so the review view can say why a report is missing.
 * The folder is read only; nothing here writes or deletes. A `.skribly` or `findings` folder that is a symbolic link
 * (or leaves the project) is not read, and a file in it that is a link is ignored. The function takes the project
 * folder, so a test runs it on a temporary one.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { sanitizeFindings, type FindingsRead } from '@shared/skill-findings'
import { inside } from './contained'

export const FINDINGS_DIR = path.join('.skribly', 'findings')
export const FINDINGS_FILE_LIMITS = { files: 20, bytes: 256 * 1024 }

type Entry = { name: string; text: string; reason?: undefined } | { name: string; reason: 'too-big'; text?: undefined }

export async function readSkillFindings(projectDir: string): Promise<FindingsRead> {
  const out: FindingsRead = { reports: [], skipped: [] }
  let dir: string | undefined
  try {
    dir = inside(projectDir, FINDINGS_DIR.split(path.sep), 'dir')
  } catch {
    return out
  }
  if (!dir) return out
  let names: string[]
  try {
    names = (await fs.readdir(dir)).filter((n) => n.endsWith('.json')).toSorted()
  } catch {
    return out
  }
  const files = await Promise.all(
    names.slice(0, FINDINGS_FILE_LIMITS.files).map(async (name): Promise<Entry | null> => {
      const file = path.join(dir, name)
      const stat = await fs.lstat(file).catch(() => null)
      if (!stat?.isFile()) return null
      if (stat.size > FINDINGS_FILE_LIMITS.bytes) return { name, reason: 'too-big' }
      return { name, text: await fs.readFile(file, 'utf8') }
    })
  )
  for (const entry of files) {
    if (!entry) continue
    if (entry.text === undefined) {
      out.skipped.push({ file: entry.name, reason: entry.reason })
      continue
    }
    let raw: unknown
    try {
      raw = JSON.parse(entry.text)
    } catch {
      out.skipped.push({ file: entry.name, reason: 'not-json' })
      continue
    }
    const report = sanitizeFindings(raw)
    if (!report) out.skipped.push({ file: entry.name, reason: 'wrong-shape' })
    else if (`${report.skill}.json` !== entry.name) out.skipped.push({ file: entry.name, reason: 'name-mismatch' })
    else out.reports.push(report)
  }
  return out
}
