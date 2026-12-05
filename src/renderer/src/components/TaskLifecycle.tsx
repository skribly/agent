/*
 * Archive, restore, reset and purge buttons of a task that has a folder in the project. A purge asks first and is only
 * offered for an archived task; the others change the task at once.
 */

import { useState } from 'react'
import type { TaskLifecycleAction } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { Confirm } from './code/Confirm'

const DONE: Record<TaskLifecycleAction, string> = {
  archive: 'Zadanie zarchiwizowane.',
  restore: 'Zadanie przywrócone.',
  reset: 'Stan zadania wyzerowany.',
  purge: 'Folder zadania usunięty.'
}

export function TaskLifecycle({
  projectId,
  taskKey,
  archived,
  onChanged
}: {
  projectId: string
  taskKey: string
  archived: boolean
  onChanged: () => void
}) {
  const [confirming, setConfirming] = useState<'reset' | 'purge'>()
  const run = (action: TaskLifecycleAction) =>
    attempt(async () => {
      await api.taskLifecycle({ projectId, key: taskKey, action })
      onChanged()
    }, DONE[action])
  return (
    <div className="row wrap" style={{ gap: 6 }}>
      {archived ? (
        <>
          <Button variant="outline" size="sm" onPress={() => void run('restore')}>
            Przywróć
          </Button>
          <Button variant="outline" size="sm" onPress={() => setConfirming('purge')}>
            Usuń na stałe
          </Button>
        </>
      ) : (
        <>
          <Button variant="outline" size="sm" onPress={() => void run('archive')}>
            Archiwizuj
          </Button>
          <Button variant="outline" size="sm" onPress={() => setConfirming('reset')}>
            Zeruj stan
          </Button>
        </>
      )}
      {confirming === 'reset' && (
        <Confirm
          spec={{
            title: 'Wyzerować stan zadania?',
            text: 'STATE.md wraca do szablonu, a SPEC.md i szkice są usuwane. Notatki dla agenta, treść zadania i pliki zostają.',
            action: 'Zeruj',
            run: () => void run('reset')
          }}
          onClose={() => setConfirming(undefined)}
        />
      )}
      {confirming === 'purge' && (
        <Confirm
          spec={{
            title: 'Usunąć folder zadania na stałe?',
            text: 'Folder zadania w projekcie znika razem z notatkami, szkicami i plikami. Gałąź i worktree w gicie zostają.',
            action: 'Usuń na stałe',
            danger: true,
            run: () => void run('purge')
          }}
          onClose={() => setConfirming(undefined)}
        />
      )}
    </div>
  )
}
