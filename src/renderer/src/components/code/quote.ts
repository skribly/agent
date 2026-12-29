/*
 * Quotes the selected lines of an editor or a diff in the chat of the project, in the agent panel on the right. The
 * panel opens when it is closed, the quote lands in the composer with the caret after it, and nothing is sent.
 * selectedLines gives whole lines: the selection, or the line of the caret when nothing is selected; a selection that
 * ends before the first character of a line does not take that line.
 */

import type { editor as MonacoEditor, KeyMod as KeyModType, KeyCode as KeyCodeType } from 'monaco-editor'
import { quoteCode } from '@shared/chat-quote'
import { isMac } from '../../lib/api'
import { useApp } from '../../store/app'
import { useChats } from '../../store/chats'

export const QUOTE_ACTION = 'skribly.quote.chat'
export const QUOTE_LABEL = 'Cytuj w czacie'
export const QUOTE_KEYS = 'ctrl+shift+q'

export const quoteKeybinding = (KeyMod: typeof KeyModType, KeyCode: typeof KeyCodeType): number =>
  (isMac ? KeyMod.WinCtrl : KeyMod.CtrlCmd) | KeyMod.Shift | KeyCode.KeyQ

export function selectedLines(
  editor: MonacoEditor.ICodeEditor
): { start: number; end: number; quote: string } | undefined {
  const model = editor.getModel()
  const selection = editor.getSelection()
  if (!model || !selection) return undefined
  const start = selection.startLineNumber
  let end = selection.endLineNumber
  if (!selection.isEmpty() && selection.endColumn === 1 && end > start) end -= 1
  return {
    start,
    end,
    quote: model
      .getLinesContent()
      .slice(start - 1, end)
      .join('\n')
  }
}

export function quoteLines(
  editor: MonacoEditor.ICodeEditor | undefined,
  path: string,
  version: { old?: boolean; unsaved?: boolean } = {}
): void {
  const { projectId, toast } = useApp.getState()
  const lines = editor && selectedLines(editor)
  const chunk = lines ? quoteCode({ path, start: lines.start, end: lines.end, code: lines.quote, ...version }) : ''
  if (!projectId || !chunk) return toast('info', 'Zaznacz linie, które chcesz zacytować.')
  quoteInDock(projectId, chunk)
}

export function quoteInDock(projectId: string, chunk: string): void {
  const { agents, set, toast } = useApp.getState()
  if (
    !agents.some((agent) => agent.installed) &&
    !useChats.getState().chats.some((c) => c.dock && !c.archived && c.projectId === projectId)
  )
    return toast('error', 'Zainstaluj agenta w widoku Agenci, a tu pojawi się rozmowa.')
  useChats.getState().quoteForProject(projectId, chunk)
  try {
    localStorage.setItem('skribly.dock.open', '1')
  } catch {}
  set({ dockOpen: true })
}
