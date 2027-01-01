/*
 * The Documents view: the documentation the open project keeps beside its code. On the left a tree of the README,
 * the changelog, the decision records and the `.docs/` and `docs/` folders, used with the arrow keys like a file
 * tree; on the right the chosen file rendered read only (the changelog with its unreleased part first), the table of
 * decision records with number, title, status and date, or the results of a search over the titles and the text of
 * the listed files. A file can be opened in the Code view, its path copied, or handed to an agent with a prompt the
 * person edits first. A link to another Markdown file of the project opens it here, an `https:` link opens in the
 * system browser, and images load only from the project folder. The view reads files only and reloads when a listed
 * file changes, asking only while the window is visible.
 */

import {
  AlertTriangle,
  Bot,
  BookOpen,
  ChevronRight,
  Code2,
  Copy,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
  Scale,
  ScrollText,
  Search
} from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  DOC_EXT,
  docPrompt,
  fileName,
  slugify,
  unreleasedFirst,
  type AdrRecord,
  type DocEntry,
  type DocFile,
  type DocHit,
  type DocNode,
  type DocsIndex
} from '@shared/documents'
import type { Project } from '@shared/types'
import { AgentHandoff } from '../components/AgentHandoff'
import { useCode } from '../components/code/store'
import { SideResizer, usePaneWidth } from '../components/SideResizer'
import { Empty, Spinner } from '../components/ui'
import { api } from '../lib/api'
import { DocMarkdown, type DocContext } from '../lib/doc-render'
import { useStampWatch } from '../lib/stamp-watch'
import { useApp } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'

type Load<T> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; value: T }
type Selection = { kind: 'file'; path: string; anchor?: string } | { kind: 'adrs' }

interface Row {
  key: string
  depth: number
  label: string
  hint?: string
  kind: 'file' | 'dir' | 'adrs'
  path: string
  icon: 'readme' | 'changelog' | 'adrs' | 'file' | 'dir'
  parent?: string
}

const FILE_ERROR: Record<NonNullable<DocFile['error']>, string> = {
  'too-large': 'Plik jest za duży, by go pokazać (ponad 2 MB). Otwórz go w widoku Kod.',
  encoding: 'Plik nie jest zapisany w UTF-8, więc nie jest pokazywany.',
  unreadable: 'Nie udało się odczytać pliku.'
}

function scrollToHeading(id: string): void {
  const target = document.querySelector<HTMLElement>(`.docs-body #${CSS.escape(`doc-${id}`)}`)
  target?.scrollIntoView({ block: 'start' })
  target?.focus({ preventScroll: true })
}

const isDoc = (path: string) => DOC_EXT.test(path) || /^(readme|changelog|changes|history)$/i.test(fileName(path))

function firstSelection(index: DocsIndex): Selection | undefined {
  const first = index.readme ?? index.changelog ?? index.files.find((f) => f.kind === 'doc')
  if (first) return { kind: 'file', path: first.path }
  return index.adrs.length ? { kind: 'adrs' } : undefined
}

function ancestors(path: string): string[] {
  const parts = path.split('/')
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'))
}

function rowsOf(index: DocsIndex, open: Set<string>): Row[] {
  const rows: Row[] = []
  if (index.readme)
    rows.push({
      key: index.readme.path,
      depth: 1,
      label: 'README',
      hint: index.readme.title,
      kind: 'file',
      path: index.readme.path,
      icon: 'readme'
    })
  if (index.changelog)
    rows.push({
      key: index.changelog.path,
      depth: 1,
      label: 'Changelog',
      hint: index.changelog.title,
      kind: 'file',
      path: index.changelog.path,
      icon: 'changelog'
    })
  if (index.adrs.length)
    rows.push({
      key: ':adrs',
      depth: 1,
      label: `Decyzje (ADR): ${index.adrs.length}`,
      kind: 'adrs',
      path: '',
      icon: 'adrs'
    })
  const walk = (nodes: DocNode[], depth: number, parent: string) => {
    for (const n of nodes) {
      if (n.dir) {
        rows.push({ key: n.path, depth, label: n.name, kind: 'dir', path: n.path, icon: 'dir', parent })
        if (open.has(n.path)) walk(n.children ?? [], depth + 1, n.path)
      } else
        rows.push({
          key: n.path,
          depth,
          label: n.name,
          hint: n.title,
          kind: 'file',
          path: n.path,
          icon: 'file',
          parent
        })
    }
  }
  for (const tree of index.trees) {
    rows.push({ key: tree.root, depth: 1, label: `${tree.root}/`, kind: 'dir', path: tree.root, icon: 'dir' })
    if (open.has(tree.root)) walk(tree.nodes, 2, tree.root)
  }
  return rows
}

const ICONS = {
  readme: BookOpen,
  changelog: ScrollText,
  adrs: Scale,
  file: FileText,
  dir: Folder
}

function DocTree({
  index,
  selection,
  open,
  onToggle,
  onChoose
}: {
  index: DocsIndex
  selection?: Selection
  open: Set<string>
  onToggle: (path: string, to?: boolean) => void
  onChoose: (s: Selection) => void
}) {
  const rows = useMemo(() => rowsOf(index, open), [index, open])
  const selectedKey = selection?.kind === 'adrs' ? ':adrs' : selection?.path
  const [focusKey, setFocusKey] = useState<string>()
  const active = rows.some((r) => r.key === focusKey)
    ? focusKey
    : (rows.find((r) => r.key === selectedKey) ?? rows[0])?.key
  const tree = useRef<HTMLUListElement>(null)
  const focusRow = (key: string | undefined) => {
    if (!key) return
    setFocusKey(key)
    requestAnimationFrame(() => tree.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus())
  }
  const activate = (row: Row) => {
    if (row.kind === 'dir') onToggle(row.path)
    else onChoose(row.kind === 'adrs' ? { kind: 'adrs' } : { kind: 'file', path: row.path })
  }
  const onKey = (e: React.KeyboardEvent) => {
    const at = rows.findIndex((r) => r.key === active)
    const row = rows[at]
    if (!row) return
    const move = (i: number) => focusRow(rows[Math.max(0, Math.min(rows.length - 1, i))]?.key)
    switch (e.key) {
      case 'ArrowDown':
        move(at + 1)
        break
      case 'ArrowUp':
        move(at - 1)
        break
      case 'Home':
        move(0)
        break
      case 'End':
        move(rows.length - 1)
        break
      case 'ArrowRight':
        if (row.kind === 'dir' && !open.has(row.path)) onToggle(row.path, true)
        else if (row.kind === 'dir') move(at + 1)
        break
      case 'ArrowLeft':
        if (row.kind === 'dir' && open.has(row.path)) onToggle(row.path, false)
        else if (row.parent) focusRow(row.parent)
        break
      case 'Enter':
      case ' ':
        activate(row)
        break
      default:
        return
    }
    e.preventDefault()
  }
  return (
    <ul className="docs-tree" role="tree" aria-label="Pliki dokumentacji" ref={tree}>
      {rows.map((r) => {
        const Icon = r.kind === 'dir' && open.has(r.path) ? FolderOpen : ICONS[r.icon]
        const selected = r.key === selectedKey
        return (
          <li
            key={r.key}
            data-key={r.key}
            role="treeitem"
            aria-level={r.depth}
            aria-selected={selected}
            aria-expanded={r.kind === 'dir' ? open.has(r.path) : undefined}
            tabIndex={r.key === active ? 0 : -1}
            className={`docs-row ${selected ? 'active' : ''}`}
            style={{ paddingInlineStart: 6 + (r.depth - 1) * 14 }}
            title={
              r.icon === 'file' || r.icon === 'dir'
                ? r.hint && r.hint !== r.label
                  ? `${r.hint} · ${r.path}`
                  : r.path
                : undefined
            }
            translate={r.icon === 'file' || r.icon === 'dir' ? 'no' : undefined}
            onFocus={() => setFocusKey(r.key)}
            onClick={() => activate(r)}
            onKeyDown={onKey}
          >
            {r.kind === 'dir' ? (
              <ChevronRight className={`docs-chevron ${open.has(r.path) ? 'open' : ''}`} size={13} aria-hidden="true" />
            ) : (
              <span className="docs-chevron" aria-hidden="true" />
            )}
            <Icon size={14} aria-hidden="true" />
            <span className="docs-row-label">{r.label}</span>
          </li>
        )
      })}
    </ul>
  )
}

function AdrTable({ adrs, onOpen }: { adrs: AdrRecord[]; onOpen: (path: string) => void }) {
  return (
    <div className="docs-page">
      <h2 className="docs-title">Decyzje (ADR)</h2>
      <p className="small muted">
        Pliki Markdown z folderu adr. Numer, tytuł, status i datę widok czyta z nagłówka pliku (front matter) albo z
        jego treści.
      </p>
      <table className="table docs-adrs">
        <thead>
          <tr>
            <th scope="col">Nr</th>
            <th scope="col">Tytuł</th>
            <th scope="col">Status</th>
            <th scope="col">Data</th>
          </tr>
        </thead>
        <tbody>
          {adrs.map((a) => (
            <tr key={a.path}>
              <td className="mono">{a.number || '—'}</td>
              <td>
                <button className="docs-link-button" onClick={() => onOpen(a.path)} title={a.path} translate="no">
                  {a.title}
                </button>
              </td>
              <td>
                {a.status ? (
                  <span className="badge" translate="no">
                    {a.status}
                  </span>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
              <td className="mono">{a.date || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Documents() {
  const project = useApp((s) => s.projects.find((p) => p.id === s.projectId))
  if (!project)
    return (
      <div className="view">
        <Empty
          icon={<BookOpen />}
          title="Wybierz projekt"
          text="Dokumenty pokazują README, changelog i dokumentację projektu. Wybierz albo dodaj projekt na górnym pasku."
        />
      </div>
    )
  return <DocsBody key={project.id} project={project} />
}

function DocsBody({ project }: { project: Project }) {
  const { setView, toast } = useApp()
  const projectId = project.id
  const [index, setIndex] = useState<Load<DocsIndex>>({ status: 'loading' })
  const [picked, setPicked] = useState<Selection>()
  const sidePane = usePaneWidth('skribly.documents.side', 280, 200, 600)
  const [doc, setDoc] = useState<{ path: string; load: Load<DocFile> }>()
  const [open, setOpen] = useState<Set<string>>(() => new Set(['.docs', 'docs']))
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<{ query: string; load: Load<DocHit[]> }>()
  const [handoff, setHandoff] = useState<DocEntry>()
  const results = useRef<HTMLUListElement>(null)
  const article = useRef<HTMLElement>(null)
  const pendingAnchor = useRef('')
  const searchId = useId()

  const ready = index.status === 'ready' ? index.value : undefined
  const selection = picked ?? (ready ? firstSelection(ready) : undefined)
  const path = selection?.kind === 'file' ? selection.path : ''
  const entry = ready?.files.find((f) => f.path === path)

  const readIndex = () =>
    api.docsIndex(projectId).then(
      (value) => setIndex({ status: 'ready', value }),
      (error: Error) => setIndex({ status: 'error', error: error.message })
    )
  const readDoc = (p: string) =>
    api.docsRead(projectId, p).then(
      (value) => setDoc({ path: p, load: { status: 'ready', value } }),
      (error: Error) => setDoc({ path: p, load: { status: 'error', error: error.message } })
    )

  useEffect(() => {
    let alive = true
    api.docsIndex(projectId).then(
      (value) => alive && setIndex({ status: 'ready', value }),
      (error: Error) => alive && setIndex({ status: 'error', error: error.message })
    )
    return () => {
      alive = false
    }
  }, [projectId])

  useEffect(() => {
    if (!path) return undefined
    let alive = true
    api.docsRead(projectId, path).then(
      (value) => alive && setDoc({ path, load: { status: 'ready', value } }),
      (error: Error) => alive && setDoc({ path, load: { status: 'error', error: error.message } })
    )
    return () => {
      alive = false
    }
  }, [projectId, path])

  const q = query.trim()
  useEffect(() => {
    if (!q) return undefined
    let alive = true
    const timer = setTimeout(() => {
      api.docsSearch(projectId, q).then(
        (value) => alive && setHits({ query: q, load: { status: 'ready', value } }),
        (error: Error) => alive && setHits({ query: q, load: { status: 'error', error: error.message } })
      )
    }, 220)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [projectId, q])

  useStampWatch(
    projectId,
    () => api.docsStamp(projectId),
    () => {
      void readIndex()
      if (path) void readDoc(path)
    }
  )

  const shown = doc && doc.path === path ? doc.load : undefined
  useEffect(() => {
    const id = pendingAnchor.current
    if (!id || shown?.status !== 'ready') return
    pendingAnchor.current = ''
    scrollToHeading(id)
  }, [shown])

  const choose = (s: Selection) => {
    if (s.kind === 'file') {
      pendingAnchor.current = s.anchor ? slugify(s.anchor) : ''
      setOpen((prev) => {
        const next = new Set(prev)
        for (const a of ancestors(s.path)) next.add(a)
        return next
      })
    }
    setPicked(s)
  }
  const openInCode = (p: string, line?: number) => {
    const code = useCode.getState()
    code.load(projectId)
    code.openFile(p, line ? { line, col: 1 } : undefined)
    setView('code')
  }
  const copyPath = (p: string) =>
    void navigator.clipboard.writeText(p).then(
      () => toast('ok', 'Skopiowano ścieżkę.'),
      () => toast('error', 'Nie udało się skopiować.')
    )

  const ctx = useMemo<DocContext>(
    () => ({
      from: path,
      onFile: (target, anchor) => {
        if (target === path && anchor) {
          scrollToHeading(slugify(anchor))
        } else if (isDoc(target)) {
          pendingAnchor.current = anchor ? slugify(anchor) : ''
          setOpen((prev) => new Set([...prev, ...ancestors(target)]))
          setPicked({ kind: 'file', path: target, anchor })
        } else {
          const code = useCode.getState()
          code.load(projectId)
          code.openFile(target)
          useApp.getState().setView('code')
        }
      },
      onAnchor: (id) => scrollToHeading(id),
      onExternal: (url) => void api.openExternal(url),
      loadImage: (src) => api.docsAsset(projectId, path, src)
    }),
    [projectId, path]
  )

  const onResultsKey = (e: React.KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !results.current) return
    const rows = [...results.current.querySelectorAll<HTMLButtonElement>('[data-row]')]
    if (!rows.length) return
    const at = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? rows.length - 1
          : Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
    e.preventDefault()
    rows[next].focus()
  }

  if (index.status === 'loading')
    return (
      <div className="view">
        <output className="empty">
          <Spinner />
          <span>Wczytywanie dokumentacji…</span>
        </output>
      </div>
    )
  if (index.status === 'error')
    return (
      <div className="view">
        <Empty icon={<AlertTriangle />} title="Nie udało się wczytać dokumentacji" text={index.error}>
          <Button onPress={() => (setIndex({ status: 'loading' }), void readIndex())}>
            <RefreshCw aria-hidden="true" /> Spróbuj ponownie
          </Button>
        </Empty>
      </div>
    )
  const value = index.value
  if (!value.files.length)
    return (
      <div className="view">
        <Empty
          icon={<BookOpen />}
          title="Brak dokumentacji"
          text="Dokumenty pokazują README i changelog projektu, foldery .docs/ i docs/ oraz decyzje z folderu adr. Dodaj do projektu README.md albo folder .docs/ z plikami Markdown, a pojawią się tutaj."
        >
          <Button variant="outline" onPress={() => void readIndex()}>
            <RefreshCw aria-hidden="true" /> Odśwież
          </Button>
        </Empty>
      </div>
    )

  const searching = Boolean(q)
  const current = hits && hits.query === q ? hits.load : undefined
  const title = selection?.kind === 'adrs' ? 'Decyzje (ADR)' : (entry?.title ?? fileName(path))

  return (
    <div className="view flush docs-view">
      <div className="split docs-split" style={{ '--pane-width': `${sidePane.width}px` } as React.CSSProperties}>
        <aside className="pane side docs-side" aria-label="Dokumentacja projektu">
          <div className="docs-side-head">
            <h1 className="docs-h1">Dokumenty</h1>
            <IconButton label="Odśwież dokumenty" size="sm" onPress={() => void readIndex()}>
              <RefreshCw aria-hidden="true" />
            </IconButton>
          </div>
          <div className="docs-search">
            <Search size={14} aria-hidden="true" />
            <Input
              id={searchId}

              type="search"
              placeholder="Szukaj w dokumentach"
              aria-label="Szukaj w tytułach i treści dokumentów"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation()
                  setQuery('')
                }
                if (e.key === 'ArrowDown' && searching) {
                  e.preventDefault()
                  results.current?.querySelector<HTMLButtonElement>('[data-row]')?.focus()
                }
              }}
            />
          </div>
          <DocTree
            index={value}
            selection={selection}
            open={open}
            onToggle={(p, to) =>
              setOpen((prev) => {
                const next = new Set(prev)
                if (to ?? !next.has(p)) next.add(p)
                else next.delete(p)
                return next
              })
            }
            onChoose={(s) => (setQuery(''), choose(s))}
          />
          {value.truncated && (
            <p className="small docs-warn">
              <AlertTriangle size={13} aria-hidden="true" /> Dokumentacja jest bardzo duża — pokazano część plików.
            </p>
          )}
        </aside>

        <section
          className="pane docs-main"
          aria-label={searching ? 'Wyniki wyszukiwania' : selection?.kind === 'adrs' ? 'Decyzje (ADR)' : undefined}
          aria-labelledby={searching || selection?.kind === 'adrs' ? undefined : `${searchId}-doc`}
        >
          {searching ? (
            <div className="docs-page">
              <h2 className="docs-title">Wyniki wyszukiwania</h2>
              {!current || current.status === 'loading' ? (
                <output className="empty">
                  <Spinner />
                  <span>Szukanie…</span>
                </output>
              ) : current.status === 'error' ? (
                <p className="docs-warn" role="alert">
                  <AlertTriangle size={14} aria-hidden="true" /> {current.error}
                </p>
              ) : !current.value.length ? (
                <p className="muted">Nic nie pasuje do wyszukiwania w tytułach ani w treści dokumentów.</p>
              ) : (
                <div role="presentation" onKeyDown={onResultsKey}>
                  <output className="sr-only" aria-live="polite">{`Znaleziono: ${current.value.length}`}</output>
                  <ul className="docs-hits" ref={results} aria-label="Wyniki wyszukiwania">
                    {current.value.map((h, n) => (
                      <li key={`${h.path}:${h.line}:${h.inTitle}`}>
                        <button
                          data-row
                          className="docs-hit"
                          onClick={() => (setQuery(''), choose({ kind: 'file', path: h.path }))}
                        >
                          <span className="docs-hit-title">
                            <span translate="no" id={`${searchId}-h${n}`}>
                              {h.title}
                            </span>{' '}
                            {h.inTitle && <span className="badge">tytuł</span>}
                          </span>
                          <span className="docs-hit-path" translate="no">
                            {h.inTitle ? h.path : `${h.path}:${h.line}`}
                          </span>
                          {!h.inTitle && (
                            <span className="docs-hit-text" translate="no">
                              {h.snippet}
                            </span>
                          )}
                        </button>
                        <IconButton
                          label="Otwórz w widoku Kod"
                          size="sm"
                          onPress={() => openInCode(h.path, h.line)}

                          aria-describedby={`${searchId}-h${n}`}
                        >
                          <Code2 aria-hidden="true" />
                        </IconButton>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : selection?.kind === 'adrs' ? (
            <AdrTable adrs={value.adrs} onOpen={(p) => choose({ kind: 'file', path: p })} />
          ) : (
            <>
              <div className="docs-bar">
                <div className="docs-bar-title">
                  <strong className="docs-bar-name" id={`${searchId}-doc`} translate="no">
                    {title}
                  </strong>
                  <code className="docs-bar-path">{path}</code>
                </div>
                <div className="docs-actions">
                  <Button variant="outline" size="sm" onPress={() => openInCode(path)}>
                    <Code2 aria-hidden="true" /> Otwórz w widoku Kod
                  </Button>
                  <Button variant="outline" size="sm" onPress={() => copyPath(path)}>
                    <Copy aria-hidden="true" /> Kopiuj ścieżkę
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => setHandoff(entry ?? { path, title: fileName(path), kind: 'doc' })}
                  >
                    <Bot aria-hidden="true" /> Przekaż agentowi
                  </Button>
                </div>
              </div>
              {!shown || shown.status === 'loading' ? (
                <output className="empty">
                  <Spinner />
                  <span>Wczytywanie pliku…</span>
                </output>
              ) : shown.status === 'error' || shown.value.error ? (
                <div className="docs-page">
                  <p className="docs-warn" role="alert">
                    <AlertTriangle size={14} aria-hidden="true" />{' '}
                    {shown.status === 'error' ? shown.error : FILE_ERROR[shown.value.error ?? 'unreadable']}
                  </p>
                </div>
              ) : (
                <article className="markdown docs-page docs-body" ref={article} aria-label={title}>
                  {entry?.kind === 'changelog' && (
                    <p className="small muted docs-note">Część „Unreleased” jest pokazana na początku.</p>
                  )}
                  <DocMarkdown
                    text={
                      entry?.kind === 'changelog' ? unreleasedFirst(shown.value.text ?? '') : (shown.value.text ?? '')
                    }
                    ctx={ctx}
                  />
                </article>
              )}
            </>
          )}
        </section>
        <SideResizer pane={sidePane} />
      </div>
      {handoff && (
        <AgentHandoff
          title="Przekaż dokument agentowi"
          subject={handoff.path}
          prompt={docPrompt(handoff.path, handoff.title)}
          sessionTitle={`Dokument: ${fileName(handoff.path)}`}
          onClose={() => setHandoff(undefined)}
        />
      )}
    </div>
  )
}
