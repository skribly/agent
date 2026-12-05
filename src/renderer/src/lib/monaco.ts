/*
 * Configures Monaco workers, editor motion options, and application themes.
 * It is used by the code editor to run offline and reflect the selected theme.
 *
 * Monaco comes from the app bundle (no CDN), so it works offline and in the built app. Monaco animates in
 * JavaScript and through options, out of reach of the reduce-motion stylesheet rule.
 */

import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker?worker'
import cssWorker from 'monaco-editor/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/language/html/html.worker?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import type { ThemeData } from '@shared/types'
import { monacoTheme } from './theme'

export const motionOptions = (reduce: boolean) => ({
  smoothScrolling: !reduce,
  cursorSmoothCaretAnimation: reduce ? ('off' as const) : ('on' as const),
  cursorBlinking: reduce ? ('solid' as const) : ('blink' as const)
})

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === 'json') return new jsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
    if (label === 'typescript' || label === 'javascript') return new tsWorker()
    return new editorWorker()
  }
}
loader.config({ monaco })

let current = ''
export function setMonacoTheme(theme: ThemeData): string {
  const name = 'skribly-' + theme.id.replace(/[^a-z0-9]/gi, '-').toLowerCase()
  if (current !== name) {
    try {
      monaco.editor.defineTheme(name, monacoTheme(theme))
    } catch {
      monaco.editor.defineTheme(name, { ...monacoTheme(theme), rules: [] })
    }
    current = name
  }
  monaco.editor.setTheme(name)
  return name
}
