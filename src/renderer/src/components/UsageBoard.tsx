/*
 * The usage board: token use per day, agent and project for a chosen period, opened from the token chart.
 *
 * - It reads the board only while it is open, when the period changes and when the person presses refresh.
 *   There is no timer, so a hidden window or a closed board never reads a file.
 * - The four token kinds are always shown apart; the total column names the kinds it sums and cache read is
 *   off until switched on.
 * - Every agent the app knows has a row that says what can be measured from its files, or "Brak danych"
 *   where the files carry no token numbers. An agent with no data never gets a number, not even a zero.
 * - The visible table can be saved as CSV through a save dialog, with the cost columns when cost is shown.
 * - Cost (Settings → Koszt) is an estimate from the dated price table: a muted column next to the total, the sum of
 *   the period with what cache reads saved, the API equivalent of each subscription beside its monthly price, and a
 *   quiet bar for every budget that is set. Rows can be cut by model too, so each price is visible.
 */
import { Download, RefreshCw } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { CostSummary, UsageAgent, UsageBoard as Board, UsageCost, UsageStatus } from '@shared/types'
import { COST_AGENTS, addCost, budgetUses, emptyCost, toCurrency, type BudgetUse } from '@shared/cost'
import {
  BOARD_PERIODS,
  DEFAULT_DIMS,
  DEFAULT_KINDS,
  DEFAULT_PERIOD,
  USAGE_KINDS,
  boardCsv,
  boardTotals,
  costTotals,
  unmeasuredKinds,
  groupBoard,
  sumKinds,
  type BoardDims,
  type UsageKind
} from '@shared/usage'
import { currentLanguage, tr } from '../i18n/current'
import { api } from '../lib/api'
import { count, plural } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { useCost, type CostTools } from '../lib/cost'
import { CostAmount } from './Cost'
import { Modal } from './ui'
import { Button, ToggleButton } from '@skribly/ui/actions'
import { Segmented } from '@skribly/ui/navigation'

const KIND_LABEL: Record<UsageKind, string> = {
  input: 'Wejście',
  output: 'Wyjście',
  cacheWrite: 'Zapis cache',
  cacheRead: 'Odczyt cache'
}
const KIND_SUM: Record<UsageKind, string> = {
  input: 'wejście',
  output: 'wyjście',
  cacheWrite: 'zapis cache',
  cacheRead: 'odczyt cache'
}
const DIMS: Array<{ id: keyof BoardDims; label: string }> = [
  { id: 'day', label: 'Dzień' },
  { id: 'agent', label: 'Agent' },
  { id: 'model', label: 'Model' },
  { id: 'project', label: 'Projekt' }
]
const AGENT_NAME: Record<UsageAgent, string> = { claude: 'Claude Code', codex: 'Codex', copilot: 'Copilot CLI' }
const SCOPE_NAME: Record<string, string> = { total: 'Wszyscy agenci', ...AGENT_NAME }
const statusLabel = (status: UsageStatus): string =>
  status === 'measured'
    ? tr('Zmierzone')
    : status === 'none'
      ? tr('Brak zapisów w tym okresie')
      : status === 'withheld'
        ? tr('Bez zgody')
        : tr('Brak danych')
const WITHHELD =
  'Nie czytam plików historii tego agenta, bo nie wyraziłeś zgody. Możesz ją dać w Ustawieniach, w dziale Prywatność i sieć.'
const AGENT_TEXT: Record<string, { text: string }> = {
  claude: {
    text: 'Pliki sesji zawierają liczby tokenów każdej odpowiedzi (wejście, wyjście, zapis i odczyt cache), model i katalog projektu. Każda odpowiedź jest liczona raz, także z plików podagentów.'
  },
  codex: {
    text: 'Pliki sesji zawierają narastające sumy tokenów (wejście, wyjście, odczyt cache), model i katalog projektu. Użycie dnia to różnica między sumami. Pole zapisu cache jest w plikach, ale miało wartość 0 w sprawdzonych zapisach i nie jest liczone.'
  },
  copilot: {
    text: 'Pliki sesji zawierają liczby tokenów każdego żądania (wejście, wyjście, zapis i odczyt cache), model i katalog projektu. Jego wejście zawiera cache, więc jest rozdzielone, co zgadza się z sumami zapisanymi na końcu tych samych sesji.'
  },
  cursor: {
    text: 'Sprawdzono: pliki Cursor Agent (rozmowy, transkrypcje, baza śledzenia kodu) nie zawierają liczb tokenów. Nic nie jest zgadywane.'
  }
}
const UNCHECKED = 'Nie sprawdzono: ten agent nie był zainstalowany, gdy powstawała ta tablica. Nic nie jest zgadywane.'
const STORE = 'skribly.usageBoard'

const full = count
const zeroSpent = {
  total: { day: 0, month: 0 },
  claude: { day: 0, month: 0 },
  codex: { day: 0, month: 0 },
  copilot: { day: 0, month: 0 }
}

function restore(): { period: number; dims: BoardDims; kinds: UsageKind[] } {
  const fallback = { period: DEFAULT_PERIOD, dims: DEFAULT_DIMS, kinds: DEFAULT_KINDS }
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '{}')
    const period = (BOARD_PERIODS as readonly number[]).includes(saved.period) ? saved.period : DEFAULT_PERIOD
    const dims = {
      day: saved.dims?.day === true,
      agent: saved.dims?.agent !== false,
      model: saved.dims?.model === true,
      project: saved.dims?.project !== false
    }
    const kinds = Array.isArray(saved.kinds) ? USAGE_KINDS.filter((k) => saved.kinds.includes(k)) : DEFAULT_KINDS
    return {
      period,
      dims: dims.day || dims.agent || dims.model || dims.project ? dims : DEFAULT_DIMS,
      kinds: kinds.length ? kinds : DEFAULT_KINDS
    }
  } catch {
    return fallback
  }
}

function remember(period: number, dims: BoardDims, kinds: UsageKind[]): void {
  try {
    localStorage.setItem(STORE, JSON.stringify({ period, dims, kinds }))
  } catch {}
}

function BudgetBars({ uses, tools }: { uses: BudgetUse[]; tools: CostTools }) {
  if (!uses.length) return null
  return (
    <div className="budget-bars" role="list" aria-label="Budżety">
      {uses.map((u) => (
        <div
          key={`${u.scope}-${u.period}`}
          role="listitem"
          className={`budget-bar ${u.share >= 1 ? 'over' : u.share >= 0.8 ? 'near' : ''}`}
        >
          <span>
            <span>{SCOPE_NAME[u.scope]}</span> · <span>{u.period === 'day' ? 'dziś' : 'ten miesiąc'}</span>
          </span>
          <span
            className="budget-track"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(u.share * 100)}
            aria-label={`${SCOPE_NAME[u.scope]}: ${Math.round(u.share * 100)}%`}
          >
            <span className="budget-fill" style={{ width: `${Math.min(100, u.share * 100)}%`, display: 'block' }} />
          </span>
          <span>
            {tools.local(u.spent)} / {tools.local(u.limit)}
          </span>
        </div>
      ))}
    </div>
  )
}

function PlanLines({ byAgent, period, tools }: { byAgent: Map<string, UsageCost>; period: number; tools: CostTools }) {
  const plans = COST_AGENTS.filter((a) => tools.cost.plans[a].on && tools.cost.plans[a].monthly > 0)
  if (!plans.length) return null
  return (
    <div className="muted chart-help">
      {plans.map((a) => {
        const plan = tools.cost.plans[a]
        const apiCost = toCurrency(byAgent.get(a)?.total ?? 0, tools.rate)
        const share = (plan.monthly * period) / 30
        return (
          <div key={a}>
            <b>{AGENT_NAME[a]}</b>: <span>odpowiednik API w tym okresie</span> {tools.local(apiCost)} ·{' '}
            <span>abonament</span> {plan.plan} {tools.local(plan.monthly)} <span>/ mies.</span> (
            <span>za ten okres ≈</span> {tools.local(share)}){' — '}
            {apiCost > share ? <b>abonament się opłaca</b> : <span>przy tym zużyciu API byłoby taniej</span>}
          </div>
        )
      })}
    </div>
  )
}

export function UsageBoard({ onClose }: { onClose: () => void }) {
  const tools = useCost('board')
  const [summary, setSummary] = useState<CostSummary>()
  const agents = useApp((s) => s.agents)
  const [initial] = useState(restore)
  const [period, setPeriod] = useState(initial.period)
  const [dims, setDims] = useState<BoardDims>(initial.dims)
  const [kinds, setKinds] = useState<UsageKind[]>(initial.kinds)
  const [board, setBoard] = useState<Board>()
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [round, setRound] = useState(0)
  const latest = useRef(0)

  useEffect(() => {
    const mine = ++latest.current
    setLoading(true)
    setFailed(false)
    api
      .usageBoard(period)
      .then((result) => {
        if (mine === latest.current) setBoard(result)
        return undefined
      })
      .catch(() => {
        if (mine === latest.current) setFailed(true)
      })
      .finally(() => {
        if (mine === latest.current) setLoading(false)
      })
  }, [period, round])

  const budgetSet = tools.shown && budgetUses(zeroSpent, tools.cost.budgets).length > 0
  useEffect(() => {
    if (!budgetSet) return
    let live = true
    api
      .costSummary()
      .then((s) => live && setSummary(s))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [budgetSet, round])

  const name = (id: string) => agents.find((a) => a.id === id)?.name || id
  const lines = useMemo(
    () =>
      board
        ? groupBoard(board.rows, dims, tools.shown ? (row) => tools.price(row, row.agent, row.model) : undefined)
        : [],
    [board, dims, tools]
  )
  const periodCost = useMemo(() => costTotals(lines), [lines])
  const byAgent = useMemo(() => {
    const out = new Map<string, UsageCost>()
    if (!board || !tools.shown) return out
    for (const row of board.rows)
      out.set(row.agent, addCost(out.get(row.agent) ?? emptyCost(), tools.price(row, row.agent, row.model)))
    return out
  }, [board, tools])
  const allModels = useMemo(() => [...new Set((board?.rows || []).map((r) => r.model))], [board])
  const uses = useMemo(() => {
    if (!summary || !budgetSet) return []
    const spent = (t: CostSummary['total']) => ({
      day: toCurrency(t.today.total, tools.rate),
      month: toCurrency(t.month.total, tools.rate)
    })
    return budgetUses(
      {
        total: spent(summary.total),
        claude: spent(summary.agents.claude),
        codex: spent(summary.agents.codex),
        copilot: spent(summary.agents.copilot)
      },
      tools.cost.budgets
    )
  }, [summary, budgetSet, tools])
  const totals = useMemo(() => boardTotals(board?.rows || []), [board])
  const noKinds = useMemo(() => unmeasuredKinds(new Set((board?.rows || []).map((r) => r.agent))), [board])
  const sumNames = kinds.map((k) => KIND_SUM[k])

  const choosePeriod = (next: number) => {
    setPeriod(next)
    remember(next, dims, kinds)
  }
  const toggleDim = (id: keyof BoardDims) => {
    const next = { ...dims, [id]: !dims[id] }
    if (!next.day && !next.agent && !next.model && !next.project) return
    setDims(next)
    remember(period, next, kinds)
  }
  const toggleKind = (kind: UsageKind) => {
    const next = kinds.includes(kind)
      ? kinds.filter((k) => k !== kind)
      : USAGE_KINDS.filter((k) => k === kind || kinds.includes(k))
    if (!next.length) return
    setKinds(next)
    remember(period, dims, next)
  }
  const exportCsv = async () => {
    const money = tools.shown
      ? { currency: tools.rate.currency, rate: tools.rate.rate, decimals: Math.max(2, tools.cost.decimals) }
      : undefined
    const file = await attempt(() => api.usageBoardExport(boardCsv(lines, dims, kinds, money)))
    if (file) useApp.getState().toast('ok', `Zapisano: ${file}`)
  }

  const measured = board?.coverage.some((c) => c.status === 'measured')

  return (
    <Modal wide title="Zużycie tokenów" onClose={onClose}>
      <div className="row wrap" style={{ gap: 8 }}>
        <Segmented
          label="Okres"
          size="sm"
          value={String(period)}
          onChange={(v) => choosePeriod(Number(v) as typeof period)}
          options={BOARD_PERIODS.map((p) => ({ value: String(p), label: plural(p, 'dzień', 'dni', 'dni') }))}
        />
        <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Wiersze tabeli według">
          <span className="muted" style={{ fontSize: 11.5 }}>
            Wiersze:
          </span>
          {DIMS.map((d) => (
            <ToggleButton key={d.id} size="sm" isSelected={dims[d.id]} onChange={() => toggleDim(d.id)}>
              {d.label}
            </ToggleButton>
          ))}
        </div>
        <span className="grow" />
        <Button variant="outline" size="sm" onPress={() => setRound((n) => n + 1)} isDisabled={loading}>
          <RefreshCw /> Odśwież
        </Button>
        <Button variant="outline" size="sm" onPress={() => void exportCsv()} isDisabled={!lines.length}>
          <Download /> Zapisz CSV
        </Button>
      </div>

      <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Liczone tokeny">
        <span className="muted" style={{ fontSize: 11.5 }}>
          Kolumna „Razem” sumuje:
        </span>
        {USAGE_KINDS.map((k) => (
          <ToggleButton key={k} size="sm" isSelected={kinds.includes(k)} onChange={() => toggleKind(k)}>
            {KIND_LABEL[k]}
          </ToggleButton>
        ))}
      </div>

      {failed && <div className="muted">Nie udało się odczytać plików sesji.</div>}
      {loading && !board && <div className="muted">Czytam pliki sesji…</div>}

      {board && (
        <>
          <div className="muted chart-help" aria-live="polite">
            <div>
              <b>
                {board.from} – {board.to}
              </b>{' '}
              ({plural(board.period, 'dzień', 'dni', 'dni')}, {tr('strefa')} <code>{board.timeZone}</code>)
              {loading && (
                <>
                  {' · '}
                  <span>odświeżam…</span>
                </>
              )}
            </div>
            <div>
              <b>W okresie, osobno:</b>{' '}
              {USAGE_KINDS.map((k, i) => (
                <Fragment key={k}>
                  {i > 0 && <span> · </span>}
                  <span>{KIND_SUM[k]}</span> <span>{noKinds.includes(k) ? '—' : full(totals[k])}</span>
                </Fragment>
              ))}
            </div>
            <div>
              <b>Razem (</b>
              {sumNames.map((n, i) => (
                <Fragment key={n}>
                  {i > 0 && <span> + </span>}
                  <span>{n}</span>
                </Fragment>
              ))}
              <b>):</b> {full(sumKinds(totals, kinds))}
            </div>
            {tools.shown && periodCost && (
              <div>
                <b>Szacowany koszt w okresie:</b>{' '}
                <CostAmount cost={periodCost} tools={tools} models={allModels} strong />
                {periodCost.saved > 0 && (
                  <>
                    {' · '}
                    <span>cache zaoszczędził</span> {tools.money(periodCost.saved)}{' '}
                    <span>(odczyt cache zamiast zwykłego wejścia)</span>
                  </>
                )}
              </div>
            )}
          </div>

          {tools.shown && <BudgetBars uses={uses} tools={tools} />}
          {tools.shown && <PlanLines byAgent={byAgent} period={board.period} tools={tools} />}

          {lines.length ? (
            <div
              className="table-scroll"
              style={{ maxHeight: 300, flexShrink: 0 }}
              tabIndex={0}
              role="region"
              aria-label="Zużycie tokenów w okresie"
            >
              <table className="table">
                <thead>
                  <tr>
                    {dims.day && <th>Dzień</th>}
                    {dims.agent && <th>Agent</th>}
                    {dims.model && <th>Model</th>}
                    {dims.project && <th>Projekt</th>}
                    {USAGE_KINDS.map((k) => (
                      <th key={k} style={{ textAlign: 'end' }}>
                        {KIND_LABEL[k]}
                      </th>
                    ))}
                    <th style={{ textAlign: 'end' }}>Razem</th>
                    {tools.shown && (
                      <th style={{ textAlign: 'end' }} title="Szacunek według cennika API, w wybranej walucie">
                        Koszt
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={`${l.date}|${l.agent}|${l.model}|${l.project}`}>
                      {dims.day && <td>{l.date}</td>}
                      {dims.agent && <td>{name(l.agent)}</td>}
                      {dims.model && <td>{l.model}</td>}
                      {dims.project && <td title={l.project}>{l.projectName || 'Brak katalogu w pliku sesji'}</td>}
                      {USAGE_KINDS.map((k) => (
                        <td key={k} className="num">
                          {l.unmeasured.includes(k) ? '—' : full(l[k])}
                        </td>
                      ))}
                      <td className="num">
                        <b>{full(sumKinds(l, kinds))}</b>
                      </td>
                      {tools.shown && (
                        <td className="num">
                          <CostAmount cost={l.cost} tools={tools} agent={l.agent} models={l.models} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="muted">
              {measured ? 'Brak zapisów do pokazania.' : 'W tym okresie żaden agent nie zostawił liczb tokenów.'}
            </div>
          )}

          <div>
            <div className="card-title" style={{ marginBottom: 4 }}>
              <span className="grow">Co można zmierzyć u każdego agenta</span>
            </div>
            <div
              className="table-scroll"
              style={{ maxHeight: 260, flexShrink: 0 }}
              tabIndex={0}
              role="region"
              aria-label="Co można zmierzyć u każdego agenta"
            >
              <table className="table">
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th>Stan</th>
                    <th>Z jego plików na tym komputerze</th>
                  </tr>
                </thead>
                <tbody>
                  {board.coverage.map((c) => (
                    <tr key={c.agent}>
                      <td>{name(c.agent)}</td>
                      <td>
                        <b>{statusLabel(c.status)}</b>
                        {c.status !== 'no-data' && (
                          <div className="muted" style={{ fontSize: 11.5 }}>
                            {plural(c.files, 'plik', 'pliki', 'plików')},{' '}
                            {currentLanguage() === 'pl'
                              ? plural(c.records, 'zapis', 'zapisy', 'zapisów')
                              : plural(c.records, 'zapisów', 'zapisów', 'zapisów')}
                          </div>
                        )}
                      </td>
                      <td>
                        <div>
                          {c.status === 'withheld'
                            ? WITHHELD
                            : c.status === 'no-data'
                              ? (AGENT_TEXT[c.agent]?.text ?? UNCHECKED)
                              : AGENT_TEXT[c.agent]?.text}
                        </div>
                        {c.folders.length > 0 && (
                          <div className="muted" style={{ fontSize: 11.5 }}>
                            <code>{c.folders.join(', ')}</code>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="muted chart-help">
            <div>Liczone są pliki sesji z tego komputera; każda odpowiedź raz. Dni wg Twojej strefy czasowej.</div>
            <div>Kreska (—) oznacza rodzaj tokenów, którego ten agent nie podaje: nie jest to zero.</div>
            <div>
              Wiersz bez danych nie ma liczby, bo zero wyglądałoby jak pomiar. Limitów planu żaden z tych plików nie
              podaje.
            </div>
            {tools.shown && (
              <div>
                Koszt to szacunek według cennika API z datą sprawdzenia (Ustawienia → Koszt). Rachunek może się różnić:
                rabaty, batch, tryb fast, regiony i abonamenty nie są widoczne w plikach sesji. Gwiazdka (*) oznacza
                część tokenów bez ceny.
              </div>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
