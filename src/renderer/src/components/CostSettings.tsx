/*
 * Settings → Koszt: every option of the cost estimate, each with a one-line explanation.
 *
 * - Large prompt: from how many tokens the message field says what a prompt will use (CostNotice.tsx).
 * - Showing: one switch for cost everywhere, then one per place (usage board, chart, dashboard, session toolbar,
 *   status bar, tray menu).
 * - Currency: USD by default, a common code or any ISO 4217 code, with the rate the user types or the daily
 *   reference rate of the European Central Bank (off by default; the date of the rate is shown), decimals and
 *   whether amounts under the smallest step show as "< 0.01". A preview formats sample amounts.
 * - Subscriptions: per agent, "I pay a subscription" with the plan and its monthly price, so its cost reads as the
 *   API equivalent beside the plan; Copilot's premium request price (0 means included in the plan).
 * - Subscription limits: the title bar switch, the Claude Code limits recorder (components/PlanLimits.tsx) and the
 *   automatic limit brake for Claude.
 * - Budgets: daily and monthly limits in total and per agent, and the two notifications (80% and 100%). Nothing is
 *   ever blocked.
 * - Prices: the table in force with the user's prices marked, a filter, an editor for any model, a new model, and
 *   reset per model or of the whole table to the shipped prices.
 * Amounts typed here are in the chosen currency; model prices are USD per million tokens, as on the price pages.
 */
import { Pencil, Plus, RefreshCw, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Settings, UsageAgent } from '@shared/types'
import {
  COMMON_CURRENCIES,
  COST_AGENTS,
  COST_PLACES,
  MAX_DECIMALS,
  PLAN_NAMES,
  formatMoney,
  formatUsdPrice,
  isCurrencyCode,
  modelKey,
  type CostBudget,
  type CostPlace,
  type CostSettings as Cost,
  type PricedModel,
  type PriceOverride
} from '@shared/cost'
import { CACHE_TTL, PRICES, PRICES_CHECKED, PRICE_URL, type ModelPrice } from '@shared/prices'
import { currentLocale } from '../i18n/current'
import { numbersLocale } from '../lib/format'
import { api } from '../lib/api'
import { useCost } from '../lib/cost'
import { attempt, useApp } from '../store/app'
import { Modal, Switch } from './ui'
import { LimitsSettings } from './PlanLimits'
import { Button } from '@skribly/ui/actions'
import { Input, Select } from '@skribly/ui/forms'
import { Segmented } from '@skribly/ui/navigation'

const PLACES: Record<CostPlace, { title: string; text: string }> = {
  board: {
    title: 'Tablica zużycia',
    text: 'Kolumna kosztu przy każdym wierszu, suma okresu, oszczędność cache i CSV.'
  },
  chart: { title: 'Wykres tokenów', text: 'Przełącznik Tokeny / Koszt nad wykresem na pulpicie.' },
  dashboard: { title: 'Pulpit', text: 'Karta z kosztem dzisiaj i w tym miesiącu.' },
  toolbar: { title: 'Pasek sesji', text: 'Koszt bieżącej sesji obok kontekstu, w terminalu i w czacie.' },
  status: { title: 'Dolny pasek okna', text: 'Dzisiejszy koszt obok liczby pracujących agentów i budżet dnia.' },
  tray: { title: 'Menu w pasku systemowym', text: 'Dzisiejszy koszt obok dzisiejszych tokenów.' }
}
const AGENT_NAME: Record<UsageAgent, string> = { claude: 'Claude Code', codex: 'Codex', copilot: 'Copilot CLI' }
const OTHER = '*other'
const usd = (v: number | undefined) => (v === undefined ? '—' : formatUsdPrice(v, currentLocale()))
const num = (v: string): number | undefined => {
  const n = Number(v.replace(',', '.').trim())
  return v.trim() && Number.isFinite(n) && n >= 0 ? n : undefined
}
const fetchRates = (force: boolean) =>
  api.costRates(force).then((next) => {
    useApp.setState({ settings: next })
    return undefined
  })

const Option = ({
  id,
  title,
  text,
  children
}: {
  id?: string
  title: string
  text?: ReactNode
  children: ReactNode
}) => (
  <div className="setting" id={id}>
    <div className="text">
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
    {children}
  </div>
)

function NumberInput({
  value,
  onCommit,
  label,
  step = 0.01,
  width = 110,
  disabled,
  placeholder
}: {
  value: number | undefined
  onCommit: (v: number | undefined) => void
  label: string
  step?: number
  width?: number
  disabled?: boolean
  placeholder?: string
}) {
  const shown = value === undefined || value === 0 ? '' : String(value)
  const [text, setText] = useState(shown)
  const [seen, setSeen] = useState(shown)
  if (seen !== shown) {
    setSeen(shown)
    setText(shown)
  }
  const commit = () => {
    const clean = text.replace(',', '.').trim()
    if (!clean) return onCommit(undefined)
    const n = Number(clean)
    if (Number.isFinite(n) && n >= 0) onCommit(n)
    else setText(shown)
  }
  return (
    <Input
      aria-label={label}
      inputMode="decimal"
      style={{ width, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
      value={text}
      step={step}
      disabled={disabled}
      placeholder={placeholder ?? '0'}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
      }}
    />
  )
}

type Draft = Record<string, string>

const FIELDS: Array<{ key: keyof PriceOverride; label: string }> = [
  { key: 'input', label: 'Wejście' },
  { key: 'output', label: 'Wyjście' },
  { key: 'cacheRead', label: 'Odczyt cache' },
  { key: 'write', label: 'Zapis cache (krótki)' },
  { key: 'writeLong', label: 'Zapis cache (długi)' },
  { key: 'longAbove', label: 'Długi kontekst od (tokenów promptu)' },
  { key: 'longInput', label: 'Długi kontekst: wejście' },
  { key: 'longOutput', label: 'Długi kontekst: wyjście' },
  { key: 'longCacheRead', label: 'Długi kontekst: odczyt cache' },
  { key: 'longWrite', label: 'Długi kontekst: zapis (krótki)' },
  { key: 'longWriteLong', label: 'Długi kontekst: zapis (długi)' }
]

const valuesOf = (p: ModelPrice): Partial<Record<keyof PriceOverride, number>> => ({
  input: p.input,
  output: p.output,
  cacheRead: p.cacheRead,
  write: p.write,
  writeLong: p.writeLong,
  longAbove: p.long?.above,
  longInput: p.long?.input,
  longOutput: p.long?.output,
  longCacheRead: p.long?.cacheRead,
  longWrite: p.long?.write,
  longWriteLong: p.long?.writeLong
})

function PriceEditor({
  entry,
  overrides,
  onSave,
  onClose
}: {
  entry?: PricedModel
  overrides: PriceOverride[]
  onSave: (next: PriceOverride[]) => void
  onClose: () => void
}) {
  const shipped = entry && !entry.added ? PRICES.find((p) => p.id === entry.id) : undefined
  const start = entry ? valuesOf(entry) : {}
  const [name, setName] = useState(entry?.name ?? '')
  const [aliases, setAliases] = useState(entry?.aliases.join(', ') ?? '')
  const [provider, setProvider] = useState<'anthropic' | 'openai'>(entry?.provider ?? 'anthropic')
  const [draft, setDraft] = useState<Draft>(
    Object.fromEntries(FIELDS.map((f) => [f.key, start[f.key] === undefined ? '' : String(start[f.key])]))
  )
  const list = aliases
    .split(',')
    .map((a) => modelKey(a))
    .filter(Boolean)
  const id = entry?.id ?? (list[0] || modelKey(name))
  const valid = Boolean(id) && num(draft.input) !== undefined && num(draft.output) !== undefined
  const save = () => {
    const o: PriceOverride = { id }
    if (!shipped) {
      o.added = true
      o.name = name.trim() || id
      o.provider = provider
      o.aliases = list.length ? list : [id]
    } else if (list.join() !== shipped.aliases.join()) o.aliases = list
    const base = shipped ? valuesOf(shipped) : {}
    for (const f of FIELDS) {
      const v = num(draft[f.key] ?? '')
      if (v !== undefined && (!shipped || v !== base[f.key])) Object.assign(o, { [f.key]: v })
    }
    onSave([...overrides.filter((x) => x.id !== id), o])
    onClose()
  }
  return (
    <Modal
      title={entry ? `Ceny: ${entry.name}` : 'Nowy model'}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button onPress={save} isDisabled={!valid}>
            Zapisz ceny
          </Button>
        </>
      }
    >
      <div className="muted small" style={{ marginBottom: 8 }}>
        USD za 1 mln tokenów, jak na stronach cenników. Puste pole znaczy „brak ceny” dla tego rodzaju.
      </div>
      {!shipped && (
        <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
          <Input
            aria-label="Nazwa modelu"
            placeholder="Nazwa modelu"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Segmented
            label="Dostawca"
            size="sm"
            value={provider}
            onChange={setProvider}
            options={[
              { value: 'anthropic', label: 'Anthropic' },
              { value: 'openai', label: 'OpenAI' }
            ]}
          />
        </div>
      )}
      <div style={{ marginBottom: 8 }}>
        <div className="small">Nazwy w plikach sesji (po przecinku)</div>
        <Input
          aria-label="Nazwy w plikach sesji"
          style={{ width: '100%', fontFamily: 'var(--mono)', fontSize: 12 }}
          value={aliases}
          placeholder="np. my-model, my-model-2"
          onChange={(e) => setAliases(e.target.value)}
          spellCheck={false}
        />
      </div>
      <div className="grid cols-2" style={{ gap: 8 }}>
        {FIELDS.map((f) => (
          <label key={f.key} className="small" style={{ display: 'grid', gap: 2 }}>
            <span>{f.label}</span>
            <Input
              inputMode="decimal"
              value={draft[f.key] ?? ''}
              placeholder="—"
              style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
              onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
            />
          </label>
        ))}
      </div>
    </Modal>
  )
}

const cell = (p: PricedModel, field: string, value: number | undefined) => (
  <td className={`num ${p.user.includes(field) ? 'mine' : ''}`}>{usd(value)}</td>
)

function PriceTable({ cost, save }: { cost: Cost; save: (patch: Partial<Cost>) => void }) {
  const tools = useCost('board')
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<PricedModel | 'new'>()
  const rows = tools.prices.filter((p) => {
    const q = filter.trim().toLowerCase()
    return !q || p.name.toLowerCase().includes(q) || p.aliases.some((a) => a.includes(q))
  })
  const reset = (id: string) => save({ overrides: cost.overrides.filter((o) => o.id !== id) })
  return (
    <>
      <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
        <Input
          aria-label="Szukaj modelu"
          placeholder="Szukaj modelu…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ width: 220 }}
        />
        <span className="grow" />
        <Button variant="outline" size="sm" onPress={() => setEditing('new')}>
          <Plus /> Dodaj model
        </Button>
        <Button variant="outline" size="sm" isDisabled={!cost.overrides.length} onPress={() => save({ overrides: [] })}>
          <RotateCcw /> Przywróć ceny z aplikacji
        </Button>
      </div>
      <div className="table-scroll">
        <table className="table price-table" aria-label="Ceny modeli">
          <thead>
            <tr>
              <th>Model</th>
              <th className="num">Wejście</th>
              <th className="num">Wyjście</th>
              <th className="num" title="Anthropic 5 min, OpenAI 30 min">
                Zapis krótki
              </th>
              <th className="num" title="Anthropic 1 h, OpenAI 12 h">
                Zapis długi
              </th>
              <th className="num">Odczyt cache</th>
              <th>Długi kontekst</th>
              <th aria-label="Akcje" />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <div>
                    <b>{p.name}</b>
                    {(p.user.length > 0 || p.added) && (
                      <span className="cost-mine">{p.added ? 'Twój model' : 'Twoja cena'}</span>
                    )}
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>
                    <code>{p.aliases.join(', ')}</code>
                    {p.note && (
                      <>
                        {' · '}
                        <span>{p.note}</span>
                      </>
                    )}
                  </div>
                </td>
                {cell(p, 'input', p.input)}
                {cell(p, 'output', p.output)}
                <td className={`num ${p.user.includes('write') ? 'mine' : ''}`} title={CACHE_TTL[p.provider].write}>
                  {usd(p.write)}
                </td>
                <td
                  className={`num ${p.user.includes('writeLong') ? 'mine' : ''}`}
                  title={CACHE_TTL[p.provider].writeLong}
                >
                  {usd(p.writeLong)}
                </td>
                {cell(p, 'cacheRead', p.cacheRead)}
                <td className="small">
                  {p.long ? (
                    <>
                      <span>&gt;</span> {new Intl.NumberFormat(numbersLocale()).format(p.long.above)}:{' '}
                      {usd(p.long.input)} / {usd(p.long.output)}
                    </>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td className="num">
                  <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => setEditing(p)}
                      aria-label={`Zmień ceny: ${p.name}`}
                    >
                      <Pencil />
                    </Button>
                    {(p.user.length > 0 || p.added) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onPress={() => reset(p.id)}
                        aria-label={p.added ? `Usuń model: ${p.name}` : `Przywróć cenę: ${p.name}`}
                      >
                        <RotateCcw />
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted small" style={{ marginTop: 8 }}>
        <span>USD za 1 mln tokenów. Ceny z aplikacji sprawdzone</span> {PRICES_CHECKED} <span>na stronach:</span>{' '}
        <code>{PRICE_URL.anthropic}</code>, <code>{PRICE_URL.openai}</code>.{' '}
        <span>Model, którego nie ma w tabeli, pokazuje „brak ceny”, nigdy zgadywaną kwotę.</span>
      </div>
      {editing && (
        <PriceEditor
          entry={editing === 'new' ? undefined : editing}
          overrides={cost.overrides}
          onSave={(overrides) => save({ overrides })}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  )
}

function BudgetRow({
  title,
  text,
  budget,
  onChange,
  money
}: {
  title: string
  text: string
  budget: CostBudget
  onChange: (b: CostBudget) => void
  money: string
}) {
  return (
    <Option title={title} text={text}>
      <div className="row" style={{ gap: 6 }}>
        <span className="small muted">dziennie</span>
        <NumberInput
          label={`${title}: dziennie`}
          value={budget.daily}
          onCommit={(v) => onChange({ ...budget, daily: v ?? 0 })}
        />
        <span className="small muted">miesięcznie</span>
        <NumberInput
          label={`${title}: miesięcznie`}
          value={budget.monthly}
          onCommit={(v) => onChange({ ...budget, monthly: v ?? 0 })}
        />
        <span className="small muted">{money}</span>
      </div>
    </Option>
  )
}

export function CostSettings({ settings }: { settings: Settings }) {
  const { saveSettings } = useApp()
  const cost = settings.cost
  const tools = useCost('board')
  const [ecbError, setEcbError] = useState('')
  const save = (patch: Partial<Cost>) => void attempt(() => saveSettings({ cost: { ...cost, ...patch } }))
  const custom = !COMMON_CURRENCIES.includes(cost.currency)
  const [code, setCode] = useState(custom ? cost.currency : '')
  const [picked, setPicked] = useState(custom ? OTHER : cost.currency)

  const loadRates = (force: boolean) =>
    fetchRates(force)
      .then(() => setEcbError(''))
      .catch((e: unknown) => setEcbError(e instanceof Error ? e.message : String(e)))

  useEffect(() => {
    if (!cost.ecb) return
    fetchRates(false).catch((e: unknown) => setEcbError(e instanceof Error ? e.message : String(e)))
  }, [cost.ecb])

  const sample = useMemo(
    () =>
      [0.004, 1.2345, 1234.5].map((v) =>
        formatMoney(v, {
          currency: tools.rate.currency,
          locale: currentLocale(),
          decimals: cost.decimals,
          tiny: cost.tiny
        })
      ),
    [tools.rate.currency, cost.decimals, cost.tiny]
  )
  const off = !cost.show

  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Koszt</h1>
          <p>
            Szacowany koszt tokenów obok zużycia: liczony na tym komputerze z plików sesji agentów i datowanej tabeli
            cen API. To szacunek, nie rachunek: rabaty, batch, regiony i abonamenty nie są widoczne w plikach.
          </p>
        </div>
      </div>

      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
        <Option title="Pokazuj koszt" text="Jeden przełącznik dla całej aplikacji. Wyłączony ukrywa koszt wszędzie.">
          <Switch on={cost.show} onChange={(show) => save({ show })} label="Pokazuj koszt" />
        </Option>
        {COST_PLACES.map((p) => (
          <Option key={p} title={PLACES[p].title} text={PLACES[p].text}>
            <Switch
              on={cost.places[p]}
              disabled={off}
              onChange={(v) => save({ places: { ...cost.places, [p]: v } })}
              label={PLACES[p].title}
            />
          </Option>
        ))}
        <Option
          title="Uprzedzaj o dużym prompcie"
          text="Od ilu tokenów nad polem wiadomości widać, ile zużyje wysłanie promptu z załącznikami. Puste wyłącza."
        >
          <div className="row" style={{ gap: 6 }}>
            <NumberInput
              label="Duży prompt: od ilu tokenów"
              value={cost.largePrompt}
              step={1000}
              onCommit={(v) => save({ largePrompt: Math.round(v ?? 0) })}
              placeholder="wyłączone"
            />
            <span className="small muted">tokenów</span>
          </div>
        </Option>
      </div>

      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
        <Option title="Waluta" text="Ceny są w USD; inna waluta jest przeliczana kursem poniżej.">
          <div className="row" style={{ gap: 6 }}>
            <Select
              label="Waluta"
              className="select-inline"
              items={[...COMMON_CURRENCIES.map((c) => ({ id: c, label: c })), { id: OTHER, label: 'Inna (kod ISO)' }]}
              selectedKey={picked}
              onSelectionChange={(k) => {
                const v = String(k)
                setPicked(v)
                if (v !== OTHER) save({ currency: v })
              }}
            />
            {picked === OTHER && (
              <Input
                aria-label="Kod waluty ISO 4217"
                placeholder="np. HUF"
                style={{ width: 80, textTransform: 'uppercase' }}
                maxLength={3}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                onBlur={() => isCurrencyCode(code) && save({ currency: code })}
              />
            )}
          </div>
        </Option>
        <Option
          title="Kurs wpisany ręcznie"
          text={`Ile ${cost.currency} kosztuje 1 USD. Używany, gdy kurs EBC jest wyłączony albo nie zna tej waluty.`}
        >
          <div className="row" style={{ gap: 6 }}>
            <span className="small muted">1 USD =</span>
            <NumberInput
              label="Kurs: ile waluty za 1 USD"
              value={cost.currency === 'USD' ? 1 : cost.rate}
              disabled={cost.currency === 'USD'}
              step={0.0001}
              onCommit={(v) => v && save({ rate: v })}
            />
            <span className="small muted">{cost.currency}</span>
          </div>
        </Option>
        <Option
          title="Dzienny kurs EBC"
          text={
            <>
              <span>
                Darmowe kursy referencyjne Europejskiego Banku Centralnego, bez klucza; pobierane najwyżej co 12 godzin.
              </span>{' '}
              {cost.ecb && tools.rate.source === 'ecb' && (
                <b>
                  1 USD = {tools.rate.rate.toFixed(4)} {tools.rate.currency} · <span>kurs z dnia</span>{' '}
                  {tools.rate.date}
                </b>
              )}
              {cost.ecb && tools.rate.source !== 'ecb' && cost.currency !== 'USD' && !ecbError && (
                <span>EBC nie podaje tej waluty albo kursy jeszcze się nie pobrały — liczę kursem wpisanym.</span>
              )}
              {ecbError && <span style={{ color: 'var(--danger)' }}>{ecbError}</span>}
            </>
          }
        >
          <div className="row" style={{ gap: 6 }}>
            {cost.ecb && (
              <Button variant="ghost" size="sm" onPress={() => void loadRates(true)} aria-label="Pobierz kursy teraz">
                <RefreshCw />
              </Button>
            )}
            <Switch on={cost.ecb} onChange={(ecb) => save({ ecb })} label="Dzienny kurs EBC" />
          </div>
        </Option>
        <Option title="Miejsca po przecinku" text="Ile cyfr po przecinku ma każda kwota.">
          <Segmented
            label="Miejsca po przecinku"
            size="sm"
            value={String(cost.decimals)}
            onChange={(v) => save({ decimals: Number(v) })}
            options={Array.from({ length: MAX_DECIMALS + 1 }, (_, i) => ({ value: String(i), label: String(i) }))}
          />
        </Option>
        <Option
          title="Bardzo małe kwoty jako „< 0,01”"
          text={
            <>
              <span>Zamiast zera pokazuje, że koszt jest, ale mniejszy niż najmniejsza kwota. Przykład:</span>{' '}
              <b className="num">{sample.join(' · ')}</b>
            </>
          }
        >
          <Switch on={cost.tiny} onChange={(tiny) => save({ tiny })} label="Bardzo małe kwoty jako „< 0,01”" />
        </Option>
      </div>

      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
        <div className="card-title" style={{ marginTop: 10 }}>
          <span className="grow">Abonamenty</span>
        </div>
        {COST_AGENTS.map((a) => {
          const plan = cost.plans[a]
          const set = (patch: Partial<typeof plan>) => save({ plans: { ...cost.plans, [a]: { ...plan, ...patch } } })
          return (
            <Option
              key={a}
              title={`${AGENT_NAME[a]}: płacę abonament`}
              text="Koszt tego agenta będzie opisany jako „odpowiednik API”, a obok stanie cena planu, więc widać, czy plan się opłaca."
            >
              <div className="row" style={{ gap: 6 }}>
                {plan.on && (
                  <>
                    <Select
                      label="Plan"
                      className="select-inline"
                      items={[{ id: '', label: 'Plan…' }, ...PLAN_NAMES[a].map((n) => ({ id: n, label: n }))]}
                      selectedKey={plan.plan}
                      onSelectionChange={(k) => set({ plan: String(k) })}
                    />
                    <NumberInput
                      label={`${AGENT_NAME[a]}: cena planu na miesiąc`}
                      value={plan.monthly}
                      onCommit={(v) => set({ monthly: v ?? 0 })}
                      placeholder="cena / mies."
                    />
                    <span className="small muted">{cost.currency}</span>
                  </>
                )}
                <Switch on={plan.on} onChange={(on) => set({ on })} label={`${AGENT_NAME[a]}: płacę abonament`} />
              </div>
            </Option>
          )
        })}
        <Option
          title="Copilot CLI: cena żądania premium"
          text="Copilot płaci żądaniami premium, nie tokenami. Puste albo 0 znaczy „w planie”; wpisz cenę żądania ponad limit, żeby liczyć koszt."
        >
          <div className="row" style={{ gap: 6 }}>
            <NumberInput
              label="Cena żądania premium"
              value={cost.copilotRequest}
              step={0.001}
              onCommit={(v) => save({ copilotRequest: v ?? 0 })}
              placeholder="w planie"
            />
            <span className="small muted">{cost.currency}</span>
          </div>
        </Option>
      </div>

      <div className="card" style={{ padding: '4px 16px 14px', marginBottom: 14 }}>
        <div className="card-title" style={{ marginTop: 10 }}>
          <span className="grow">Limity abonamentu</span>
        </div>
        <LimitsSettings />
        <div style={{ marginTop: 10, borderTop: '1px solid var(--border)' }}>
          <Option
            id="setting-cost.brake"
            title="Wstrzymuj automatyczną pracę przy niskim limicie Claude"
            text="Automatyczne starty Claude czekają od 80% limitu 5-godzinnego albo 90% tygodniowego, a praca uruchamiana ręcznie nigdy nie czeka."
          >
            <Switch
              on={cost.brake}
              onChange={(brake) => save({ brake })}
              label="Wstrzymuj automatyczną pracę przy niskim limicie Claude"
            />
          </Option>
        </div>
      </div>

      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
        <div className="card-title" style={{ marginTop: 10 }}>
          <span className="grow">Budżety</span>
        </div>
        <BudgetRow
          title="Wszyscy agenci"
          text="Cichy pasek na tablicy zużycia. Puste pole znaczy brak limitu. Nic nie jest blokowane."
          budget={cost.budgets.total}
          money={cost.currency}
          onChange={(total) => save({ budgets: { ...cost.budgets, total } })}
        />
        {COST_AGENTS.map((a) => (
          <BudgetRow
            key={a}
            title={AGENT_NAME[a]}
            text="Limit tylko dla tego agenta."
            budget={cost.budgets.agents[a]}
            money={cost.currency}
            onChange={(b) => save({ budgets: { ...cost.budgets, agents: { ...cost.budgets.agents, [a]: b } } })}
          />
        ))}
        <Option title="Powiadom przy 80%" text="Jedno powiadomienie systemowe na budżet, dzień albo miesiąc.">
          <Switch
            on={cost.budgets.notify80}
            onChange={(notify80) => save({ budgets: { ...cost.budgets, notify80 } })}
            label="Powiadom przy 80%"
          />
        </Option>
        <Option title="Powiadom przy 100%" text="Jedno powiadomienie, gdy budżet zostanie przekroczony.">
          <Switch
            on={cost.budgets.notify100}
            onChange={(notify100) => save({ budgets: { ...cost.budgets, notify100 } })}
            label="Powiadom przy 100%"
          />
        </Option>
        {!settings.notifications && (
          <div className="small" style={{ color: 'var(--warn)', padding: '8px 0' }}>
            Powiadomienia systemowe są wyłączone w „Edytor i powiadomienia” — budżety pokaże tylko tablica zużycia.
          </div>
        )}
      </div>

      <div className="card" style={{ padding: '12px 16px' }}>
        <div className="card-title">
          <span className="grow">Ceny modeli</span>
        </div>
        <PriceTable cost={cost} save={save} />
      </div>
    </>
  )
}
