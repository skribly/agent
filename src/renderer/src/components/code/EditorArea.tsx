/*
 * Coordinates editor tabs, file loading, diffs, history, and agent actions.
 * It is used by the code view to present and edit project files while tracking disk changes.
 *
 * Editor area: tabs, path breadcrumbs, a banner for changes on disk, editor, diff and history, and the
 * status bar. Saving keeps the version from the moment of saving, then takes a fresh stat so our own save
 * does not look like an outside change. A disk check reloads silently when there are no local edits and
 * shows the banner when there are. Tab contents load on first show, since tabs restored from a previous
 * session are lazy. The diff is always fresh. The preview of agent changes checks the active file every 2 s
 * while the window has focus, and at once on return to the window. A jump to a place (search result, :line)
 * happens after the model loads. A Markdown or HTML file opened from the file tree starts as a rendered preview, with a
 * switch to the source on the tab. The HTML preview is sandboxed and runs no script unless the person allows it, and
 * never with the app's origin.
 */

import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  File,
  FileCode2,
  GitCommitHorizontal,
  GitCompare,
  History,
  ListChecks,
  Minus,
  Plus,
  Save,
  Undo2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { GitCommit, Project } from '@shared/types'
import { api } from '../../lib/api'
import { formatShortcut } from '../../lib/shortcuts'
import { isMarkdownFile } from '@shared/markdown-preview'
import { htmlSandbox, isHtmlFile } from '@shared/html-preview'
import { filePreviewKind } from '@shared/file-preview'
import { attempt } from '../../store/app'
import { CommitDiffTab } from './CommitFiles'
import { DiffReview } from './DiffReview'
import { GitGraph } from '../GitGraph'
import { Empty, Markdown, Spinner } from '../ui'
import { ensureModel, getEditor, getModel, isDirty, markSaved, replaceContent, versionOf } from './models'
import { MonacoEditor, revealIn } from './MonacoEditor'
import { ACTIONS, crumbs, type AgentAction } from './prompt'
import { QUOTE_KEYS, QUOTE_LABEL, quoteLines } from './quote'
import { ReviewPage } from './ReviewPage'
import { useCode, type Tab } from './store'
import { Button, IconButton } from '@skribly/ui/actions'
import { DropdownMenu, MenuItem, Tooltip } from '@skribly/ui/overlays'

const LANG_LABEL: Record<string, string> = {
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  plaintext: 'Tekst',
  markdown: 'Markdown',
  json: 'JSON',
  css: 'CSS',
  scss: 'SCSS',
  html: 'HTML',
  python: 'Python',
  shell: 'Shell',
  yaml: 'YAML'
}

const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1)

export async function saveFileTab(projectId: string, path: string): Promise<void> {
  const model = getModel(projectId, path)
  if (!model) return
  const version = versionOf(projectId, path)
  await api.fileWrite(projectId, path, model.getValue())
  markSaved(projectId, path, version)
  const st = await api.fileStat(projectId, path).catch(() => undefined)
  const { tabs, patch } = useCode.getState()
  const tab = tabs.find((t) => t.kind === 'file' && t.path === path)
  if (tab) patch(tab.id, { stat: st, external: undefined })
}

async function checkDisk(projectId: string, path: string): Promise<void> {
  const find = () =>
    useCode.getState().tabs.find((t) => t.kind === 'file' && t.path === path) as
      Extract<Tab, { kind: 'file' }> | undefined
  const before = find()
  if (!before || !before.loaded || before.tooLarge || before.external === 'changed') return
  const st = await api.fileStat(projectId, path).catch(() => undefined)
  if (st === undefined || useCode.getState().projectId !== projectId) return
  const tab = find()
  if (!tab) return
  const patch = (p: Partial<Tab>) => useCode.getState().patch(tab.id, p)
  if (st === null) return void (tab.external !== 'deleted' && patch({ external: 'deleted' }))
  if (tab.stat && tab.stat.mtimeMs === st.mtimeMs && tab.stat.size === st.size)
    return void (tab.external && patch({ external: undefined }))
  const r = await api.fileRead(projectId, path).catch(() => undefined)
  const model = getModel(projectId, path)
  if (!r || !model || r.tooLarge) return
  if (model.getValue() === r.content) return patch({ stat: st, external: undefined })
  if (!isDirty(projectId, path)) {
    replaceContent(projectId, path, r.content)
    patch({ stat: st, external: undefined })
  } else patch({ external: 'changed' })
}

export function EditorArea({
  project,
  log,
  selectedCommit,
  onSelectCommit,
  onRevealDir,
  onStage,
  onDiscard,
  onCloseTab
}: {
  project: Project
  log: GitCommit[]
  selectedCommit?: GitCommit
  onSelectCommit: (c: GitCommit) => void
  onRevealDir: (dir: string) => void
  onStage: (path: string, add: boolean) => Promise<unknown>
  onDiscard: (path: string) => void
  onCloseTab: (id: string) => void
}) {
  const projectId = project.id
  const { tabs, active, reveal, cursor, activate, patch, set } = useCode()
  const tab = tabs.find((t) => t.id === active)
  const model = tab?.kind === 'file' && tab.loaded && !tab.tooLarge ? getModel(projectId, tab.path) || null : null
  const media = tab?.kind === 'file' ? filePreviewKind(tab.path) : undefined
  const mediaPath = tab?.kind === 'file' ? tab.path : ''
  const [mediaPreview, setMediaPreview] = useState<{
    path: string
    url?: string
    tooLarge?: boolean
    missing?: boolean
  }>()
  useEffect(() => {
    if (!media || !mediaPath) return undefined
    let alive = true
    api.filePreview(projectId, mediaPath).then(
      (result) => {
        if (!alive) return
        if (!result) setMediaPreview({ path: mediaPath, missing: true })
        else if ('tooLarge' in result) setMediaPreview({ path: mediaPath, tooLarge: true })
        else if (result.kind === 'pdf') {
          const comma = result.url.indexOf(',')
          const binary = atob(result.url.slice(comma + 1))
          const bytes = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
          setMediaPreview({
            path: mediaPath,
            url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
          })
        } else setMediaPreview({ path: mediaPath, url: result.url })
        return undefined
      },
      () => {
        if (alive) setMediaPreview({ path: mediaPath, missing: true })
        return undefined
      }
    )
    return () => {
      alive = false
    }
  }, [media, mediaPath, projectId])
  const mediaShown = media && mediaPreview?.path === mediaPath ? mediaPreview : undefined
  const blobUrl = mediaPreview?.url?.startsWith('blob:') ? mediaPreview.url : undefined
  useEffect(() => {
    if (!blobUrl) return undefined
    return () => URL.revokeObjectURL(blobUrl)
  }, [blobUrl])

  useEffect(() => {
    if (!tab || tab.kind !== 'file' || tab.loaded) return
    let alive = true
    const existing = getModel(projectId, tab.path)
    if (existing) {
      patch(tab.id, {
        loaded: true,
        language: existing.getLanguageId(),
        dirty: isDirty(projectId, tab.path),
        stat: undefined
      })
      return
    }
    void (async () => {
      try {
        const [r, st] = await Promise.all([api.fileRead(projectId, tab.path), api.fileStat(projectId, tab.path)])
        if (!alive) return
        if (!r.tooLarge) ensureModel(projectId, tab.path, r.content, r.language)
        patch(tab.id, { loaded: true, language: r.language, tooLarge: r.tooLarge, stat: st, dirty: false })
      } catch {
        if (alive) patch(tab.id, { loaded: true, tooLarge: false, external: 'deleted' })
      }
    })()
    return () => {
      alive = false
    }
  }, [tab, projectId, patch])

  useEffect(() => {
    if (!tab || tab.kind !== 'diff' || tab.data) return
    let alive = true
    void attempt(async () => {
      const d = await api.gitDiff(projectId, tab.path, tab.staged)
      if (alive) patch(tab.id, { data: d })
    })
    return () => {
      alive = false
    }
  }, [tab, projectId, patch])

  useEffect(() => {
    if (!tab || tab.kind !== 'commit' || tab.data) return
    let alive = true
    void attempt(async () => {
      const d = await api.gitCommitDiff(projectId, tab.hash, tab.path, tab.from)
      if (alive) patch(tab.id, { data: d })
    })
    return () => {
      alive = false
    }
  }, [tab, projectId, patch])

  const activePath = tab?.kind === 'file' && tab.loaded ? tab.path : undefined
  useEffect(() => {
    if (!activePath) return
    const tick = () => {
      if (document.hasFocus() && !document.hidden) void checkDisk(projectId, activePath)
    }
    tick()
    const timer = setInterval(tick, 2000)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [activePath, projectId])

  useEffect(() => {
    const editor = getEditor()
    if (!reveal || !model || !editor || tab?.kind !== 'file' || tab.path !== reveal.path || editor.getModel() !== model)
      return
    revealIn(editor, reveal.line, reveal.col, reveal.len)
    set({ reveal: undefined })
  }, [reveal, model, tab, set])

  const agent = useCallback(
    (action: AgentAction) => {
      const { tabs: all, active: act } = useCode.getState()
      const t = all.find((x) => x.id === act)
      const editor = getEditor()
      const m = editor?.getModel()
      if (!t || t.kind !== 'file' || !editor || !m) return
      const sel = editor.getSelection()
      const whole = !sel || sel.isEmpty()
      const endLine = whole
        ? m.getLineCount()
        : sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber
          ? sel.endLineNumber - 1
          : sel.endLineNumber
      useCode.getState().set({
        agentRequest: {
          action,
          path: t.path,
          startLine: whole ? 1 : sel.startLineNumber,
          endLine,
          code: whole ? m.getValue() : m.getValueInRange(sel),
          language: m.getLanguageId(),
          dirty: isDirty(projectId, t.path),
          wholeFile: whole
        }
      })
    },
    [projectId]
  )

  const quote = useCallback(() => {
    const { tabs: all, active: act } = useCode.getState()
    const t = all.find((x) => x.id === act)
    if (t?.kind === 'file') quoteLines(getEditor(), t.path, { unsaved: isDirty(projectId, t.path) })
  }, [projectId])

  const names = useMemo(() => {
    const count = new Map<string, number>()
    for (const t of tabs)
      if (t.kind === 'file' || t.kind === 'diff' || t.kind === 'commit')
        count.set(baseName(t.path), (count.get(baseName(t.path)) || 0) + 1)
    return count
  }, [tabs])

  const tabLabel = (t: Tab) => {
    if (t.kind === 'history') return { icon: <History />, name: 'Historia', hint: '' }
    if (t.kind === 'review') return { icon: <ListChecks />, name: 'Przegląd zmian', hint: '' }
    const name = baseName(t.path)
    const dir = t.path.slice(0, Math.max(0, t.path.lastIndexOf('/')))
    const hint = (names.get(name) || 0) > 1 ? dir.split('/').pop() || '' : ''
    if (t.kind === 'commit') return { icon: <GitCommitHorizontal />, name: `${name} (${t.hash.slice(0, 7)})`, hint }
    return t.kind === 'diff'
      ? { icon: <GitCompare />, name: `${name} (${t.staged ? 'indeks' : 'zmiany'})`, hint }
      : { icon: <FileCode2 />, name, hint }
  }

  const reload = (path: string) =>
    attempt(async () => {
      const [r, st] = await Promise.all([api.fileRead(projectId, path), api.fileStat(projectId, path)])
      if (getModel(projectId, path)) replaceContent(projectId, path, r.content)
      if (tab) patch(tab.id, { stat: st, external: undefined })
    })
  const keepMine = () =>
    attempt(async () => {
      if (!tab || tab.kind !== 'file') return
      patch(tab.id, { stat: await api.fileStat(projectId, tab.path), external: undefined })
    })

  return (
    <div className="pane editor-area" style={{ display: 'flex', flexDirection: 'column' }}>
      {tabs.length > 0 && (
        <div className="etabs" role="tablist" aria-label="Otwarte pliki">
          {tabs.map((t) => {
            const l = tabLabel(t)
            const dirty = t.kind === 'file' && t.dirty
            return (
              <div
                key={t.id}
                role="tab"
                tabIndex={0}
                aria-selected={t.id === active}
                className={`etab ${t.id === active ? 'active' : ''} ${dirty ? 'dirty' : ''}`}
                title={t.kind === 'history' ? 'Historia gita' : t.kind === 'review' ? 'Przegląd zmian' : t.path}
                onClick={() => activate(t.id)}
                onKeyDown={(e) => e.key === 'Enter' && activate(t.id)}
                onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                onAuxClick={(e) => e.button === 1 && (e.preventDefault(), onCloseTab(t.id))}
              >
                {l.icon}
                <span className="ellipsis">{l.name}</span>
                {l.hint && <span className="muted tiny">{l.hint}</span>}
                <button
                  className="x"
                  aria-label={`Zamknij ${l.name}`}
                  title={`Zamknij (${formatShortcut('mod+w')})`}
                  onClick={(e) => (e.stopPropagation(), onCloseTab(t.id))}
                >
                  {dirty ? <span className="dirty-dot" /> : <X size={13} />}
                </button>
              </div>
            )
          })}
        </div>
      )}

      {tab && (tab.kind === 'file' || tab.kind === 'diff' || tab.kind === 'commit') && (
        <div className="crumbs-bar">
          <nav className="crumbs grow" aria-label="Ścieżka pliku">
            {crumbs(tab.path).map((c, i, all) => (
              <span key={c.path} className="row" style={{ gap: 2 }}>
                {i > 0 && <ChevronRight size={12} className="muted" />}
                {i < all.length - 1 ? (
                  <button className="crumb" onClick={() => onRevealDir(c.path)} title="Pokaż w drzewie plików">
                    {c.name}
                  </button>
                ) : (
                  <span className="crumb last">
                    {c.name}
                    {tab.kind === 'diff' && (
                      <span className="badge" style={{ marginInlineStart: 6 }}>
                        {tab.staged ? 'HEAD → indeks' : 'indeks → dysk'}
                      </span>
                    )}
                    {tab.kind === 'commit' && (
                      <span className="badge" style={{ marginInlineStart: 6 }}>
                        {`commit ${tab.hash.slice(0, 7)}`}
                      </span>
                    )}
                  </span>
                )}
              </span>
            ))}
          </nav>
          {tab.kind === 'file' && (
            <>
              <DropdownMenu
                placement="bottom start"
                trigger={
                  <Tooltip
                    content={`Wyślij zaznaczenie (albo cały plik) do agenta · ${formatShortcut('mod+shift+i')} — zapytaj`}
                  >
                    <Button variant="outline" size="sm" isDisabled={!model}>
                      <Bot /> Agent <ChevronDown />
                    </Button>
                  </Tooltip>
                }
              >
                {ACTIONS.map((a) => (
                  <MenuItem key={a.id} id={a.id} description={a.hint} onAction={() => agent(a.id)}>
                    {a.label}
                  </MenuItem>
                ))}
                <MenuItem
                  id="quote"
                  description={`Wstaw zaznaczone linie do czatu projektu (${formatShortcut(QUOTE_KEYS)})`}
                  onAction={quote}
                >
                  {QUOTE_LABEL}
                </MenuItem>
              </DropdownMenu>
              <IconButton
                label="Otwórz w zewnętrznym edytorze"
                variant="outline"
                size="sm"

                onPress={() => void attempt(() => api.openInEditor(`${project.path}/${tab.path}`))}
              >
                <ExternalLink />
              </IconButton>
              {(isMarkdownFile(tab.path) || isHtmlFile(tab.path)) && (
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => useCode.getState().patch(tab.id, { preview: !tab.preview })}
                >
                  {tab.preview ? 'Źródło' : 'Podgląd'}
                </Button>
              )}
              {isHtmlFile(tab.path) && tab.preview && (
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => useCode.getState().patch(tab.id, { scripts: !tab.scripts })}
                >
                  {tab.scripts ? 'Wyłącz skrypty' : 'Zezwól na skrypty'}
                </Button>
              )}
              <Tooltip content={`Zapisz (${formatShortcut('mod+s')})`}>
                <Button
                  size="sm"
                  isDisabled={!tab.dirty || tab.tooLarge}
                  onPress={() => void attempt(() => saveFileTab(projectId, tab.path))}
                >
                  <Save /> Zapisz
                </Button>
              </Tooltip>
            </>
          )}
          {tab.kind === 'diff' && (
            <>
              <Button variant="outline" size="sm" onPress={() => useCode.getState().openFile(tab.path)}>
                Edytuj
              </Button>
              {!tab.staged && (
                <Tooltip content="Przywróć plik do stanu z indeksu">
                  <Button variant="danger" size="sm" onPress={() => onDiscard(tab.path)}>
                    <Undo2 /> Odrzuć zmiany
                  </Button>
                </Tooltip>
              )}
              <Button
                variant="outline"
                size="sm"
                onPress={() => void onStage(tab.path, !tab.staged).then(() => onCloseTab(tab.id))}
              >
                {tab.staged ? (
                  <>
                    <Minus /> Wycofaj
                  </>
                ) : (
                  <>
                    <Plus /> Dodaj
                  </>
                )}
              </Button>
            </>
          )}
        </div>
      )}

      {tab?.kind === 'file' && tab.external === 'changed' && (
        <div className="banner warn" role="alert">
          <AlertTriangle size={14} />{' '}
          <span className="grow">Plik zmieniony na dysku (np. przez agenta), a w edytorze są niezapisane zmiany.</span>
          <Button variant="outline" size="sm" onPress={() => void reload(tab.path)}>
            Przeładuj
          </Button>
          <Button variant="ghost" size="sm" onPress={() => void keepMine()}>
            Zostaw moje
          </Button>
        </div>
      )}
      {tab?.kind === 'file' && tab.external === 'deleted' && (
        <div className="banner danger" role="alert">
          <AlertTriangle size={14} />{' '}
          <span className="grow">Pliku nie ma już na dysku.{tab.dirty ? ' Zapisz, żeby go odtworzyć.' : ''}</span>
          <Button variant="ghost" size="sm" onPress={() => onCloseTab(tab.id)}>
            Zamknij kartę
          </Button>
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            visibility: model && !(tab?.kind === 'file' && tab.preview) ? 'visible' : 'hidden'
          }}
        >
          <MonacoEditor model={model} onAgent={agent} onQuote={quote} />
        </div>
        {tab?.kind === 'file' &&
          tab.preview &&
          tab.loaded &&
          !tab.tooLarge &&
          tab.external !== 'deleted' &&
          (isHtmlFile(tab.path) ? (
            <iframe
              className="html-preview"
              title="Podgląd HTML"
              sandbox={htmlSandbox(Boolean(tab.scripts))}
              referrerPolicy="no-referrer"
              srcDoc={model?.getValue() ?? ''}
            />
          ) : (
            <div className="md-preview" tabIndex={0}>
              {model ? (
                <Markdown text={model.getValue()} />
              ) : (
                <div className="empty">
                  <Spinner />
                </div>
              )}
            </div>
          ))}
        {tab?.kind === 'file' && !tab.loaded && (
          <div className="empty" style={{ position: 'absolute', inset: 0 }}>
            <Spinner />
          </div>
        )}
        {tab?.kind === 'file' && media && (
          <div className="file-preview" style={{ position: 'absolute', inset: 0, background: 'var(--bg)' }}>
            {mediaShown?.url && media === 'image' && (
              <img
                src={mediaShown.url}
                alt={tab.path}
                style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
              />
            )}
            {mediaShown?.url && media === 'pdf' && (
              <iframe
                className="pdf-preview"
                sandbox=""
                title={tab.path}
                src={mediaShown.url}
                style={{ width: '100%', height: '100%', border: 0 }}
              />
            )}
            {!mediaShown && (
              <div className="empty">
                <Spinner />
              </div>
            )}
            {mediaShown && !mediaShown.url && (
              <Empty
                icon={<File />}
                title={mediaShown.tooLarge ? 'Plik jest za duży do podglądu' : 'Nie udało się pokazać pliku'}
                text="Otwórz go w swoim edytorze."
              />
            )}
          </div>
        )}
        {tab?.kind === 'file' && tab.tooLarge && !media && (
          <div style={{ position: 'absolute', inset: 0, background: 'var(--bg)' }}>
            <Empty icon={<File />} title="Plik jest za duży albo binarny" text="Otwórz go w swoim edytorze." />
          </div>
        )}
        {tab?.kind === 'diff' && (
          <div style={{ position: 'absolute', inset: 0, background: 'var(--bg)' }}>
            {tab.data ? (
              <DiffReview path={tab.path} staged={tab.staged} data={tab.data} />
            ) : (
              <div className="empty">
                <Spinner />
              </div>
            )}
          </div>
        )}
        {tab?.kind === 'commit' && (
          <div style={{ position: 'absolute', inset: 0, background: 'var(--bg)' }}>
            <CommitDiffTab tab={tab} />
          </div>
        )}
        {tab?.kind === 'review' && (
          <div style={{ position: 'absolute', inset: 0, background: 'var(--bg)' }}>
            <ReviewPage projectId={projectId} />
          </div>
        )}
        {tab?.kind === 'history' && (
          <div className="pane" style={{ position: 'absolute', inset: 0, padding: '6px 0', background: 'var(--bg)' }}>
            {log.length ? (
              <GitGraph commits={log} selected={selectedCommit?.hash} onSelect={onSelectCommit} />
            ) : (
              <Empty
                icon={<History />}
                title="Brak historii"
                text="To repozytorium nie ma jeszcze commitów. Zapisz pierwszy w panelu Zmiany po lewej."
              />
            )}
          </div>
        )}
        {!tab && (
          <section
            style={{ position: 'absolute', inset: 0, background: 'var(--bg)', overflow: 'auto' }}
            aria-label="Edytor kodu"
            tabIndex={0}
          >
            <Empty
              icon={<FileCode2 />}
              title={project.name}
              text="Otwórz plik z drzewa albo zmianę po lewej. Zaznacz kod i wyślij go agentowi (menu kontekstowe albo przycisk Agent)."
            >
              <div className="shortcuts">
                <span>
                  <kbd>{formatShortcut('mod+p')}</kbd> szybkie otwieranie
                </span>
                <span>
                  <kbd>{formatShortcut('mod+shift+f')}</kbd> szukaj w plikach
                </span>
                <span>
                  <kbd>{formatShortcut('ctrl+g')}</kbd> idź do linii
                </span>
                <span>
                  <kbd>{formatShortcut('ctrl+`')}</kbd> terminal
                </span>
                <span>
                  <kbd>{formatShortcut('mod+shift+i')}</kbd> zapytaj agenta
                </span>
              </div>
            </Empty>
          </section>
        )}
      </div>

      {tab?.kind === 'file' && model && (
        <div className="editor-status" aria-live="polite">
          {cursor && (
            <button
              className="item clickable"
              title="Idź do linii (⌃G)"
              onClick={() => (getEditor()?.focus(), getEditor()?.trigger('status', 'editor.action.gotoLine', null))}
            >
              Ln {cursor.line}, Kol {cursor.col}
              {cursor.selected ? ` (zaznaczono ${cursor.selected})` : ''}
            </button>
          )}
          <span className="grow" />
          {tab.dirty && (
            <span className="item" style={{ color: 'var(--warn)' }}>
              niezapisany
            </span>
          )}
          <span className="item">{LANG_LABEL[tab.language] || tab.language}</span>
          <span className="item">UTF-8</span>
          <span className="item">{cursor?.eol || 'LF'}</span>
        </div>
      )}
    </div>
  )
}
