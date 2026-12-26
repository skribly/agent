/*
 * Hosts the shared Monaco editor and preserves view state between file tabs.
 * It is used by the code view to edit models and expose agent actions in the editor.
 *
 * One Monaco editor serves all tabs: switching a tab swaps the model and restores the view state (cursor,
 * scroll, folds) remembered for that model. Agent actions and the quote for the chat sit in the context
 * menu, in the group at the top.
 * Reveal selects and shows a place in the file (search result, file:line).
 */

import * as monaco from 'monaco-editor'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { motionOptions, setMonacoTheme } from '../../lib/monaco'
import { useApp, useReduceMotion } from '../../store/app'
import { setEditor } from './models'
import { ACTIONS, type AgentAction } from './prompt'
import { QUOTE_ACTION, QUOTE_LABEL, quoteKeybinding } from './quote'
import { useCode } from './store'

const viewStates = new Map<string, monaco.editor.ICodeEditorViewState | null>()

const OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  fontSize: 13,
  fontFamily: "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace",
  minimap: { enabled: true, scale: 1 },
  scrollBeyondLastLine: false,
  padding: { top: 8 },
  renderWhitespace: 'selection',
  automaticLayout: true,
  fixedOverflowWidgets: true
}

export function MonacoEditor({
  model,
  readOnly,
  onAgent,
  onQuote
}: {
  model: monaco.editor.ITextModel | null
  readOnly?: boolean
  onAgent: (action: AgentAction) => void
  onQuote: () => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const ref = useRef<monaco.editor.IStandaloneCodeEditor>(undefined)
  const agentRef = useRef(onAgent)
  const quoteRef = useRef(onQuote)
  useLayoutEffect(() => {
    agentRef.current = onAgent
    quoteRef.current = onQuote
  })
  const theme = useApp((s) => s.theme)
  const fontSize = useApp((s) => s.settings?.fontSize || 13)
  const reduceMotion = useReduceMotion()

  useEffect(() => {
    const element = host.current
    if (!element) return
    const editor = monaco.editor.create(element, {
      ...OPTIONS,
      model: null,
      theme: setMonacoTheme(useApp.getState().theme)
    })
    ref.current = editor
    setEditor(editor)
    const actions = ACTIONS.map((a, i) =>
      editor.addAction({
        id: `skribly.agent.${a.id}`,
        label: `Agent: ${a.label}`,
        contextMenuGroupId: '0_skribly',
        contextMenuOrder: i + 1,
        keybindings: a.id === 'ask' ? [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyI] : undefined,
        run: () => agentRef.current(a.id)
      })
    )
    const quote = editor.addAction({
      id: QUOTE_ACTION,
      label: QUOTE_LABEL,
      contextMenuGroupId: '0_skribly',
      contextMenuOrder: ACTIONS.length + 1,
      keybindings: [quoteKeybinding(monaco.KeyMod, monaco.KeyCode)],
      run: () => quoteRef.current()
    })
    const report = () => {
      const m = editor.getModel()
      const pos = editor.getPosition()
      if (!m || !pos) return useCode.getState().set({ cursor: undefined })
      const selected = editor.getSelections()?.reduce((n, s) => n + m.getValueLengthInRange(s), 0) || 0
      useCode.getState().set({
        cursor: { line: pos.lineNumber, col: pos.column, selected, eol: m.getEOL() === '\r\n' ? 'CRLF' : 'LF' }
      })
    }
    const subs = [editor.onDidChangeCursorSelection(report), editor.onDidChangeModel(report)]
    return () => {
      subs.forEach((s) => s.dispose())
      actions.forEach((a) => a.dispose())
      quote.dispose()
      const m = editor.getModel()
      if (m) viewStates.set(m.uri.toString(), editor.saveViewState())
      setEditor(undefined)
      editor.dispose()
    }
  }, [])

  useEffect(() => {
    const editor = ref.current
    if (!editor || editor.getModel() === model) return
    const prev = editor.getModel()
    if (prev && !prev.isDisposed()) viewStates.set(prev.uri.toString(), editor.saveViewState())
    editor.setModel(model)
    if (model) {
      const vs = viewStates.get(model.uri.toString())
      if (vs) editor.restoreViewState(vs)
    }
  }, [model])

  useEffect(() => ref.current?.updateOptions({ readOnly: !!readOnly }), [readOnly])
  useEffect(() => ref.current?.updateOptions({ fontSize: Math.max(11, fontSize) }), [fontSize])
  useEffect(() => void setMonacoTheme(theme), [theme])

  useEffect(() => ref.current?.updateOptions(motionOptions(reduceMotion)), [reduceMotion])

  return <div ref={host} style={{ position: 'absolute', inset: 0 }} />
}

export function revealIn(editor: monaco.editor.IStandaloneCodeEditor, line: number, col = 1, len = 0): void {
  const model = editor.getModel()
  if (!model) return
  const l = Math.min(Math.max(1, line), model.getLineCount())
  const c = Math.min(Math.max(1, col), model.getLineMaxColumn(l))
  const range = new monaco.Range(l, c, l, Math.min(c + len, model.getLineMaxColumn(l)))
  editor.setSelection(range)
  editor.revealRangeInCenterIfOutsideViewport(range, monaco.editor.ScrollType.Smooth)
  editor.focus()
}
