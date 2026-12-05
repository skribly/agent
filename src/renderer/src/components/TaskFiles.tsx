/*
 * The attachments list in the task details: files fetched from the tracker into the task folder and files the person
 * added with "Dodaj plik". A file added by the person carries a badge, so the agent and the reader know who supplied it.
 */

import { ExternalLink, FolderOpen, Paperclip, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Task, TaskFile } from '@shared/types'
import { formatSize } from '@shared/task-attachments'
import { Button, IconButton } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'

export function TaskFiles({ task }: { task: Task }) {
  const projectId = useApp((s) => s.projectId)
  return projectId ? <FilesBox key={`${projectId}:${task.key}`} task={task} projectId={projectId} /> : null
}

function FilesBox({ task, projectId }: { task: Task; projectId: string }) {
  const [files, setFiles] = useState<TaskFile[]>([])
  useEffect(() => {
    let live = true
    void api.taskFiles(task.key, projectId).then(
      (list) => {
        if (live) setFiles(list)
        return undefined
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [task.key, projectId])
  const pending = (task.attachments || []).filter((a) => !files.some((f) => f.name === a.name))
  const add = () =>
    attempt(async () => {
      const result = await api.taskFilesAdd({ projectId, key: task.key })
      setFiles(result.files)
      if (result.rejected.length) useApp.getState().toast('error', result.rejected.join('\n'))
    })
  const remove = (rel: string) =>
    attempt(async () => setFiles(await api.taskFileRemove({ projectId, key: task.key, rel })))
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 8 }}>
        <h3 className="grow">Załączniki ({files.filter((f) => !f.error).length + pending.length})</h3>
        <Button variant="outline" size="sm" onPress={add}>
          <Plus /> Dodaj plik
        </Button>
      </div>
      {!files.length && !pending.length && (
        <span className="tiny muted">
          Brak załączników. Pliki z trackera trafiają do folderu zadania po jego rozpoczęciu, a własne pliki (do 10 MB)
          dodasz przyciskiem.
        </span>
      )}
      {files.map((f) => (
        <div key={f.rel || f.name} className="card flat row" style={{ gap: 8, padding: '6px 10px' }}>
          <Paperclip size={14} color="var(--muted)" />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="ellipsis">{f.name}</div>
            <div className="tiny muted">
              {f.error ? `Nie pobrano: ${f.error}` : formatSize(f.size)}
              {f.text && (
                <>
                  {' · '}
                  <span>jest kopia tekstowa</span>
                </>
              )}
              {f.image && (
                <>
                  {' · '}
                  <span>obraz, agent czyta go tylko w razie potrzeby</span>
                </>
              )}
            </div>
          </div>
          {f.source === 'user' && <span className="badge info">dodany przez użytkownika</span>}
          {f.path && (
            <>
              <IconButton label="Otwórz plik" size="sm" onPress={() => void api.openInEditor(f.path ?? '')}>
                <ExternalLink />
              </IconButton>
              <IconButton label="Pokaż w folderze" size="sm" onPress={() => void api.revealPath(f.path ?? '')}>
                <FolderOpen />
              </IconButton>
            </>
          )}
          {f.source === 'user' && (
            <IconButton label="Usuń plik" size="sm" onPress={() => void remove(f.rel)}>
              <Trash2 />
            </IconButton>
          )}
        </div>
      ))}
      {pending.map((a) => (
        <div key={a.url} className="card flat row" style={{ gap: 8, padding: '6px 10px' }}>
          <Paperclip size={14} color="var(--muted)" />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="ellipsis">{a.name}</div>
            <div className="tiny muted">
              {a.size !== undefined ? `${formatSize(a.size)} · ` : ''}zostanie pobrany przy rozpoczęciu zadania
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
