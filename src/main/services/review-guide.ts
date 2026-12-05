/*
 * Reads the review guide of a project: `.skribly/review-guide.md` or `.docs/review-guide.md`, or the default checklist
 * when neither file is there. Paths that leave the project folder are refused.
 */
import { pickReviewGuide, REVIEW_GUIDE_PATHS, type ReviewGuide } from '@shared/review-guide'
import { getProject } from './projects'
import { read } from './files'

export function reviewGuide(projectId: string): ReviewGuide {
  const root = getProject(projectId).path
  const files: Record<string, string> = {}
  for (const rel of REVIEW_GUIDE_PATHS) {
    try {
      const file = read(root, rel)
      if (!file.tooLarge) files[rel] = file.content
    } catch {
      continue
    }
  }
  return pickReviewGuide(files)
}
