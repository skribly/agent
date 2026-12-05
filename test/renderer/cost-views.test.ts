/*
 * Renders the cost parts of the interface to static markup with settings in the store: the session toolbar figure,
 * the cost cell with its "no price" and "in the plan" states, and the token chart's tokens / cost switch. With cost
 * switched off, in total or for one place, none of them shows a cost.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeCost, emptyCost } from '@shared/cost'
import type { Settings, UsageReport, UsageRow } from '@shared/types'
import { CostAmount, SessionCost } from '../../src/renderer/src/components/Cost'
import { TokenChart } from '../../src/renderer/src/components/TokenChart'
import type { CostTools } from '../../src/renderer/src/lib/cost'
import { useCost } from '../../src/renderer/src/lib/cost'

const store = vi.hoisted(() => ({ state: { agents: [] } as Record<string, unknown> }))
vi.mock('../../src/renderer/src/lib/api', () => ({ api: {}, on: () => () => undefined, isMac: false }))
vi.mock('../../src/renderer/src/store/app', () => ({
  useApp: (select?: (s: Record<string, unknown>) => unknown) => (select ? select(store.state) : store.state),
  attempt: async (run: () => unknown) => run()
}))

const usage: UsageRow[] = [
  { agent: 'claude', model: 'claude-opus-5-5', input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 }
]
const report: UsageReport = {
  days: [{ date: '2026-11-14', sessions: 1, rows: usage }],
  sources: [],
  timeZone: 'UTC'
}

const nb = (s: string): string => s.replace(/[\u00a0\u202f]/g, ' ')

const withCost = (cost: unknown): void => {
  store.state.settings = { cost: normalizeCost(cost) } as Settings
}

function Probe({ place, render }: { place: 'toolbar' | 'board'; render: (t: CostTools) => unknown }) {
  return render(useCost(place)) as ReturnType<typeof createElement>
}

const html = (place: 'toolbar' | 'board', render: (t: CostTools) => unknown): string =>
  renderToStaticMarkup(createElement(Probe, { place, render }))

const chart = (): string => renderToStaticMarkup(createElement(TokenChart, { report }))

beforeEach(() => withCost({}))

describe('cost in the interface', () => {
  it('shows the session cost in the toolbar, and nothing when cost is off', () => {
    const on = html('toolbar', (tools) => createElement(SessionCost, { usage, tools }))
    expect(nb(on)).toContain('4,00 USD')
    withCost({ show: false })
    expect(html('toolbar', (tools) => createElement(SessionCost, { usage, tools }))).toBe('')
    withCost({ places: { toolbar: false } })
    expect(html('toolbar', (tools) => createElement(SessionCost, { usage, tools }))).toBe('')
  })

  it('says "no price" for an unknown model and "in the plan" for Copilot', () => {
    const none = { ...emptyCost(), unpriced: 10, missing: ['x'] }
    expect(html('board', (tools) => createElement(CostAmount, { cost: none, tools }))).toContain('brak ceny')
    const copilot = { ...emptyCost(), premium: 3 }
    expect(html('board', (tools) => createElement(CostAmount, { cost: copilot, tools, agent: 'copilot' }))).toContain(
      'w planie'
    )
  })

  it('labels the cost of an agent on a subscription as the API equivalent', () => {
    withCost({ plans: { claude: { on: true, plan: 'Claude Max 5x', monthly: 100 } } })
    const cost = { ...emptyCost(), input: 4, total: 4 }
    const out = html('board', (tools) => createElement(CostAmount, { cost, tools, agent: 'claude' }))
    expect(out).toContain('API')
    expect(nb(out)).toContain('4,00 USD')
  })

  it('offers the tokens / cost switch on the chart only while cost is on for the chart', () => {
    const toggle = 'aria-label="Pokaż"'
    expect(chart()).toContain(toggle)
    withCost({ places: { chart: false } })
    expect(chart()).not.toContain(toggle)
    withCost({ show: false })
    expect(chart()).not.toContain(toggle)
  })
})
