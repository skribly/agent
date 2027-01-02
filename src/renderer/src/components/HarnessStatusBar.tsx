/*
 * The work of the agents in the status bar: how many work and wait now, what today costs, and a panel with the day.
 *
 * The count of panes and of waiting sessions comes from the store, which already follows them; the running chats and
 * pipelines, the totals of the day and today's use come from harnessState in the main process. It is read when the bar
 * appears, after a harness:changed event and when a hidden window comes back; a hidden window reads nothing.
 *
 * An amount is shown only when today has a known cost: without consent to read the history, before the first use of the
 * day, or for models without a price, the panel says so in words instead of showing a zero. The daily budget is the one
 * from Settings → Cost; near it and over it the bar says so with a sign and a text, not with colour alone. A pipeline
 * step that waits for an answer is a handoff that stands still, so it counts as waiting and the panel leads to it.
 * While an agent works the panel offers to stop them all; the question before that is StopAgents.tsx.
 */
import { ChevronUp, CircleDot, CircleStop, TriangleAlert, Workflow } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toCurrency } from '@shared/cost'
import { dayBudget, isAgentPane, type DayBudget, type HarnessState } from '@shared/harness'
import { readsAny } from '@shared/history-consent'
import { api, on } from '../lib/api'
import { useCost, type CostTools } from '../lib/cost'
import { formatTokens } from '../lib/session'
import { openSettingsSection } from '../lib/settings-section'
import { useApp } from '../store/app'
import { useChats, waitingChats } from '../store/chats'
import { Button } from '@skribly/ui/actions'
import { Meter } from '@skribly/ui/feedback'
import { Popover } from '@skribly/ui/overlays'

const BUDGET_TONE = { ok: 'accent', near: 'warn', over: 'danger' } as const
const BUDGET_NOTE = { near: 'Blisko budżetu dnia', over: 'Budżet dnia przekroczony' } as const

function useHarnessState(): HarnessState | undefined {
  const [state, setState] = useState<HarnessState>()
  useEffect(() => {
    let alive = true
    const load = () => {
      if (document.hidden) return
      api.harnessState().then(
        (loaded) => alive && setState(loaded),
        () => undefined
      )
    }
    load()
    const off = on('harness:changed', load)
    document.addEventListener('visibilitychange', load)
    return () => {
      alive = false
      off()
      document.removeEventListener('visibilitychange', load)
    }
  }, [])
  return state
}

function Fact({ name, value }: { name: string; value: string | number }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function BudgetNote({ level }: { level: DayBudget['level'] }) {
  if (level === 'ok') return null
  return (
    <span className={`work-day-budget ${level}`}>
      <TriangleAlert size={12} aria-hidden="true" /> <span>{BUDGET_NOTE[level]}</span>
    </span>
  )
}

function DayUse({ state, tools, budget }: { state: HarnessState; tools: CostTools; budget?: DayBudget }) {
  const allowed = useApp((s) => readsAny(s.settings?.historyConsent))
  const setView = useApp((s) => s.setView)
  const { use } = state
  const daily = tools.cost.budgets.total.daily
  if (!use && !allowed)
    return (
      <div className="work-day-part">
        <p>Tokeny i koszt dnia pojawią się, gdy pozwolisz czytać historię agentów.</p>
        <Button variant="outline" size="sm" onPress={() => openSettingsSection('privacy', setView, 'files')}>
          Otwórz ustawienia prywatności
        </Button>
      </div>
    )
  if (!use) return <p className="work-day-part">W historii agentów nie ma jeszcze zużycia z dzisiaj.</p>
  return (
    <div className="work-day-part">
      <dl>
        <Fact name="Tokeny dzisiaj" value={formatTokens(use.tokens)} />
        {tools.shown && use.usd > 0 && <Fact name="Koszt dzisiaj (szacunek)" value={tools.money(use.usd)} />}
      </dl>
      {tools.shown && use.unpriced > 0 && <p>Część tokenów pochodzi z modeli bez ceny, więc nie ma jej w koszcie.</p>}
      {budget && (
        <div className="work-day-meter">
          <Meter
            label="Budżet dnia"
            size="sm"
            tone={BUDGET_TONE[budget.level]}
            value={Math.min(100, budget.share * 100)}
            valueLabel={`${tools.money(use.usd)} / ${tools.local(daily)}`}
          />
          <BudgetNote level={budget.level} />
        </div>
      )}
      {tools.shown && !budget && (
        <Button variant="outline" size="sm" onPress={() => openSettingsSection('cost', setView)}>
          Ustaw budżet dnia
        </Button>
      )}
    </div>
  )
}

export function HarnessStatusBar() {
  const state = useHarnessState()
  const tools = useCost('status')
  const { terminals, attention, set, setView } = useApp()
  const panes = terminals.filter((t) => isAgentPane(t) && t.status === 'working').length
  const working = panes + (state?.chats ?? 0) + (state?.runs ?? 0)
  const questions = state?.questions ?? []
  const parks = useApp((s) => s.parks)
  const answers = useChats((s) => waitingChats(s.chats, parks).length)
  const waiting = attention.length + questions.length + answers
  const usd = tools.shown ? (state?.use?.usd ?? 0) : 0
  const budget =
    tools.shown && usd > 0 ? dayBudget(toCurrency(usd, tools.rate), tools.cost.budgets.total.daily) : undefined
  return (
    <Popover
      title="Praca agentów dzisiaj"
      placement="top start"
      className="work-day-panel"
      trigger={
        <Button variant="ghost" size="sm" className="work-day-button">
          <CircleDot size={13} aria-hidden="true" color={working ? 'var(--ok)' : undefined} />
          <span>
            {working} pracuje · {waiting} czeka
          </span>
          {usd > 0 && (
            <span className="work-day-money">
              · {tools.money(usd)} <span>dziś</span>
            </span>
          )}
          {budget && <BudgetNote level={budget.level} />}
          <ChevronUp size={12} aria-hidden="true" />
        </Button>
      }
    >
      {(close) => (
        <div className="work-day">
          <dl>
            <Fact name="Pracuje teraz" value={working} />
            <Fact name="Czeka na Ciebie" value={waiting} />
            <Fact name="Sesje dzisiaj" value={state?.today.sessions ?? 0} />
            <Fact name="Skończone tury" value={state?.today.turns ?? 0} />
            <Fact name="Zakończone błędem" value={state?.today.failed ?? 0} />
          </dl>
          {panes + (state?.chats ?? 0) > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="work-day-stop"
              onPress={() => {
                close()
                set({ stopAgentsOpen: true })
              }}
            >
              <CircleStop size={13} aria-hidden="true" /> Zatrzymaj wszystkich agentów
            </Button>
          )}
          {questions.length > 0 && (
            <div className="work-day-part">
              <h3>Potoki czekają na Twoją odpowiedź</h3>
              {questions.map((q) => (
                <Button
                  key={`${q.runId}:${q.stepId}`}
                  variant="outline"
                  size="sm"
                  className="work-day-question"
                  onPress={() => {
                    close()
                    setView('pipelines')
                  }}
                >
                  <Workflow size={13} aria-hidden="true" />
                  <span data-no-i18n>{q.question.prompt || q.goal}</span>
                </Button>
              ))}
            </div>
          )}
          {state && <DayUse state={state} tools={tools} budget={budget} />}
        </div>
      )}
    </Popover>
  )
}
