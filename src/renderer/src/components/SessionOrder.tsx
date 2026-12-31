/*
 * The order of the sessions in the sidebar of the Agents view, set by hand (rules in src/shared/session-order.ts).
 *
 * A session is dragged above or below another one of its own list (a group, or a workspace without a group). The same
 * works without dragging: Alt+↑ and Alt+↓ while a button of the row has the focus, and two items in the menu of the
 * session (OrderItems, in SessionMenu.tsx). A move goes past the visible neighbour, so a label filter does not hide its
 * effect. The new place is said to screen readers, and a focus that the browser drops when the row moves comes back to
 * the same button.
 */
import { ArrowDown, ArrowUp, ListRestart } from 'lucide-react'
import { useRef, useState, type DragEvent, type FocusEvent, type HTMLAttributes, type KeyboardEvent } from 'react'
import { listWith, moveBeside, type OrderRow, type OrderSide } from '@shared/session-order'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { formatShortcut } from '../lib/shortcuts'
import { attempt, useApp } from '../store/app'
import { parkSessions } from './SessionParkControls'

const TYPE = 'application/x-skribly-session'

export interface SessionOrder {
  place: string
  rowProps: (id: string) => HTMLAttributes<HTMLDivElement> & { 'data-drop'?: OrderSide }
  canStep: (id: string, delta: -1 | 1) => boolean
  step: (id: string, delta: -1 | 1) => void
  ordered: (id: string) => boolean
  reset: (id: string) => void
}

const inRow = (e: { target: EventTarget; currentTarget: HTMLElement }): boolean =>
  e.currentTarget.contains(e.target as Node)

const sideOf = (e: DragEvent<HTMLElement>): OrderSide => {
  const box = e.currentTarget.getBoundingClientRect()
  return e.clientY < box.top + box.height / 2 ? 'before' : 'after'
}

export function useSessionOrder(
  rows: readonly OrderRow[],
  shown: readonly OrderRow[],
  now: number,
  onDrag: () => void
): SessionOrder {
  const parks = useApp((s) => s.parks)
  const [dragged, setDragged] = useState<string>()
  const [drop, setDrop] = useState<{ id: string; side: OrderSide }>()
  const [place, setPlace] = useState('')
  const focused = useRef<HTMLElement>(null)

  const change = (write: () => Promise<string>) =>
    void attempt(async () => {
      const back = focused.current
      setPlace(await write())
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && back?.isConnected) back.focus()
      })
    })
  const save = (id: string, ids: string[]) =>
    change(async () => {
      useApp.getState().set({ parks: await api.sessionOrder(ids) })
      return tr(`Miejsce ${ids.indexOf(id) + 1} z ${ids.length}`)
    })
  const beside = (id: string, target: string, side: OrderSide) => moveBeside(rows, parks, now, { id, target, side })
  const stepped = (id: string, delta: -1 | 1): string[] | undefined => {
    const list = listWith(shown, parks, id)
    const target = list[list.findIndex((row) => row.id === id) + delta]
    return target && beside(id, target.id, delta < 0 ? 'before' : 'after')
  }
  const step = (id: string, delta: -1 | 1) => {
    const ids = stepped(id, delta)
    if (ids) save(id, ids)
  }
  const stop = () => {
    setDragged(undefined)
    setDrop(undefined)
  }

  return {
    place,
    canStep: (id, delta) => Boolean(stepped(id, delta)),
    step,
    ordered: (id) => listWith(rows, parks, id).some((row) => parks[row.id]?.order),
    reset: (id) =>
      change(async () => {
        const ids = listWith(rows, parks, id).map((row) => row.id)
        await parkSessions(ids, { order: null })
        return tr('Przywrócono domyślną kolejność.')
      }),
    rowProps: (id) => ({
      draggable: true,
      'data-drop': drop?.id === id ? drop.side : undefined,
      onFocus: (e: FocusEvent<HTMLElement>) => {
        if (inRow(e)) focused.current = e.target
      },
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (!inRow(e) || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        step(id, e.key === 'ArrowUp' ? -1 : 1)
      },
      onDragStart: (e) => {
        if (e.target !== e.currentTarget) return
        e.dataTransfer.setData(TYPE, id)
        e.dataTransfer.effectAllowed = 'move'
        setDragged(id)
        onDrag()
      },
      onDragOver: (e) => {
        if (!dragged) return
        const side = sideOf(e)
        if (!beside(dragged, id, side)) return setDrop(undefined)
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (drop?.id !== id || drop.side !== side) setDrop({ id, side })
      },
      onDragLeave: (e) => {
        if (dragged && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(undefined)
      },
      onDrop: (e) => {
        if (!dragged) return
        e.preventDefault()
        const ids = beside(dragged, id, sideOf(e))
        if (ids) save(dragged, ids)
        stop()
      },
      onDragEnd: stop
    })
  }
}

export function OrderItems({ id, order, close }: { id: string; order: SessionOrder; close: () => void }) {
  return (
    <>
      <button
        type="button"
        className="tb-item"
        disabled={!order.canStep(id, -1)}
        onClick={() => (close(), order.step(id, -1))}
      >
        <ArrowUp size={13} /> <span className="grow">Przenieś wyżej</span> <kbd>{formatShortcut('alt+↑')}</kbd>
      </button>
      <button
        type="button"
        className="tb-item"
        disabled={!order.canStep(id, 1)}
        onClick={() => (close(), order.step(id, 1))}
      >
        <ArrowDown size={13} /> <span className="grow">Przenieś niżej</span> <kbd>{formatShortcut('alt+↓')}</kbd>
      </button>
      {order.ordered(id) && (
        <button type="button" className="tb-item" onClick={() => (close(), order.reset(id))}>
          <ListRestart size={13} /> Przywróć domyślną kolejność
        </button>
      )}
    </>
  )
}
