/*
 * Opens what an "Open in Skribly Agent" link names: the Tasks view of the project that holds the task, with a short
 * notice, or the Tasks view with a notice that the task is not in any project yet. If a link was refused (invalid
 * syntax or unconfigured tracker host), shows a warning notice and navigates nowhere. It never starts an agent or
 * fetches anything; the person goes on from the Tasks view.
 */
import type { DeepLinkOpen } from '@shared/types'
import { useApp } from '../store/app'

export function openDeepLink(link: DeepLinkOpen): void {
  const state = useApp.getState()
  if (link.rejected) {
    state.toast('error', 'Odrzucono link Skribly Agent: nieprawidłowy format lub nieznany host trackera.')
    return
  }
  const session = link.sessionId
  if (link.projectId && state.projects.some((p) => p.id === link.projectId)) {
    state.setProject(link.projectId)
    state.setView('tasks')
    state.toast(
      'info',
      session ? `Otwarto zadanie ${link.key} (sesja ${session}) z linku.` : `Otwarto zadanie ${link.key} z linku.`
    )
    return
  }
  state.setView('tasks')
  state.toast(
    'info',
    session
      ? `Zadania ${link.key} (sesja ${session}) nie ma w żadnym projekcie. Pobierz je z trackera w widoku Zadania.`
      : `Zadania ${link.key} nie ma w żadnym projekcie. Pobierz je z trackera w widoku Zadania.`
  )
}
