/*
 * The archived projects in Settings → Projects: a list under the active ones with a button that brings a project back
 * and one that takes it off the list for good. The focus moves to this list after a project was archived and to the
 * project after it was brought back, because the button that was pressed is gone.
 */
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import type { Project } from '@shared/types'
import { archivedProjects } from '@shared/project-archive'
import { Button } from '@skribly/ui/actions'
import { attempt, useApp } from '../store/app'
import { archiveProject, restoreProject } from '../store/project-archive'

const LIST_ID = 'archived-projects'

const focusSoon = (selector: string): void =>
  void setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus(), 60)

export function ArchiveProjectButton({ project }: { project: Project }) {
  return (
    <Button
      variant="outline"
      onPress={() => void attempt(async () => (await archiveProject(project), focusSoon(`#${LIST_ID}`)))}
    >
      <Archive /> Archiwizuj
    </Button>
  )
}

export function ArchivedProjects({ onRemove }: { onRemove: (project: Project) => void }) {
  const projects = archivedProjects(useApp((s) => s.projects))
  if (!projects.length) return null
  return (
    <section id={LIST_ID} className="card" tabIndex={-1} aria-label="Zarchiwizowane projekty">
      <div className="card-title">
        <Archive size={16} /> <span className="grow">Zarchiwizowane projekty</span>
        <span className="badge">{projects.length}</span>
      </div>
      <p className="small muted">
        Nie ma ich na listach wyboru projektu. Ich rozmowy, ustawienia i pliki zostają bez zmian.
      </p>
      <ul className="list archived-projects">
        {projects.map((p) => (
          <li key={p.id} className="row wrap">
            <span className="status-dot" style={{ background: p.color }} />
            <span className="grow" translate="no">
              <span className="ellipsis">{p.name}</span>
              <span className="tiny muted ellipsis">{p.path}</span>
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label={`Przywróć projekt: ${p.name}`}
              onPress={() =>
                void attempt(async () => (await restoreProject(p), focusSoon(`[data-project="${p.id}"] button`)))
              }
            >
              <ArchiveRestore /> Przywróć
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Usuń z listy: ${p.name}`} onPress={() => onRemove(p)}>
              <Trash2 /> Usuń z listy
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
