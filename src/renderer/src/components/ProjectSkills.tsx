/*
 * The skills of the open workspace, as the agent-skills CLI sees them.
 * Each skill shows its stacks, a short description, its token cost and whether it is on for this project, with one button
 * to enable or disable it; above the list sit "Install or update" (init), "Train for this project" (an init pane and the
 * train-skills skill handed to the chosen agent) and the problems that `doctor` found, each with its fix.
 */

import { GraduationCap, Power, PowerOff, RefreshCw, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AgentId, ProjectSkillsState } from '@shared/types'
import { Spinner } from './ui'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Segmented } from '@skribly/ui/navigation'

export default function ProjectSkills({
  projectId,
  agent,
  agentName,
  query,
  onTerminal
}: {
  projectId: string
  agent: AgentId
  agentName: string
  query: string
  onTerminal: (fn: () => Promise<{ id: string }>) => Promise<void>
}) {
  const [state, setState] = useState<ProjectSkillsState>()
  const [busy, setBusy] = useState<string>()
  const [filter, setFilter] = useState('all')

  const load = useCallback(async () => setState(await api.skillsProject(projectId)), [projectId])
  useEffect(() => {
    void api
      .skillsProject(projectId)
      .then(setState)
      .catch(() => undefined)
  }, [projectId])

  const work = (key: string, fn: () => Promise<unknown>, success?: string) =>
    attempt(async () => {
      setBusy(key)
      try {
        await fn()
        await load()
      } finally {
        setBusy(undefined)
      }
    }, success)

  const shown = useMemo(
    () =>
      (state?.skills ?? []).filter(
        (s) =>
          (filter === 'all' || (filter === 'on' ? s.on : !s.on)) &&
          (!query ||
            `${s.name} ${s.title} ${s.summary} ${s.stacks.join(' ')}`.toLowerCase().includes(query.toLowerCase()))
      ),
    [state, filter, query]
  )
  const onCount = state?.skills.filter((s) => s.on).length ?? 0

  return (
    <section
      className="card col"
      style={{ gap: 10, marginBottom: 16 }}
      aria-labelledby="project-skills-title"
      data-testid="project-skills"
    >
      <div className="row wrap" style={{ gap: 8 }}>
        <h2 id="project-skills-title" className="grow" style={{ margin: 0, fontSize: 16 }}>
          Skille w tym projekcie
        </h2>
        <Button
          variant="outline"
          size="sm"
          isDisabled={Boolean(busy)}
          onPress={() =>
            void work('init', () => api.skillsInit(projectId), 'Skille projektu są zainstalowane i aktualne.')
          }
        >
          {busy === 'init' ? <Spinner /> : <Wand2 />} Zainstaluj lub zaktualizuj
        </Button>
        <Button
          size="sm"
          isDisabled={Boolean(busy) || !state?.cli}
          onPress={() => void attempt(() => onTerminal(() => api.skillsTrain({ projectId, agent })))}
        >
          <GraduationCap /> Wytrenuj dla projektu
          <span className="badge" data-no-i18n>
            {agentName}
          </span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Odśwież skille projektu"
          isDisabled={Boolean(busy)}
          onPress={() => void work('load', load)}
        >
          <RefreshCw />
        </Button>
      </div>

      {!state ? (
        <Spinner />
      ) : (
        <>
          <div className="row wrap small muted" style={{ gap: 6 }}>
            <span>Technologie projektu:</span>
            {state.tags.length ? (
              state.tags.map((t) => (
                <span key={t} className="badge accent" data-no-i18n>
                  {t}
                </span>
              ))
            ) : (
              <span>brak</span>
            )}
            <span>· włączone:</span>
            <span data-no-i18n>
              {onCount}/{state.skills.length}
            </span>
          </div>
          {state.error && (
            <p className="small" role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
              {state.error}
            </p>
          )}
          {state.issues.length > 0 && (
            <div className="col" style={{ gap: 6 }} data-testid="skills-doctor">
              <strong className="small">Problemy znalezione przez doctor</strong>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {state.issues.map((i) => (
                  <li key={i.problem} data-no-i18n>
                    {i.problem}
                    {i.fix && (
                      <>
                        {' — '}
                        <code>{i.fix}</code>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Segmented
            label="Pokaż skille"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Wszystkie' },
              { value: 'on', label: 'Włączone' },
              { value: 'off', label: 'Wyłączone' }
            ]}
          />
          <div style={{ maxHeight: 360, overflow: 'auto' }}>
            <table className="table" aria-label="Skille w tym projekcie">
              <thead>
                <tr>
                  <th scope="col">Skill</th>
                  <th scope="col">Technologie</th>
                  <th scope="col">Opis</th>
                  <th scope="col">Tokeny</th>
                  <th scope="col">W projekcie</th>
                  <th scope="col">
                    <span className="sr-only">Akcja</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.name} data-skill={s.name}>
                    <td>
                      <code>/{s.name}</code>
                    </td>
                    <td>
                      <span className="row wrap" style={{ gap: 4 }}>
                        {s.stacks.length ? (
                          s.stacks.map((t) => (
                            <span key={t} className="badge" data-no-i18n>
                              {t}
                            </span>
                          ))
                        ) : (
                          <span className="muted small">ogólny</span>
                        )}
                      </span>
                    </td>
                    <td className="small muted" data-no-i18n>
                      {s.summary}
                    </td>
                    <td className="small" data-no-i18n title={s.budget ? `≤ ${s.budget}` : undefined}>
                      {s.tokens ?? '–'}
                    </td>
                    <td>
                      {s.on ? (
                        <span className="badge ok">włączony</span>
                      ) : s.state === 'disabled' ? (
                        <span className="badge warn">wyłączony</span>
                      ) : s.fits ? (
                        <span className="badge">pasuje, niezainstalowany</span>
                      ) : (
                        <span className="badge">nie pasuje do technologii</span>
                      )}
                    </td>
                    <td>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={s.on ? `Wyłącz ${s.name}` : `Włącz ${s.name}`}
                        isDisabled={Boolean(busy) || !state.cli}
                        onPress={() =>
                          void work(s.name, () =>
                            api.skillsSwitch({ projectId, action: s.on ? 'disable' : 'enable', skills: [s.name] })
                          )
                        }
                      >
                        {busy === s.name ? <Spinner /> : s.on ? <PowerOff /> : <Power />} {s.on ? 'Wyłącz' : 'Włącz'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
