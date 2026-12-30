/*
 * Manages secondary project folders attached to a composer draft so an agent
 * session can read another project alongside its primary working folder.
 */

export interface ReferencedProject {
  id: string
  name: string
  folder: string
}

export function addProjectReference(
  refs: readonly ReferencedProject[],
  candidate: ReferencedProject,
  primaryProjectId?: string
): ReferencedProject[] {
  if (!candidate.id.trim() || !candidate.folder.trim()) return [...refs]
  if (primaryProjectId && candidate.id === primaryProjectId) return [...refs]
  if (refs.some((item) => item.id === candidate.id || item.folder === candidate.folder)) {
    return [...refs]
  }
  return [
    ...refs,
    {
      id: candidate.id.trim(),
      name: candidate.name.trim() || candidate.id.trim(),
      folder: candidate.folder.trim()
    }
  ]
}

export function removeProjectReference(refs: readonly ReferencedProject[], projectId: string): ReferencedProject[] {
  return refs.filter((item) => item.id !== projectId)
}

export function formatReferencedProjectsContext(refs: readonly ReferencedProject[]): string {
  if (refs.length === 0) return ''
  const lines = ['Referenced projects (read-only context):']
  for (const ref of refs) {
    lines.push(`- ${ref.name}: ${ref.folder}`)
  }
  return lines.join('\n')
}
