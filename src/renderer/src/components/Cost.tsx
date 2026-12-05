/*
 * The estimated cost next to a token count, in a muted tone with tabular figures, and its breakdown.
 *
 * CostAmount shows the amount in the chosen currency, "brak ceny" when no part of it has a price, and "w planie" for
 * Copilot when its premium requests are included in the plan. Hover, focus or a press shows the breakdown by kind
 * (input, output, cache write, cache read, premium requests), the prices used with the date they were checked and
 * whether they are the user's, the models without a price, the rate of the currency and what the amount is: an
 * estimate, or the API equivalent of a subscription. CostBreakdown is that panel alone, for places with their own
 * tooltip. CostStatCard is the dashboard card: today's estimated cost, and this month's with its breakdown. SessionCost is the toolbar figure of the current session.
 */
import { CircleDollarSign } from 'lucide-react'
import { useState } from 'react'
import type { CostSummary, UsageCost, UsageRow } from '@shared/types'
import { addCost, emptyCost } from '@shared/cost'
import { CACHE_TTL } from '@shared/prices'
import { formatUsdPrice, type PricedModel } from '@shared/cost'
import { currentLocale } from '../i18n/current'
import type { CostTools } from '../lib/cost'
import { count } from '../lib/format'
import { Button } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

const MAX_MODELS = 3
const NONE: string[] = []
const usd = (v: number | undefined) => (v === undefined ? '—' : formatUsdPrice(v, currentLocale()))

function Price({ entry }: { entry: PricedModel }) {
  const ttl = CACHE_TTL[entry.provider]
  return (
    <div className="cost-tip-price">
      <div>
        <b>{entry.name}</b>
        {(entry.user.length > 0 || entry.added) && <span className="cost-mine">Twoja cena</span>}
      </div>
      <div>
        <span>wejście</span> {usd(entry.input)} · <span>wyjście</span> {usd(entry.output)} · <span>odczyt cache</span>{' '}
        {usd(entry.cacheRead)}
      </div>
      {(entry.write !== undefined || entry.writeLong !== undefined) && (
        <div>
          <span>zapis cache</span> {ttl.write} {usd(entry.write)} · {ttl.writeLong} {usd(entry.writeLong)}
        </div>
      )}
      {entry.long && (
        <div>
          <span>prompt powyżej</span> {count(entry.long.above)}: {usd(entry.long.input)} / {usd(entry.long.output)}
        </div>
      )}
      <div className="muted">
        <span>USD za 1 mln tokenów</span>
        {entry.checked && (
          <>
            {' · '}
            <span>sprawdzone</span> {entry.checked}
          </>
        )}
      </div>
    </div>
  )
}

export function CostBreakdown({
  cost,
  tools,
  agent = '',
  models = NONE
}: {
  cost: UsageCost
  tools: CostTools
  agent?: string
  models?: string[]
}) {
  const label = tools.label(agent)
  const parts: Array<[string, number]> = [
    ['Wejście', cost.input],
    ['Wyjście', cost.output],
    ['Zapis cache', cost.cacheWrite],
    ['Odczyt cache', cost.cacheRead]
  ]
  const priced = [...new Set(models)]
    .map((m) => tools.find(m))
    .filter((e): e is PricedModel => Boolean(e))
    .filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i)
  const plan = agent && agent in tools.cost.plans ? tools.cost.plans[agent as keyof typeof tools.cost.plans] : undefined
  return (
    <div className="cost-tip">
      <div className="chart-tip-title">
        {label === 'api' ? (
          <span>Odpowiednik API — płacisz abonament</span>
        ) : label === 'included' ? (
          <span>W planie: Copilot liczy żądania premium, nie tokeny</span>
        ) : (
          <span>Szacunek według cennika API</span>
        )}
      </div>
      {agent !== 'copilot' &&
        parts.map(([name, amount]) => (
          <div key={name} className="chart-tip-row">
            <span className="grow">{name}</span>
            <b>{tools.money(amount)}</b>
          </div>
        ))}
      {(agent === 'copilot' || cost.premium > 0) && (
        <div className="chart-tip-row">
          <span className="grow">Żądania premium</span> <span>{count(cost.premium)}</span>
          <b>{label === 'included' ? '—' : tools.money(cost.requests)}</b>
        </div>
      )}
      <div className="chart-tip-row chart-tip-sum">
        <span className="grow">Razem</span>
        <b>{tools.money(cost.total)}</b>
      </div>
      {plan?.on && plan.monthly > 0 && (
        <div className="cost-tip-note">
          <span>Abonament</span> {plan.plan || ''}: {tools.local(plan.monthly)} <span>/ mies.</span>
        </div>
      )}
      {cost.saved > 0 && (
        <div className="cost-tip-note">
          <span>Cache zaoszczędził</span> {tools.money(cost.saved)}
        </div>
      )}
      {agent !== 'copilot' && priced.slice(0, MAX_MODELS).map((e) => <Price key={e.id} entry={e} />)}
      {priced.length > MAX_MODELS && (
        <div className="muted">
          <span>i inne modele:</span> {priced.length - MAX_MODELS}
        </div>
      )}
      {cost.missing.length > 0 && (
        <div className="cost-tip-note warn">
          <span>Bez ceny w tabeli:</span> <code>{cost.missing.join(', ')}</code>
        </div>
      )}
      {tools.rate.source !== 'usd' && (
        <div className="muted">
          <span>Kurs</span> 1 USD = {tools.rate.rate.toFixed(4)} {tools.rate.currency}
          {tools.rate.source === 'ecb' ? (
            <>
              {' '}
              (<span>EBC</span>, {tools.rate.date})
            </>
          ) : (
            <>
              {' '}
              (<span>Twój kurs</span>)
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function CostAmount({
  cost,
  tools,
  agent = '',
  models = NONE,
  strong = false
}: {
  cost: UsageCost | undefined
  tools: CostTools
  agent?: string
  models?: string[]
  strong?: boolean
}) {
  const [open, setOpen] = useState(false)
  if (!cost) return null
  const label = tools.label(agent)
  const none = cost.total === 0 && cost.unpriced > 0 && cost.premium === 0
  const text = label === 'included' ? 'w planie' : none ? 'brak ceny' : tools.money(cost.total)
  return (
    <Tooltip
      content={<CostBreakdown cost={cost} tools={tools} agent={agent} models={models} />}
      delay={250}
      isOpen={open}
      onOpenChange={setOpen}
    >
      <Button
        variant="ghost"
        size="sm"
        className={`cost-btn ${strong ? 'strong' : ''} ${none || label === 'included' ? 'none' : ''}`}
        onPress={() => setOpen((v) => !v)}
        aria-label={`Szacowany koszt: ${text}. Pokaż rozbicie`}
      >
        {label === 'api' && <span className="cost-api">API</span>}
        {text}
        {!none && cost.unpriced > 0 && <span aria-hidden="true">*</span>}
      </Button>
    </Tooltip>
  )
}

export function CostStatCard({ tools, summary }: { tools: CostTools; summary?: CostSummary }) {
  const plans = Object.values(tools.cost.plans).some((p) => p.on)
  const month = summary?.total.month
  return (
    <div className="card stat">
      <div className="icon">
        <CircleDollarSign size={18} />
      </div>
      <div className="value num" style={{ textAlign: 'left' }}>
        {summary ? tools.money(summary.total.today.total) : '—'}
      </div>
      <div className="label">{plans ? 'odpowiednik API dziś' : 'szacowany koszt dziś'}</div>
      {month && (
        <div className="sub">
          <span>w tym miesiącu</span> <CostAmount cost={month} tools={tools} />
        </div>
      )}
    </div>
  )
}

export function SessionCost({ usage, partial, tools }: { usage?: UsageRow[]; partial?: boolean; tools: CostTools }) {
  if (!tools.shown || !usage?.length) return null
  const cost = usage.reduce((sum, row) => addCost(sum, tools.price(row, row.agent, row.model)), emptyCost())
  return (
    <span className="tb-stat">
      <CircleDollarSign size={12} />
      {partial && <span title="Tylko koniec długiej rozmowy">≥</span>}
      <CostAmount cost={cost} tools={tools} agent="claude" models={usage.map((r) => r.model)} />
    </span>
  )
}
