/*
 * Provides fuzzy file opening with recent files and optional line and column targets.
 * It is used by the code view as the quick open palette.
 *
 * Quick open (Cmd/Ctrl+P): fuzzy path matching, recent files on top, and :123 jumps to a line. In newer
 * Chromium scrollIntoView returns a Promise, so the effect must not return it, or React would take it for a
 * cleanup.
 */

import { File, History } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { onActivate } from '../ui'
import { rankFiles, parseQuery } from './fuzzy'

function Highlight({ text, positions, offset }: { text: string; positions: Set<number>; offset: number }) {
  const parts: React.ReactNode[] = []
  let run = ''
  let on = false
  const flush = (k: number) => {
    if (!run) return
    parts.push(
      on ? (
        <mark key={k} className="hl">
          {run}
        </mark>
      ) : (
        <span key={k}>{run}</span>
      )
    )
    run = ''
  }
  for (let i = 0; i < text.length; i++) {
    const hit = positions.has(i + offset)
    if (hit !== on) {
      flush(i)
      on = hit
    }
    run += text[i]
  }
  flush(text.length)
  return <>{parts}</>
}

export function QuickOpen({
  files,
  recent,
  onOpen,
  onClose
}: {
  files: string[]
  recent: string[]
  onOpen: (path: string, line?: number, col?: number) => void
  onClose: () => void
}) {
  const [raw, setRaw] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { query, line, col } = parseQuery(raw)
  const results = useMemo(() => rankFiles(files, query, recent, 60), [files, query, recent])
  const recentSet = useMemo(() => new Set(recent), [recent])

  useEffect(() => input.current?.focus(), [])
  const [seenQuery, setSeenQuery] = useState(query)
  if (seenQuery !== query) {
    setSeenQuery(query)
    setActive(0)
  }
  useEffect(() => {
    list.current?.querySelector('.item.on')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const open = (i: number) => {
    const r = results[i]
    if (!r) return
    onClose()
    onOpen(r.path, line, col)
  }

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette quick-open" role="dialog" aria-modal="true" aria-label="Szybkie otwieranie pliku">
        <input
          ref={input}
          value={raw}
          placeholder="Nazwa pliku… (dopisz :123, żeby przejść do linii)"
          onChange={(e) => setRaw(e.target.value)}
          role="combobox"
          aria-expanded="true"
          aria-controls="quick-open-list"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              onClose()
            } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
              e.preventDefault()
              setActive((a) => Math.min(a + 1, results.length - 1))
            } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
              e.preventDefault()
              setActive((a) => Math.max(a - 1, 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              open(active)
            }
          }}
        />
        <div className="results" ref={list} id="quick-open-list" role="listbox">
          {!results.length && (
            <div className="muted small" style={{ padding: 12 }}>
              {files.length ? 'Brak pasujących plików.' : 'Wczytywanie listy plików…'}
            </div>
          )}
          {results.map((r, i) => {
            const slash = r.path.lastIndexOf('/')
            const base = r.path.slice(slash + 1)
            const dir = slash >= 0 ? r.path.slice(0, slash) : ''
            const pos = new Set(r.positions)
            return (
              <div
                key={r.path}
                role="option"
                aria-selected={i === active}
                className={`item ${i === active ? 'on' : ''}`}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => setActive(i)}
                onClick={() => open(i)}
                onKeyDown={onActivate(() => open(i))}
              >
                {recentSet.has(r.path) && !query ? <History /> : <File />}
                <span className="ellipsis">
                  <Highlight text={base} positions={pos} offset={slash + 1} />
                  {dir && (
                    <span className="muted small" style={{ marginInlineStart: 8 }}>
                      <Highlight text={dir} positions={pos} offset={0} />
                    </span>
                  )}
                </span>
                {i === active && line && (
                  <span className="hint">
                    linia {line}
                    {col ? `:${col}` : ''}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
