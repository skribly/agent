/*
 * The reviewed marks of the review page, one set per project folder.
 *
 * A mark is the fingerprint of a file's diff at the moment the person ticked it, kept in review-marks.json in the app's
 * data folder. Reading the page for a scope drops every mark of that scope whose file is gone or whose diff changed, so a
 * file that changes again shows as not reviewed. The store takes its storage as arguments, so a test can run it on memory.
 */
import {
  pruneMarks,
  reviewedPaths,
  sanitizeMarks,
  setMark,
  type ReviewFile,
  type ReviewMarks,
  type ReviewScope
} from '@shared/review'
import { readJson, writeJson } from '../store'

export interface MarkStorage {
  load(): Record<string, unknown>
  save(all: Record<string, ReviewMarks>): void
}

export function createReviewMarkStore(storage: MarkStorage) {
  const read = (): Record<string, ReviewMarks> => {
    const out: Record<string, ReviewMarks> = {}
    for (const [project, marks] of Object.entries(storage.load())) {
      const clean = sanitizeMarks(marks)
      if (Object.keys(clean).length) out[project] = clean
    }
    return out
  }
  const write = (all: Record<string, ReviewMarks>, projectId: string, marks: ReviewMarks) => {
    if (Object.keys(marks).length) all[projectId] = marks
    else delete all[projectId]
    storage.save(all)
  }
  return {
    reviewed(projectId: string, scope: ReviewScope, files: ReviewFile[]): string[] {
      const all = read()
      const marks = all[projectId] || {}
      const kept = pruneMarks(scope, files, marks)
      if (Object.keys(kept).length !== Object.keys(marks).length) write(all, projectId, kept)
      return reviewedPaths(scope, files, kept)
    },
    mark(projectId: string, scope: ReviewScope, file: string, print: string | null): void {
      const all = read()
      write(all, projectId, setMark(scope, all[projectId] || {}, file, print))
    }
  }
}

const FILE = 'review-marks'
export const reviewMarks = createReviewMarkStore({
  load: () => readJson<Record<string, unknown>>(FILE, {}),
  save: (all) => void writeJson(FILE, all)
})
