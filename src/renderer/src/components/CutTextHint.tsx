/*
 * Shows the whole text of a label that the layout cuts with an ellipsis, such as the path of a project or the command
 * of a custom agent. It is mounted once by the application shell and works for every element of the ellipsis class, so
 * a view needs no hint of its own: after a short rest of the pointer on the label or on its button, or when the button
 * takes the keyboard focus, a text that does not fit opens in full under it, or above it where there is no room. A
 * text with a title and a control whose own hint is open are left alone. Escape, a press and scrolling close the hint,
 * and it stays while the pointer is on it. The mark data-react-aria-top-layer keeps it usable over an open dialog.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const SHOW_MS = 700
const HIDE_MS = 150
const GAP = 6
const EDGE = 12

const isCut = (el: Element): boolean => el.scrollWidth > el.clientWidth && !el.closest('[title]')

function cutLabel(target: EventTarget | null): HTMLElement | undefined {
  if (!(target instanceof Element)) return undefined
  const label = target.closest<HTMLElement>('.ellipsis')
  if (label && isCut(label)) return label
  const control = target.closest('button, a, [role="button"]')
  return control ? Array.from(control.querySelectorAll<HTMLElement>('.ellipsis')).find(isCut) : undefined
}

export function CutTextHint() {
  const [label, setLabel] = useState<HTMLElement>()
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let wanted: HTMLElement | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const want = (next: HTMLElement | undefined) => {
      if (next === wanted) return
      wanted = next
      clearTimeout(timer)
      timer = setTimeout(
        () =>
          setLabel(next?.isConnected && !document.querySelector('[role="tooltip"]:not(.cut-hint)') ? next : undefined),
        next ? SHOW_MS : HIDE_MS
      )
    }
    const close = () => {
      wanted = undefined
      clearTimeout(timer)
      setLabel(undefined)
    }
    const over = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.cut-hint')) return
      want(cutLabel(e.target))
    }
    const focus = (e: FocusEvent) =>
      want(e.target instanceof Element && e.target.matches(':focus-visible') ? cutLabel(e.target) : undefined)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('pointerover', over)
    document.addEventListener('focusin', focus)
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', key, true)
    document.addEventListener('scroll', close, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerover', over)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('scroll', close, true)
    }
  }, [])

  useLayoutEffect(() => {
    const hint = box.current
    if (!hint || !label) return
    const at = label.getBoundingClientRect()
    const size = hint.getBoundingClientRect()
    const below = at.bottom + GAP
    hint.style.top = `${below + size.height > window.innerHeight - EDGE ? at.top - GAP - size.height : below}px`
    hint.style.left = `${Math.max(EDGE, Math.min(at.left, window.innerWidth - EDGE - size.width))}px`
  }, [label])

  if (!label) return null
  return createPortal(
    <div ref={box} className="cut-hint" role="tooltip" data-react-aria-top-layer="true" data-no-i18n translate="no">
      {label.textContent}
    </div>,
    document.body
  )
}
