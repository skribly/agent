/*
 * Subscription limits in the title bar, and the recorder setting in Settings → Cost.
 *
 * - TitleLimits: one compact button per agent that has live numbers (Claude Code from the status-line recorder, Codex
 *   from its newest session file), showing the most used window; the tooltip and the accessible name list every
 *   window with its reset time and whether its use runs ahead of or behind an even pace, an arrow marks a most used
 *   window that runs ahead, and the button opens Settings → Cost. It reads on mount, when the window comes back
 *   and every REFRESH_MS while the window is visible; the timer stops while it is hidden, and nothing runs with the
 *   switch off. A window from WARN_AT percent shows as a warning. Hidden below 1100 px of window width by CSS, so the
 *   narrow title bar keeps its search and actions.
 * - LimitsSettings: the switch and the Claude Code recorder, installed or removed only after a confirmation that
 *   names the file it changes and says what happens to a status line the person already has.
 */
import { Gauge, TrendingUp } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  REFRESH_MS,
  highest,
  limitPace,
  limitTone,
  windowSpan,
  type AgentLimits,
  type LimitWindow,
  type LimitsRecorderState,
  type RecorderAction
} from '@shared/plan-limits'
import { api } from '../lib/api'
import { dateTime } from '../lib/format'
import { openSettingsSection } from '../lib/settings-section'
import { tr } from '../i18n'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Switch } from './ui'

const AGENT_LABEL: Record<AgentLimits['agent'], string> = { claude: 'Claude', codex: 'Codex' }

const spanLabel = (w: LimitWindow): string => {
  const { n, unit } = windowSpan(w.minutes)
  return unit === 'h' ? `${n} h` : `${n} ${tr(n === 1 ? 'dzień' : 'dni')}`
}

const paceText = (w: LimitWindow, at: number): string => {
  const pace = limitPace(w, at)
  if (!pace) return ''
  if (pace.state === 'even') return tr('w równym tempie')
  return pace.state === 'ahead'
    ? tr(`${pace.points} pkt przed równym tempem`)
    : tr(`${pace.points} pkt za równym tempem`)
}

const windowLine = (w: LimitWindow, at: number): string =>
  [
    `${spanLabel(w)}: ${Math.round(w.usedPercent)}%`,
    paceText(w, at),
    w.resetsAt ? `${tr('odnowi się')} ${dateTime(new Date(w.resetsAt))}` : ''
  ]
    .filter(Boolean)
    .join(', ')

function AgentLimit({ limits }: { limits: AgentLimits }) {
  const { setView } = useApp()
  const top = highest(limits)
  const tone = limitTone(top)
  const lines = limits.windows.map((w) => windowLine(w, limits.at))
  const ahead = limits.windows.some((w) => w.usedPercent === top && limitPace(w, limits.at)?.state === 'ahead')
  const name = `${AGENT_LABEL[limits.agent]}${limits.plan ? ` (${limits.plan})` : ''}`
  return (
    <Tooltip
      content={
        <span className="col" style={{ gap: 2 }}>
          <b>{name}</b>
          {lines.map((l) => (
            <span key={l}>{l}</span>
          ))}
          {limits.stale && <span className="muted">{tr('Dane sprzed ponad 6 godzin')}</span>}
        </span>
      }
    >
      <Button
        variant="ghost"
        size="sm"
        className={`title-limit ${tone}${limits.stale ? ' stale' : ''}`}
        onPress={() => openSettingsSection('cost', setView)}
        aria-label={`${AGENT_LABEL[limits.agent]} ${Math.round(top)}% · ${tr('Limity abonamentu')}${
          limits.plan ? ` (${limits.plan})` : ''
        }. ${lines.join('. ')}`}
      >
        <Gauge size={13} aria-hidden="true" />
        <span>{AGENT_LABEL[limits.agent]}</span> <span className="num">{Math.round(top)}%</span>
        {ahead && <TrendingUp size={12} aria-hidden="true" />}
      </Button>
    </Tooltip>
  )
}

export function TitleLimits() {
  const on = useApp((s) => s.settings?.cost.limits ?? true)
  const [agents, setAgents] = useState<AgentLimits[]>([])
  const load = useCallback(() => {
    if (document.hidden) return
    api.planLimits().then(
      (r) => setAgents(r.agents),
      () => setAgents([])
    )
  }, [])
  useEffect(() => {
    if (!on) return
    let timer: number | undefined
    const sync = () => {
      window.clearInterval(timer)
      timer = undefined
      if (document.hidden) return
      load()
      timer = window.setInterval(load, REFRESH_MS)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [on, load])
  if (!on || !agents.length) return null
  return (
    <div className="title-limits">
      {agents.map((a) => (
        <AgentLimit key={a.agent} limits={a} />
      ))}
    </div>
  )
}

const STATUS_TEXT: Record<LimitsRecorderState['status'], string> = {
  installed: 'Zainstalowany. Liczby pojawią się po następnej odpowiedzi Claude Code.',
  none: 'Nie zainstalowany.',
  'node-missing': 'Nie zainstalowany: brak polecenia node w PATH, a linia statusu go potrzebuje.',
  replaced: 'Linię statusu zmieniono od instalacji, więc Skribly jej nie nadpisuje. Usuń i zainstaluj ponownie.'
}

export function LimitsSettings() {
  const { settings, saveSettings } = useApp()
  const [state, setState] = useState<LimitsRecorderState>()
  const [confirm, setConfirm] = useState<RecorderAction>()
  useEffect(() => {
    api.limitsRecorder('state').then(setState, () => setState(undefined))
  }, [])
  if (!settings) return null
  const cost = settings.cost
  const run = (action: RecorderAction) =>
    void attempt(async () => {
      setState(await api.limitsRecorder(action))
      setConfirm(undefined)
    })
  const installed = state?.status === 'installed' || state?.status === 'replaced'
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 8 }}>
        <span className="grow small">
          Limity abonamentu w górnym pasku
          <span className="tiny muted" style={{ display: 'block' }}>
            Claude Code: limit 5-godzinny i tygodniowy z linii statusu. Codex: limity z jego najnowszego pliku sesji, po
            zgodzie na odczyt historii. Odświeżane co 3 minuty, tylko gdy okno jest widoczne.
          </span>
        </span>
        <Switch
          on={cost.limits}
          onChange={(limits) => void attempt(() => saveSettings({ cost: { ...cost, limits } }))}
          label="Limity abonamentu w górnym pasku"
        />
      </div>
      <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
        <span className="grow small">
          Rejestrator limitów Claude Code
          <span className="tiny muted" style={{ display: 'block' }}>
            {state ? tr(STATUS_TEXT[state.status]) : '…'}
          </span>
          {state?.chained && (
            <span className="tiny muted" style={{ display: 'block' }}>
              {`Twoja linia statusu działa dalej: ${state.chained}`}
            </span>
          )}
        </span>
        {state && !confirm && (
          <Button
            variant="outline"
            size="sm"
            isDisabled={!installed && !state.nodeAvailable}
            onPress={() => setConfirm(installed ? 'remove' : 'install')}
          >
            {installed ? 'Usuń rejestrator' : 'Zainstaluj rejestrator'}
          </Button>
        )}
      </div>
      {state && confirm && (
        <div className="card col" style={{ gap: 8, padding: 12 }}>
          <p className="small" style={{ margin: 0 }}>
            {confirm === 'install'
              ? `Skribly ustawi statusLine w pliku ${state.settingsFile} na swój skrypt w folderze danych aplikacji i najpierw odłoży kopię tego pliku. Jeśli masz już własną linię statusu, skrypt uruchomi ją z tym samym wejściem i pokaże jej wynik. Zapisywane są tylko procenty i czasy odnowienia limitów.`
              : `Skribly przywróci poprzednią linię statusu w pliku ${state.settingsFile} i usunie skrypt oraz zapisane wartości limitów.`}
          </p>
          <div className="row" style={{ gap: 8 }}>
            <Button variant="primary" size="sm" onPress={() => run(confirm)}>
              {confirm === 'install' ? 'Zainstaluj' : 'Usuń'}
            </Button>
            <Button variant="ghost" size="sm" onPress={() => setConfirm(undefined)}>
              Anuluj
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
