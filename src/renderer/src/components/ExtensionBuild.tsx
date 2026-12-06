/*
 * Building a plugin from a wish in the "Extend the Agent" view (.docs/adr/0005-extension-runtime-and-review.md): the
 * wish form (the wish in the person's words, a name suggested from it, a picker of the installed coding agents, where
 * only the agents with a build guard can be chosen, the time limit and the budget within their safe bounds, and the
 * switch that allows package installs) and the build pane: the agent's terminal with, beside it, the time left, the
 * cost against the budget (or why only the time limit applies), the steps committed so far, the protection the
 * plugin's code gets when the person lets the agent run it (SandboxNote: the macOS sandbox profile, bubblewrap, or no
 * sandbox on this system and why, always offline; the review page shows the same note before and after its test run),
 * that an allowed install is run by the app registry-only and without scripts, and the stop button. The same form changes an existing plugin: the name is fixed and the wish is the change.
 */
import { Hammer, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import { BUILD_AGENTS, LIMITS, suggestName, timeLeft, type BuildState } from '@shared/extension-build'
import type { AgentId, AgentInfo, NoSandboxReason, SandboxInfo } from '@shared/types'
import { Spinner } from './ui'
import { TerminalView } from './TerminalView'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Checkbox, Select, TextField, Textarea } from '@skribly/ui/forms'

const clock = (ms: number): string => {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const usd = (value: number): string => `$${value.toFixed(2)}`

export function WishForm({
  taken,
  change,
  initialWish,
  onStarted,
  onCancel
}: {
  taken: string[]
  change?: string
  initialWish?: string
  onStarted: (build: BuildState) => void
  onCancel: () => void
}) {
  const [wish, setWish] = useState(initialWish ?? '')
  const [name, setName] = useState(change ?? '')
  const [named, setNamed] = useState(Boolean(change))
  const [agents, setAgents] = useState<AgentInfo[]>()
  const [agent, setAgent] = useState<AgentId>()
  const [minutes, setMinutes] = useState(String(LIMITS.minutes.default))
  const [budget, setBudget] = useState(String(LIMITS.budget.default))
  const [network, setNetwork] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const detect = async () => {
      const installed = ((await attempt(() => api.agentsDetect())) ?? []).filter((a) => a.installed)
      setAgents(installed)
      setAgent((current) => current ?? installed.find((a) => BUILD_AGENTS.includes(a.id))?.id)
    }
    void detect()
  }, [])

  const shownName = named ? name : wish.trim() ? suggestName(wish, taken) : ''
  const limitsOk =
    Number(minutes) >= LIMITS.minutes.min &&
    Number(minutes) <= LIMITS.minutes.max &&
    Number(budget) >= LIMITS.budget.min &&
    Number(budget) <= LIMITS.budget.max
  const ready = wish.trim() && shownName && agent && limitsOk && !busy

  const start = async () => {
    if (!agent) return
    setBusy(true)
    const build = await attempt(() =>
      api.extBuildStart({
        wish,
        name: shownName,
        agent,
        minutes: Number(minutes),
        budget: Number(budget),
        network,
        change: Boolean(change)
      })
    )
    setBusy(false)
    if (build) onStarted(build)
  }

  return (
    <section className="card ext-wish" aria-labelledby="wish-title">
      <h2 id="wish-title">{change ? 'Zmień to rozszerzenie' : 'Nowe rozszerzenie'}</h2>
      <p className="muted">
        Opisz własnymi słowami, co ma robić. Jeden z Twoich agentów zbuduje wtyczkę w jej folderze, pod strażnikiem
        aplikacji, a potem trafi ona do przeglądu. Nic nie zostanie włączone samo.
      </p>
      <Textarea
        label={change ? 'Opisz, co zmienić' : 'Opisz, czego potrzebujesz'}
        rows={5}
        value={wish}
        onChange={setWish}
        placeholder="Na przykład: widok z licznikiem, który zlicza kliknięcia przycisku."
      />
      <div className="ext-wish-row">
        <TextField
          label="Nazwa wtyczki"
          value={shownName}
          isReadOnly={Boolean(change)}
          onChange={(value) => {
            setNamed(true)
            setName(value.toLowerCase())
          }}
          description="Małe litery, cyfry i myślniki. Podpowiadamy ją z opisu."
        />
        {agents === undefined ? (
          <Spinner />
        ) : agents.length === 0 ? (
          <p className="ext-note" role="note">
            Nie znaleziono żadnego agenta. Zainstaluj Claude Code albo Codex.
          </p>
        ) : (
          <Select
            label="Agent, który zbuduje wtyczkę"
            items={agents.map((a) => ({
              id: a.id,
              label: BUILD_AGENTS.includes(a.id) ? a.name : `${a.name} (bez strażnika budowania)`,
              isDisabled: !BUILD_AGENTS.includes(a.id)
            }))}
            selectedKey={agent ?? null}
            onSelectionChange={(key) => setAgent(String(key) as AgentId)}
            description="Budować mogą agenci, których aplikacja umie pilnować: Claude Code i Codex."
          />
        )}
      </div>
      <div className="ext-wish-row">
        <TextField
          label="Limit czasu (minuty)"
          type="number"
          inputMode="numeric"
          value={minutes}
          onChange={setMinutes}
          description="Od 5 do 120 minut."
        />
        <TextField
          label="Budżet (USD)"
          type="number"
          inputMode="decimal"
          value={budget}
          onChange={setBudget}
          description="Od 0,25 do 10 USD. Liczony z sesji Claude Code, gdy pozwolisz czytać jej historię."
        />
      </div>
      <Checkbox isSelected={network} onChange={setNetwork}>
        Pozwól agentowi instalować pakiety z sieci
      </Checkbox>
      <div className="toolbar wrap">
        <Button isDisabled={!ready} onPress={() => void start()}>
          {busy ? <Spinner /> : <Hammer />} Zbuduj
        </Button>
        <Button variant="outline" onPress={onCancel}>
          Anuluj
        </Button>
      </div>
    </section>
  )
}

const NO_SANDBOX: Record<NoSandboxReason, string> = {
  windows:
    'Windows nie ma wbudowanej piaskownicy, której aplikacja mogłaby użyć, więc kod wtyczki działa z Twoimi uprawnieniami.',
  missing:
    'Nie znaleziono programu bubblewrap (bwrap), więc kod wtyczki działa z Twoimi uprawnieniami. Zainstaluj bubblewrap, aby działał w piaskownicy.',
  broken: 'Piaskownica systemu nie zadziałała na tym komputerze, więc kod wtyczki działa z Twoimi uprawnieniami.',
  unsupported:
    'Ten system nie ma piaskownicy, której aplikacja umie użyć, więc kod wtyczki działa z Twoimi uprawnieniami.'
}

export const sandboxLabel = (sandbox: SandboxInfo): string =>
  sandbox.kind === 'macos'
    ? 'Piaskownica: profil macOS'
    : sandbox.kind === 'bubblewrap'
      ? 'Piaskownica: bubblewrap'
      : 'Brak piaskownicy w tym systemie'

export function SandboxNote({ sandbox }: { sandbox: SandboxInfo }) {
  return (
    <div className="ext-sandbox" data-testid="plugin-sandbox" data-kind={sandbox.kind}>
      <output className={`badge ${sandbox.kind === 'none' ? 'sev-medium' : 'sev-info'}`}>
        {sandboxLabel(sandbox)}
      </output>
      <p className={sandbox.kind === 'none' ? 'ext-note' : 'muted'} role={sandbox.kind === 'none' ? 'note' : undefined}>
        {sandbox.kind === 'none'
          ? NO_SANDBOX[sandbox.reason ?? 'unsupported']
          : 'Kod wtyczki działa w piaskownicy bez sieci: może pisać tylko w swoim folderze i w folderze tymczasowym tego uruchomienia i nie czyta Twojego folderu domowego.'}
      </p>
    </div>
  )
}

const PHASE_TEXT: Record<BuildState['phase'], string> = {
  running: 'Agent pracuje',
  finished: 'Agent skończył',
  stopped: 'Zatrzymano na Twoją prośbę',
  time: 'Zatrzymano: minął limit czasu',
  budget: 'Zatrzymano: wyczerpany budżet',
  failed: 'Nie udało się uruchomić agenta'
}

export const phaseText = (phase: BuildState['phase']): string => PHASE_TEXT[phase]

export function BuildPane({ build }: { build: BuildState }) {
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (build.phase !== 'running') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [build.phase])

  return (
    <div className="ext-build">
      <section className="ext-build-term" aria-label={`Sesja agenta: ${build.name}`}>
        <TerminalView id={build.terminal} />
      </section>
      <aside className="card ext-build-side" aria-labelledby="build-title">
        <h2 id="build-title">{build.name}</h2>
        <p className="muted ext-wish-text">{build.wish}</p>
        <output className="badge sev-info">{PHASE_TEXT[build.phase]}</output>
        <dl className="ext-build-facts">
          <dt>Pozostały czas</dt>
          <dd data-testid="build-time">{clock(timeLeft(build, now))}</dd>
          <dt>Koszt sesji</dt>
          <dd data-testid="build-cost">
            {build.costKnown ? `${usd(build.cost ?? 0)} / ${usd(build.budget)}` : `— / ${usd(build.budget)}`}
          </dd>
          <dt>Zapisane kroki</dt>
          <dd data-testid="build-steps">{build.steps}</dd>
        </dl>
        {!build.costKnown && (
          <p className="ext-note" role="note">
            Kosztu nie widać, bo aplikacja nie czyta historii tego agenta (Ustawienia → Prywatność). Działa tylko limit
            czasu.
          </p>
        )}
        <p className="muted">
          Strażnik pozwala agentowi zmieniać pliki tylko w folderze wtyczki. Zanim agent uruchomi kod wtyczki, na
          przykład jej testy, zapyta Cię w swojej sesji: ten kod działa na Twoim komputerze, więc sprawdź, co robi.
          Każdy skończony krok trafia do historii wtyczki.
        </p>
        {build.sandbox ? (
          <SandboxNote sandbox={build.sandbox} />
        ) : (
          <p className="muted">Codex uruchamia kod we własnej piaskownicy (workspace-write).</p>
        )}
        {build.network && (
          <p className="muted">
            Instalacje pakietów uruchamia aplikacja poza piaskownicą: tylko z rejestru npm i bez skryptów
            instalacyjnych.
          </p>
        )}
        <Button
          variant="outline"
          isDisabled={busy || build.phase !== 'running'}
          onPress={() => {
            setBusy(true)
            void attempt(() => api.extBuildStop()).finally(() => setBusy(false))
          }}
        >
          {busy ? <Spinner /> : <Square />} Zatrzymaj i przejrzyj
        </Button>
      </aside>
    </div>
  )
}
