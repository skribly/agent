/*
 * The find bar of an open chat. Ctrl or Cmd+F opens it while the focus is in the pane or panel that holds the thread;
 * Enter and Shift+Enter step through the matches and Escape closes it and gives the focus back.
 *
 * It searches what the thread shows: the text of messages, tool lines and errors. Work hidden by the quiet switch and
 * the buttons under a message are left out, and so are drawn formulas. Matches are painted with the CSS Custom Highlight
 * API, so the messages themselves are not changed; the two highlight names are shared, and each bar adds and removes only its own ranges.
 * When the thread changes (an answer arrives, the quiet switch, another chat) the matches are counted again and the current
 * one keeps its number.
 */
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { FIND_LIMIT, findText, firstMatch, nextMatch } from '@shared/chat-find'
import { tr } from '../i18n'
import { IconButton } from '@skribly/ui/actions'

const ALL = 'chat-find'
const CURRENT = 'chat-find-current'
const TEXTS = '.bubble.user, .bubble.agent, .tool-line'
const SKIP = '.toolbar-row, .answer-tables, .tool-log, .formula, button, iframe'

const highlight = (name: string): Highlight => {
  const known = CSS.highlights.get(name)
  if (known) return known
  const made = new Highlight()
  CSS.highlights.set(name, made)
  return made
}

function rangesIn(box: HTMLElement, query: string): Range[] {
  const out: Range[] = []
  for (const el of box.querySelectorAll<HTMLElement>(TEXTS)) {
    if (el.closest('.tool-log')) continue
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (node) =>
      node.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    )
    while (walker.nextNode()) {
      const node = walker.currentNode
      for (const m of findText(node.nodeValue ?? '', query, FIND_LIMIT - out.length)) {
        const range = document.createRange()
        range.setStart(node, m.start)
        range.setEnd(node, m.end)
        out.push(range)
      }
    }
  }
  return out
}

function show(box: HTMLElement, range: Range | undefined, bar: HTMLElement | null): void {
  if (!range) return
  const view = box.getBoundingClientRect()
  const at = range.getBoundingClientRect()
  const covered = bar?.getBoundingClientRect().bottom ?? view.top
  if (at.top >= covered && at.bottom <= view.bottom) return
  box.scrollTop += at.top - view.top - box.clientHeight / 3
}

export function ChatFind({ end }: { end: RefObject<HTMLElement | null> }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(0)
  const [at, setAt] = useState(-1)
  const place = useRef(-1)
  const ranges = useRef<Range[]>([])
  const bar = useRef<HTMLElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const back = useRef<HTMLElement>(null)

  const clear = useCallback(() => {
    for (const range of ranges.current) {
      highlight(ALL).delete(range)
      highlight(CURRENT).delete(range)
    }
    ranges.current = []
  }, [])

  const paint = useCallback((index: number) => {
    ranges.current.forEach((range, i) => {
      highlight(i === index ? CURRENT : ALL).add(range)
      highlight(i === index ? ALL : CURRENT).delete(range)
    })
  }, [])

  const go = (index: number) => {
    const box = end.current?.parentElement
    place.current = index
    setAt(index)
    paint(index)
    if (box) show(box, ranges.current[index], bar.current)
  }

  const search = (text: string) => {
    const box = end.current?.parentElement
    setQuery(text)
    clear()
    if (!box) return
    ranges.current = rangesIn(box, text)
    setCount(ranges.current.length)
    const tops = ranges.current.map((range) => range.getBoundingClientRect().top)
    go(firstMatch(tops, box.getBoundingClientRect().top))
  }

  const close = () => {
    clear()
    setOpen(false)
    setQuery('')
    setCount(0)
    setAt(-1)
    back.current?.focus()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return
      const active = document.activeElement
      if (!(active instanceof HTMLElement) || !end.current?.parentElement?.parentElement?.contains(active)) return
      e.preventDefault()
      if (!bar.current?.contains(active)) back.current = active
      setOpen(true)
      requestAnimationFrame(() => field.current?.select())
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [end])

  useEffect(() => {
    const box = end.current?.parentElement
    if (!open || !box) return
    let frame = 0
    const recount = () => {
      clear()
      ranges.current = rangesIn(box, query)
      const found = ranges.current.length
      setCount(found)
      const index = found ? Math.min(Math.max(place.current, 0), found - 1) : -1
      place.current = index
      setAt(index)
      paint(index)
    }
    const observer = new MutationObserver((records) => {
      if (records.every((r) => bar.current?.contains(r.target))) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(recount)
    })
    observer.observe(box, { childList: true, subtree: true, characterData: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [end, open, query, clear, paint])

  useEffect(() => clear, [clear])

  if (!open) return null
  const result = !query.trim() ? '' : count ? tr(`${at + 1} z ${count}`) : tr('Brak wyników')
  return (
    <search className="chat-find" ref={bar} aria-label={tr('Szukaj w tej rozmowie')}>
      <input
        ref={field}
        className="sk-input"
        value={query}
        aria-label={tr('Szukaj w tej rozmowie')}
        placeholder={tr('Szukaj w tej rozmowie')}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') go(nextMatch(count, at, e.shiftKey ? -1 : 1))
          else if (e.key === 'Escape') close()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      <output className="tiny muted" data-no-i18n>
        {result}
      </output>
      <IconButton
        label="Poprzednie trafienie"
        size="sm"
        isDisabled={!count}
        onPress={() => go(nextMatch(count, at, -1))}
      >
        <ChevronUp />
      </IconButton>
      <IconButton label="Następne trafienie" size="sm" isDisabled={!count} onPress={() => go(nextMatch(count, at, 1))}>
        <ChevronDown />
      </IconButton>
      <IconButton label="Zamknij pasek szukania" size="sm" onPress={close}>
        <X />
      </IconButton>
    </search>
  )
}
