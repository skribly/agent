/*
 * The find bar of a tab in the built-in browser. Ctrl or Command+F opens it, from the page and from the toolbar; Enter
 * and Shift+Enter step through the matches and Escape closes it and gives the focus back.
 *
 * Chromium's own search does the work, so it finds text in frames too, marks every match and scrolls to the current one,
 * and nothing is added to the page. The bar takes a row of its own above the page and never covers a match. A page that
 * loads anew is searched again, and closing the bar or going to another tab removes the marks.
 *
 * Known limit: Chromium directs every step at the frame that has the focus, and here the focus is in the bar, so on a page
 * with several matches inside its frames the steps visit only some of those; the count stays right. A page whose frames
 * hold no match, the usual case, is stepped through in full both ways.
 */
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { countFrom, NO_COUNT, NO_SEARCH, type FindReport } from '@shared/browser-find'
import { IconButton } from '@skribly/ui/actions'
import { tr } from '../i18n'
import { webviewOf } from '../webview'

export function BrowserFind({
  tabId,
  field,
  onClose
}: {
  tabId: string
  field: RefObject<HTMLInputElement | null>
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(NO_COUNT)
  const [back] = useState(() => document.activeElement)
  const request = useRef(NO_SEARCH)

  const ask = (text: string, options: { forward: boolean; findNext: boolean }) => {
    try {
      request.current = webviewOf(tabId)?.findInPage(text, options) ?? NO_SEARCH
    } catch {
      request.current = NO_SEARCH
    }
  }
  const search = (text: string) => {
    setQuery(text)
    setCount(NO_COUNT)
    if (text.trim()) return ask(text, { forward: true, findNext: true })
    request.current = NO_SEARCH
    try {
      webviewOf(tabId)?.stopFindInPage('clearSelection')
    } catch {}
  }
  const step = (forward: boolean) => {
    if (count.matches) ask(query, { forward, findNext: false })
  }
  const close = () => {
    onClose()
    const target = back instanceof HTMLElement && back.isConnected && back !== document.body ? back : webviewOf(tabId)
    target?.focus()
  }

  const found = useEffectEvent((report: FindReport) => {
    if (report.requestId === request.current) setCount(countFrom(count, report))
  })
  const again = useEffectEvent(() => {
    if (query.trim()) search(query)
  })
  useEffect(() => {
    const el = webviewOf(tabId)
    if (!el) return
    const onFound = (e: Event) => found((e as Event & { result: FindReport }).result)
    const onLoaded = () => again()
    el.addEventListener('found-in-page', onFound)
    el.addEventListener('did-finish-load', onLoaded)
    return () => {
      el.removeEventListener('found-in-page', onFound)
      el.removeEventListener('did-finish-load', onLoaded)
      try {
        el.stopFindInPage('keepSelection')
      } catch {}
    }
  }, [tabId])

  useEffect(() => {
    field.current?.focus()
  }, [field])

  const label = tr('Szukaj na tej stronie')
  const { matches, at, done } = count
  return (
    <search className="browser-find" aria-label={label}>
      <input
        ref={field}
        className="sk-input"
        value={query}
        aria-label={label}
        placeholder={label}
        spellCheck={false}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') step(!e.shiftKey)
          else if (e.key === 'Escape') close()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      <output className="tiny muted" data-no-i18n>
        {matches ? tr(`${at} z ${matches}`) : done ? tr('Brak wyników') : ''}
      </output>
      <IconButton label="Poprzednie trafienie" size="sm" isDisabled={!matches} onPress={() => step(false)}>
        <ChevronUp />
      </IconButton>
      <IconButton label="Następne trafienie" size="sm" isDisabled={!matches} onPress={() => step(true)}>
        <ChevronDown />
      </IconButton>
      <IconButton label="Zamknij pasek szukania" size="sm" onPress={close}>
        <X />
      </IconButton>
    </search>
  )
}
