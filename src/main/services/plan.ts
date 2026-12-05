/*
 * The Plan view's reader: finds the plan files of a project by its path patterns (the project's settings, or the
 * defaults `TODO.md`, `.docs/TODO.md`, `.docs/plan/**`, `docs/plan/**`), reads them and counts done and open
 * checkboxes per file and per heading. It reads files only; it never ticks a box or writes to a plan file. A pattern
 * that tries to leave the project folder is refused and returned so the view can say so. The stamp lets the view
 * reload only when a plan file changed.
 */
import { buildPlanScan, MAX_PLAN_FILE_BYTES, MAX_PLAN_FILES, type PlanScan, type PlanSource } from '@shared/plan'
import { findFiles, readText, stampOf } from './project-reader'

export function scanPlan(root: string, patterns: readonly string[]): PlanScan {
  const { files, refused, truncated } = findFiles(root, patterns, MAX_PLAN_FILES)
  const sources: PlanSource[] = files.map((rel) => {
    const read = readText(root, rel, MAX_PLAN_FILE_BYTES)
    return 'text' in read ? { path: rel, text: read.text } : { path: rel, error: read.error }
  })
  return buildPlanScan(sources, {
    patterns: [...patterns],
    refused,
    truncated,
    stamp: stampOf(root, files, patterns.join('\n'))
  })
}

export function planStamp(root: string, patterns: readonly string[]): string {
  return stampOf(root, findFiles(root, patterns, MAX_PLAN_FILES).files, patterns.join('\n'))
}
