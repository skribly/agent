/*
 * Reloads a view when the files it shows change, the way the Code view notices an edit on disk: a cheap stamp of the
 * files (paths, sizes, modification times) is asked for at once, then every few seconds, only while the window is
 * visible and focused, and again when the window comes back. Nothing is asked while the window is hidden, and the
 * timer stops when the view is closed. When the stamp differs from the last one, the view's reload runs.
 */

import { useEffect, useRef } from 'react'

export function useStampWatch(
  key: string | undefined,
  readStamp: () => Promise<string>,
  onChange: () => void,
  every = 4000
): void {
  const read = useRef(readStamp)
  const change = useRef(onChange)
  useEffect(() => {
    read.current = readStamp
    change.current = onChange
  })
  useEffect(() => {
    if (!key) return undefined
    let busy = false
    let last = ''
    const tick = (first = false) => {
      if (busy || document.hidden || (!first && !document.hasFocus())) return
      busy = true
      void read
        .current()
        .then((stamp) => {
          if (last && stamp !== last) change.current()
          last = stamp
          return stamp
        })
        .catch(() => undefined)
        .finally(() => {
          busy = false
        })
    }
    tick(true)
    const onFocus = () => tick()
    const timer = setInterval(onFocus, every)
    const onVisible = () => !document.hidden && tick()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [key, every])
}
