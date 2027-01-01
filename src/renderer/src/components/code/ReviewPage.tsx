/*
 * The review page of the code view: every changed file of the project on one scrollable page, in one of four scopes
 * (the uncommitted changes; everything going into the merge request: the changes since the merge base with the base
 * branch plus the uncommitted ones; the last turn: what changed in the folder since an agent last started working; or
 * between two points the person chose: commits, starts of turns and the folder now, ReviewRange.tsx).
 *
 * Each file carries a reviewed checkbox; a mark holds only while the diff of the file stays the same, and the N key (or the
 * button) jumps to the next file that is not reviewed. A note is added by clicking a line number (shift-click extends it
 * to a range, on the same side of the diff), by selecting text and pressing the add-note button, or with Ctrl or Cmd + Alt
 * + M. Notes live in the same store as the notes of the single-file diff and go to the agent through the same dialog,
 * which also starts a new session when none runs and can copy the message to the clipboard instead. The findings that
 * agent-skills runs left in .skribly/findings/ (review, security-audit) show above the diff of their file, worst first.
 */

import {
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  FilePen,
  ListChecks,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Send,
  SkipForward,
  Trash2
} from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildReviewMessage, rangeLabel, type DiffNote, type NoteSide } from '@shared/diff-notes'
import { clock } from '../../lib/format'
import { usableRange, type RangePoints } from '@shared/compare-range'
import { nextUnreviewed, type ReviewData, type ReviewFile, type ReviewScope } from '@shared/review'
import { findingsForFile, type FileFinding, type FindingSeverity, type SkillFindings } from '@shared/skill-findings'
import { api } from '../../lib/api'
import { formatShortcut } from '../../lib/shortcuts'
import { attempt, useApp } from '../../store/app'
import { Empty, Spinner } from '../ui'
import { useNotes } from './notes'
import { ReviewRangePicker, rangePoints } from './ReviewRange'
import { ReviewSend } from './ReviewSend'
import { useCode } from './store'
import { Button, IconButton } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'
import { Segmented } from '@skribly/ui/navigation'
import { Tooltip } from '@skribly/ui/overlays'

interface Draft {
  id?: string
  file: string
  side: NoteSide
  start: number
  end: number
  quote: string
  text: string
  binary?: boolean
  deleted?: boolean
}

interface Anchor {
  file: string
  side: NoteSide
  no: number
}

interface Picked {
  file: string
  side: NoteSide
  start: number
  end: number
  x: number
  y: number
}

const composerKey = (d: Draft) => `${d.id || 'new'}:${d.side}:${d.start}-${d.end}`

const SEVERITY: Record<FindingSeverity, string> = {
  critical: 'krytyczny',
  high: 'wysoki',
  medium: 'średni',
  low: 'niski',
  info: 'Informacja'
}

const noFindings: FileFinding[] = []

function Findings({ list }: { list: FileFinding[] }) {
  return (
    <ul className="rv-findings" aria-label="Uwagi skilli do tego pliku">
      {list.map((f) => (
        <li key={`${f.skill}:${f.line}:${f.message}`} className="rv-note">
          <span className={`badge ${f.severity === 'critical' || f.severity === 'high' ? 'danger' : ''}`}>
            {SEVERITY[f.severity]}
          </span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="tiny muted mono">{f.line ? `${f.skill} · L${f.line}` : f.skill}</div>
            <div className="note-text">{f.message}</div>
            {f.fix && <div className="small muted">{`Poprawka: ${f.fix}`}</div>}
          </div>
        </li>
      ))}
    </ul>
  )
}

const LETTER: Record<ReviewFile['kind'], string> = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R' }

function quoteOf(file: ReviewFile, side: NoteSide, start: number, end: number): string {
  const out: string[] = []
  for (const hunk of file.hunks)
    for (const line of hunk.lines) {
      const no = side === 'old' ? line.oldNo : line.newNo
      if (no !== undefined && no >= start && no <= end) out.push(line.text)
    }
  return out.join('\n')
}

const label = (n: Pick<DiffNote, 'file' | 'start' | 'end' | 'binary'>) =>
  n.binary ? n.file : `${n.file}:${rangeLabel(n)}`

function Composer({
  draft,
  onText,
  onSave,
  onCancel
}: {
  draft: Draft
  onText: (text: string) => void
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const [text, setText] = useState(draft.text)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => field.current?.focus(), [])
  return (
    <form
      className="note-form rv-composer"
      aria-label="Nowa notatka do diffu"
      onSubmit={(e) => (e.preventDefault(), text.trim() && onSave(text))}
    >
      <div className="small muted">
        {draft.id ? 'Zmieniasz notatkę do' : 'Notatka do'} <code>{label(draft)}</code>
        {draft.side === 'old' && !draft.deleted && (
          <span className="badge" style={{ marginInlineStart: 6 }}>
            stara wersja
          </span>
        )}
      </div>
      <textarea
        ref={field}
        className="sk-textarea"
        rows={3}
        aria-label="Treść notatki"
        placeholder="Co agent ma zmienić w tych liniach?"
        value={text}
        onChange={(e) => (setText(e.target.value), onText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            onCancel()
          }
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            if (text.trim()) onSave(text)
          }
        }}
      />
      <div className="row">
        <span className="grow small muted">
          <kbd>{formatShortcut('mod+enter')}</kbd> zapisuje, <kbd>Esc</kbd> odrzuca
        </span>
        <Button variant="outline" size="sm" onPress={onCancel}>
          Anuluj
        </Button>
        <Button type="submit" size="sm" isDisabled={!text.trim()}>
          Zapisz notatkę
        </Button>
      </div>
    </form>
  )
}

function NoteRow({
  note,
  onEdit,
  onRemove
}: {
  note: DiffNote
  onEdit: (n: DiffNote) => void
  onRemove: (n: DiffNote) => void
}) {
  return (
    <div className="rv-note">
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="tiny muted mono">{label(note)}</div>
        <div className="note-text">{note.text}</div>
      </div>
      <IconButton label={`Edytuj notatkę: ${label(note)}`} tooltip={false} size="sm" onPress={() => onEdit(note)}>
        <Pencil />
      </IconButton>
      <IconButton label={`Usuń notatkę: ${label(note)}`} tooltip={false} size="sm" onPress={() => onRemove(note)}>
        <Trash2 />
      </IconButton>
    </div>
  )
}

interface SectionProps {
  file: ReviewFile
  reviewed: boolean
  collapsed: boolean
  notes: DiffNote[]
  findings: FileFinding[]
  draft?: Draft
  anchor?: Anchor
  register: (path: string, el: HTMLElement | null) => void
  onReviewed: (file: ReviewFile, on: boolean) => void
  onCollapse: (path: string) => void
  onLine: (file: ReviewFile, side: NoteSide, no: number, shift: boolean) => void
  onFileNote: (file: ReviewFile) => void
  onDraftText: (text: string) => void
  onSaveDraft: (text: string) => void
  onCancelDraft: () => void
  onEdit: (n: DiffNote) => void
  onRemove: (n: DiffNote) => void
}

const Section = memo(function Section(p: SectionProps) {
  const { file, notes, draft } = p
  const path = file.path
  const count = notes.length
  const byEnd = new Map<string, DiffNote[]>()
  const shown = new Set<string>()
  for (const hunk of file.hunks)
    for (const l of hunk.lines) {
      if (l.oldNo !== undefined && l.kind !== 'add') shown.add(`old:${l.oldNo}`)
      if (l.newNo !== undefined && l.kind !== 'del') shown.add(`new:${l.newNo}`)
    }
  const loose: DiffNote[] = []
  for (const n of notes) {
    const key = `${n.side}:${n.end}`
    if (n.binary || !shown.has(key)) loose.push(n)
    else byEnd.set(key, [...(byEnd.get(key) || []), n])
  }
  const inRange = (side: NoteSide, no: number | undefined) =>
    !!draft && !draft.binary && draft.side === side && no !== undefined && no >= draft.start && no <= draft.end
  const draftHere = draft && !draft.binary ? `${draft.side}:${draft.end}` : ''
  const draftLoose = draft && (draft.binary || !shown.has(draftHere))

  return (
    <section
      className={`rv-file ${p.reviewed ? 'rv-done' : ''}`}
      ref={(el) => p.register(file.path, el)}
      data-path={file.path}
      aria-label={file.path}
    >
      <header className="rv-head" tabIndex={-1}>
        <button
          className="rv-toggle"
          aria-expanded={!p.collapsed}
          aria-label={p.collapsed ? `Rozwiń: ${path}` : `Zwiń: ${path}`}
          onClick={() => p.onCollapse(file.path)}
        >
          {p.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </button>
        <span className={`letter k-${file.kind}`}>{LETTER[file.kind]}</span>
        <span className="grow ellipsis mono" title={file.path}>
          {file.oldPath ? `${file.oldPath} → ` : ''}
          {file.path}
        </span>
        {count > 0 && <span className="badge accent">{`Notatki: ${count}`}</span>}
        {p.findings.length > 0 && <span className="badge">{`Uwagi skilli: ${p.findings.length}`}</span>}
        <span className="small rv-add">+{file.additions}</span>
        <span className="small rv-del">−{file.deletions}</span>
        {(file.binary || file.kind === 'deleted') && (
          <Button variant="outline" size="sm" onPress={() => p.onFileNote(file)}>
            <MessageSquarePlus /> Notatka do pliku
          </Button>
        )}
        <Checkbox isSelected={p.reviewed} onChange={(on) => p.onReviewed(file, on)}>
          Sprawdzony
        </Checkbox>
      </header>
      {!p.collapsed && (
        <div className="rv-body">
          {p.findings.length > 0 && <Findings list={p.findings} />}
          {file.binary ? (
            <div className="muted small" style={{ padding: 10 }}>
              <FilePen size={14} style={{ verticalAlign: -2 }} /> Plik binarny albo zbyt duży do pokazania. Możesz dodać
              jedną notatkę do całego pliku.
            </div>
          ) : (
            <table className="rv-table" data-file={file.path}>
              <tbody>
                {file.hunks.map((hunk) => [
                  <tr key={hunk.header} className="rv-hunk">
                    <td colSpan={3}>{hunk.header}</td>
                  </tr>,
                  ...hunk.lines.flatMap((l) => {
                    const side: NoteSide = l.kind === 'del' ? 'old' : 'new'
                    const no = (side === 'old' ? l.oldNo : l.newNo) as number
                    const key = `${side}:${no}`
                    const here = byEnd.get(key)
                    const isDraftEnd = draftHere === key
                    const marked = notes.some((n) => n.side === side && no >= n.start && no <= n.end)
                    const rows = [
                      <tr
                        key={`${l.kind}:${l.oldNo}:${l.newNo}`}
                        className={`rv-line rv-${l.kind} ${marked ? 'rv-noted' : ''} ${inRange(side, no) ? 'rv-picked' : ''}`}
                        data-file={file.path}
                        data-side={side}
                        data-no={no}
                      >
                        <td className="rv-no">
                          {l.kind === 'del' ? (
                            <button
                              type="button"
                              className="rv-pick"
                              aria-label={`Dodaj notatkę do starej linii ${no}`}
                              onClick={(e) => p.onLine(file, 'old', no, e.shiftKey)}
                            >
                              {l.oldNo}
                            </button>
                          ) : (
                            l.oldNo
                          )}
                        </td>
                        <td className="rv-no">
                          {l.kind !== 'del' ? (
                            <button
                              type="button"
                              className="rv-pick"
                              aria-label={`Dodaj notatkę do linii ${no}`}
                              onClick={(e) => p.onLine(file, 'new', no, e.shiftKey)}
                            >
                              {l.newNo}
                            </button>
                          ) : null}
                        </td>
                        <td className="rv-code">
                          <span className="rv-sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                          {l.text}
                        </td>
                      </tr>
                    ]
                    if (here || isDraftEnd)
                      rows.push(
                        <tr key={`n:${key}`} className="rv-notes">
                          <td colSpan={3}>
                            {(here || []).map((n) =>
                              draft?.id === n.id ? null : (
                                <NoteRow key={n.id} note={n} onEdit={p.onEdit} onRemove={p.onRemove} />
                              )
                            )}
                            {isDraftEnd && draft && (
                              <Composer
                                key={composerKey(draft)}
                                draft={draft}
                                onText={p.onDraftText}
                                onSave={p.onSaveDraft}
                                onCancel={p.onCancelDraft}
                              />
                            )}
                          </td>
                        </tr>
                      )
                    return rows
                  })
                ])}
              </tbody>
            </table>
          )}
          {(loose.length > 0 || draftLoose) && (
            <div className="rv-loose">
              {loose.map((n) =>
                draft?.id === n.id ? null : <NoteRow key={n.id} note={n} onEdit={p.onEdit} onRemove={p.onRemove} />
              )}
              {draftLoose && draft && (
                <Composer
                  key={composerKey(draft)}
                  draft={draft}
                  onText={p.onDraftText}
                  onSave={p.onSaveDraft}
                  onCancel={p.onCancelDraft}
                />
              )}
            </div>
          )}
          {file.truncated && (
            <div className="muted small" style={{ padding: 8 }}>
              Pokazano początek zmian tego pliku.
            </div>
          )}
        </div>
      )}
    </section>
  )
})

export function ReviewPage({ projectId }: { projectId: string }) {
  const notes = useNotes((s) => s.notes)
  const scope = useCode((s) => s.reviewScope)
  const wanted = useCode((s) => s.reviewRange)
  const reviewIn = useCode((s) => s.reviewIn)
  const [points, setPoints] = useState<RangePoints>()
  const [data, setData] = useState<ReviewData>()
  const [failed, setFailed] = useState('')
  const [loading, setLoading] = useState(false)
  const [reviewed, setReviewed] = useState<Set<string>>(new Set())
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [draft, setDraft] = useState<Draft>()
  const [anchor, setAnchor] = useState<Anchor>()
  const [pick, setPick] = useState<Picked>()
  const [sending, setSending] = useState(false)
  const [current, setCurrent] = useState<string>()
  const [reports, setReports] = useState<SkillFindings[]>([])
  const root = useRef<HTMLDivElement>(null)
  const sections = useRef(new Map<string, HTMLElement>())
  const files = data?.files
  const filesRef = useRef<ReviewFile[]>([])
  const reviewedRef = useRef(reviewed)
  const currentRef = useRef(current)
  const pickRef = useRef(pick)
  const anchorRef = useRef(anchor)
  const draftRef = useRef(draft)
  const textRef = useRef('')
  useEffect(() => {
    anchorRef.current = anchor
    draftRef.current = draft
    filesRef.current = files || []
    reviewedRef.current = reviewed
    currentRef.current = current
    pickRef.current = pick
  })

  const reload = useRef<() => Promise<void>>(() => Promise.resolve())

  const scopeKey = [projectId, scope, ...(scope === 'range' ? [wanted?.from, wanted?.to] : [])].join('\n')
  const [seenScope, setSeenScope] = useState(scopeKey)
  if (seenScope !== scopeKey) {
    setSeenScope(scopeKey)
    setData(undefined)
    setDraft(undefined)
    setAnchor(undefined)
    setLoading(true)
  }

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const known = scope === 'range' ? await rangePoints(projectId) : undefined
        const ends = known && usableRange(known, wanted)
        if (!alive) return
        setPoints(known)
        const next: ReviewData =
          known && !ends ? { scope, files: [], reviewed: [] } : await api.reviewLoad(projectId, scope, ends)
        const found = await api.skillFindings(projectId).catch(() => ({ reports: [] }))
        if (!alive) return
        setData(next)
        setReports(found.reports)
        setReviewed(new Set(next.reviewed))
        setFailed('')
      } catch (e) {
        if (alive) setFailed(e instanceof Error ? e.message : String(e))
      } finally {
        if (alive) setLoading(false)
      }
    }
    reload.current = load
    void load()
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      alive = false
      window.removeEventListener('focus', onFocus)
    }
  }, [projectId, scope, wanted])

  const register = useCallback((path: string, el: HTMLElement | null) => {
    if (el) sections.current.set(path, el)
    else sections.current.delete(path)
  }, [])

  const setReviewedOf = useCallback(
    (file: ReviewFile, on: boolean) =>
      attempt(async () => {
        await api.reviewMark(projectId, scope, file.path, on ? file.fingerprint : null)
        setReviewed((s) => {
          const n = new Set(s)
          if (on) n.add(file.path)
          else n.delete(file.path)
          return n
        })
        if (on) setCollapsed((s) => new Set(s).add(file.path))
        else setCollapsed((s) => (s.has(file.path) ? new Set([...s].filter((p) => p !== file.path)) : s))
      }),
    [projectId, scope]
  )

  const toggleCollapse = useCallback(
    (path: string) =>
      setCollapsed((s) => {
        const n = new Set(s)
        if (n.has(path)) n.delete(path)
        else n.add(path)
        return n
      }),
    []
  )

  const jumpNext = useCallback(() => {
    const target = nextUnreviewed(filesRef.current, reviewedRef.current, currentRef.current)
    if (!target) return useApp.getState().toast('ok', 'Wszystkie pliki są sprawdzone.')
    setCollapsed((s) => (s.has(target) ? new Set([...s].filter((p) => p !== target)) : s))
    setCurrent(target)
    requestAnimationFrame(() => {
      const el = sections.current.get(target)
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      el?.querySelector<HTMLElement>('.rv-head')?.focus({ preventScroll: true })
    })
  }, [])

  const startDraft = useCallback((next: Omit<Draft, 'text'>) => {
    const prev = draftRef.current
    const text = prev && !prev.id && prev.file === next.file ? textRef.current : ''
    textRef.current = text
    setDraft({ ...next, text })
    setPick(undefined)
  }, [])

  const onLine = useCallback(
    (file: ReviewFile, side: NoteSide, no: number, shift: boolean) => {
      const a = anchorRef.current
      const ranged = shift && a && a.file === file.path && a.side === side
      const start = ranged ? Math.min(a.no, no) : no
      const end = ranged ? Math.max(a.no, no) : no
      if (!ranged) setAnchor({ file: file.path, side, no })
      startDraft({
        file: file.path,
        side,
        start,
        end,
        quote: quoteOf(file, side, start, end),
        ...(file.kind === 'deleted' ? { deleted: true } : {})
      })
    },
    [startDraft]
  )

  const onFileNote = useCallback(
    (file: ReviewFile) =>
      startDraft({
        file: file.path,
        side: file.kind === 'deleted' ? 'old' : 'new',
        start: 0,
        end: 0,
        quote: '',
        ...(file.binary ? { binary: true } : {}),
        ...(file.kind === 'deleted' ? { deleted: true } : {})
      }),
    [startDraft]
  )

  const saveDraft = useCallback(
    (text: string) =>
      attempt(async () => {
        const d = draftRef.current
        if (!d) return
        await useNotes.getState().save({
          ...(d.id ? { id: d.id } : {}),
          file: d.file,
          side: d.side,
          start: d.start,
          end: d.end,
          quote: d.quote,
          text,
          ...(d.binary ? { binary: true } : {}),
          ...(d.deleted ? { deleted: true } : {})
        })
        setDraft(undefined)
      }),
    []
  )
  const onDraftText = useCallback((text: string) => void (textRef.current = text), [])
  const cancelDraft = useCallback(() => setDraft(undefined), [])
  const editNote = useCallback(
    (n: DiffNote) => (
      (textRef.current = n.text),
      setDraft({
        id: n.id,
        file: n.file,
        side: n.side,
        start: n.start,
        end: n.end,
        quote: n.quote,
        text: n.text,
        ...(n.binary ? { binary: true } : {}),
        ...(n.deleted ? { deleted: true } : {})
      })
    ),
    []
  )
  const removeNote = useCallback((n: DiffNote) => void attempt(() => useNotes.getState().remove([n.id])), [])

  const readSelection = useCallback((): Picked | undefined => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount || !root.current) return undefined
    const range = sel.getRangeAt(0)
    const rowOf = (node: Node) =>
      (node instanceof Element ? node : node.parentElement)?.closest<HTMLTableRowElement>('tr.rv-line') || null
    let first = rowOf(range.startContainer)
    let last = rowOf(range.endContainer)
    if (!first || !last || !root.current.contains(first) || first.dataset.file !== last.dataset.file) return undefined
    if (first !== last && first.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_PRECEDING)
      [first, last] = [last, first]
    if (first !== last && range.endOffset === 0 && last === rowOf(range.endContainer)) {
      const before = last.previousElementSibling
      if (before && before.matches('tr.rv-line')) last = before as HTMLTableRowElement
    }
    const side = first.dataset.side === 'old' ? 'old' : 'new'
    const numbers: number[] = []
    for (let row: Element | null = first; row; row = row.nextElementSibling) {
      if (row instanceof HTMLElement && row.matches('tr.rv-line') && row.dataset.side === side)
        numbers.push(Number(row.dataset.no))
      if (row === last) break
    }
    if (!numbers.length) return undefined
    const rect = range.getBoundingClientRect()
    return {
      file: first.dataset.file || '',
      side,
      start: Math.min(...numbers),
      end: Math.max(...numbers),
      x: Math.min(window.innerWidth - 220, Math.max(8, rect.right - 160)),
      y: Math.min(window.innerHeight - 40, rect.bottom + 6)
    }
  }, [])

  const noteSelection = useCallback(
    (found: Picked | undefined) => {
      const file = found && filesRef.current.find((f) => f.path === found.file)
      if (!found || !file) return
      startDraft({
        file: found.file,
        side: found.side,
        start: found.start,
        end: found.end,
        quote: quoteOf(file, found.side, found.start, found.end),
        ...(file.kind === 'deleted' ? { deleted: true } : {})
      })
      window.getSelection()?.removeAllRanges()
    },
    [startDraft]
  )

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('.overlay')) return
      const target = e.target as HTMLElement | null
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], .term-host')) return
      if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        jumpNext()
      }
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyM') {
        e.preventDefault()
        noteSelection(readSelection())
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [jumpNext, noteSelection, readSelection])

  const scopeNotes = useMemo(() => {
    const paths = new Set((files || []).map((f) => f.path))
    return notes.filter((n) => paths.has(n.file))
  }, [notes, files])
  const notesOf = useMemo(() => {
    const map = new Map<string, DiffNote[]>()
    for (const n of notes) map.set(n.file, [...(map.get(n.file) || []), n])
    return map
  }, [notes])
  const none = useMemo(() => [] as DiffNote[], [])
  const findingsOf = useMemo(() => {
    const map = new Map<string, FileFinding[]>()
    for (const f of files || []) {
      const list = findingsForFile(reports, f.path)
      if (list.length) map.set(f.path, list)
    }
    return map
  }, [files, reports])

  const copyAll = () =>
    attempt(async () => {
      await navigator.clipboard.writeText(buildReviewMessage(notes))
      useApp.getState().toast('ok', `Skopiowano notatki (${notes.length}) do schowka.`)
    })

  const done = files ? files.filter((f) => reviewed.has(f.path)).length : 0
  const total = files ? files.length : 0
  const base = data?.base
  const range = points && usableRange(points, wanted)
  const noteCount = notes.length
  const outside = notes.length - scopeNotes.length

  return (
    <div className="rv-page" ref={root}>
      <div className="rv-bar">
        <Segmented<ReviewScope>
          label="Zakres przeglądu"
          size="sm"
          value={scope}
          onChange={(next) => reviewIn(next)}
          options={[
            { value: 'uncommitted', label: 'Niezatwierdzone' },
            { value: 'merge-request', label: 'Do merge requestu' },
            { value: 'turn', label: 'Ostatnia tura' },
            { value: 'range', label: 'Między punktami' }
          ]}
        />
        {scope === 'turn' && data && (
          <span className="small muted">
            {data.turnAt
              ? `od początku tury o ${clock(new Date(data.turnAt))}`
              : 'od uruchomienia aplikacji żaden agent nie zaczął tu tury'}
          </span>
        )}
        {scope === 'merge-request' && data && (
          <span className="small muted">
            {base ? `od ${base}` : 'nie znaleziono gałęzi bazowej, pokazuję niezatwierdzone'}
          </span>
        )}
        <span className="grow" />
        <span className="small" aria-live="polite">
          {`Sprawdzone: ${done} z ${total}`}
        </span>
        <Tooltip content={`Następny niesprawdzony plik (${formatShortcut('n')})`}>
          <Button variant="outline" size="sm" isDisabled={!total || done === total} onPress={jumpNext}>
            <SkipForward /> Następny niesprawdzony <kbd>{formatShortcut('n')}</kbd>
          </Button>
        </Tooltip>
        <IconButton label="Odśwież przegląd" size="sm" onPress={() => (setLoading(true), void reload.current())}>
          <RefreshCw />
        </IconButton>
        <span className="small muted">{noteCount ? `Notatki: ${noteCount}` : 'Brak notatek'}</span>
        <Button variant="outline" size="sm" isDisabled={!notes.length} onPress={() => void copyAll()}>
          <ClipboardCopy /> Kopiuj notatki
        </Button>
        <Button size="sm" isDisabled={!notes.length} onPress={() => setSending(true)}>
          <Send /> Wyślij do agenta…
        </Button>
      </div>
      {scope === 'range' && points && range && (
        <ReviewRangePicker points={points} range={range} onChange={(next) => reviewIn('range', next)} />
      )}
      <div
        className="rv-scroll"
        role="presentation"
        aria-busy={loading}
        onMouseUp={() => requestAnimationFrame(() => setPick(readSelection()))}
        onScroll={() => pickRef.current && setPick(undefined)}
      >
        {failed && (
          <div className="muted small" style={{ padding: 12, color: 'var(--danger)' }}>
            {failed}
          </div>
        )}
        {!data && !failed && (
          <div className="empty">
            <Spinner />
          </div>
        )}
        {data && !data.files.length && (
          <Empty
            icon={<ListChecks />}
            title="Brak zmian do przeglądu"
            text={
              scope === 'uncommitted'
                ? 'Nie ma niezatwierdzonych zmian w tym projekcie.'
                : scope === 'turn'
                  ? 'Agent nie zmienił niczego w ostatniej turze.'
                  : scope === 'range'
                    ? range
                      ? 'Między wybranymi punktami nic się nie różni.'
                      : 'Ten projekt nie ma jeszcze commitów ani tur agenta do porównania.'
                    : 'Nic nie różni tej gałęzi od gałęzi bazowej.'
            }
          />
        )}
        {data?.files.map((file) => (
          <Section
            key={file.path}
            file={file}
            reviewed={reviewed.has(file.path)}
            collapsed={collapsed.has(file.path)}
            notes={notesOf.get(file.path) || none}
            findings={findingsOf.get(file.path) || noFindings}
            {...(draft?.file === file.path ? { draft } : {})}
            {...(anchor?.file === file.path ? { anchor } : {})}
            register={register}
            onReviewed={setReviewedOf}
            onCollapse={toggleCollapse}
            onLine={onLine}
            onFileNote={onFileNote}
            onDraftText={onDraftText}
            onSaveDraft={saveDraft}
            onCancelDraft={cancelDraft}
            onEdit={editNote}
            onRemove={removeNote}
          />
        ))}
        {data && data.files.length > 0 && outside > 0 && (
          <div className="muted small" style={{ padding: 10 }}>
            {`Notatki do plików spoza tego przeglądu: ${outside}. Zostają zapisane i trafią do agenta razem z pozostałymi.`}
          </div>
        )}
      </div>
      {pick && (
        <button
          className="rv-pickbtn"
          style={{ left: pick.x, top: pick.y }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => noteSelection(pick)}
        >
          <MessageSquarePlus size={14} /> Dodaj notatkę do zaznaczenia
        </button>
      )}
      {sending && <ReviewSend notes={notes} onClose={() => setSending(false)} onSent={() => setSending(false)} />}
    </div>
  )
}
