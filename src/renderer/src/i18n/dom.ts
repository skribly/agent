/*
 * Translates eligible DOM text nodes and human-readable attributes in place.
 * It is used by the localization layer to update rendered interface text without changing React structure.
 * A text that code already translated (tr(), plural()) is traced back to its Polish original through originOf, so a
 * switch from one foreign language to another, or back to Polish, reaches it too. The text of a chat message (a
 * prompt, an answer, a tool line: the direct text of `.chat > .bubble` and `.chat > .tool-line`, MESSAGE_TEXT) is
 * never translated and never reported as missing, so it is neither changed on screen nor sent to a machine
 * translator; the buttons inside a message are still translated.
 */

import { normalizeKey, shouldTranslate } from '@shared/i18n'

export const SKIP_SELECTOR = [
  '.xterm',
  '.monaco-editor',
  'pre',
  'code',
  'kbd',
  'samp',
  'script',
  'style',
  'noscript',
  '.output-box',
  '.markdown',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[data-no-i18n]',
  '[translate="no"]'
].join(',')

export const MESSAGE_TEXT = '.chat > .bubble, .chat > .tool-line'

export const ATTRS = ['title', 'placeholder', 'aria-label', 'data-tip'] as const

interface Rec {
  orig: string
  applied: string
}

export type Lookup = (key: string) => string | undefined

export function renderText(orig: string, lookup: Lookup, missing?: (key: string) => void): string {
  const key = normalizeKey(orig)
  if (!/\p{L}/u.test(key)) return orig
  if (!shouldTranslate(key) && key.length > 3) return orig
  const t = lookup(key)
  if (t === undefined) {
    if (shouldTranslate(key)) missing?.(key)
    return orig
  }
  const lead = /^\s*/.exec(orig)?.[0] ?? ''
  const rest = orig.slice(lead.length)
  const trail = rest.slice(rest.trimEnd().length)
  return lead + t + trail
}

export class DomTranslator {
  private texts = new WeakMap<Text, Rec>()
  private attrs = new WeakMap<Element, Map<string, Rec>>()
  private observer?: MutationObserver
  private root?: Element

  constructor(
    private lookup: Lookup,
    private onMissing: (keys: string[]) => void,
    private origin: (shown: string) => string | undefined = () => undefined
  ) {}

  setLookup(lookup: Lookup): void {
    this.lookup = lookup
  }

  get running(): boolean {
    return !!this.observer
  }

  start(root: Element = document.body): void {
    this.root = root
    if (!this.observer) {
      this.observer = new MutationObserver((records) => this.onMutations(records))
      this.observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [...ATTRS]
      })
    }
    this.refresh()
  }

  refresh(): void {
    if (!this.root) return
    const missing = new Set<string>()
    this.scan(this.root, missing)
    this.report(missing)
  }

  stop(): void {
    this.observer?.disconnect()
    this.observer = undefined
    const root = this.root
    if (!root) return
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text
      const rec = this.texts.get(t)
      if (rec && t.nodeValue === rec.applied && rec.orig !== rec.applied) t.nodeValue = rec.orig
      else if (!rec) {
        const value = t.nodeValue ?? ''
        const orig = this.origin(value.trim())
        if (orig !== undefined) t.nodeValue = value.replace(value.trim(), orig)
      }
      this.texts.delete(t)
    }
    const sel = ATTRS.map((a) => `[${a}]`).join(',')
    for (const el of [root, ...root.querySelectorAll(sel)]) {
      const map = this.attrs.get(el)
      if (!map) continue
      for (const [name, rec] of map)
        if (el.getAttribute(name) === rec.applied && rec.orig !== rec.applied) el.setAttribute(name, rec.orig)
      this.attrs.delete(el)
    }
  }

  private skipped(el: Element | null): boolean {
    return !!el?.closest(SKIP_SELECTOR)
  }

  private scan(root: Node, missing: Set<string>): void {
    if (root.nodeType === Node.TEXT_NODE) {
      if (!this.skipped(root.parentElement)) this.text(root as Text, missing)
      return
    }
    if (!(root instanceof Element) || this.skipped(root)) return
    this.elementAttrs(root, missing)
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        n.nodeType === Node.ELEMENT_NODE && (n as Element).matches(SKIP_SELECTOR)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT
    })
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) this.text(n as Text, missing)
      else this.elementAttrs(n as Element, missing)
    }
  }

  private text(node: Text, missing: Set<string>): void {
    if (node.parentElement?.tagName === 'TEXTAREA' || node.parentElement?.matches(MESSAGE_TEXT)) return
    const value = node.nodeValue ?? ''
    const rec = this.texts.get(node)
    const traced = rec ? undefined : this.origin(value.trim())
    const orig =
      rec && value === rec.applied ? rec.orig : traced !== undefined ? value.replace(value.trim(), traced) : value
    const out = renderText(orig, this.lookup, (k) => missing.add(k))
    if (out !== value) node.nodeValue = out
    if (out !== orig || rec) this.texts.set(node, { orig, applied: out })
  }

  private elementAttrs(el: Element, missing: Set<string>): void {
    for (const name of ATTRS) if (el.hasAttribute(name)) this.attr(el, name, missing)
  }

  private attr(el: Element, name: string, missing: Set<string>): void {
    const value = el.getAttribute(name)
    let map = this.attrs.get(el)
    if (value === null) {
      map?.delete(name)
      return
    }
    const rec = map?.get(name)
    const orig = rec && value === rec.applied ? rec.orig : value
    const out = renderText(orig, this.lookup, (k) => missing.add(k))
    if (out !== value) el.setAttribute(name, out)
    if (out !== orig || rec) {
      if (!map) this.attrs.set(el, (map = new Map()))
      map.set(name, { orig, applied: out })
    }
  }

  private onMutations(records: MutationRecord[]): void {
    const missing = new Set<string>()
    for (const r of records) {
      if (r.type === 'childList') {
        r.addedNodes.forEach((n) => n.isConnected && this.scan(n, missing))
      } else if (r.type === 'characterData') {
        const t = r.target as Text
        if (!t.isConnected || this.texts.get(t)?.applied === t.nodeValue) continue
        if (!this.skipped(t.parentElement)) this.text(t, missing)
      } else if (r.type === 'attributes' && r.attributeName) {
        const el = r.target as Element
        if (this.attrs.get(el)?.get(r.attributeName)?.applied === el.getAttribute(r.attributeName)) continue
        if (!this.skipped(el)) this.attr(el, r.attributeName, missing)
      }
    }
    this.observer?.takeRecords()
    this.report(missing)
  }

  private report(missing: Set<string>): void {
    if (missing.size) this.onMissing([...missing])
  }
}
