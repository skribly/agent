/*
 * The picking mode of a tab in the built-in browser: a clear layer over the page takes the pointer and the keys, so
 * nothing on the page is clicked, and draws a frame around the element under the pointer. A click picks the element, a
 * drag picks a region, and the wheel still scrolls the page. Without a pointer the arrows go to the parent, the first
 * child and the neighbours, Enter picks and Escape ends the mode; the row below the page says what is under the frame
 * and has the same steps as buttons. The picked place and its picture go to onPick; the page itself is never changed.
 */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, MousePointerClick, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { markSize, type PageBox, type PageMark, type PickRequest, type PickStep } from '@shared/page-pick'
import { Button, IconButton } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import type { WebviewElement } from '../webview'

const DRAG_FROM = 6
const MARGIN = 16

const STEPS: { to: PickStep; key: string; label: string; icon: typeof X }[] = [
  { to: 'parent', key: 'ArrowUp', label: 'Element nadrzędny', icon: ArrowUp },
  { to: 'child', key: 'ArrowDown', label: 'Pierwszy element w środku', icon: ArrowDown },
  { to: 'previous', key: 'ArrowLeft', label: 'Poprzedni element obok', icon: ArrowLeft },
  { to: 'next', key: 'ArrowRight', label: 'Następny element obok', icon: ArrowRight }
]

interface Point {
  x: number
  y: number
}

const boxOf = (a: Point, b: Point): PageBox => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y)
})

const share = (value: number) => Math.min(1, Math.max(0, value))

const placeOf = (e: PointerEvent): Point => {
  const r = e.currentTarget.getBoundingClientRect()
  return { x: share((e.clientX - r.left) / r.width), y: share((e.clientY - r.top) / r.height) }
}

const styleOf = (box: PageBox) => ({
  left: `${box.x * 100}%`,
  top: `${box.y * 100}%`,
  width: `${box.width * 100}%`,
  height: `${box.height * 100}%`
})

async function pictureOf(page: WebviewElement, { box, view, region }: PageMark): Promise<string> {
  const image = new Image()
  image.src = (await page.capturePage()).toDataURL()
  await image.decode()
  const { naturalWidth: width, naturalHeight: height } = image
  const [aside, over] = region ? [0, 0] : [MARGIN / view.width, MARGIN / view.height]
  const left = Math.round(Math.max(0, box.x - aside) * width)
  const top = Math.round(Math.max(0, box.y - over) * height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(Math.min(1, box.x + box.width + aside) * width) - left)
  canvas.height = Math.max(1, Math.round(Math.min(1, box.y + box.height + over) * height) - top)
  canvas.getContext('2d')?.drawImage(image, -left, -top)
  return canvas.toDataURL('image/png')
}

const describe = (mark: PageMark): string =>
  [mark.tag, mark.label || mark.text.split('\n')[0].slice(0, 80), `${markSize(mark)} px`, mark.selector]
    .filter(Boolean)
    .join(' · ')

export function BrowserPick({
  page,
  frame,
  onPick,
  onClose
}: {
  page: () => WebviewElement | null
  frame: HTMLElement
  onPick: (mark: PageMark, picture: string) => void
  onClose: () => void
}) {
  const [mark, setMark] = useState<PageMark>()
  const [drag, setDrag] = useState<{ from: Point; to: Point; far: boolean }>()
  const [back] = useState(() => document.activeElement)
  const layer = useRef<HTMLButtonElement>(null)
  const waiting = useRef<PickRequest[]>([])
  const asking = useRef(false)
  const choosing = useRef(false)
  const pageWidth = useRef(0)

  useEffect(() => layer.current?.focus(), [])

  const ask = async (request: PickRequest): Promise<PageMark | undefined> => {
    const id = page()?.getWebContentsId()
    const found = id === undefined ? undefined : await api.browserPick(id, request)
    if (found) pageWidth.current = found.view.width
    return found
  }
  const askNext = async (): Promise<void> => {
    const request = waiting.current.shift()
    if (!request) return
    setMark(await ask(request).catch(() => undefined))
    return askNext()
  }
  const look = (request: PickRequest) => {
    if (request.kind === 'point' && waiting.current.at(-1)?.kind === 'point') waiting.current.pop()
    waiting.current.push(request)
    if (asking.current) return
    asking.current = true
    void askNext().finally(() => (asking.current = false))
  }
  const choose = async (request: PickRequest) => {
    if (choosing.current) return
    choosing.current = true
    await attempt(async () => {
      const shown = page()
      const found = await ask(request)
      if (!shown || !found) return
      setMark(found)
      onPick(found, await pictureOf(shown, found))
    })
    choosing.current = false
  }
  const close = () => {
    onClose()
    if (back instanceof HTMLElement && back.isConnected) back.focus()
  }
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    close()
  }
  const onKeys = (e: KeyboardEvent) => {
    const to = STEPS.find((step) => step.key === e.key)?.to
    if (!to) return onEscape(e)
    e.preventDefault()
    look({ kind: 'step', to })
  }

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const from = placeOf(e)
    setDrag({ from, to: from, far: false })
  }
  const move = (e: PointerEvent) => {
    const to = placeOf(e)
    if (!drag) return look({ kind: 'point', ...to })
    const { width, height } = e.currentTarget.getBoundingClientRect()
    const way = Math.hypot((to.x - drag.from.x) * width, (to.y - drag.from.y) * height)
    setDrag({ from: drag.from, to, far: drag.far || way > DRAG_FROM })
  }
  const up = () => {
    setDrag(undefined)
    if (drag) void choose(drag.far ? { kind: 'region', ...boxOf(drag.from, drag.to) } : { kind: 'point', ...drag.to })
  }
  const scroll = (e: React.WheelEvent) => {
    const at = page()
    if (!at) return
    const r = e.currentTarget.getBoundingClientRect()
    const zoom = pageWidth.current / r.width || 1
    void at.sendInputEvent({
      type: 'mouseWheel',
      x: Math.round((e.clientX - r.left) * zoom),
      y: Math.round((e.clientY - r.top) * zoom),
      deltaX: -e.deltaX,
      deltaY: -e.deltaY,
      canScroll: true
    })
    setMark(undefined)
  }

  const shown = drag?.far ? boxOf(drag.from, drag.to) : mark?.box
  return (
    <>
      {createPortal(
        <button
          type="button"
          ref={layer}
          className="browser-pick-layer"
          aria-label={tr('Wskaż element na stronie')}
          aria-describedby="browser-pick-hint"
          onClick={(e) => e.detail === 0 && void choose({ kind: 'step', to: 'stay' })}
          onKeyDown={onKeys}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => setDrag(undefined)}
          onWheel={scroll}
        >
          {shown && <span className="browser-pick-box" style={styleOf(shown)} />}
        </button>,
        frame
      )}
      <div
        className="browser-pick"
        role="toolbar"
        tabIndex={-1}
        aria-label={tr('Wskazywanie na stronie')}
        onKeyDown={onEscape}
      >
        <div className="grow">
          <div id="browser-pick-hint" className="tiny muted">
            {tr(
              'Kliknij element albo przeciągnij po obszarze. Strzałki przechodzą po elementach, Enter wybiera, Esc kończy.'
            )}
          </div>
          <output className="tiny" data-no-i18n>
            {mark && describe(mark)}
          </output>
        </div>
        {STEPS.map(({ to, label, icon: Icon }) => (
          <IconButton key={to} label={tr(label)} size="sm" onPress={() => look({ kind: 'step', to })}>
            <Icon />
          </IconButton>
        ))}
        <Button size="sm" isDisabled={!mark} onPress={() => void choose({ kind: 'step', to: 'stay' })}>
          <MousePointerClick /> {tr('Wybierz')}
        </Button>
        <IconButton label={tr('Zakończ wskazywanie')} size="sm" onPress={close}>
          <X />
        </IconButton>
      </div>
    </>
  )
}
