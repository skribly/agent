/*
 * Archiving a project and bringing it back, for the places in the interface that offer it. The project keeps its
 * settings, sessions and files; it only leaves the lists that offer a project for a choice (src/shared/project-archive.ts).
 * When the current project is archived, the app switches to the first active one, and a project brought back when there
 * was no active one becomes the current one.
 */
import type { Project } from '@shared/types'
import { api } from '../lib/api'
import { tr } from '../i18n/current'
import { useApp } from './app'

const say = (text: string, name: string): void =>
  useApp.getState().toast(
    'ok',
    text.replace('{0}', () => name)
  )

async function mark(project: Project, archived: boolean): Promise<void> {
  const before = useApp.getState().projectId
  await api.projectUpdate(project.id, { archived })
  await useApp.getState().refreshProjects()
  const { projectId, setProject } = useApp.getState()
  if (projectId !== before) setProject(projectId)
}

export async function archiveProject(project: Project): Promise<void> {
  await mark(project, true)
  say(tr('Zarchiwizowano projekt {0}. Przywrócisz go w Ustawieniach → Projekty.'), project.name)
}

export async function restoreProject(project: Project): Promise<void> {
  await mark(project, false)
  say(tr('Przywrócono projekt {0}.'), project.name)
}
