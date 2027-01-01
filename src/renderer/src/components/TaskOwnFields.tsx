/*
 * The person's own additions to a task in its details: for a task made in Skribly, a button that edits its title and
 * description after the folder exists (labels live in Labels.tsx). The text goes into TASK.md and the title into the task's meta file.
 */

import { useEffect, useState } from 'react'
import type { Task } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { Modal, RefInput, focusOnMount } from './ui'

export function EditLocalText({
  projectId,
  task,
  open,
  onOpenChange: setOpen,
  onSaved
}: {
  projectId: string
  task: Task
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (title: string, description: string) => void
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (!open) return
    let live = true
    void api.localTaskText({ projectId, key: task.key }).then(
      (t) => {
        if (!live) return undefined
        setTitle(t.title)
        setDescription(t.description)
        setLoaded(true)
        return undefined
      },
      () => undefined
    )
    return () => {
      live = false
      setLoaded(false)
    }
  }, [open, projectId, task.key])
  const save = () =>
    attempt(async () => {
      const t = await api.localTaskText({ projectId, key: task.key, title, description })
      setOpen(false)
      onSaved(t.title, t.description)
    }, 'Zapisano tekst zadania.')
  return (
    <>
      <Button variant="outline" size="sm" onPress={() => setOpen(true)}>
        Edytuj tekst
      </Button>
      {open && (
        <Modal
          title="Edytuj własne zadanie"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button variant="outline" onPress={() => setOpen(false)}>
                Anuluj
              </Button>
              <Button isDisabled={!loaded || !title.trim()} onPress={() => void save()}>
                Zapisz
              </Button>
            </>
          }
        >
          <label className="field">
            <span>Tytuł</span>
            <RefInput ref={focusOnMount} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            <span>Opis (Markdown)</span>
            <textarea
              className="sk-textarea"
              rows={8}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </Modal>
      )}
    </>
  )
}
