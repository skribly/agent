/*
 * The project profile dialog of the Skills view: what `agent-skills init` wrote to `.skribly/project.json` (stack,
 * commands, conventions) and the workflow file, as the Agent reads them and adds them to every task's TASK.md. It
 * replaces the old button that had an agent rewrite the installed skills; it only reads and writes nothing.
 */

import { useEffect, useState } from 'react'
import type { ProjectProfileState } from '@shared/project-profile'
import { PROFILE_COMMANDS } from '@shared/project-profile'
import { Modal, Spinner } from './ui'
import { api } from '../lib/api'
import { Button } from '@skribly/ui/actions'

export default function ProjectProfileDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [state, setState] = useState<ProjectProfileState>()
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let live = true
    api
      .skillsProfile(projectId)
      .then((s) => live && setState(s))
      .catch((e) => live && setProblem((e as Error).message))
    return () => {
      live = false
    }
  }, [projectId])
  const profile = state?.profile
  const commands = PROFILE_COMMANDS.filter((k) => profile?.commands[k])
  const c = profile?.conventions
  return (
    <Modal
      wide
      title="Profil projektu"
      onClose={onClose}
      footer={
        <Button variant="outline" onPress={onClose}>
          Zamknij
        </Button>
      }
    >
      <div className="col" style={{ gap: 10 }} data-testid="project-profile">
        <p className="small muted">
          Skribly czyta ten opis i dodaje go do pliku zadania każdego agenta. Pliki skilli zostają bez zmian.
        </p>
        {!state && !problem && <Spinner />}
        {problem && <output className="badge warn">{problem}</output>}
        {state && !profile && (
          <p className="badge warn">
            {state.problem
              ? 'Plik profilu nie jest poprawny, więc Skribly go pomija.'
              : 'Ten projekt nie ma jeszcze profilu. Zapisze go przycisk instalacji skilli w panelu projektu (agent-skills init).'}
          </p>
        )}
        {profile && (
          <dl className="col" style={{ gap: 4, margin: 0 }}>
            <dt className="tiny muted">Projekt</dt>
            <dd style={{ margin: 0 }}>{profile.name}</dd>
            {(profile.languages.length > 0 || profile.frameworks.length > 0) && (
              <>
                <dt className="tiny muted">Stos</dt>
                <dd style={{ margin: 0 }}>{[...profile.languages, ...profile.frameworks].join(', ')}</dd>
              </>
            )}
            {commands.length > 0 && (
              <>
                <dt className="tiny muted">Polecenia</dt>
                <dd style={{ margin: 0 }}>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {commands.map((k) => (
                      <li key={k}>
                        {k}: <code>{profile.commands[k]}</code>
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
            {c && (c.defaultBranch || c.commitStyle) && (
              <>
                <dt className="tiny muted">Konwencje</dt>
                <dd style={{ margin: 0 }}>
                  {[c.defaultBranch, c.commitStyle, c.commitLanguage].filter(Boolean).join(' · ')}
                </dd>
              </>
            )}
          </dl>
        )}
        {state?.workflow && (
          <>
            <div className="tiny muted">Przepływ pracy</div>
            <code>{state.workflow.rel}</code>
            <pre
              className="card"
              style={{ padding: 8, margin: 0, whiteSpace: 'pre-wrap', maxHeight: 240, overflow: 'auto' }}
            >
              {state.workflow.text}
            </pre>
          </>
        )}
      </div>
    </Modal>
  )
}
