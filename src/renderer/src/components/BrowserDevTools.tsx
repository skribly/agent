/*
 * The developer tools of one browser tab, docked beside or below its page, with a divider to drag or move with the arrow
 * keys. The side and the share of the space are kept for the next time (useToolsDock). The tools themselves are a view of
 * the main process (src/main/services/browser-devtools.ts) laid over the empty place under the title here, so this
 * component reports where the place is, and hides them while the divider is dragged or a dialog or menu lies over it.
 */
import { PanelBottom, PanelRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { IconButton } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { webviewOf } from '../webview'

const KEY = 'skribly.browser.devtools'
const MIN = 20
const MAX = 80
const STEP = 4

export interface ToolsDock {
  side: 'right' | 'bottom'
  size: number
}

const fit = (size: number): number => Math.round(Math.min(MAX, Math.max(MIN, size)))

const saved = (): ToolsDock => {
  try {
    const dock = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<ToolsDock>
    return { side: dock.side === 'bottom' ? 'bottom' : 'right', size: fit(Number(dock.size) || 45) }
  } catch {
    return { side: 'right', size: 45 }
  }
}

function isCovered(room: HTMLElement): boolean {
  const own = room.getBoundingClientRect()
  return [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')].some(
    (overlay) => {
      const { left, right, top, bottom } = overlay.getBoundingClientRect()
      return left < own.right && right > own.left && top < own.bottom && bottom > own.top
    }
  )
}

export function useToolsDock(): [ToolsDock, (patch: Partial<ToolsDock>) => void] {
  const [dock, setDock] = useState(saved)
  const change = (patch: Partial<ToolsDock>) => {
    const next = { ...dock, ...patch, size: fit(patch.size ?? dock.size) }
    setDock(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {}
  }
  return [dock, change]
}

export function ToolsDivider({ dock, onChange }: { dock: ToolsDock; onChange: (patch: Partial<ToolsDock>) => void }) {
  const row = dock.side === 'right'
  const report = useRef(onChange)
  useEffect(() => {
    report.current = onChange
  })
  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.parentElement?.getBoundingClientRect()
    if (e.button !== 0 || !box) return
    e.preventDefault()
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const move = (ev: PointerEvent) => {
      const across = rtl ? ev.clientX - box.left : box.right - ev.clientX
      report.current({ size: ((row ? across / box.width : (box.bottom - ev.clientY) / box.height) || 0) * 100 })
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      document.body.classList.remove('resizing')
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  const key = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const grow = row && getComputedStyle(e.currentTarget).direction === 'rtl' ? -STEP : STEP
    const size = {
      [row ? 'ArrowLeft' : 'ArrowUp']: dock.size + grow,
      [row ? 'ArrowRight' : 'ArrowDown']: dock.size - grow,
      Home: MIN,
      End: MAX
    }[e.key]
    if (size === undefined) return
    e.preventDefault()
    onChange({ size })
  }
  return (
    <div
      className="tools-divider"
      role="separator"
      tabIndex={0}
      aria-orientation={row ? 'vertical' : 'horizontal'}
      aria-label="Zmień rozmiar narzędzi deweloperskich"
      aria-valuenow={dock.size}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      onPointerDown={start}
      onKeyDown={key}
    />
  )
}

export function BrowserDevTools({
  tabId,
  shown,
  dock,
  onDock,
  onClose
}: {
  tabId: string
  shown: boolean
  dock: ToolsDock
  onDock: (patch: Partial<ToolsDock>) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const room = ref.current
    const page = webviewOf(tabId)
    if (!room || !page) return
    let id: number | undefined
    let last = ''
    let frame = 0
    const report = () => {
      frame = 0
      try {
        id ??= page.getWebContentsId()
      } catch {
        return
      }
      const { x, y, width, height } = room.getBoundingClientRect()
      const free = width > 0 && height > 0 && !document.body.classList.contains('resizing') && !isCovered(room)
      const place = free ? { x, y, width, height } : undefined
      const now = JSON.stringify(place ?? '')
      if (now === last) return
      last = now
      void attempt(() => api.browserDevTools(Number(id), place))
    }
    const soon = () => {
      frame ||= requestAnimationFrame(report)
    }
    const size = new ResizeObserver(soon)
    size.observe(room)
    const overlays = new MutationObserver(soon)
    overlays.observe(document.body, { childList: true, subtree: true })
    const dragging = new MutationObserver(soon)
    dragging.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    window.addEventListener('resize', soon)
    page.addEventListener('dom-ready', soon)
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
      overlays.disconnect()
      dragging.disconnect()
      window.removeEventListener('resize', soon)
      page.removeEventListener('dom-ready', soon)
      if (id !== undefined) void api.browserDevToolsClose(id).catch(() => undefined)
    }
  }, [tabId])
  const below = dock.side === 'bottom'
  return (
    <section
      className="browser-tools"
      aria-label="Narzędzia deweloperskie"
      style={{ flexBasis: `${dock.size}%`, display: shown ? undefined : 'none' }}
    >
      <div className="browser-tools-head">
        <span className="grow ellipsis small">Narzędzia deweloperskie</span>
        <IconButton
          label={below ? 'Pokaż narzędzia obok strony' : 'Pokaż narzędzia pod stroną'}
          size="sm"
          tooltipPlacement="bottom"
          onPress={() => onDock({ side: below ? 'right' : 'bottom' })}
        >
          {below ? <PanelRight /> : <PanelBottom />}
        </IconButton>
        <IconButton label="Zamknij narzędzia deweloperskie" size="sm" tooltipPlacement="bottom" onPress={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="browser-tools-room" ref={ref} />
    </section>
  )
}
