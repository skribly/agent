/*
 * Taking a project off the list, from every place that lists projects: the project picker, the dashboard, the Agents
 * sidebar and Settings. Each one shows RemoveProjectButton or calls askRemoveProject; the question is asked by one
 * dialog, RemoveProjectHost, mounted once in App, so closing a menu does not close it. Only the entry in Skribly goes
 * away: the folder, the repository and the sessions stay. When the current project is removed, the app switches to the
 * first active one.
 */
import { Trash2 } from 'lucide-react'
import { create } from 'zustand'
import type { Project } from '@shared/types'
import { IconButton } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Confirm } from './Confirm'

const useRemoval = create<{ project?: Project }>(() => ({}))

export const askRemoveProject = (project: Project): void => useRemoval.setState({ project })

async function removeProject(project: Project): Promise<void> {
  const before = useApp.getState().projectId
  await api.projectRemove(project.id)
  await useApp.getState().refreshProjects()
  const { projectId, setProject } = useApp.getState()
  if (projectId !== before) setProject(projectId)
}

export function RemoveProjectButton({
  project,
  className,
  onAsk
}: {
  project: Project
  className?: string
  onAsk?: () => void
}) {
  return (
    <IconButton
      label={tr(`Usuń z listy: ${project.name}`)}
      size="sm"
      className={className}
      onPress={() => {
        onAsk?.()
        askRemoveProject(project)
      }}
    >
      <Trash2 />
    </IconButton>
  )
}

export function RemoveProjectHost() {
  const project = useRemoval((s) => s.project)
  if (!project) return null
  return (
    <Confirm
      title={`Usunąć „${project.name}” z listy?`}
      text="Projekt zniknie ze Skribly, ale pliki na dysku i repozytorium zostają nietknięte. Możesz go dodać ponownie w każdej chwili."
      action="Usuń z listy"
      onClose={() => useRemoval.setState({ project: undefined })}
      onConfirm={() => attempt(() => removeProject(project), 'Usunięto projekt z listy.')}
    />
  )
}
