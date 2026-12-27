/*
 * The diff of one file with the review notes beside it: write a note on a line or a range of lines, see every note
 * of the review in one list, edit, remove or jump to one, and send them all to an agent.
 *
 * A note is added from the keyboard (Ctrl or Cmd + Alt + M in the diff, or the add-note button, which takes the
 * selected lines or the line of the cursor) and written in a small form under the diff; Ctrl or Cmd + Enter keeps
 * it, Escape drops it and puts the focus back in the diff. A deleted file takes notes on its old lines, a binary file
 * takes one note on the whole file. The selected lines can also be quoted in the chat of the project (quote.ts). Lines with a note carry a mark in the margin of the diff. Nothing leaves the
 * app until the send dialog is confirmed.
 */

import { FilePen, MessageSquarePlus, Quote, Send, Trash2, CornerDownRight, Pencil } from 'lucide-react'
import type { editor as MonacoEditor } from 'monaco-editor'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { rangeLabel, sortNotes, type DiffNote, type NoteSide } from '@shared/diff-notes'
import { formatShortcut } from '../../lib/shortcuts'
import { attempt } from '../../store/app'
import { DiffView } from '../CodeEditor'
import { Empty } from '../ui'
import { Confirm } from './Confirm'
import { useNotes } from './notes'
import { QUOTE_ACTION, QUOTE_KEYS, QUOTE_LABEL, quoteKeybinding, quoteLines, selectedLines } from './quote'
import { ReviewSend } from './ReviewSend'
import { useCode } from './store'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

interface Draft {
  id?: string
  side: NoteSide
  start: number
  end: number
  quote: string
  text: string
}

interface Jump {
  file: string
  staged: boolean
  line: number
  side: NoteSide
}

interface Data {
  original: string
  modified: string
  language: string
  binary?: boolean
  deleted?: boolean
}

const MARK = 'diff-note-line'

const label = (n: Pick<DiffNote, 'file' | 'start' | 'end' | 'binary'>) =>
  n.binary ? n.file : `${n.file}:${rangeLabel(n)}`

export function DiffReview({ path, staged, data }: { path: string; staged: boolean; data: Data }) {
  const notes = useNotes((s) => s.notes)
  const [draft, setDraft] = useState<Draft>()
  const [sending, setSending] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [jump, setJump] = useState<Jump>()
  const [ready, setReady] = useState(0)
  const editors = useRef<{ modified?: MonacoEditor.ICodeEditor; original?: MonacoEditor.ICodeEditor }>({})
  const marks = useRef<{
    modified?: MonacoEditor.IEditorDecorationsCollection
    original?: MonacoEditor.IEditorDecorationsCollection
  }>({})
  const field = useRef<HTMLTextAreaElement>(null)
  const startDraft = useRef<(side?: NoteSide) => void>(() => undefined)
  const quoteSide = useRef<(side?: NoteSide) => void>(() => undefined)
  const here = useMemo(() => notes.filter((n) => n.file === path && !!n.staged === staged), [notes, path, staged])
  const sorted = useMemo(() => sortNotes(notes), [notes])
  const deleted = !!data.deleted
  const binary = !!data.binary

  useLayoutEffect(() => {
    const pick = (side?: NoteSide) => {
      const which = deleted ? 'original' : side === 'old' ? 'original' : side === 'new' ? 'modified' : undefined
      return (
        (which && editors.current[which]) ||
        (editors.current.modified?.hasTextFocus() ? editors.current.modified : undefined) ||
        (editors.current.original?.hasTextFocus() ? editors.current.original : undefined) ||
        editors.current.modified
      )
    }
    quoteSide.current = (side) => {
      const ed = pick(side)
      quoteLines(ed, path, { old: deleted || (!!ed && ed === editors.current.original) })
    }
    startDraft.current = (side) => {
      if (binary) return setDraft({ side: 'new', start: 0, end: 0, quote: '', text: '' })
      const ed = pick(side)
      const lines = ed && selectedLines(ed)
      if (!lines) return
      const old = ed === editors.current.original
      setDraft({ side: deleted || old ? 'old' : 'new', ...lines, text: '' })
    }
  })

  const draftScope = `${path}\n${staged}`
  const [seenScope, setSeenScope] = useState(draftScope)
  if (seenScope !== draftScope) {
    setSeenScope(draftScope)
    setDraft(undefined)
  }
  useEffect(() => {
    if (draft) field.current?.focus()
  }, [draft])

  const onMount = useCallback<NonNullable<Parameters<typeof DiffView>[0]['onMount']>>((diff, monaco) => {
    const sides = { modified: diff.getModifiedEditor(), original: diff.getOriginalEditor() } as const
    editors.current = { ...sides }
    marks.current = {
      modified: sides.modified.createDecorationsCollection(),
      original: sides.original.createDecorationsCollection()
    }
    for (const side of ['modified', 'original'] as const) {
      sides[side].addAction({
        id: 'skribly.note.add',
        label: 'Notatka do diffu…',
        contextMenuGroupId: '0_skribly',
        contextMenuOrder: 1,
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.KeyM],
        run: () => startDraft.current(side === 'original' ? 'old' : 'new')
      })
      sides[side].addAction({
        id: QUOTE_ACTION,
        label: QUOTE_LABEL,
        contextMenuGroupId: '0_skribly',
        contextMenuOrder: 2,
        keybindings: [quoteKeybinding(monaco.KeyMod, monaco.KeyCode)],
        run: () => quoteSide.current(side === 'original' ? 'old' : 'new')
      })
    }
    setReady((n) => n + 1)
  }, [])

  useEffect(() => {
    const range = (n: DiffNote) => ({
      range: { startLineNumber: n.start, startColumn: 1, endLineNumber: n.end, endColumn: 1 },
      options: {
        isWholeLine: true,
        className: MARK,
        glyphMarginClassName: `${MARK}-glyph`,
        glyphMarginHoverMessage: { value: n.text }
      }
    })
    marks.current.modified?.set(deleted ? [] : here.filter((n) => n.side === 'new' && !n.binary).map(range))
    marks.current.original?.set(here.filter((n) => n.side === 'old' && !n.binary).map(range))
  }, [here, ready, deleted])

  useEffect(() => {
    if (!jump || jump.file !== path || jump.staged !== staged || !ready) return
    const ed = jump.side === 'old' ? editors.current.original : editors.current.modified
    if (!ed) return
    ed.revealLineInCenter(jump.line)
    ed.setPosition({ lineNumber: jump.line, column: 1 })
    ed.focus()
    setJump(undefined)
  }, [jump, path, staged, ready, data])

  const keep = () =>
    attempt(async () => {
      if (!draft || !draft.text.trim()) return field.current?.focus()
      await useNotes.getState().save({
        ...(draft.id ? { id: draft.id } : {}),
        file: path,
        side: draft.side,
        start: draft.start,
        end: draft.end,
        quote: draft.quote,
        text: draft.text,
        ...(binary ? { binary: true } : {}),
        ...(deleted ? { deleted: true } : {}),
        ...(staged ? { staged: true } : {})
      })
      setDraft(undefined)
      editors.current.modified?.focus()
    })

  const edit = (n: DiffNote) => {
    if (n.file !== path || !!n.staged !== staged) {
      useCode.getState().openDiff(n.file, !!n.staged)
    }
    setDraft({ id: n.id, side: n.side, start: n.start, end: n.end, quote: n.quote, text: n.text })
  }
  const go = (n: DiffNote) => {
    if (n.file !== path || !!n.staged !== staged) useCode.getState().openDiff(n.file, !!n.staged)
    if (!n.binary) setJump({ file: n.file, staged: !!n.staged, line: n.start, side: n.side })
  }

  const composer = draft && (
    <form
      className="note-form"
      aria-label="Nowa notatka do diffu"
      onSubmit={(e) => (e.preventDefault(), void keep())}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          setDraft(undefined)
          editors.current.modified?.focus()
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault()
          void keep()
        }
      }}
    >
      <div className="small muted">
        {draft.id ? 'Zmieniasz notatkę do' : 'Notatka do'} <code>{binary ? path : `${path}:${rangeLabel(draft)}`}</code>
        {deleted && (
          <span className="badge" style={{ marginInlineStart: 6 }}>
            usunięty plik, stare linie
          </span>
        )}
        {!deleted && draft.side === 'old' && (
          <span className="badge" style={{ marginInlineStart: 6 }}>
            stara wersja
          </span>
        )}
      </div>
      {draft.quote && <pre className="note-quote">{draft.quote}</pre>}
      <textarea
        ref={field}
        className="sk-textarea"
        rows={3}
        aria-label="Treść notatki"
        placeholder="Co agent ma zmienić w tych liniach?"
        value={draft.text}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
      />
      <div className="row">
        <span className="grow small muted">
          <kbd>{formatShortcut('mod+enter')}</kbd> zapisuje, <kbd>Esc</kbd> odrzuca
        </span>
        <Button variant="outline" size="sm" onPress={() => (setDraft(undefined), editors.current.modified?.focus())}>
          Anuluj
        </Button>
        <Button type="submit" size="sm" isDisabled={!draft.text.trim()}>
          Zapisz notatkę
        </Button>
      </div>
    </form>
  )

  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
      <div className="row note-bar">
        <Tooltip content={`Notatka do zaznaczonych linii (${formatShortcut('mod+alt+m')})`}>
          <Button variant="outline" size="sm" onPress={() => startDraft.current()}>
            <MessageSquarePlus /> {binary ? 'Notatka do pliku' : 'Dodaj notatkę'}
          </Button>
        </Tooltip>
        {!binary && (
          <Tooltip content={`Wstaw zaznaczone linie do czatu projektu (${formatShortcut(QUOTE_KEYS)})`}>
            <Button variant="outline" size="sm" onPress={() => quoteSide.current()}>
              <Quote /> {QUOTE_LABEL}
            </Button>
          </Tooltip>
        )}
        <span className="grow" />
        <span className="small muted" aria-live="polite">
          {notes.length ? `Notatki: ${notes.length}` : 'Brak notatek'}
        </span>
      </div>
      <div style={{ flex: 1, minHeight: 120, position: 'relative' }}>
        {binary ? (
          <Empty
            icon={<FilePen />}
            title="Plik binarny"
            text="Nie ma linii do pokazania. Możesz dodać jedną notatkę do całego pliku."
          />
        ) : (
          <DiffView original={data.original} modified={data.modified} language={data.language} onMount={onMount} />
        )}
      </div>
      {(notes.length > 0 || draft) && (
        <section className="note-panel" aria-label="Notatki do przeglądu">
          <div className="row" style={{ padding: '6px 10px' }}>
            <h3 className="grow" style={{ margin: 0, fontSize: 12.5 }}>
              Notatki do przeglądu ({notes.length})
            </h3>
            {notes.length > 0 && (
              <>
                <Button variant="ghost" size="sm" onPress={() => setConfirm(true)}>
                  <Trash2 /> Odrzuć wszystkie
                </Button>
                <Button size="sm" onPress={() => setSending(true)}>
                  <Send /> Wyślij do agenta…
                </Button>
              </>
            )}
          </div>
          {composer}
          <ol className="note-list" aria-label="Lista notatek">
            {sorted.map((n) => (
              <li key={n.id} className="note-item">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="small mono ellipsis" title={label(n)}>
                    {label(n)}
                    {n.deleted && (
                      <span className="badge" style={{ marginInlineStart: 6 }}>
                        usunięty
                      </span>
                    )}
                    {n.binary && (
                      <span className="badge" style={{ marginInlineStart: 6 }}>
                        binarny
                      </span>
                    )}
                  </div>
                  {n.quote && <div className="tiny muted ellipsis mono">{n.quote.split('\n')[0]}</div>}
                  <div className="note-text">{n.text}</div>
                </div>
                <div className="row" style={{ gap: 2, alignSelf: 'flex-start' }}>
                  {!n.binary && (
                    <Tooltip content="Przejdź do linii">
                      <IconButton
                        label={`Przejdź do linii: ${label(n)}`}
                        tooltip={false}
                        size="sm"

                        onPress={() => go(n)}
                      >
                        <CornerDownRight />
                      </IconButton>
                    </Tooltip>
                  )}
                  <Tooltip content="Edytuj">
                    <IconButton
                      label={`Edytuj notatkę: ${label(n)}`}
                      tooltip={false}
                      size="sm"

                      onPress={() => edit(n)}
                    >
                      <Pencil />
                    </IconButton>
                  </Tooltip>
                  <Tooltip content="Usuń">
                    <IconButton
                      label={`Usuń notatkę: ${label(n)}`}
                      tooltip={false}
                      size="sm"

                      onPress={() => void attempt(() => useNotes.getState().remove([n.id]))}
                    >
                      <Trash2 />
                    </IconButton>
                  </Tooltip>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {sending && <ReviewSend notes={sorted} onClose={() => setSending(false)} onSent={() => setSending(false)} />}
      {confirm && (
        <Confirm
          spec={{
            title: 'Odrzucić wszystkie notatki?',
            text: `Notatki (${notes.length}) zostaną usunięte i nie trafią do agenta.`,
            action: 'Odrzuć',
            danger: true,
            run: () => void attempt(() => useNotes.getState().remove(notes.map((n) => n.id)))
          }}
          onClose={() => setConfirm(false)}
        />
      )}
    </div>
  )
}
