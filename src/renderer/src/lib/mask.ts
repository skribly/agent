/*
 * Hides secrets, account details and pairing codes in the window while the person shares or records the screen
 * (setting maskPrivate). Nothing in the page is rewritten: the found characters are painted over with the CSS Custom
 * Highlight API, so copying, React and the terminals work as before. A field whose text holds something private, and an
 * element marked `data-private`, show dots instead (`-webkit-text-security` in app.css); a tooltip with private text is
 * taken off until masking ends. A drawn formula (Formula.tsx) cannot be painted over, so one with private text shows its
 * source, where the text is covered.
 *
 * A MutationObserver runs before the next paint, so new terminal output is covered in the frame that shows it. Only the
 * blocks that changed are read again. The rows of a terminal are read together, because a long key wraps to the next row, and so
 * are the lines of the code editor, which stand in the page in any order, because a private key takes many of them.
 */
import { nameMatcher, privateRanges, rangesOfPieces } from '@shared/private-text'
import { api } from './api'

const NAME = 'private'
const BLOCK =
  'address,article,aside,body,button,dd,details,dialog,div,dt,fieldset,footer,form,h1,h2,h3,h4,h5,h6,header,label,legend,li,main,nav,ol,option,p,pre,section,summary,table,tbody,td,th,thead,tr,ul'
const FIELDS = 'textarea,input:not([type=password]):not([type=checkbox]):not([type=radio])'

const PRIVATE_FORMULA = 'data-private-formula'

const blocks = new Map<Element, StaticRange[]>()
const titles = new Map<Element, string>()
let names: RegExp | undefined
let observer: MutationObserver | undefined
let highlight: Highlight | undefined

const unitOf = (node: Node): Element | null => {
  const element = node instanceof Element ? node : node.parentElement
  return element?.closest('.xterm-rows,.view-lines') ?? element?.closest(BLOCK) ?? null
}

interface Piece {
  node: Text
  start: number
}

function readInline(root: Node, pieces: Piece[], from: string): string {
  let text = from
  for (const child of root.childNodes) {
    if (child instanceof Text) {
      pieces.push({ node: child, start: text.length })
      text += child.data
    } else if (child instanceof Element && !child.matches(BLOCK) && !child.matches('style,script'))
      text = readInline(child, pieces, text)
  }
  return text
}

function readRows(root: Element, pieces: Piece[]): string {
  const width = Math.max(0, ...Array.from(root.children, (row) => row.textContent?.length ?? 0))
  let text = ''
  for (const row of root.children) {
    const before = text.length
    text = readInline(row, pieces, text)
    if (text.length - before < width) text += '\n'
  }
  return text
}

const top = (line: Element): number => (line instanceof HTMLElement ? Number.parseFloat(line.style.top) || 0 : 0)

function readLines(root: Element, pieces: Piece[]): string {
  let text = ''
  for (const line of Array.from(root.children).toSorted((a, b) => top(a) - top(b)))
    text = `${readInline(line, pieces, text)}\n`
  return text
}

function readUnit(block: Element, pieces: Piece[]): string {
  if (block.matches('.xterm-rows')) return readRows(block, pieces)
  return block.matches('.view-lines') ? readLines(block, pieces) : readInline(block, pieces, '')
}

function pointAt(pieces: Piece[], offset: number, end: boolean): [Text, number] {
  const last = end ? offset - 1 : offset
  const piece = pieces.findLast((p) => p.start <= last) ?? pieces[0]
  return [piece.node, Math.min(piece.node.length, offset - piece.start)]
}

function markFormulas({ startContainer, endContainer }: StaticRange, on: boolean): void {
  for (const node of [startContainer, endContainer])
    node.parentElement?.closest('[data-formula]')?.toggleAttribute(PRIVATE_FORMULA, on)
}

function forget(block: Element): void {
  for (const range of blocks.get(block) ?? []) {
    highlight?.delete(range)
    markFormulas(range, false)
  }
  blocks.delete(block)
}

function scan(block: Element): void {
  forget(block)
  const pieces: Piece[] = []
  const text = readUnit(block, pieces)
  const starts = pieces.map((p) => p.start)
  const found = rangesOfPieces(text, starts, names).map(([start, end]) => {
    const [startContainer, startOffset] = pointAt(pieces, start, false)
    const [endContainer, endOffset] = pointAt(pieces, end, true)
    return new StaticRange({ startContainer, startOffset, endContainer, endOffset })
  })
  if (!found.length) return
  blocks.set(block, found)
  for (const range of found) {
    highlight?.add(range)
    markFormulas(range, true)
  }
}

function hideTitle(element: Element): void {
  const title = element.getAttribute('title')
  if (!title || !privateRanges(title, names).length) return
  titles.set(element, title)
  element.removeAttribute('title')
}

function within(root: Element, units: Set<Element>): void {
  const unit = unitOf(root)
  if (unit) units.add(unit)
  for (const element of root.querySelectorAll(BLOCK)) {
    const own = unitOf(element)
    if (own) units.add(own)
  }
  hideTitle(root)
  for (const element of root.querySelectorAll('[title]')) hideTitle(element)
}

function checkFields(): void {
  for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(FIELDS))
    field.toggleAttribute('data-private-text', privateRanges(field.value, names).length > 0)
}

function onChange(records: MutationRecord[]): void {
  const units = new Set<Element>()
  for (const record of records) {
    if (record.type === 'attributes') {
      hideTitle(record.target as Element)
      continue
    }
    const unit = unitOf(record.target)
    if (unit) units.add(unit)
    for (const node of record.addedNodes) if (node instanceof Element) within(node, units)
  }
  for (const block of blocks.keys()) if (!block.isConnected) forget(block)
  for (const unit of units) if (unit.isConnected) scan(unit)
  checkFields()
}

function scanAll(): void {
  const units = new Set<Element>()
  within(document.body, units)
  for (const unit of units) scan(unit)
  checkFields()
}

export async function reloadNames(): Promise<void> {
  if (!observer) return
  const [accounts, trackers] = await Promise.all([
    api.vcsAccounts().catch(() => []),
    api.trackersList().catch(() => [])
  ])
  names = nameMatcher(
    [...accounts.flatMap((a) => [a.login, a.name, a.username]), ...trackers.map((t) => t.user)].filter(
      (name): name is string => Boolean(name)
    )
  )
  scanAll()
}

export function setMask(on: boolean): void {
  if (on === Boolean(observer)) return
  if (on) {
    highlight = new Highlight()
    CSS.highlights.set(NAME, highlight)
    observer = new MutationObserver(onChange)
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['title']
    })
    document.addEventListener('input', checkFields, true)
    document.documentElement.setAttribute('data-mask', '')
    scanAll()
    void reloadNames()
    return
  }
  observer?.disconnect()
  observer = undefined
  document.removeEventListener('input', checkFields, true)
  document.documentElement.removeAttribute('data-mask')
  CSS.highlights.delete(NAME)
  highlight = undefined
  blocks.clear()
  for (const [element, title] of titles) if (!element.hasAttribute('title')) element.setAttribute('title', title)
  titles.clear()
  for (const field of document.querySelectorAll('[data-private-text]')) field.removeAttribute('data-private-text')
  for (const formula of document.querySelectorAll(`[${PRIVATE_FORMULA}]`)) formula.removeAttribute(PRIVATE_FORMULA)
}
