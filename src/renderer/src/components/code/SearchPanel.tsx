/*
 * Searches project files and groups matching lines into a virtualized result list.
 * It is used by the code view to open files at highlighted search matches.
 *
 * File search (Cmd/Ctrl+Shift+F): results grouped by file, and a click opens the file with the match
 * selected. It searches while typing (debounced), and Enter searches at once.
 */

import { CaseSensitive, ChevronDown, ChevronRight, FileText, Regex, Search } from 'lucide-react'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { SearchMatch } from '@shared/types'
import { api } from '../../lib/api'
import { Spinner } from '../ui'
import { useCode } from './store'
import { VirtualList } from './VirtualList'
import { Button } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'

const MAX = 2000
type Query = { query: string; regex: boolean; caseSensitive: boolean; glob: string }
type Row = { type: 'file'; file: string; count: number } | { type: 'match'; m: SearchMatch }

const rowKey = (r: Row): string => (r.type === 'file' ? `file:${r.file}` : `match:${r.m.file}:${r.m.line}:${r.m.col}`)

let seq = 0

export function SearchPanel({
  projectId,
  focusNonce,
  onOpen
}: {
  projectId: string
  focusNonce: number
  onOpen: (m: SearchMatch) => void
}) {
  const s = useCode((st) => st.search)
  const setSearch = useCode((st) => st.setSearch)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const input = useRef<HTMLInputElement>(null)
  const focusedFor = useRef<number>(undefined)

  useEffect(() => {
    if (focusedFor.current === focusNonce) return
    focusedFor.current = focusNonce
    input.current?.focus()
    input.current?.select()
  }, [focusNonce])

  const run = async ({ query, regex, caseSensitive, glob }: Query = s, project = projectId) => {
    const id = ++seq
    if (!query) return setSearch({ results: [], done: undefined, error: undefined, busy: false })
    setSearch({ busy: true, error: undefined })
    try {
      const results = await api.searchText(project, query, { regex, caseSensitive, glob: glob || undefined, max: MAX })
      if (id === seq) setSearch({ results, busy: false, done: query })
      setCollapsed(new Set())
    } catch (error) {
      if (id === seq) setSearch({ results: [], busy: false, error: (error as Error).message, done: query })
    }
  }
  const runLater = useEffectEvent((q: Query, project: string) => void run(q, project))

  const { query, regex, caseSensitive, glob } = s
  useEffect(() => {
    if (query.length < 2) return
    const t = setTimeout(() => runLater({ query, regex, caseSensitive, glob }, projectId), 300)
    return () => clearTimeout(t)
  }, [query, regex, caseSensitive, glob, projectId])

  const groups = useMemo(() => {
    const map = new Map<string, SearchMatch[]>()
    for (const m of s.results) {
      const list = map.get(m.file)
      if (list) list.push(m)
      else map.set(m.file, [m])
    }
    return map
  }, [s.results])
  const rows = useMemo(() => {
    const out: Row[] = []
    for (const [file, list] of groups) {
      out.push({ type: 'file', file, count: list.length })
      if (!collapsed.has(file)) for (const m of list) out.push({ type: 'match', m })
    }
    return out
  }, [groups, collapsed])

  const toggle = (file: string) =>
    setCollapsed((c) => {
      const n = new Set(c)
      if (n.has(file)) n.delete(file)
      else n.add(file)
      return n
    })

  const renderRow = (r: Row) => {
    if (r.type === 'file') {
      const slash = r.file.lastIndexOf('/')
      return (
        <div
          className="search-file"
          role="button"
          tabIndex={0}
          onClick={() => toggle(r.file)}
          onKeyDown={(e) => e.key === 'Enter' && toggle(r.file)}
          title={r.file}
        >
          {collapsed.has(r.file) ? <ChevronRight /> : <ChevronDown />}
          <FileText />
          <span className="ellipsis grow">
            {r.file.slice(slash + 1)} <span className="muted tiny">{r.file.slice(0, Math.max(0, slash))}</span>
          </span>
          <span className="badge">{r.count}</span>
        </div>
      )
    }
    const m = r.m
    const at = m.at ?? m.col - 1
    const len = m.len ?? 0
    const text = m.text
    const lead = text.slice(0, at).replace(/^\s+/, '')
    return (
      <div
        className="search-hit"
        role="button"
        tabIndex={0}
        onClick={() => onOpen(m)}
        onKeyDown={(e) => e.key === 'Enter' && onOpen(m)}
        title={`${m.file}:${m.line}:${m.col}`}
      >
        <span className="ln">{m.line}</span>
        <span className="ellipsis grow mono">
          {lead.length > 40 ? '…' + lead.slice(-40) : lead}
          <mark className="hl">{text.slice(at, at + len)}</mark>
          {text.slice(at + len)}
        </span>
      </div>
    )
  }

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div className="search-box">
        <div className="search-input">
          <Search size={14} className="muted" />
          <input
            ref={input}
            className="grow"
            placeholder="Szukaj w plikach…"
            value={s.query}
            onChange={(e) => setSearch({ query: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && void run()}
            aria-label="Szukaj w plikach"
          />
          <button
            className={`toggle ${s.caseSensitive ? 'on' : ''}`}
            title="Uwzględnij wielkość liter"
            aria-pressed={s.caseSensitive}
            onClick={() => setSearch({ caseSensitive: !s.caseSensitive })}
          >
            <CaseSensitive />
          </button>
          <button
            className={`toggle ${s.regex ? 'on' : ''}`}
            title="Wyrażenie regularne"
            aria-pressed={s.regex}
            onClick={() => setSearch({ regex: !s.regex })}
          >
            <Regex />
          </button>
        </div>
        <Input
          className="sm-input"
          placeholder="Pliki, np. *.ts, src/**, !*.test.ts"
          value={s.glob}
          onChange={(e) => setSearch({ glob: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && void run()}
          aria-label="Filtr plików"
        />
        <div className="tiny muted row" style={{ minHeight: 16 }}>
          {s.busy && <Spinner />}
          {s.error ? (
            <span style={{ color: 'var(--danger)' }}>{s.error}</span>
          ) : (
            s.done &&
            !s.busy && (
              <span>
                {s.results.length
                  ? `${s.results.length}${s.results.length >= MAX ? '+' : ''} trafień w ${groups.size} plikach`
                  : 'Brak wyników.'}
                {s.results.length >= MAX && ' — zawęź zapytanie.'}
              </span>
            )
          )}
          {groups.size > 1 && (
            <Button
              variant="ghost"
              size="sm"
              style={{ marginInlineStart: 'auto', height: 18 }}
              onPress={() => setCollapsed(collapsed.size ? new Set() : new Set(groups.keys()))}
            >
              {collapsed.size ? 'Rozwiń' : 'Zwiń'} wszystko
            </Button>
          )}
        </div>
      </div>
      <VirtualList items={rows} rowHeight={22} render={renderRow} itemKey={rowKey} className="search-results" />
    </div>
  )
}
