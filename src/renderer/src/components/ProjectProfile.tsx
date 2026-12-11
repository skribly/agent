/*
 * The project profile `.skribly/project.json` of the open workspace: what agent-skills detected (name, languages,
 * frameworks, package manager, conventions), the commands an agent runs, editable here, and the base branch. Saving
 * changes only those fields; "Detect again" runs agent-skills' `project` command, which keeps what a person set by
 * hand. Problems with the file (not JSON, a field off the schema, a linked file) are listed instead of the form.
 */

import { Save, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PROFILE_COMMANDS, type ProfileCommand, type ProfileView } from '@shared/project-profile'
import { Button } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { Spinner } from './ui'

type Draft = Record<ProfileCommand, string> & { branch: string }

const draftOf = (view?: ProfileView): Draft => ({
  ...(Object.fromEntries(PROFILE_COMMANDS.map((k) => [k, view?.profile?.commands?.[k] ?? ''])) as Record<
    ProfileCommand,
    string
  >),
  branch: view?.profile?.conventions?.defaultBranch ?? ''
})

function CommandsForm({ view, busy, onSave }: { view: ProfileView; busy: boolean; onSave: (draft: Draft) => void }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(view))
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 6, alignItems: 'center' }}>
        {PROFILE_COMMANDS.map((key) => (
          <label key={key} style={{ display: 'contents' }}>
            <span className="small muted" data-no-i18n>
              {key}
            </span>
            <Input
              aria-label={key}
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              data-no-i18n
            />
          </label>
        ))}
        <span className="small muted">Gałąź bazowa</span>
        <Input
          aria-label="Gałąź bazowa"
          value={draft.branch}
          onChange={(e) => setDraft({ ...draft, branch: e.target.value })}
          data-no-i18n
        />
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Button size="sm" isDisabled={busy} onPress={() => onSave(draft)}>
          <Save /> Zapisz profil
        </Button>
      </div>
    </>
  )
}

export default function ProjectProfile({ projectId }: { projectId: string }) {
  const [view, setView] = useState<ProfileView>()
  const [busy, setBusy] = useState<'save' | 'detect'>()

  useEffect(() => {
    void api
      .skillsProfile(projectId)
      .then(setView)
      .catch(() => undefined)
  }, [projectId])

  const run = (key: 'save' | 'detect', fn: () => Promise<ProfileView>, success: string) =>
    void attempt(async () => {
      setBusy(key)
      try {
        setView(await fn())
      } finally {
        setBusy(undefined)
      }
    }, success)

  const save = (draft: Draft) =>
    run(
      'save',
      () =>
        api.skillsProfileSave(projectId, {
          commands: Object.fromEntries(PROFILE_COMMANDS.map((k) => [k, draft[k]])),
          defaultBranch: draft.branch
        }),
      'Zapisano profil projektu.'
    )
  const detect = () =>
    run('detect', async () => (await api.skillsProfileDetect(projectId)).view, 'Profil projektu jest wykryty.')

  const p = view?.profile
  const facts = p ? [...(p.languages ?? []), ...(p.frameworks ?? []), p.packageManager].filter(Boolean) : []
  return (
    <section
      className="card col"
      style={{ gap: 10, marginBottom: 16 }}
      aria-labelledby="project-profile-title"
      data-testid="project-profile"
    >
      <div className="row wrap" style={{ gap: 8 }}>
        <h2 id="project-profile-title" className="grow" style={{ margin: 0, fontSize: 16 }}>
          Profil projektu
        </h2>
        <Button variant="outline" size="sm" isDisabled={Boolean(busy)} onPress={detect}>
          {busy === 'detect' ? <Spinner /> : <Search />} Wykryj ponownie
        </Button>
      </div>
      {!view ? (
        <Spinner />
      ) : (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            Plik .skribly/project.json czytają skille i agenci. Wykrywanie zachowuje wartości ustawione ręcznie.
          </p>
          {view.workflow && (
            <p className="small muted" style={{ margin: 0 }}>
              Konwencje pracy są w .tasks/workflow.md.
            </p>
          )}
          {!view.exists && <p className="small">Projekt nie ma jeszcze profilu. Wykryj go albo wpisz polecenia.</p>}
          {view.problems.length > 0 ? (
            <ul className="small" role="alert" style={{ margin: 0, paddingLeft: 18, color: 'var(--danger)' }}>
              {view.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : (
            <>
              {p && (
                <div className="row wrap small" style={{ gap: 6 }}>
                  <strong data-no-i18n>{p.name}</strong>
                  {facts.map((f) => (
                    <span key={f} className="badge accent" data-no-i18n>
                      {f}
                    </span>
                  ))}
                  {p.conventions?.commitStyle && (
                    <span className="badge" data-no-i18n>
                      {p.conventions.commitStyle}
                      {p.conventions.commitLanguage ? ` · ${p.conventions.commitLanguage}` : ''}
                    </span>
                  )}
                </div>
              )}
              <CommandsForm
                key={`${view.exists}|${p?.updatedAt ?? ''}`}
                view={view}
                busy={Boolean(busy)}
                onSave={save}
              />
            </>
          )}
        </>
      )}
    </section>
  )
}
