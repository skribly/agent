/*
 * The token chart of the home screen. It draws one stacked bar per local day from a usage report.
 *
 * - Series can be the four token kinds, the agents or the models; the kind switches pick what is summed.
 * - Input, output and cache write are on at first. Cache read is far larger, so it is off until the user
 *   switches it on, and the totals line always names the kinds a number includes.
 * - The text under the chart says what is counted and from which folders.
 * - When cost is on for the chart (Settings → Koszt), a switch shows the estimated cost instead of tokens: by kind
 *   (all four kinds, since each costs money) or by agent and model, in the chosen currency.
 */
import { Sparkles, Table2 } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { UsageReport, UsageRow } from '@shared/types'
import {
  DEFAULT_KINDS,
  OTHER_SERIES,
  USAGE_KINDS,
  buildSeries,
  totalsByKind,
  type UsageGroup,
  type UsageKind
} from '@shared/usage'
import { tr } from '../i18n/current'
import { numbersLocale, shortDay, tokens } from '../lib/format'
import { UsageBoard } from './UsageBoard'
import { useCost } from '../lib/cost'
import { Button, ToggleButton } from '@skribly/ui/actions'
import { Tooltip as Hint } from '@skribly/ui/overlays'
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
const KIND_COLOR: Record<UsageKind, string> = {
  input: 'var(--info)',
  output: 'var(--accent)',
  cacheWrite: 'var(--ok)',
  cacheRead: '#8b5cf6'
}
const AGENT_LABEL: Record<string, string> = { claude: 'Claude', codex: 'Codex', copilot: 'Copilot' }
const AGENT_COLOR: Record<string, string> = { claude: '#D97757', codex: '#10A37F', copilot: '#6e40c9' }
const MODEL_COLORS = ['#D97757', '#10A37F', '#3b82f6', '#8b5cf6', '#eab308', '#ec4899', '#64748b']
const GROUPS: Array<{ id: UsageGroup; label: string }> = [
  { id: 'kind', label: 'Rodzaj' },
  { id: 'agent', label: 'Agent' },
  { id: 'model', label: 'Model' }
]
const STORE = 'skribly.tokenChart'
type Measure = 'tokens' | 'cost'
const MEASURES: Array<{ id: Measure; label: string }> = [
  { id: 'tokens', label: 'Tokeny' },
  { id: 'cost', label: 'Koszt' }
]

const full = (n: number): string => {
  try {
    return new Intl.NumberFormat(numbersLocale()).format(n)
  } catch {
    return String(n)
  }
}

function restore(): { group: UsageGroup; kinds: UsageKind[]; measure: Measure } {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '{}')
    const group = GROUPS.some((g) => g.id === saved.group) ? (saved.group as UsageGroup) : 'kind'
    const kinds = Array.isArray(saved.kinds) ? USAGE_KINDS.filter((k) => saved.kinds.includes(k)) : DEFAULT_KINDS
    return { group, kinds: kinds.length ? kinds : DEFAULT_KINDS, measure: saved.measure === 'cost' ? 'cost' : 'tokens' }
  } catch {
    return { group: 'kind', kinds: DEFAULT_KINDS, measure: 'tokens' }
  }
}

function remember(group: UsageGroup, kinds: UsageKind[], measure: Measure): void {
  try {
    localStorage.setItem(STORE, JSON.stringify({ group, kinds, measure }))
  } catch {}
}

interface Shown {
  key: string
  id: string
  label: string
  color: string
}

function describe(group: UsageGroup, id: string, index: number): Pick<Shown, 'label' | 'color'> {
  if (group === 'kind') return { label: KIND_LABEL[id as UsageKind], color: KIND_COLOR[id as UsageKind] }
  if (group === 'agent') return { label: AGENT_LABEL[id] || id, color: AGENT_COLOR[id] || 'var(--muted)' }
  if (id === OTHER_SERIES) return { label: 'Pozostałe modele', color: 'var(--muted)' }
  return { label: id, color: MODEL_COLORS[index % MODEL_COLORS.length] }
}

interface TipProps {
  active?: boolean
  payload?: ReadonlyArray<{ dataKey?: unknown; value?: unknown }>
  label?: unknown
  shown: Shown[]
  format: (n: number) => string
}

function UsageTip({ active, payload, label, shown, format }: TipProps) {
  if (!active || !payload?.length) return null
  const rows = shown.map((s) => ({ s, value: Number(payload.find((p) => p.dataKey === s.key)?.value) || 0 }))
  return (
    <div className="chart-tip">
      <div className="chart-tip-title">{shortDay(String(label))}</div>
      {rows.map(({ s, value }) => (
        <div key={s.key} className="chart-tip-row">
          <i style={{ background: s.color }} />
          <span className="grow">{s.label}</span>
          <b>{format(value)}</b>
        </div>
      ))}
      <div className="chart-tip-row chart-tip-sum">
        <span className="grow">Razem</span>
        <b>{format(rows.reduce((sum, r) => sum + r.value, 0))}</b>
      </div>
    </div>
  )
}

export function TokenChart({ report }: { report?: UsageReport }) {
  const [initial] = useState(restore)
  const [group, setGroup] = useState<UsageGroup>(initial.group)
  const [kinds, setKinds] = useState<UsageKind[]>(initial.kinds)
  const [chosenMeasure, setMeasure] = useState<Measure>(initial.measure)
  const [board, setBoard] = useState(false)
  const tools = useCost('chart')
  const measure: Measure = tools.shown ? chosenMeasure : 'tokens'
  const isCost = measure === 'cost'

  const choose = (next: UsageGroup) => {
    setGroup(next)
    remember(next, kinds, chosenMeasure)
  }
  const chooseMeasure = (next: Measure) => {
    setMeasure(next)
    remember(group, kinds, next)
  }
  const toggle = (kind: UsageKind) => {
    const next = kinds.includes(kind)
      ? kinds.filter((k) => k !== kind)
      : USAGE_KINDS.filter((k) => k === kind || kinds.includes(k))
    if (!next.length) return
    setKinds(next)
    remember(group, next, chosenMeasure)
  }

  const empty = { days: [], sources: [], timeZone: '' }
  const costOf = (row: UsageRow) => {
    const c = tools.price(row, row.agent, row.model)
    return group === 'kind'
      ? { input: c.input, output: c.output, cacheWrite: c.cacheWrite, cacheRead: c.cacheRead }
      : { input: c.total, output: 0, cacheWrite: 0, cacheRead: 0 }
  }
  const chart = isCost
    ? buildSeries(report || empty, group, group === 'kind' ? USAGE_KINDS : ['input'], costOf)
    : buildSeries(report || empty, group, kinds)
  const format = isCost ? tools.money : full
  const axis = isCost ? tools.money : (v: number) => tokens(v)
  const shown: Shown[] = chart.series.map((s, i) => ({ ...s, ...describe(group, s.id, i) }))
  const totals = totalsByKind(report || { days: [], sources: [], timeZone: '' })
  const folders = (agent: string) => report?.sources.find((s) => s.agent === agent)?.folders.join(', ') || ''

  return (
    <div className="card">
      <div className="card-title">
        <Sparkles size={16} />{' '}
        <span className="grow">{isCost ? 'Koszt agentów — 14 dni' : 'Tokeny agentów — 14 dni'}</span>
        <Hint content="Zużycie według dnia, agenta i projektu">
          <Button variant="outline" size="sm" onPress={() => setBoard(true)}>
            <Table2 /> Tablica
          </Button>
        </Hint>
        <span className="badge num" title="Suma tego, co jest włączone poniżej">
          {isCost ? tools.money(chart.total) : tokens(chart.total)}
        </span>
      </div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
        <Segmented
          label="Grupuj według"
          size="sm"
          value={group}
          onChange={choose}
          options={GROUPS.map((g) => ({ value: g.id, label: g.label }))}
        />
        {tools.shown && (
          <Segmented
            label="Pokaż"
            size="sm"
            value={measure}
            onChange={chooseMeasure}
            options={MEASURES.map((m) => ({ value: m.id, label: m.label }))}
          />
        )}
        <span className="grow" />
        <div
          className="row wrap"
          style={{ gap: 6, display: isCost ? 'none' : undefined }}
          role="group"
          aria-label="Liczone tokeny"
        >
          {USAGE_KINDS.map((k) => (
            <ToggleButton
              key={k}
              size="sm"
              className="kind-toggle"
              isSelected={kinds.includes(k)}
              onChange={() => toggle(k)}
            >
              <i style={{ background: KIND_COLOR[k] }} /> {KIND_LABEL[k]}
            </ToggleButton>
          ))}
        </div>
      </div>
      <div style={{ height: 190 }}>
        <ResponsiveContainer>
          <BarChart
            data={chart.data}
            margin={{ left: -10, right: 6, top: 6 }}
            aria-label={tr('Tokeny agentów w ostatnich 14 dniach, słupek na dzień')}
          >
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={shortDay}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tickFormatter={(v) => axis(Number(v))}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={64}
            />
            <Tooltip content={<UsageTip shown={shown} format={format} />} cursor={{ fill: 'var(--hover)' }} />
            {shown.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId="tokens"
                fill={s.color}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {group !== 'kind' && (
        <div className="row wrap muted" style={{ gap: 12, fontSize: 11.5, marginTop: 6 }}>
          {shown.map((s) => (
            <span key={s.key} className="row" style={{ gap: 5 }}>
              <i className="swatch" style={{ background: s.color }} /> {s.label}
            </span>
          ))}
        </div>
      )}
      <div className="muted chart-help">
        {isCost ? (
          <div>
            <b>Suma w wykresie:</b> <span>szacowany koszt wszystkich czterech rodzajów tokenów według cennika API</span>
            {tools.rate.source !== 'usd' && (
              <>
                {' '}
                (<span>kurs</span> 1 USD = {tools.rate.rate.toFixed(4)} {tools.rate.currency})
              </>
            )}
            .
          </div>
        ) : (
          <div>
            <b>Suma w wykresie:</b>{' '}
            {kinds.map((k, i) => (
              <Fragment key={k}>
                {i > 0 && <span> + </span>}
                <span>{KIND_SUM[k]}</span>
              </Fragment>
            ))}
            .
          </div>
        )}
        <div>
          <b>W 14 dniach, osobno:</b>{' '}
          {USAGE_KINDS.map((k, i) => (
            <Fragment key={k}>
              {i > 0 && <span> · </span>}
              <span>{KIND_SUM[k]}</span> <span>{tokens(totals[k])}</span>
            </Fragment>
          ))}
        </div>
        <div>
          Liczone są Claude Code, Codex CLI i Copilot CLI. Zużycia Cursora, Antigravity i innych agentów aplikacja
          jeszcze nie czyta.
        </div>
        <details className="chart-more">
          <summary>Jak to jest liczone</summary>
          <div>Liczone są wszystkie pliki sesji, także podagentów; każda wiadomość raz.</div>
          <div>
            Dni wg Twojej strefy czasowej: <code>{report?.timeZone || ''}</code>
          </div>
          {!!folders('claude') && (
            <div>
              Claude Code czytany z: <code>{folders('claude')}</code>
            </div>
          )}
          {!!folders('codex') && (
            <div>
              Codex czytany z: <code>{folders('codex')}</code>
            </div>
          )}
          {!!folders('copilot') && (
            <div>
              Copilot CLI czytany z: <code>{folders('copilot')}</code>
            </div>
          )}
          <div>
            Codex: zapis do cache nie jest liczony, a jego odczyt cache jest wydzielony z wejścia. Koszt to szacunek z
            datowanej tabeli cen (Ustawienia → Koszt); Copilot CLI płaci żądaniami premium, nie tokenami.
          </div>
        </details>
      </div>
      {board && <UsageBoard onClose={() => setBoard(false)} />}
    </div>
  )
}
