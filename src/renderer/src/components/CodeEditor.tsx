/*
 * This module wraps Monaco's editor and diff editor for project code and comparisons.
 * It applies the application theme, motion preferences, and save handling.
 */
import { DiffEditor, Editor, type DiffOnMount, type OnMount } from '@monaco-editor/react'
import { useEffect, useState } from 'react'
import { motionOptions, setMonacoTheme } from '../lib/monaco'
import { useApp, useReduceMotion } from '../store/app'

function useMonacoTheme(): string {
  const theme = useApp((s) => s.theme)
  const [name, setName] = useState('vs')
  useEffect(() => setName(setMonacoTheme(theme)), [theme])
  return name
}

const OPTIONS = {
  fontSize: 13,
  fontFamily: "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace",
  minimap: { enabled: true, scale: 1 },
  scrollBeyondLastLine: false,
  padding: { top: 10 },
  renderWhitespace: 'selection' as const,
  automaticLayout: true
}

export function CodeEditor({
  value,
  language,
  onChange,
  onSave,
  readOnly
}: {
  value: string
  language: string
  onChange?: (v: string) => void
  onSave?: (v: string) => void
  readOnly?: boolean
}) {
  const theme = useMonacoTheme()
  const motion = motionOptions(useReduceMotion())
  const mount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => onSave?.(editor.getValue()))
  }
  return (
    <Editor
      value={value}
      language={language}
      theme={theme}
      onChange={(v) => onChange?.(v || '')}
      onMount={mount}
      options={{ ...OPTIONS, ...motion, readOnly }}
    />
  )
}

export function DiffView({
  original,
  modified,
  language,
  onMount
}: {
  original: string
  modified: string
  language: string
  onMount?: DiffOnMount
}) {
  const theme = useMonacoTheme()
  const motion = motionOptions(useReduceMotion())
  return (
    <DiffEditor
      original={original}
      modified={modified}
      language={language}
      theme={theme}
      onMount={onMount}
      options={{
        ...OPTIONS,
        ...motion,
        readOnly: true,
        renderSideBySide: true,
        minimap: { enabled: false },
        glyphMargin: !!onMount
      }}
    />
  )
}
