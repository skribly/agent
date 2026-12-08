/*
 * Extension profiles in the "Extend the Agent" view (.docs/adr/0005-extension-runtime-and-review.md, "Profiles"): a
 * named set of plugins for a project (kept on this computer) or a team (kept in the repository), each plugin with the
 * wish it was built from. The open project's workspace picks one profile; every profile lists the plugins that are
 * missing here or were built for another plugin API, with a button that opens the wish form filled with the kept
 * prompt, so nothing is built until the person starts it. Saving proposes the plugins found now with the prompts read
 * from their history, editable before saving. Export writes one file; import shows what the file holds first and
 * keeps a profile with the same id unless the person ticks the replacement. A profile never enables a plugin or
 * grants a permission: every rebuilt plugin goes through the review page.
 */
import { Download, Hammer, Layers, Save, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  installedOf,
  profileIdOf,
  rebuildPlan,
  type ProfileDraftEntry,
  type ProfilePlugin,
  type ProfileScope,
  type ProfilesImportPreview,
  type ProfilesState,
  type RebuildStep,
  type StoredProfile
} from '@shared/plugin-profiles'
import type { ExtPluginInfo } from '@shared/types'
import { Modal, Spinner } from './ui'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Checkbox, Select, TextField, Textarea } from '@skribly/ui/forms'

const NONE = 'none'

const fileName = (file: string): string => file.split(/[\\/]/).pop() ?? file

function SaveProfile({
  projectId,
  teamWritable,
  taken,
  onClose,
  onSaved
}: {
  projectId?: string
  teamWritable: boolean
  taken: string[]
  onClose: () => void
  onSaved: () => void
}) {
  const [draft, setDraft] = useState<ProfileDraftEntry[]>()
  const [prompts, setPrompts] = useState<Record<string, string>>({})
  const [left, setLeft] = useState<string[]>([])
  const [name, setName] = useState('')
  const [scope, setScope] = useState<ProfileScope>('project')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void attempt(() => api.extProfileDraft()).then(setDraft)
  }, [])

  const promptOf = (entry: ProfileDraftEntry): string => prompts[entry.name] ?? entry.prompt
  const edit = (entry: string, prompt: string) => setPrompts((all) => ({ ...all, [entry]: prompt }))
  const toggle = (entry: string, on: boolean) =>
    setLeft((list) => (on ? list.filter((n) => n !== entry) : [...list, entry]))
  const chosen = (entry: string): boolean => !left.includes(entry)

  const picked = draft?.filter((e) => chosen(e.name)) ?? []
  const ready = name.trim() && picked.length > 0 && picked.every((e) => promptOf(e).trim()) && !busy
  const pluginOf = (entry: ProfileDraftEntry): ProfilePlugin => {
    const item: ProfilePlugin = { name: entry.name, prompt: promptOf(entry).trim() }
    if (entry.version) item.version = entry.version
    return item
  }

  const save = async () => {
    setBusy(true)
    const saved = await attempt(
      () =>
        api.extProfileSave(
          {
            id: profileIdOf(name, taken),
            name: name.trim(),
            scope,
            plugins: picked.map(pluginOf)
          },
          projectId
        ),
      'Profil zapisany.'
    )
    setBusy(false)
    if (saved) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal
      title="Zapisz wtyczki jako profil"
      wide
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!ready} onPress={() => void save()}>
            {busy ? <Spinner /> : <Save />} Zapisz profil
          </Button>
        </>
      }
    >
      <div className="ext-profile-form">
        <div className="ext-wish-row">
          <TextField label="Nazwa profilu" value={name} onChange={setName} maxLength={60} />
          <Select
            label="Gdzie zapisać"
            items={[
              { id: 'project', label: 'Mój (ten komputer)' },
              { id: 'team', label: 'Zespołu (w repozytorium)', isDisabled: !teamWritable }
            ]}
            selectedKey={scope}
            onSelectionChange={(key) => setScope(String(key) as ProfileScope)}
            description={teamWritable ? undefined : 'Profil zespołu wymaga otwartego projektu z zapisywalnym folderem.'}
          />
        </div>
        {!draft ? (
          <Spinner />
        ) : draft.length === 0 ? (
          <p className="ext-note" role="note">
            Nie ma jeszcze wtyczek do zapisania.
          </p>
        ) : (
          <ul className="ext-profile-plugins">
            {draft.map((entry) => (
              <li key={entry.name} className="card">
                <Checkbox isSelected={chosen(entry.name)} onChange={(on) => toggle(entry.name, on)}>
                  <b>{entry.displayName}</b>
                </Checkbox>
                {chosen(entry.name) && (
                  <Textarea
                    label={`Opis do odbudowy: ${entry.name}`}
                    rows={3}
                    value={promptOf(entry)}
                    onChange={(value) => edit(entry.name, value)}
                    description={
                      entry.fromWish
                        ? 'Z historii wtyczki: pierwsze życzenie i późniejsze zmiany.'
                        : 'Ta wtyczka nie ma zapisanego życzenia, więc wpisano jej opis. Popraw go.'
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

function ImportProfiles({
  preview,
  projectId,
  onClose,
  onDone
}: {
  preview: ProfilesImportPreview
  projectId?: string
  onClose: () => void
  onDone: () => void
}) {
  const [replace, setReplace] = useState(false)
  const [busy, setBusy] = useState(false)
  const count = preview.profiles.filter((p) => replace || !p.exists).length

  const apply = async () => {
    setBusy(true)
    const summary = await attempt(() => api.extProfilesImportApply({ file: preview.file, replace, projectId }))
    setBusy(false)
    if (!summary) return
    const done = summary.added.length + summary.replaced.length
    useApp
      .getState()
      .toast(
        summary.problems.length ? 'error' : 'ok',
        summary.problems.length
          ? `Zaimportowano profili: ${done}. ${summary.problems.join('; ')}`
          : `Zaimportowano profili: ${done}.`
      )
    onDone()
    onClose()
  }

  return (
    <Modal
      title="Import profili rozszerzeń"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy || !count || preview.problems.length > 0} onPress={() => void apply()}>
            {busy ? <Spinner /> : <Upload />} Importuj ({count})
          </Button>
        </>
      }
    >
      <div className="ext-profile-form">
        <p className="small">
          <span>Plik</span> <code>{fileName(preview.file)}</code>{' '}
          <span>zawiera te profile. Nic nie zostało jeszcze zapisane.</span>
        </p>
        {preview.problems.length > 0 && (
          <ul className="ext-list ext-note" role="note">
            {preview.problems.map((problem) => (
              <li key={problem}>
                <code>{problem}</code>
              </li>
            ))}
          </ul>
        )}
        <ul className="ext-list">
          {preview.profiles.map((p) => (
            <li key={`${p.scope}-${p.id}`}>
              <b>{p.name}</b>
              <span className="badge">{p.scope === 'team' ? 'Zespołu' : 'Mój'}</span>
              <span className="muted">
                <span>Wtyczki:</span> {p.plugins}
              </span>
              {p.exists && <span className="badge sev-medium">Już jest</span>}
            </li>
          ))}
        </ul>
        {preview.profiles.some((p) => p.exists) && (
          <Checkbox isSelected={replace} onChange={setReplace}>
            <span className="small">Zastąp profile, które już są</span>
          </Checkbox>
        )}
        <p className="tiny muted">Import niczego nie włącza: każdą wtyczkę zbudujesz, przejrzysz i włączysz sam.</p>
      </div>
    </Modal>
  )
}

function Plan({
  steps,
  plugins,
  onRebuild
}: {
  steps: RebuildStep[]
  plugins: ExtPluginInfo[]
  onRebuild: (step: RebuildStep, plugin?: ExtPluginInfo) => void
}) {
  if (!steps.length) return <p className="muted small">Wszystkie wtyczki tego profilu są na miejscu.</p>
  return (
    <ul className="ext-list">
      {steps.map((step) => (
        <li key={step.name}>
          <b>{step.name}</b>
          <span className="badge sev-medium">
            {step.reason === 'missing' ? 'Brak na tym komputerze' : 'Zbudowana dla innej wersji API'}
          </span>
          <Button
            size="sm"
            variant="outline"
            aria-label={`Zbuduj ponownie: ${step.name}`}
            onPress={() =>
              onRebuild(
                step,
                plugins.find((p) => p.name === step.name)
              )
            }
          >
            <Hammer /> Zbuduj ponownie
          </Button>
        </li>
      ))}
    </ul>
  )
}

export function ExtensionProfiles({
  plugins,
  onRebuild
}: {
  plugins: ExtPluginInfo[]
  onRebuild: (step: RebuildStep, plugin?: ExtPluginInfo) => void
}) {
  const projectId = useApp((s) => s.projectId)
  const projectName = useApp((s) => s.projects.find((p) => p.id === s.projectId)?.name)
  const [view, setView] = useState<ProfilesState>()
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState<ProfilesImportPreview>()
  const [removing, setRemoving] = useState<StoredProfile>()

  const load = useCallback(async () => {
    setView(await attempt(() => api.extProfiles(projectId)))
  }, [projectId])

  useEffect(() => {
    void attempt(() => api.extProfiles(projectId)).then(setView)
  }, [projectId])

  const installed = installedOf(plugins)

  const pick = async (key: string) => {
    if (!projectId) return
    await attempt(() => api.extProfilePick(projectId, key === NONE ? null : key))
    await load()
  }

  const exportAll = async (ids?: string[]) => {
    const file = await attempt(() => api.extProfilesExport({ ids, projectId }))
    if (file) useApp.getState().toast('ok', `Zapisano plik ${fileName(file)}.`)
  }

  const importPick = async () => {
    const preview = await attempt(() => api.extProfilesImportPick(projectId))
    if (preview) setImporting(preview)
  }

  return (
    <section className="card ext-profiles" aria-labelledby="profiles-title">
      <div className="ext-review-head">
        <h2 id="profiles-title">Profile rozszerzeń</h2>
        <div className="toolbar wrap">
          <Button size="sm" isDisabled={!plugins.length} onPress={() => setSaving(true)}>
            <Save /> Zapisz wtyczki jako profil
          </Button>
          <Button size="sm" variant="outline" isDisabled={!view?.profiles.length} onPress={() => void exportAll()}>
            <Download /> Eksportuj profile
          </Button>
          <Button size="sm" variant="outline" onPress={() => void importPick()}>
            <Upload /> Importuj profile
          </Button>
        </div>
      </div>
      <p className="muted">
        Profil to nazwany zestaw wtyczek z opisami, z których powstały. Przenosisz go jednym plikiem na inny komputer i
        odbudowujesz z niego wtyczki po aktualizacji. Profil niczego nie włącza.
      </p>
      {!view ? (
        <Spinner />
      ) : (
        <>
          {view.ignored > 0 && (
            <p className="ext-note" role="note">
              <span>Pominięto niepoprawne wpisy profili:</span> {view.ignored}
            </p>
          )}
          {projectId ? (
            <Select
              label={`Profil projektu ${projectName ?? ''}`.trim()}
              items={[{ id: NONE, label: 'Bez profilu' }, ...view.profiles.map((p) => ({ id: p.id, label: p.name }))]}
              selectedKey={view.picked ?? NONE}
              onSelectionChange={(key) => void pick(String(key))}
              description="Wybór zostaje na tym komputerze, nigdy w repozytorium."
            />
          ) : (
            <p className="muted small">Otwórz projekt, aby wybrać jego profil.</p>
          )}
          {view.profiles.length === 0 ? (
            <p className="muted small">Nie ma jeszcze profili.</p>
          ) : (
            <ul className="ext-profile-list">
              {view.profiles.map((profile) => (
                <li key={`${profile.location}-${profile.id}`} className="card" data-profile={profile.id}>
                  <div className="ext-review-head">
                    <h3>{profile.name}</h3>
                    <span className="badge">{profile.location === 'team' ? 'Zespołu' : 'Mój'}</span>
                    {view.picked === profile.id && <span className="badge sev-low">Wybrany</span>}
                    <span className="grow" />
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Eksportuj profil ${profile.name}`}
                      onPress={() => void exportAll([profile.id])}
                    >
                      <Download />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Usuń profil ${profile.name}`}
                      onPress={() => setRemoving(profile)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <p className="muted small">
                    <Layers aria-hidden /> <span>Wtyczki:</span> {profile.plugins.map((p) => p.name).join(', ')}
                  </p>
                  <Plan steps={rebuildPlan(profile, installed)} plugins={plugins} onRebuild={onRebuild} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {saving && view && (
        <SaveProfile
          projectId={projectId}
          teamWritable={Boolean(projectId) && view.teamWritable}
          taken={view.profiles.map((p) => p.id)}
          onClose={() => setSaving(false)}
          onSaved={() => void load()}
        />
      )}
      {importing && (
        <ImportProfiles
          preview={importing}
          projectId={projectId}
          onClose={() => setImporting(undefined)}
          onDone={() => void load()}
        />
      )}
      {removing && (
        <Modal
          title="Usunąć profil?"
          onClose={() => setRemoving(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setRemoving(undefined)}>
                Anuluj
              </Button>
              <Button
                variant="danger-solid"
                onPress={() => {
                  const target = removing
                  setRemoving(undefined)
                  void attempt(() => api.extProfileRemove(target.id, projectId), 'Profil usunięty.').then(load)
                }}
              >
                <Trash2 /> Usuń profil
              </Button>
            </>
          }
        >
          <p>
            <span>Profil</span> <b>{removing.name}</b>{' '}
            <span>zniknie z listy. Wtyczki zostają na miejscu i działają jak dotąd.</span>
          </p>
        </Modal>
      )}
    </section>
  )
}
