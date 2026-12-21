/*
 * The Documents view's reader: the README and the changelog at the top of the project, the Markdown files of the
 * `.docs/` and `docs/` folders as a tree, and the decision records (the Markdown files of a folder named `adr`, also
 * at the top or under `doc/`) with their number, title, status and date. It reads one document, searches the titles
 * and the text of the listed files, and returns an image for a document only when it lies inside the project and is
 * one of the image types a page can show. Every path goes through the project reader, which refuses anything
 * outside the project folder, links included. Nothing here writes a file or reaches the network.
 */
import fs from 'node:fs'
import {
  adrRecord,
  DOC_EXT,
  docTitle,
  fileName,
  IMAGE_TYPES,
  MAX_ASSET_BYTES,
  MAX_DOC_BYTES,
  MAX_DOC_FILES,
  resolveDocLink,
  searchDocs,
  type DocEntry,
  type DocFile,
  type DocHit,
  type DocNode,
  type DocsIndex,
  type DocTree
} from '@shared/documents'
import { readText, resolveInside, stampOf, walk } from './project-reader'

const TREE_ROOTS = ['.docs', 'docs']
const ADR_ROOTS = ['adr', 'doc/adr', 'doc/adrs']
const README = /^readme(?:\.(?:md|markdown))?$/i
const CHANGELOG = /^(?:changelog|changes|history)(?:\.(?:md|markdown))?$/i
const isAdr = (rel: string) => /(?:^|\/)adrs?\//i.test(rel)

function topFile(root: string, re: RegExp): string | undefined {
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isFile() && re.test(e.name))
      .map((e) => e.name)
      .toSorted((a, b) => Number(!DOC_EXT.test(a)) - Number(!DOC_EXT.test(b)) || a.localeCompare(b))[0]
  } catch {
    return undefined
  }
}

interface Listing {
  readme?: string
  changelog?: string
  trees: Array<{ root: string; files: string[] }>
  adrs: string[]
  truncated: boolean
}

function list(root: string): Listing {
  let room = MAX_DOC_FILES
  let truncated = false
  const take = (base: string) => {
    const files = walk(root, base, room + 1, (rel) => DOC_EXT.test(rel))
    if (files.length > room) truncated = true
    const kept = files.slice(0, Math.max(0, room))
    room -= kept.length
    return kept
  }
  const trees = TREE_ROOTS.map((base) => ({ root: base, files: take(base) })).filter((t) => t.files.length)
  const inTrees = trees.flatMap((t) => t.files).filter(isAdr)
  const extra = ADR_ROOTS.flatMap((base) => take(base))
  return {
    readme: topFile(root, README),
    changelog: topFile(root, CHANGELOG),
    trees,
    adrs: [...new Set([...inTrees, ...extra])],
    truncated
  }
}

const allFiles = (l: Listing): string[] => [
  ...new Set([
    ...(l.readme ? [l.readme] : []),
    ...(l.changelog ? [l.changelog] : []),
    ...l.trees.flatMap((t) => t.files),
    ...l.adrs
  ])
]

function buildTree(base: string, files: string[], titles: Map<string, string>): DocNode[] {
  const top: DocNode[] = []
  const dirs = new Map<string, DocNode>()
  for (const file of files) {
    const parts = file.slice(base.length + 1).split('/')
    let level = top
    let acc = base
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
        ? Number(!README.test(a.name)) - Number(!README.test(b.name)) || a.name.localeCompare(b.name)
        : a.dir
          ? 1
          : -1
    )
    for (const n of nodes) if (n.children) sort(n.children)
  }
  sort(top)
  return top
}

function readAll(root: string, files: string[]): Map<string, string> {
  const texts = new Map<string, string>()
  for (const rel of files) {
    const read = readText(root, rel, MAX_DOC_BYTES)
    texts.set(rel, 'text' in read ? read.text : '')
  }
  return texts
}

export function docsIndex(root: string): DocsIndex {
  const listing = list(root)
  const files = allFiles(listing)
  const texts = readAll(root, files)
  const titles = new Map(files.map((f) => [f, docTitle(f, texts.get(f) ?? '')]))
  const entry = (path: string, kind: DocEntry['kind']): DocEntry => ({
    path,
    kind,
    title: titles.get(path) ?? fileName(path)
  })
  const trees: DocTree[] = listing.trees.map((t) => ({ root: t.root, nodes: buildTree(t.root, t.files, titles) }))
  const adrs = listing.adrs
    .filter((p) => !README.test(fileName(p)))
    .map((p) => adrRecord(p, texts.get(p) ?? ''))
    .toSorted((a, b) => (Number(a.number) || 1e9) - (Number(b.number) || 1e9) || a.path.localeCompare(b.path))
  const adrSet = new Set(listing.adrs)
  return {
    readme: listing.readme ? entry(listing.readme, 'readme') : undefined,
    changelog: listing.changelog ? entry(listing.changelog, 'changelog') : undefined,
    trees,
    adrs,
    files: files.map((f) =>
      entry(f, f === listing.readme ? 'readme' : f === listing.changelog ? 'changelog' : adrSet.has(f) ? 'adr' : 'doc')
    ),
    truncated: listing.truncated,
    stamp: stampOf(root, files)
  }
}

export function docsStamp(root: string): string {
  return stampOf(root, allFiles(list(root)))
}

export function docsRead(root: string, rel: string): DocFile {
  const name = fileName(String(rel ?? ''))
  if (!DOC_EXT.test(name) && !README.test(name) && !CHANGELOG.test(name)) throw new Error('To nie jest plik Markdown.')
  const read = readText(root, rel, MAX_DOC_BYTES)
  return 'text' in read ? { path: rel, text: read.text } : { path: rel, error: read.error }
}

export function docsSearch(root: string, query: string): DocHit[] {
  if (typeof query !== 'string') return []
  if (!String(query ?? '').trim()) return []
  const files = allFiles(list(root))
  const texts = readAll(root, files)
  return searchDocs(
    files.map((f) => ({ path: f, title: docTitle(f, texts.get(f) ?? ''), text: texts.get(f) ?? '' })),
    query
  )
}

export function docsAsset(root: string, from: string, src: string): string | null {
  if (typeof from !== 'string' || typeof src !== 'string') return null
  const link = resolveDocLink(from, src)
  if (link.kind !== 'file') return null
  const type = IMAGE_TYPES[link.path.split('.').pop()?.toLowerCase() ?? '']
  if (!type) return null
  try {
    const full = resolveInside(root, link.path)
    const info = fs.statSync(full)
    if (!info.isFile() || info.size > MAX_ASSET_BYTES) return null
    return `data:${type};base64,${fs.readFileSync(full).toString('base64')}`
  } catch {
    return null
  }
}
