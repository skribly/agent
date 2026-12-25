/*
 * Alt+PageUp and Alt+PageDown move a chat thread to the previous or next message of the person. The keys work while the
 * focus is anywhere in the pane or panel that holds the thread, the composer included, and the focus stays where it is.
 * The place reached is returned as text for screen readers.
 */
import { useEffect, useState, type RefObject } from 'react'
import { TURN_MARGIN, turnTarget } from '@shared/chat-turns'
import { tr } from '../i18n'

export function useTurnJump(end: RefObject<HTMLElement | null>): string {
  const [place, setPlace] = useState('')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'PageUp' && e.key !== 'PageDown')) return
      const box = end.current?.parentElement
      if (!box?.parentElement?.contains(document.activeElement)) return
      e.preventDefault()
      const start = box.getBoundingClientRect().top - box.scrollTop
      const tops = [...box.querySelectorAll('.bubble.user')].map((el) => el.getBoundingClientRect().top - start)
      const target = turnTarget(tops, box.scrollTop, e.key === 'PageUp' ? 'prev' : 'next')
      if (target === undefined) return
      box.scrollTop = target === 'end' ? box.scrollHeight : tops[target] - TURN_MARGIN
      setPlace(target === 'end' ? tr('Koniec rozmowy') : tr(`Wiadomość ${target + 1} z ${tops.length}`))
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [end])
  return place
}
