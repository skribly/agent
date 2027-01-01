/*
 * The handle that changes the width of the list on the left of a view: Agents, Tasks, Documents and Code. usePaneWidth
 * keeps the width of one view in localStorage, within its limits, and SideResizer is the line next to the list: the
 * last child of a positioned split whose first child is the list and whose style sets --pane-width. It is dragged with
 * the pointer, moved with the arrow keys (Home and End go to the limits) and set back by a double click.
 */

import { useCallback, useMemo, useState } from 'react'

const STEP = 16

export interface PaneWidth {
  width: number
  min: number
  max: number
  usual: number
  change: (width: number) => void
  save: (width: number) => void
}

export function usePaneWidth(key: string, usual: number, min: number, max: number): PaneWidth {
  const fit = useCallback((width: number) => Math.round(Math.min(max, Math.max(min, width))), [max, min])
  const [width, setWidth] = useState(() => fit(Number(localStorage.getItem(key)) || usual))
  const change = useCallback((next: number) => setWidth(fit(next)), [fit])
  const save = useCallback(
    (next: number) => {
      setWidth(fit(next))
      localStorage.setItem(key, String(fit(next)))
    },
    [fit, key]
  )
  return useMemo(() => ({ width, min, max, usual, change, save }), [change, max, min, save, usual, width])
}

export function SideResizer({ pane }: { pane: PaneWidth }) {
  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const from = e.clientX
    const side = getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1
    const real = e.currentTarget.parentElement?.firstElementChild?.getBoundingClientRect().width ?? pane.width
    const at = (ev: PointerEvent) => real + (ev.clientX - from) * side
    const move = (ev: PointerEvent) => pane.change(at(ev))
    const end = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      document.body.classList.remove('resizing')
      document.body.style.cursor = ''
      if (ev.clientX !== from) pane.save(at(ev))
    }
    document.body.classList.add('resizing')
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  const key = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const side = getComputedStyle(e.currentTarget).direction === 'rtl' ? -STEP : STEP
    const next = {
      ArrowRight: pane.width + side,
      ArrowLeft: pane.width - side,
      Home: pane.min,
      End: pane.max
    }[e.key]
    if (next === undefined) return
    e.preventDefault()
    pane.save(next)
  }
  return (
    <div
      className="side-resizer"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="Zmień szerokość panelu"
      aria-valuenow={pane.width}
      aria-valuemin={pane.min}
      aria-valuemax={pane.max}
      title="Przeciągnij, żeby zmienić szerokość (dwuklik przywraca)"
      onPointerDown={start}
      onKeyDown={key}
      onDoubleClick={() => pane.save(pane.usual)}
    />
  )
}
