/*
 * Tells what is under a point, in a region or next to the element picked last on a page of the built-in browser, for
 * the picking mode of the Browser view.
 *
 * The page gets nothing: no preload, no bridge and no object of the app. The question runs in a JavaScript world of its
 * own (executeJavaScriptInIsolatedWorld), where the page can neither see it nor replace the functions it calls, and
 * only for the page of a <webview>. The answer is still text of the page, so checkMark bounds it here. Values typed
 * into fields are never read. A frame of another site is picked as a whole. askPage is sent as source text, so
 * it uses nothing from outside itself; the element picked last is held by a weak reference in that world alone.
 */
import { webContents } from 'electron'
import { checkMark, checkRequest, type PageMark, type PickRequest } from '@shared/page-pick'

const WORLD = 1907

export async function browserPick(contentsId: number, request: PickRequest): Promise<PageMark | undefined> {
  const page = Number.isInteger(contentsId) ? webContents.fromId(contentsId) : undefined
  if (page?.getType() !== 'webview') throw new Error('Tej strony już nie ma.')
  const wanted = checkRequest(request)
  if (!wanted) throw new Error('Niepoprawne miejsce na stronie.')
  const code = `(${askPage.toString()})(${JSON.stringify(wanted)})`
  return checkMark(await page.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]))
}

export function askPage(request: PickRequest): unknown {
  const world = globalThis as typeof globalThis & { picked?: WeakRef<Element> }
  const view = { width: innerWidth, height: innerHeight }
  const top = document.documentElement

  const kids = (el: Element): Element[] =>
    [...(el.shadowRoot?.children ?? []), ...el.children].flatMap((child) =>
      child.getClientRects().length ? [child] : getComputedStyle(child).display === 'contents' ? kids(child) : []
    )
  const above = (el: Element): Element => {
    const root = el.getRootNode()
    const parent = el.parentElement ?? (root instanceof ShadowRoot ? root.host : top)
    return parent === top || parent.getClientRects().length ? parent : above(parent)
  }
  const under = (x: number, y: number): Element => {
    let found = document.elementFromPoint(x * view.width, y * view.height) ?? top
    for (;;) {
      const inner = found.shadowRoot?.elementFromPoint(x * view.width, y * view.height)
      if (!inner || inner === found || inner.getRootNode() !== found.shadowRoot) break
      found = inner
    }
    return found.closest('svg') ?? found
  }
  const step = (to: string): Element => {
    const last = world.picked?.deref()
    const from = last?.isConnected ? last : (document.body ?? top)
    if (to === 'parent') return above(from)
    if (to === 'child') return kids(from)[0] ?? from
    if (to === 'stay' || from === top) return from
    const row = kids(above(from))
    return row[row.indexOf(from) + (to === 'next' ? 1 : -1)] ?? from
  }
  const around = (box: { x: number; y: number; width: number; height: number }): Element => {
    let el = under(box.x + box.width / 2, box.y + box.height / 2)
    for (; el !== top; el = above(el)) {
      const r = el.getBoundingClientRect()
      const left = box.x * view.width
      const y = box.y * view.height
      if (r.left <= left && r.top <= y && r.right >= left + box.width * view.width)
        if (r.bottom >= y + box.height * view.height) break
    }
    return el
  }

  const part = (el: Element): string => {
    if (el === top) return 'html'
    const id = el.getAttribute('id')
    if (id) return `#${CSS.escape(id)}`
    const mark = el.getAttribute('data-testid')
    if (mark) return `[data-testid="${CSS.escape(mark)}"]`
    const twins = [...(el.parentNode?.children ?? [])].filter((other) => other.localName === el.localName)
    const names = [...el.classList].slice(0, 3).map((name) => `.${CSS.escape(name)}`)
    return `${CSS.escape(el.localName)}${names.join('')}${twins.length > 1 ? `:nth-of-type(${twins.indexOf(el) + 1})` : ''}`
  }
  const selector = (el: Element): string => {
    const root = el.getRootNode() as Document | ShadowRoot
    let path = part(el)
    for (let up = el.parentElement; up && root.querySelectorAll(path).length !== 1; up = up.parentElement)
      path = `${part(up)} > ${path}`
    return root instanceof ShadowRoot ? `${selector(root.host)} >>> ${path}` : path
  }
  const readable = (el: Element): string => {
    if (el === top || el.matches('input, textarea, select')) return ''
    const own = el instanceof HTMLElement ? el.innerText : (el.textContent ?? '')
    const text = own || (el.shadowRoot ? kids(el).map(readable).join(' ') : '')
    return text.length > 20_000 ? text.slice(0, 20_000).replace(/\S+$/, '') : text
  }
  const label = (el: Element): string => {
    const byId = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)
    const named = byId.map((id) => document.getElementById(id)).filter((other) => other !== null)
    const own = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
    const labels = named.length ? named : own ? [...(el.labels ?? [])] : []
    return (
      labels.map(readable).join(' ') ||
      ['aria-label', 'alt', 'placeholder', 'title'].map((name) => el.getAttribute(name)).find(Boolean) ||
      ''
    )
  }

  const el =
    request.kind === 'point'
      ? under(request.x, request.y)
      : request.kind === 'region'
        ? around(request)
        : step(request.to)
  world.picked = new WeakRef(el)
  if (request.kind === 'step') el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  const rect = el.getBoundingClientRect()
  const across = (value: number) => Math.min(1, Math.max(0, value / view.width))
  const down = (value: number) => Math.min(1, Math.max(0, value / view.height))
  const x = across(rect.left)
  const y = down(rect.top)
  return {
    region: request.kind === 'region',
    url: location.href,
    tag: el.localName,
    role: el.getAttribute('role') ?? '',
    label: label(el),
    selector: selector(el),
    text: readable(el),
    box:
      request.kind === 'region'
        ? { x: request.x, y: request.y, width: request.width, height: request.height }
        : { x, y, width: across(rect.right) - x, height: down(rect.bottom) - y },
    view
  }
}
