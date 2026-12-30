/*
 * Handles OS files dropped onto a session row in the sidebar, opening the
 * target session and merging deduplicated file paths into its composer draft.
 */

export interface SessionDropPlan {
  openSessionId: string
  addedPaths: string[]
  mergedAttachments: string[]
}

export function planSessionRowFileDrop(
  sessionId: string,
  existingAttachments: readonly string[],
  droppedPaths: readonly string[]
): SessionDropPlan | undefined {
  const cleanSessionId = sessionId.trim()
  if (!cleanSessionId) return undefined

  const existingSet = new Set<string>()
  const mergedAttachments: string[] = []
  for (const item of existingAttachments) {
    const clean = item.trim()
    if (!clean || existingSet.has(clean)) continue
    existingSet.add(clean)
    mergedAttachments.push(clean)
  }

  const addedPaths: string[] = []
  for (const raw of droppedPaths) {
    const clean = raw.trim()
    if (!clean || existingSet.has(clean)) continue
    existingSet.add(clean)
    addedPaths.push(clean)
    mergedAttachments.push(clean)
  }

  if (addedPaths.length === 0) return undefined
  return {
    openSessionId: cleanSessionId,
    addedPaths,
    mergedAttachments
  }
}
