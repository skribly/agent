/*
 * Renders transient success, error, and information notifications.
 * It is used by the application shell to display and dismiss messages from shared state.
 * The messages still live in the app store (toast() adds one, a timer dismisses it); this file shows them through the
 * kit's ToastProvider and ToastViewport: each new store message becomes a kit toast with no timer of its own, a
 * message the store drops closes its toast, and closing a toast by hand dismisses the message. The viewport keeps the
 * toasts class, which the screenshot script hides, and announces each message once in its live region. A message may
 * carry one action, such as Undo; its button runs the action and closes the toast.
 */

import { useEffect, useRef } from 'react'
import { ToastProvider, ToastViewport, useToast, type StatusTone } from '@skribly/ui/feedback'
import { useApp } from '../store/app'

const TONE: Record<'ok' | 'error' | 'info', StatusTone> = { ok: 'ok', error: 'danger', info: 'info' }
const TONE_LABELS: Record<StatusTone, string> = { ok: 'Gotowe', info: 'Informacja', warn: 'Uwaga', danger: 'Błąd' }

function FromStore() {
  const toasts = useApp((s) => s.toasts)
  const dismiss = useApp((s) => s.dismiss)
  const toast = useToast()
  const shown = useRef(new Map<number, string>())
  useEffect(() => {
    const live = new Set(toasts.map((t) => t.id))
    for (const [id, key] of shown.current)
      if (!live.has(id)) {
        shown.current.delete(id)
        toast.close(key)
      }
    for (const t of toasts)
      if (!shown.current.has(t.id))
        shown.current.set(
          t.id,
          toast.show(
            {
              tone: TONE[t.kind],
              title: t.text,
              ...(t.action ? { action: { label: t.action.label, onAction: t.action.run } } : {})
            },
            {
              timeout: null,
              onClose: () => {
                if (shown.current.delete(t.id)) dismiss(t.id)
              }
            }
          )
        )
  }, [toasts, toast, dismiss])
  return null
}

export function Toasts() {
  return (
    <ToastProvider>
      <FromStore />
      <ToastViewport className="toasts" toneLabels={TONE_LABELS} closeLabel="Zamknij" regionLabel="Powiadomienia" />
    </ToastProvider>
  )
}
