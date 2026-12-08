/*
 * The fork path in the "Extend the Agent" view (.docs/adr/0005-extension-runtime-and-review.md, "Fork path"): for a
 * change deeper than a plugin, a git worktree of the Agent's own source on the branch `fork/<name>`, built with the
 * source's own scripts and started as a separate development build with its own data folder, beside the installed
 * app and never in its place. The card names the source (a clone the app made of the public repository or the
 * person's own clone), makes a change from a name, and for each change builds it after a question that says what
 * runs, starts and stops its development build, opens its worktree as a project for the person's agents, shows the
 * log, and prepares a pull request draft whose title and text the person edits; the draft is sent only on their
 * press. Removing asks first and keeps the branch.
 */
import { FolderOpen, GitFork, GitPullRequestDraft, Hammer, Play, Plus, Square, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { forkNameProblem, type ForkInfo, type ForkPhase, type ForkPrDraft, type ForkState } from '@shared/agent-fork'
import { Modal, Spinner } from './ui'
import { api, on as onEvent } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { TextField, Textarea } from '@skribly/ui/forms'

const PHASE: Record<ForkPhase, { text: string; tone: string }> = {
  new: { text: 'Niezbudowana', tone: '' },
  building: { text: 'Buduje się', tone: 'sev-medium' },
  built: { text: 'Zbudowana', tone: 'sev-low' },
  failed: { text: 'Błąd budowania', tone: 'sev-high' },
  running: { text: 'Działa', tone: 'sev-low' }
}

function PrDraft({ name, onClose, onDone }: { name: string; onClose: () => void; onDone: () => void }) {
  const [draft, setDraft] = useState<ForkPrDraft>()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    const read = async () => {
      const next = await attempt(() => api.extForkPrDraft(name))
      if (!next || !live) return
      setDraft(next)
      setTitle(next.title)
      setBody(next.body)
    }
    void read()
    return () => {
      live = false
    }
  }, [name])

  const ready = Boolean(draft && !draft.dirty && draft.commits.length && title.trim() && !busy)

  const send = async () => {
    setBusy(true)
    const result = await attempt(() => api.extForkPrCreate({ name, title, body }))
    setBusy(false)
    if (!result) return
    useApp.getState().toast('ok', `Szkic pull requesta: ${result.url}`)
    onDone()
    onClose()
  }

  return (
    <Modal
      title={`Szkic pull requesta: ${name}`}
      wide
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!ready} onPress={() => void send()}>
            {busy ? <Spinner /> : <GitPullRequestDraft />} Utwórz szkic pull requesta
          </Button>
        </>
      }
    >
      {!draft ? (
        <Spinner />
      ) : (
        <div className="ext-profile-form">
          <p className="small">
            <span>Cel:</span> <code>{`${draft.upstream} ${draft.base} ← ${draft.branch}`}</code>
          </p>
          {draft.dirty && (
            <p className="ext-note" role="note">
              W tej zmianie są niezacommitowane pliki. Zrób commit, zanim powstanie szkic.
            </p>
          )}
          {draft.commits.length === 0 ? (
            <p className="ext-note" role="note">
              Ta zmiana nie ma jeszcze żadnego commita ponad develop.
            </p>
          ) : (
            <pre className="output-box" aria-label="Commity ponad develop">
              {draft.commits.join('\n')}
            </pre>
          )}
          <TextField label="Tytuł" value={title} onChange={setTitle} maxLength={200} />
          <Textarea label="Opis" rows={6} value={body} onChange={setBody} />
          <p className="tiny muted">
            Gałąź trafi do skribly/agent, jeśli masz tam prawo zapisu, a w przeciwnym razie do Twojego forka na GitHubie
            (GitHub CLI utworzy go, jeśli go nie ma). Potem GitHub CLI otworzy szkic pull requesta. Nic nie zostanie
            scalone.
          </p>
        </div>
      )}
    </Modal>
  )
}

function ForkCard({ fork, running, onChange }: { fork: ForkInfo; running?: string; onChange: () => void }) {
  const [confirm, setConfirm] = useState<'build' | 'remove' | 'pr'>()
  const busy = Boolean(fork.busy) || fork.phase === 'building'
  const phase = fork.missing ? { text: 'Brak folderu', tone: 'sev-high' } : PHASE[fork.phase]
  const stale = fork.builtHead && fork.head && fork.builtHead !== fork.head

  const act = async <T,>(work: () => Promise<T>, done?: string) => {
    await attempt(work, done)
    onChange()
  }

  const openProject = () =>
    void attempt(async () => {
      const added = await api.projectAdd(fork.path)
      if (!added) return
      await useApp.getState().refreshProjects()
      useApp.getState().setProject(added.id)
    })

  return (
    <li className="card" data-fork={fork.name}>
      <div className="ext-review-head">
        <h3>{fork.name}</h3>
        <span className={`badge ${phase.tone}`}>{phase.text}</span>
        {fork.dirty && <span className="badge sev-medium">Niezacommitowane pliki</span>}
        {busy && <Spinner />}
      </div>
      <p className="muted small">
        <code>{fork.branch}</code> <span>Commity ponad develop:</span> {fork.ahead}
      </p>
      <p className="tiny muted ext-fork-path">
        <code>{fork.path}</code>
      </p>
      {stale && (
        <p className="ext-note" role="note">
          Są commity nowsze niż zbudowana wersja. Zbuduj ją jeszcze raz, aby je zobaczyć.
        </p>
      )}
      {fork.error && (
        <p className="ext-note" role="note">
          <code>{fork.error}</code>
        </p>
      )}
      <div className="toolbar wrap">
        <Button
          size="sm"
          variant="outline"
          isDisabled={busy || fork.missing || fork.phase === 'running'}
          onPress={() => setConfirm('build')}
        >
          <Hammer /> Zbuduj
        </Button>
        {fork.phase === 'running' ? (
          <Button
            size="sm"
            isDisabled={fork.busy === 'stop'}
            onPress={() => void act(() => api.extForkStop(fork.name), 'Wersja deweloperska zatrzymana.')}
          >
            <Square /> Zatrzymaj wersję deweloperską
          </Button>
        ) : (
          <Button
            size="sm"
            isDisabled={busy || fork.missing || fork.phase !== 'built' || Boolean(running)}
            onPress={() => void act(() => api.extForkStart(fork.name))}
          >
            <Play /> Uruchom wersję deweloperską
          </Button>
        )}
        <Button size="sm" variant="outline" isDisabled={fork.missing} onPress={openProject}>
          <FolderOpen /> Otwórz jako projekt
        </Button>
        <Button
          size="sm"
          variant="outline"
          isDisabled={busy || fork.missing || fork.ahead === 0}
          onPress={() => setConfirm('pr')}
        >
          <GitPullRequestDraft /> Szkic pull requesta
        </Button>
        {fork.pr && (
          <Button size="sm" variant="ghost" onPress={() => void api.openExternal(fork.pr ?? '')}>
            Otwórz szkic na GitHubie
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Usuń zmianę ${fork.name}`}
          isDisabled={busy}
          onPress={() => setConfirm('remove')}
        >
          <Trash2 />
        </Button>
      </div>
      {fork.log.length > 0 && (
        <details>
          <summary>Dziennik budowania i uruchomienia</summary>
          <div className="output-box ext-diff" tabIndex={0} aria-label={`Dziennik zmiany ${fork.name}`}>
            {fork.log.join('\n')}
          </div>
        </details>
      )}
      {confirm === 'build' && (
        <Modal
          title={`Zbudować zmianę ${fork.name}?`}
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setConfirm(undefined)}>
                Anuluj
              </Button>
              <Button
                onPress={() => {
                  setConfirm(undefined)
                  void act(() => api.extForkBuild(fork.name))
                }}
              >
                <Hammer /> Zbuduj
              </Button>
            </>
          }
        >
          <p>
            <span>Budowanie uruchamia w worktree</span> <code>{'npm ci && npm run build'}</code>
            <span>
              : skrypty instalacji i budowania tego źródła działają z Twoimi uprawnieniami i pobierają pakiety z
              rejestru npm. Trwa to kilka minut.
            </span>
          </p>
        </Modal>
      )}
      {confirm === 'remove' && (
        <Modal
          title={`Usunąć zmianę ${fork.name}?`}
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setConfirm(undefined)}>
                Anuluj
              </Button>
              <Button
                variant="danger-solid"
                onPress={() => {
                  setConfirm(undefined)
                  void act(() => api.extForkRemove({ name: fork.name, force: fork.dirty }), 'Zmiana usunięta.')
                }}
              >
                <Trash2 /> Usuń zmianę
              </Button>
            </>
          }
        >
          <p>
            <span>Worktree i folder danych wersji deweloperskiej znikną. Gałąź</span> <code>{fork.branch}</code>{' '}
            <span>zostaje w źródle, więc możesz do niej wrócić.</span>
          </p>
          {fork.dirty && <p className="ext-note">Niezacommitowane pliki tej zmiany zostaną utracone.</p>}
        </Modal>
      )}
      {confirm === 'pr' && <PrDraft name={fork.name} onClose={() => setConfirm(undefined)} onDone={onChange} />}
    </li>
  )
}

export function ExtensionFork() {
  const [state, setState] = useState<ForkState>()
  const [name, setName] = useState('')
  const [working, setWorking] = useState(false)

  const load = useCallback(async () => {
    const next = await attempt(() => api.extFork())
    if (next) setState(next)
  }, [])

  useEffect(() => {
    let live = true
    const read = async () => {
      const next = await attempt(() => api.extFork())
      if (next && live) setState(next)
    }
    void read()
    const off = onEvent('ext:fork', setState)
    return () => {
      live = false
      off()
    }
  }, [])

  const problem = name ? forkNameProblem(name) : undefined

  const source = async (work: () => Promise<ForkState | null>) => {
    setWorking(true)
    const next = await attempt(work)
    setWorking(false)
    if (next) setState(next)
  }

  const create = async () => {
    setWorking(true)
    const made = await attempt(() => api.extForkCreate(name), 'Worktree gotowe.')
    setWorking(false)
    if (made) setName('')
    await load()
  }

  return (
    <section className="card ext-fork" aria-labelledby="fork-title">
      <div className="ext-review-head">
        <h2 id="fork-title">Głębsze zmiany: fork agenta</h2>
      </div>
      <p className="muted">
        Wtyczka nie zmieni samej aplikacji. Głębszą zmianę robisz w kopii źródła agenta: w worktree git, zbudowanym i
        uruchomionym jako osobna wersja deweloperska z własnym folderem danych. Zainstalowana aplikacja nigdy nie jest
        podmieniana, a szkic pull requesta powstaje tylko na Twoje polecenie.
      </p>
      {!state ? (
        <Spinner />
      ) : (
        <>
          {state.source ? (
            <p className="small">
              <span>Źródło:</span> <code>{state.source.path}</code>{' '}
              <span className="badge">{state.source.cloned ? 'Klon aplikacji' : 'Twój klon'}</span>
            </p>
          ) : (
            <p className="muted small">
              Najpierw źródło: klon publicznego repozytorium w folderze danych aplikacji albo Twój własny klon.
            </p>
          )}
          <div className="toolbar wrap">
            {!state.source?.cloned && (
              <Button
                size="sm"
                variant={state.source ? 'outline' : 'primary'}
                isDisabled={working}
                onPress={() => void source(() => api.extForkSourceClone())}
              >
                {working ? <Spinner /> : <GitFork />} Sklonuj publiczne repozytorium
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              isDisabled={working}
              onPress={() => void source(() => api.extForkSourcePick())}
            >
              <FolderOpen /> {state.source ? 'Zmień źródło' : 'Wskaż swój klon'}
            </Button>
          </div>
          {state.source && (
            <div className="ext-wish-row">
              <TextField
                label="Nazwa zmiany"
                value={name}
                onChange={(value) => setName(value.trim().toLowerCase())}
                maxLength={40}
                isInvalid={Boolean(problem)}
                errorMessage={problem}
                description="Gałąź fork/<nazwa>, utworzona od develop źródła."
              />
              <Button isDisabled={!name || Boolean(problem) || working} onPress={() => void create()}>
                <Plus /> Utwórz worktree
              </Button>
            </div>
          )}
          {state.forks.length === 0 ? (
            <p className="muted small">Nie ma jeszcze zmian.</p>
          ) : (
            <ul className="ext-profile-list">
              {state.forks.map((fork) => (
                <ForkCard key={fork.name} fork={fork} running={state.running} onChange={() => void load()} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
