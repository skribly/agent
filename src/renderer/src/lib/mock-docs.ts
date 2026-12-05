/*
 * Demo data of the Documents view: the demo project's README (the one the Code view shows), a changelog with its
 * unreleased part below a release, a small `.docs/` folder with a how-to page, a reference page with a diagram and
 * three decision records. Files are read through the demo's own file calls, so the Code view opens the same text, and
 * the index, the titles, the records and the search come from the same shared helpers as in the app. Demo flags:
 * `docs-empty` gives a project without documentation and `docs-error` makes the read fail. It is attached to mockApi
 * in ./mock.
 */

import type { Api } from '@shared/types'
import {
  adrRecord,
  docTitle,
  resolveDocLink,
  searchDocs,
  type DocEntry,
  type DocNode,
  type DocsIndex
} from '@shared/documents'

type DocsApi = Pick<Api, 'docsIndex' | 'docsStamp' | 'docsRead' | 'docsSearch' | 'docsAsset'>

const flags = typeof location !== 'undefined' ? (new URLSearchParams(location.search).get('demo') ?? '').split(',') : []

const DIAGRAM = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="120" viewBox="0 0 520 120" font-family="sans-serif" font-size="14">
<rect x="10" y="35" width="130" height="50" rx="8" fill="#e8f0fe" stroke="#2563eb"/><text x="75" y="65" text-anchor="middle">Cart</text>
<rect x="195" y="35" width="130" height="50" rx="8" fill="#e8f0fe" stroke="#2563eb"/><text x="260" y="65" text-anchor="middle">Checkout</text>
<rect x="380" y="35" width="130" height="50" rx="8" fill="#e8f0fe" stroke="#2563eb"/><text x="445" y="65" text-anchor="middle">Payment</text>
<path d="M140 60h50" stroke="#334155" stroke-width="2" marker-end="url(#a)"/><path d="M325 60h50" stroke="#334155" stroke-width="2" marker-end="url(#a)"/>
<defs><marker id="a" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0l8 4-8 4z" fill="#334155"/></marker></defs>
</svg>`

export const DEMO_DOCS: Record<string, string> = {
  'CHANGELOG.md': `# Changelog

All notable changes of the shop are listed here.

## [1.4.0] - 2026-10-30

### Added

- Discount codes in the cart, checked by the API.
- Polish and English product names.

### Fixed

- The cart total no longer rounds each line on its own.

## [Unreleased]

### Added

- A CSV export of the cart with the same filters as the orders table.

### Changed

- The checkout form shows the card error under the field instead of in a toast.
`,
  '.docs/README.md': `# Shop documentation

Start with [the checkout guide](how-to/checkout.md), then read [the API reference](reference/api.md).
Decisions are kept as records in [adr](adr/0001-record-decisions.md).

| Page | What it covers |
| --- | --- |
| [Checkout](how-to/checkout.md) | How an order goes from the cart to the payment |
| [API](reference/api.md) | The endpoints the shop calls |

Questions go to the [project board](https://github.com/example/sklep-react/issues).
`,
  '.docs/how-to/checkout.md': `# Checkout

The checkout has three steps. Each step keeps its state in the cart store, so a reload never loses it.

1. **Cart**: the person checks the items and enters a discount code.
2. **Details**: the delivery address and the e-mail.
3. **Payment**: the payment methods come from \`GET /api/payment-methods\`.

- [x] Totals are calculated in cents
- [x] The pay button is disabled while the request runs
- [ ] A declined card shows a clear message

## Errors

A failed request shows the message under the field it belongs to. See [the API reference](../reference/api.md#errors)
for the error codes.

> The checkout never stores card numbers: the payment provider collects them.
`,
  '.docs/reference/api.md': `# API

![How an order moves](../img/order-flow.svg)

| Method | Path | What it does |
| --- | --- | --- |
| \`GET\` | \`/api/cart\` | The cart of the person |
| \`PUT\` | \`/api/cart\` | Saves the cart |
| \`POST\` | \`/api/discounts/check\` | Checks a discount code |

\`\`\`ts
const res = await fetch('/api/cart', { method: 'PUT', body: JSON.stringify(cart) })
\`\`\`

## Errors

| Code | Meaning |
| --- | --- |
| \`409\` | The cart changed on another device |
| \`422\` | The discount code is not valid |
`,
  '.docs/adr/0001-record-decisions.md': `---
status: Accepted
date: 2026-02-03
---
# Record architecture decisions

We keep one short file per decision in this folder, numbered, with its status and date.
`,
  '.docs/adr/0002-cart-in-zustand.md': `---
status: Accepted
date: 2026-03-14
---
# Keep the cart in zustand

The cart store is small, synchronous and easy to persist in \`localStorage\`.
`,
  '.docs/adr/0003-prices-in-cents.md': `# 3. Prices in cents

## Status

Proposed

## Context

Rounding each line on its own made the total differ from the payment provider by a cent.
`
}

const ASSETS: Record<string, string> = {
  '.docs/img/order-flow.svg': `data:image/svg+xml,${encodeURIComponent(DIAGRAM)}`
}

const seeded = new Map<string, Promise<unknown>>()

const fail = () => {
  if (flags.includes('docs-error')) throw new Error('Nie udało się odczytać dokumentacji projektu.')
}

function treeOf(root: string, files: string[], titles: Map<string, string>): DocNode[] {
  const top: DocNode[] = []
  const dirs = new Map<string, DocNode>()
  for (const file of files.toSorted()) {
    let level = top
    let acc = root
    const parts = file.slice(root.length + 1).split('/')
    parts.forEach((part, i) => {
      acc = `${acc}/${part}`
      if (i === parts.length - 1) {
        level.push({ name: part, path: acc, dir: false, title: titles.get(acc) })
        return
      }
      let node = dirs.get(acc)
      if (!node) {
        node = { name: part, path: acc, dir: true, children: [] }
        dirs.set(acc, node)
        level.push(node)
      }
      level = node.children ?? []
    })
  }
  const sort = (nodes: DocNode[]) => {
    nodes.sort((a, b) =>
      a.dir === b.dir
        ? Number(a.name !== 'README.md') - Number(b.name !== 'README.md') || a.name.localeCompare(b.name)
        : a.dir
          ? 1
          : -1
    )
    for (const n of nodes) if (n.children) sort(n.children)
  }
  sort(top)
  return top
}

export function createDocsMockApi(api: () => Api): DocsApi {
  const seed = (projectId: string) => {
    const known = seeded.get(projectId)
    if (known) return known
    const done = Promise.all(Object.entries(DEMO_DOCS).map(([path, text]) => api().fileWrite(projectId, path, text)))
    seeded.set(projectId, done)
    return done
  }
  const listed = async (projectId: string): Promise<string[]> => {
    if (flags.includes('docs-empty')) return []
    await seed(projectId)
    return ['README.md', ...Object.keys(DEMO_DOCS)]
  }
  const texts = async (projectId: string, files: string[]) =>
    new Map(await Promise.all(files.map(async (f) => [f, (await api().fileRead(projectId, f)).content] as const)))
  const stamp = async (projectId: string, files: string[]) => {
    const stats = await Promise.all(files.map((f) => api().fileStat(projectId, f)))
    return stats.map((s, i) => `${files[i]}:${s?.mtimeMs ?? 0}:${s?.size ?? 0}`).join(',')
  }
  return {
    async docsIndex(projectId) {
      await new Promise((r) => setTimeout(r, 240))
      fail()
      const files = await listed(projectId)
      const text = await texts(projectId, files)
      const titles = new Map(files.map((f) => [f, docTitle(f, text.get(f) ?? '')]))
      const entry = (path: string, kind: DocEntry['kind']): DocEntry => ({
        path,
        kind,
        title: titles.get(path) ?? path
      })
      const docs = files.filter((f) => f.startsWith('.docs/'))
      const adrs = docs.filter((f) => f.includes('/adr/'))
      const index: DocsIndex = {
        readme: files.includes('README.md') ? entry('README.md', 'readme') : undefined,
        changelog: files.includes('CHANGELOG.md') ? entry('CHANGELOG.md', 'changelog') : undefined,
        trees: docs.length ? [{ root: '.docs', nodes: treeOf('.docs', docs, titles) }] : [],
        adrs: adrs.map((p) => adrRecord(p, text.get(p) ?? '')),
        files: files.map((f) =>
          entry(f, f === 'README.md' ? 'readme' : f === 'CHANGELOG.md' ? 'changelog' : adrs.includes(f) ? 'adr' : 'doc')
        ),
        truncated: false,
        stamp: await stamp(projectId, files)
      }
      return index
    },
    async docsStamp(projectId) {
      fail()
      return stamp(projectId, await listed(projectId))
    },
    async docsRead(projectId, path) {
      await new Promise((r) => setTimeout(r, 120))
      fail()
      if (!/\.md$/i.test(path)) throw new Error('To nie jest plik Markdown.')
      return { path, text: (await api().fileRead(projectId, path)).content }
    },
    async docsSearch(projectId, query) {
      fail()
      const files = await listed(projectId)
      const text = await texts(projectId, files)
      return searchDocs(
        files.map((f) => ({ path: f, title: docTitle(f, text.get(f) ?? ''), text: text.get(f) ?? '' })),
        query
      )
    },
    async docsAsset(_projectId, from, src) {
      const link = resolveDocLink(from, src)
      return link.kind === 'file' ? (ASSETS[link.path] ?? null) : null
    }
  }
}
