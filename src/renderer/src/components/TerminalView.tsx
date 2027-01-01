/*
 * This component connects an xterm terminal to a session in the main process.
 * It restores buffered output, forwards input and resizing, and applies the current theme.
 *
 * Reopening a session replays its last output at the sizes it was printed at, and only then fits the terminal to the
 * pane; output that arrives meanwhile waits for the end of the replay. Fitting is skipped while the element is hidden.
 * Ctrl/Cmd+Shift+F opens a search field over the pane: it finds the text in the scrollback, selects the match and
 * scrolls to it, and Enter or the arrows step to the next or previous match. Escape closes the search.
 *
 * Ctrl+C copies the selected text and clears the selection, so the next Ctrl+C stops the program again; with nothing
 * selected it goes to the program at once. Ctrl+Shift+C and Ctrl+Insert copy, Ctrl+Shift+V, Shift+Insert and, on
 * Windows, Ctrl+V paste. macOS keeps Cmd+C and Cmd+V from its menu. A program that takes the mouse (Claude Code does)
 * still lets text be selected with Shift, or Option on macOS, and may put text on the clipboard itself (OSC 52), which
 * is write-only here and ignored in the replay of old output.
 */
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { findTerminalMatches, stepMatch, type TerminalMatch } from '@shared/terminal-search'
import { replayTape } from '@shared/terminal-tape'
import { IconButton } from '@skribly/ui/actions'
import { api, isMac, on, platform } from '../lib/api'
import { xtermTheme } from '../lib/theme'
import { useApp, useReduceMotion } from '../store/app'
import { tr } from '../i18n/current'

const termFontSize = (size: number): number => Math.max(11, size - 0.5)

const CLIPBOARD_MAX = 1_000_000

const copy = (text: string): void => void navigator.clipboard.writeText(text).catch(() => undefined)

function clipboardOf(data: string): string | undefined {
  const encoded = data.slice(data.indexOf(';') + 1)
  if (!encoded || encoded === '?' || encoded.length > CLIPBOARD_MAX) return undefined
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)))
  } catch {
    return undefined
  }
}

function clipboardKey(term: Terminal, e: KeyboardEvent): 'copy' | 'paste' | undefined {
  if (isMac || e.altKey || e.metaKey) return undefined
  const { ctrlKey, shiftKey, code } = e
  if (code === 'Insert') return ctrlKey && !shiftKey ? 'copy' : shiftKey && !ctrlKey ? 'paste' : undefined
  if (!ctrlKey) return undefined
  const key = e.key.toLowerCase()
  if (key === 'c' && (shiftKey || term.hasSelection())) return 'copy'
  if (key === 'v' && (shiftKey || platform === 'win32')) return 'paste'
  return undefined
}

function bufferLines(term: Terminal): string[] {
  const buffer = term.buffer.active
  const lines: string[] = []
  for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '')
  return lines
}

export function TerminalView({ id, onFocus }: { id: string; onFocus?: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal>(undefined)
  const theme = useApp((s) => s.theme)
  const fontSize = useApp((s) => s.settings?.fontSize || 13)
  const reduceMotion = useReduceMotion()
  const startOptions = useEffectEvent(() => ({ fontSize: termFontSize(fontSize), cursorBlink: !reduceMotion }))
  const focused = useEffectEvent(() => onFocus?.())
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<TerminalMatch[]>([])
  const [at, setAt] = useState(-1)
  const searchInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const element = host.current
    if (!element) return
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace",
      ...startOptions(),
      lineHeight: 1.2,
      allowProposedApi: true,
      scrollback: 8000,
      theme: xtermTheme(useApp.getState().theme),
      macOptionIsMeta: true,
      macOptionClickForcesSelection: true
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon((_e, uri) => void api.openExternal(uri)))
    term.open(element)
    termRef.current = term
    let ready = false
    let live = true
    const queue: string[] = []
    const off = on('term:data', (p) => {
      if (p.id !== id) return
      if (ready) term.write(p.data)
      else queue.push(p.data)
    })
    const replay = async () => {
      const parts = await api.termBuffer(id).catch(() => [])
      queue.length = 0
      await replayTape(term, parts, () => live)
      if (!live) return
      for (const data of queue) term.write(data)
      ready = true
      doFit()
    }
    term.attachCustomKeyEventHandler((e) => {
      const wanted = clipboardKey(term, e)
      if (!wanted) return true
      if (wanted === 'copy') {
        e.preventDefault()
        if (e.type === 'keydown' && term.hasSelection()) {
          copy(term.getSelection())
          term.clearSelection()
        }
      }
      return false
    })
    term.parser.registerOscHandler(52, (data) => {
      const text = ready ? clipboardOf(data) : undefined
      if (text) copy(text)
      return true
    })
    term.onData((data) => void api.termWrite(id, data))
    const focusOff = term.textarea
      ? (term.textarea.addEventListener('focus', () => focused()), () => undefined)
      : () => undefined
    const doFit = () => {
      if (!ready) return
      try {
        fit.fit()
        void api.termResize(id, term.cols, term.rows)
      } catch {}
    }
    const observer = new ResizeObserver(() => requestAnimationFrame(doFit))
    observer.observe(element)
    void replay()
    return () => {
      live = false
      off()
      focusOff()
      observer.disconnect()
      term.dispose()
    }
  }, [id])

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = xtermTheme(theme)
  }, [theme])

  useEffect(() => {
    if (termRef.current) termRef.current.options.cursorBlink = !reduceMotion
  }, [reduceMotion])

  useEffect(() => {
    const element = wrap.current
    if (!element) return
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return
      e.preventDefault()
      e.stopPropagation()
      setSearchOpen(true)
      requestAnimationFrame(() => searchInput.current?.focus())
    }
    element.addEventListener('keydown', key, true)
    return () => element.removeEventListener('keydown', key, true)
  }, [])

  const show = (list: TerminalMatch[], index: number) => {
    const term = termRef.current
    const match = list[index]
    if (!term) return
    if (!match) return term.clearSelection()
    term.select(match.column, match.line, match.length)
    term.scrollToLine(Math.max(0, match.line - 2))
  }

  const runSearch = (text: string) => {
    setQuery(text)
    const term = termRef.current
    const list = term ? findTerminalMatches(bufferLines(term), text) : []
    const index = list.length ? list.length - 1 : -1
    setMatches(list)
    setAt(index)
    show(list, index)
  }

  const step = (delta: 1 | -1) => {
    const index = stepMatch(matches.length, at, delta)
    setAt(index)
    show(matches, index)
  }

  const closeSearch = () => {
    setSearchOpen(false)
    termRef.current?.clearSelection()
    termRef.current?.focus()
  }

  return (
    <div className="term-search-wrap" ref={wrap}>
      {searchOpen && (
        <search className="term-search">
          <input
            ref={searchInput}
            className="sk-input"
            value={query}
            aria-label={tr('Szukaj w terminalu')}
            placeholder={tr('Szukaj w terminalu')}
            onChange={(e) => runSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                step(e.shiftKey ? -1 : 1)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                closeSearch()
              }
            }}
          />
          <span className="tiny muted" aria-live="polite">
            {matches.length ? `${at + 1}/${matches.length}` : query ? tr('brak wyników') : ''}
          </span>
          <IconButton
            label={tr('Poprzednie wystąpienie')}
            size="sm"
            isDisabled={!matches.length}
            onPress={() => step(-1)}
          >
            <ChevronUp size={13} />
          </IconButton>
          <IconButton label={tr('Następne wystąpienie')} size="sm" isDisabled={!matches.length} onPress={() => step(1)}>
            <ChevronDown size={13} />
          </IconButton>
          <IconButton label={tr('Zamknij wyszukiwanie')} size="sm" onPress={closeSearch}>
            <X size={13} />
          </IconButton>
        </search>
      )}
      <div className="term-host" ref={host} role="presentation" onMouseDown={onFocus} />
    </div>
  )
}
