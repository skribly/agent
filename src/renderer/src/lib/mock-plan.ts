/*
 * Demo data of the Plan view: a TODO.md and a folder of step files for each demo project, read through the demo's
 * own file calls so the Code view opens the same text and an edit made there shows up in the plan. The summary is
 * built by the same parser as in the app. Demo flags: `plan-empty` gives a project without plan files and
 * `plan-error` makes the read fail. It is attached to mockApi in ./mock.
 */

import type { Api } from '@shared/types'
import { buildPlanScan, planPatternsOf, type PlanSource } from '@shared/plan'
import { splitPatterns, patternRegExp } from '@shared/path-pattern'

type PlanApi = Pick<Api, 'planScan' | 'planStamp'>

const flags = typeof location !== 'undefined' ? (new URLSearchParams(location.search).get('demo') ?? '').split(',') : []

export const DEMO_PLAN: Record<string, string> = {
  'TODO.md': `# TODO

Short list of what is left before the 1.5 release.

## Release 1.5

- [x] Move the cart to the new price helpers
- [x] Show the discount code error under the field
- [ ] Add a CSV export of the cart with the same filters as the orders table
- [ ] Write the release notes

## Later

- [ ] Replace the date picker with the native input
- [ ] Check the checkout form with a screen reader
`,
  '.docs/plan/STATUS.md': `# Plan status

The plan is split into steps. Each step file lists its tasks; a task is done when its box is ticked.

- [x] Step 1: checkout
- [ ] Step 2: accounts
- [ ] Step 3: search
`,
  '.docs/plan/step-1-checkout.md': `# Step 1: checkout

## Cart

- [x] Keep the cart in the store across reloads
- [x] Recalculate the totals in cents
  - [x] Round once, at the end
  - [x] Test a cart with 50 items

## Payment

1. [x] Show the payment methods from the API
2. [x] Disable the pay button while the request runs
3. [ ] Show a clear message when the card is declined

\`\`\`md
- [ ] this line is an example in a code block, not a task
\`\`\`
`,
  '.docs/plan/step-2-accounts.md': `# Step 2: accounts

## Sign in

- [x] Sign in with e-mail and a one-time code
- [ ] Keep the session for 30 days on a trusted device
- [ ] Sign out on every device from the account page

## Profile

- [ ] Edit the delivery addresses
  - [ ] Validate the postal code per country
  - [ ] Mark one address as the default
- [ ] Download my data as JSON
`,
  '.docs/plan/step-3-search.md': `# Step 3: search

## Notes

The search runs on the server; the client only keeps the last query.

## Tasks

- [ ] Search products by name and category
- [ ] Highlight the matched words in the results
- [ ] Remember the last five queries on this device
`
}

const seeded = new Map<string, Promise<unknown>>()

export function createPlanMockApi(api: () => Api): PlanApi {
  const project = async (projectId: string) => {
    const p = (await api().projectsList()).find((x) => x.id === projectId)
    if (!p) throw new Error('Nie ma takiego projektu.')
    return p
  }
  const seed = (projectId: string) => {
    const known = seeded.get(projectId)
    if (known) return known
    const done = Promise.all(Object.entries(DEMO_PLAN).map(([path, text]) => api().fileWrite(projectId, path, text)))
    seeded.set(projectId, done)
    return done
  }
  const matched = async (projectId: string) => {
    const p = await project(projectId)
    const patterns = planPatternsOf(p.config)
    const { valid, refused } = splitPatterns(patterns)
    if (flags.includes('plan-empty')) return { patterns, refused, files: [] as string[] }
    await seed(projectId)
    const res = valid.map((v) => patternRegExp(v))
    const files = Object.keys(DEMO_PLAN)
      .filter((f) => res.some((re) => re.test(f)))
      .toSorted((a, b) => Number(a.includes('/')) - Number(b.includes('/')) || a.localeCompare(b))
    return { patterns, refused, files }
  }
  const stamp = async (projectId: string, files: string[], patterns: string[]) => {
    const stats = await Promise.all(files.map((f) => api().fileStat(projectId, f)))
    return `${patterns.join('|')}#${stats.map((s, i) => `${files[i]}:${s?.mtimeMs ?? 0}:${s?.size ?? 0}`).join(',')}`
  }
  return {
    async planScan(projectId) {
      await new Promise((r) => setTimeout(r, 260))
      if (flags.includes('plan-error')) throw new Error('Nie udało się odczytać plików planu.')
      const { patterns, refused, files } = await matched(projectId)
      const sources: PlanSource[] = await Promise.all(
        files.map(async (path) => ({ path, text: (await api().fileRead(projectId, path)).content }))
      )
      return buildPlanScan(sources, { patterns, refused, stamp: await stamp(projectId, files, patterns) })
    },
    async planStamp(projectId) {
      if (flags.includes('plan-error')) throw new Error('Nie udało się odczytać plików planu.')
      const { patterns, files } = await matched(projectId)
      return stamp(projectId, files, patterns)
    }
  }
}
