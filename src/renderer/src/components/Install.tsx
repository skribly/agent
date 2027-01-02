/*
 * This module manages agent and tool installation jobs from the renderer.
 * It starts the installers, tracks their progress, and exposes install controls.
 *
 * Install and login by button: Skribly runs the right command in a terminal nobody has to see, and InstallStep shows a
 * progress bar, the questions of the installer as buttons and the sign-in with its link. Agents are detected again at the
 * end. The command and the terminal itself are only in the details, for a program that says something the app cannot read.
 * Login uses the job name login:<tool>. The screen and the end of an install arrive as events from the main process.
 * One click is enough: a missing prerequisite is installed first and the work goes on to the tool (only Homebrew waits
 * for a click), and a new agent goes straight on to its sign-in when the main process says it is needed. A sign-in that
 * runs inside the agent's own screen ends by itself when the main process sees the signed-in file, or with the Done
 * button. The install dialog is mounted once in App. When a newer version of an agent's CLI is known, CliUpdateButton
 * confirms and runs that agent's update command in the same way. An update the app made by itself (autoUpdateAgents) is
 * announced here.
 */
import { CheckCircle2, Download, ExternalLink, LogIn, XCircle } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import type { AgentId, InstallPlan, InstallStart } from '@shared/types'
import type { AgentCliUpdate } from '@shared/cli-update'
import type { InstallScreen } from '@shared/install-screen'
import { api, on } from '../lib/api'
import { useApp } from '../store/app'
import { tr } from '../i18n/current'
import { InstallProgress, InstallStep, InstallWay, type Way } from './InstallStep'
import { TerminalView } from './TerminalView'
import { Modal, Spinner } from './ui'
import { Button } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

const NAMES: Record<string, string> = {
  node: 'Node.js',
  python: 'Python',
  brew: 'Homebrew',
  gh: 'GitHub CLI',
  glab: 'GitLab CLI',
  cursor: 'Cursor Agent',
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini CLI',
  grok: 'Grok Build',
  antigravity: 'Antigravity CLI',
  docker: 'Docker',
  git: 'Git'
}

interface Job {
  tool: string
  start?: InstallStart
  state: 'starting' | 'running' | 'ok' | 'failed' | 'needs' | 'url'
  code?: number
  missing?: boolean
  error?: string
  before?: string
  done: readonly string[]
  step?: InstallScreen
  proceed?: () => void
  retry?: () => void
}

interface Chain {
  tried: readonly string[]
  done?: readonly string[]
  before?: string
  proceed?: () => void
}

const useInstall = create<{
  job?: Job
  minimized: boolean
  set: (p: Partial<{ job?: Job; minimized: boolean }>) => void
}>((set) => ({ minimized: false, set: (p) => set(p) }))

export async function runInstall(
  tool: string,
  onDone?: (ok: boolean) => void,
  confirmed?: string,
  chain: Chain = { tried: [] }
): Promise<void> {
  const { set } = useInstall.getState()
  const base = {
    tool,
    before: chain.before,
    done: chain.done ?? [],
    proceed: chain.proceed,
    retry: () => void runInstall(tool, onDone, confirmed, chain)
  }
  set({ job: { ...base, state: 'starting' }, minimized: false })
  callbacks.set(tool, onDone)
  try {
    const start = await api.installTool(tool, confirmed)
    if (start.kind === 'url') {
      set({ job: { ...base, start, state: 'url' } })
      if (start.plan.url) void api.openExternal(start.plan.url)
      return
    }
    if (start.kind === 'terminal') {
      set({ job: { ...base, start, state: 'running' } })
      return
    }
    const first = start.prerequisite
    const tried = [...chain.tried, first]
    const proceed = () =>
      void runInstall(first, undefined, undefined, {
        tried,
        done: chain.done,
        before: start.plan.name,
        proceed: () =>
          void runInstall(tool, onDone, confirmed, {
            ...chain,
            tried,
            done: [...(chain.done ?? []), NAMES[first] || first]
          })
      })
    if (first === 'brew' || chain.tried.includes(first)) set({ job: { ...base, start, state: 'needs', proceed } })
    else proceed()
  } catch (e) {
    set({ job: { ...base, state: 'failed', error: (e as Error).message } })
  }
}
const callbacks = new Map<string, ((ok: boolean) => void) | undefined>()
const ended = new Set<string>()

function endJob(job: Job, done: boolean): void {
  if (job.start?.kind === 'terminal') {
    if (job.state === 'running') {
      ended.add(job.start.terminalId)
      if (done) callbacks.get(job.tool)?.(true)
      callbacks.delete(job.tool)
    }
    void api.termKill(job.start.terminalId).catch(() => undefined)
  }
  useInstall.getState().set({ job: undefined })
  if (done) void useApp.getState().refreshAgents(true)
}

on('install:step', ({ terminalId, step }) => {
  const { job, set } = useInstall.getState()
  if (job?.state === 'running' && job.start?.kind === 'terminal' && job.start.terminalId === terminalId) {
    set({ job: { ...job, step }, ...(step.ask && step.ask.key !== job.step?.ask?.key ? { minimized: false } : {}) })
  }
})

on('install:done', ({ id, terminalId, ok, code, missing, next }) => {
  if (ended.delete(terminalId)) return
  const { job, set } = useInstall.getState()
  const current = job?.start?.kind === 'terminal' && job.start.terminalId === terminalId
  if (current) set({ job: { ...job, state: ok ? 'ok' : 'failed', code, missing } })
  const app = useApp.getState()
  void app.refreshAgents(true)
  const name = job?.start?.plan.name || NAMES[id] || id
  const login = id.startsWith('login:')
  if (ok && login) void api.termKill(terminalId).catch(() => undefined)
  app.toast(
    ok ? 'ok' : 'error',
    ok
      ? login
        ? `${name}: gotowe.`
        : `Zainstalowano: ${name}.`
      : missing
        ? `${name}: instalator skończył, ale programu nie widać. Szczegóły w oknie instalacji.`
        : `${name}: polecenie zakończyło się kodem ${code}. Szczegóły w oknie instalacji.`
  )
  if (!ok) set({ minimized: false })
  callbacks.get(id)?.(ok)
  callbacks.delete(id)
  if (!ok || !current) return
  const proceed =
    job.proceed ??
    (next ? () => void runInstall(next, undefined, undefined, { tried: [], done: [...job.done, name] }) : undefined)
  if (!proceed) return
  void api.termKill(terminalId).catch(() => undefined)
  proceed()
})

on('agent-cli:updated', ({ name, ok, version }) => {
  const app = useApp.getState()
  void app.refreshAgents()
  if (ok) app.toast('ok', `Zaktualizowano CLI: ${name} ${version}`)
  else app.toast('info', `CLI nie zaktualizowało się samo: ${name}. Użyj przycisku w Ustawieniach → Agenci.`)
})

export function InstallDetails({ tool, command }: { tool: string; command?: string }) {
  const [plan, setPlan] = useState<InstallPlan>()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (open && !command && !plan)
      void api
        .installPlan(tool)
        .then(setPlan)
        .catch(() => undefined)
  }, [open, command, plan, tool])
  const cmd = command || plan?.command
  return (
    <details className="install-details" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Szczegóły</summary>
      {cmd ? (
        <code className="output-box">{cmd}</code>
      ) : open && !plan ? (
        <Spinner />
      ) : (
        <span className="tiny muted">Instalacja przez stronę producenta.</span>
      )}
    </details>
  )
}

export function InstallButton({
  tool,
  label,
  primary = true,
  small,
  icon,
  onDone
}: {
  tool: string
  label?: ReactNode
  primary?: boolean
  small?: boolean
  icon?: ReactNode
  onDone?: (ok: boolean) => void
}) {
  const job = useInstall((s) => s.job)
  const busy = job?.tool === tool && (job.state === 'starting' || job.state === 'running')
  const login = tool.startsWith('login:')
  return (
    <Tooltip
      content={
        login
          ? 'Otworzy stronę logowania w przeglądarce'
          : 'Skribly zainstaluje to za Ciebie — postęp zobaczysz w okienku'
      }
    >
      <Button
        variant={primary ? 'primary' : 'outline'}
        size={small ? 'sm' : 'md'}
        isDisabled={busy}
        onPress={() => void runInstall(tool, onDone)}
      >
        {busy ? <Spinner /> : icon || (login ? <LogIn /> : <Download />)}{' '}
        {busy ? (login ? 'Logowanie…' : 'Instaluję…') : label || (login ? 'Zaloguj' : 'Zainstaluj')}
      </Button>
    </Tooltip>
  )
}

function wayOf(job: Job, name: string, login: boolean): Way[] {
  const done: Way[] = job.done.map((n) => ({ name: n, state: 'done' }))
  const now: Way = { name: login ? 'Logowanie' : name, state: job.state === 'ok' ? 'done' : 'now' }
  const next: Way[] = job.before ? [{ name: job.before, state: 'next' }] : []
  const signIn: Way[] = job.start?.plan.signIn && job.state !== 'ok' ? [{ name: 'Logowanie', state: 'next' }] : []
  return [...done, now, ...next, ...signIn]
}

export function InstallHost() {
  const { job, minimized, set } = useInstall()
  const [openFor, setOpenFor] = useState<string>()
  if (!job || minimized) {
    if (job && minimized && (job.state === 'running' || job.state === 'starting'))
      return (
        <button className="install-chip" onClick={() => set({ minimized: false })} title="Pokaż postęp instalacji">
          <Spinner /> {job.start?.plan.name || NAMES[job.tool] || job.tool}…
        </button>
      )
    return null
  }
  const plan = job.start?.plan
  const name = plan?.name || NAMES[job.tool] || job.tool
  const login = job.tool.startsWith('login:')
  const busy = job.state === 'starting' || job.state === 'running'
  const terminalId = job.start?.kind === 'terminal' ? job.start.terminalId : undefined
  const close = () => endJob(job, false)
  const url = plan?.url
  const prereq = job.start?.kind === 'needs' ? job.start.prerequisite : undefined
  return (
    <Modal
      wide
      title={login ? tr(`Logowanie: ${NAMES[job.tool.slice(6)] || job.tool.slice(6)}`) : tr(`Instalacja: ${name}`)}
      onClose={job.state === 'running' ? () => set({ minimized: true }) : close}
      footer={
        <>
          {url && (
            <Button variant="ghost" style={{ marginInlineEnd: 'auto' }} onPress={() => void api.openExternal(url)}>
              <ExternalLink /> Strona producenta
            </Button>
          )}
          {job.state === 'running' && (
            <Button variant="outline" onPress={() => set({ minimized: true })}>
              Zwiń do tła
            </Button>
          )}
          {job.state === 'failed' && (
            <Button variant="outline" onPress={() => job.retry?.()}>
              Spróbuj ponownie
            </Button>
          )}
          <Button variant={job.state === 'running' ? 'outline' : 'primary'} onPress={close}>
            {job.state === 'running' ? 'Przerwij i zamknij' : 'Zamknij'}
          </Button>
          {job.state === 'running' && plan?.stays && <Button onPress={() => endJob(job, true)}>{tr('Gotowe')}</Button>}
        </>
      }
    >
      <div className="col" style={{ gap: 14 }}>
        <InstallWay way={wayOf(job, name, login)} />
        <div className="row" style={{ gap: 8 }}>
          {busy ? (
            <Spinner />
          ) : job.state === 'ok' ? (
            <CheckCircle2 color="var(--ok)" />
          ) : job.state === 'failed' ? (
            <XCircle color="var(--danger)" />
          ) : (
            <Download color="var(--accent)" />
          )}
          <span className="grow">
            {job.state === 'starting' && 'Przygotowuję…'}
            {job.state === 'running' &&
              (job.step?.ask && !job.step.url
                ? 'Odpowiedz poniżej, a reszta pójdzie dalej sama.'
                : login
                  ? job.step?.code
                    ? 'Otwórz stronę logowania i wpisz na niej kod.'
                    : job.step?.url
                      ? 'Zaloguj się w przeglądarce i wróć tutaj. Skribly samo zauważy, że to już.'
                      : 'Otwieram logowanie…'
                  : job.before
                    ? `Najpierw instaluję ${name}, potem samo ruszy: ${job.before}.`
                    : 'Instaluję… możesz zwinąć to okno, powiadomię Cię o końcu.')}
            {job.state === 'ok' &&
              (login ? 'Zalogowano. Możesz zaczynać.' : tr(`${name} zainstalowany. Agenci zostali wykryci ponownie.`))}
            {job.state === 'failed' &&
              (job.error ||
                (job.missing
                  ? 'Instalator skończył pracę, ale programu nie ma ani w PATH, ani w znanych folderach. Log jest w szczegółach.'
                  : `Polecenie zakończyło się kodem ${job.code}. Log jest w szczegółach.`))}
            {job.state === 'url' &&
              `${name} instaluje się instalatorem producenta — otworzyłem stronę pobierania. Po instalacji wróć i kliknij „Wykryj ponownie”.`}
            {job.state === 'needs' &&
              `Najpierw potrzebny jest ${NAMES[prereq ?? ''] || prereq}. Zainstaluj go, potem wróć do ${name}.`}
          </span>
        </div>
        {job.state === 'needs' && prereq && (
          <div className="row">
            <Button onPress={() => job.proceed?.()}>
              <Download /> {tr(`Zainstaluj ${NAMES[prereq] || prereq}`)}
            </Button>
          </div>
        )}
        {busy && !job.step?.ask && !(login && job.step?.url) && (
          <InstallProgress key={job.tool} label={login ? 'Logowanie' : tr(`Instalacja: ${name}`)} step={job.step} />
        )}
        {job.state === 'running' && terminalId && (
          <InstallStep
            key={terminalId}
            terminalId={terminalId}
            step={job.step}
            login={login}
            onHelp={() => setOpenFor(terminalId)}
          />
        )}
        {plan?.command && (
          <details
            className="install-details"
            open={openFor === (terminalId ?? job.tool)}
            onToggle={(e) => {
              const key = terminalId ?? job.tool
              if (e.currentTarget.open) setOpenFor(key)
              else setOpenFor((was) => (was === key ? undefined : was))
            }}
          >
            <summary>Szczegóły techniczne</summary>
            <code className="output-box">{plan.command}</code>
            {terminalId && openFor === terminalId && (
              <div className="install-term">
                <TerminalView id={terminalId} />
              </div>
            )}
          </details>
        )}
      </div>
    </Modal>
  )
}

export function useCliUpdates(): Partial<Record<AgentId, AgentCliUpdate>> {
  const agents = useApp((s) => s.agents)
  const networkOff = useApp((s) => s.settings?.networkOff)
  const [updates, setUpdates] = useState<Partial<Record<AgentId, AgentCliUpdate>>>({})
  const [seen, setSeen] = useState('')
  const key = `${networkOff ? 'off' : 'on'}:${agents.map((a) => `${a.id}:${a.installed}:${a.version ?? ''}`).join(',')}`
  if (seen !== key) {
    setSeen(key)
    if (networkOff) setUpdates({})
    else
      void (async () => {
        try {
          setUpdates(await api.agentCliUpdates())
        } catch {
          setUpdates({})
        }
      })()
  }
  return networkOff ? {} : updates
}

export function CliUpdateButton({ id, name, update }: { id: AgentId; name: string; update: AgentCliUpdate }) {
  const [ask, setAsk] = useState(false)
  return (
    <>
      <span className="badge warn">{tr(`dostępna ${update.latest}`)}</span>
      <Button variant="outline" size="sm" onPress={() => setAsk(true)}>
        {tr('Aktualizuj')}
      </Button>
      {ask && (
        <Modal
          title={tr(`Aktualizować ${name}?`)}
          onClose={() => setAsk(false)}
          footer={
            <>
              <Button variant="outline" onPress={() => setAsk(false)}>
                {tr('Anuluj')}
              </Button>
              <Button
                onPress={() => {
                  setAsk(false)
                  void runInstall(`update:${id}`)
                }}
              >
                {tr('Aktualizuj')}
              </Button>
            </>
          }
        >
          <p>{tr(`Jest nowsza wersja ${update.latest} (teraz ${update.current}). Skribly uruchomi to polecenie:`)}</p>
          <pre className="install-cmd">
            <code>{update.command}</code>
          </pre>
        </Modal>
      )}
    </>
  )
}
