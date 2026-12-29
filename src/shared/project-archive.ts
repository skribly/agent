/*
 * Pure rules for archived projects, shared by the main process, the renderer and tests. An archived project keeps its
 * record in projects.json with its settings; only the mark `archived` is added, so an older version of the app reads
 * the file and simply shows the project again.
 *
 * activeProjects gives the projects a list offers for a choice; the one that is already chosen stays in it, so a field
 * never loses its value. nextProject says which project is the current one after the list changed: a project that has
 * just been archived or removed gives way to the first active one, and an archived project that was already open, for
 * example through one of its sessions, stays open.
 */
interface Archivable {
  id: string
  archived?: boolean
}

export const activeProjects = <P extends Archivable>(projects: readonly P[], chosen?: string): P[] =>
  projects.filter((p) => !p.archived || p.id === chosen)

export const archivedProjects = <P extends Archivable>(projects: readonly P[]): P[] =>
  projects.filter((p) => p.archived)

export function nextProject(
  before: readonly Archivable[],
  after: readonly Archivable[],
  current: string | undefined
): string | undefined {
  const now = after.find((p) => p.id === current)
  if (now && (!now.archived || before.some((p) => p.id === current && p.archived))) return current
  return activeProjects(after)[0]?.id
}
