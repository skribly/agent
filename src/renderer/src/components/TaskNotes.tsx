/*
 * The notes box in the task details: what the task is about, which files, what not to touch. The text goes into the
 * task's STATE.md under a section the agent treats as binding and never edits.
 */

import { useEffect, useState } from 'react'
import type { Task } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'

export function TaskNotes({ task }: { task: Task }) {
  const projectId = useApp((s) => s.projectId)
  return projectId ? <NotesBox key={`${projectId}:${task.key}`} task={task} projectId={projectId} /> : null
}

function NotesBox({ task, projectId }: { task: Task; projectId: string }) {
  const [saved, setSaved] = useState<string>()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    void api.taskNotes(task.key, projectId).then(
      (notes) => {
        if (live) {
          setSaved(notes)
          setText(notes)
        }
        return undefined
      },
      () => {
        if (live) setSaved('')
        return undefined
      }
    )
    return () => {
      live = false
    }
  }, [task.key, projectId])
  const dirty = saved !== undefined && text.trim() !== saved.trim()
  const save = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await api.taskNotesSave({ projectId, key: task.key, title: task.title, notes: text })
        setSaved(text.trim())
      } finally {
        setBusy(false)
      }
    }, 'Zapisano notatki dla agenta.')
  return (
    <div className="col" style={{ gap: 6 }}>
      <h3>Notatki dla agenta</h3>
      <textarea
        className="sk-textarea"
        aria-label="Notatki dla agenta"
        rows={5}
        value={text}
        disabled={saved === undefined}
        onChange={(e) => setText(e.target.value)}
        placeholder="O co chodzi, od których plików zacząć, czego nie ruszać. Agent traktuje to jako wiążące wymagania i nigdy nie zmienia tej sekcji."
      />
      <div className="row" style={{ gap: 8 }}>
        <Button variant="outline" isDisabled={!dirty || busy} onPress={save}>
          Zapisz notatki
        </Button>
        <span className="tiny muted">Trafiają do STATE.md w folderze zadania.</span>
      </div>
    </div>
  )
}
