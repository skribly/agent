/*
 * Maintains Monaco models, saved versions, editor access, and incremental file replacement.
 * It is used by code tabs to preserve edits, undo history, and dirty state per project file.
 *
 * One Monaco model per project file. The model holds the text, the undo history and the saved state
 * (alternativeVersionId at save time), so switching tabs loses no edits. The saved version is taken when a
 * save starts, so edits typed during the save stay unsaved. Content from disk is applied as only the changed
 * fragment, so cursor and scroll stay and undo keeps working.
 */

import * as monaco from 'monaco-editor'
import '../../lib/monaco'
import { minimalChange } from './prompt'
import { useCode } from './store'

interface Entry {
  model: monaco.editor.ITextModel
  saved: number
}

const registry = new Map<string, Entry>()
const key = (projectId: string, path: string) => `${projectId}\n${path}`

let editor: monaco.editor.IStandaloneCodeEditor | undefined
export const setEditor = (e?: monaco.editor.IStandaloneCodeEditor) => (editor = e)
export const getEditor = () => editor

export const uriFor = (projectId: string, path: string) =>
  monaco.Uri.from({
    scheme: 'skribly',
    authority: projectId.toLowerCase().replace(/[^a-z0-9-]/g, '-') || 'p',
    path: '/' + path
  })

export const getModel = (projectId: string, path: string) => registry.get(key(projectId, path))?.model

export function isDirty(projectId: string, path: string): boolean {
  const e = registry.get(key(projectId, path))
  return !!e && e.model.getAlternativeVersionId() !== e.saved
}

export function ensureModel(
  projectId: string,
  path: string,
  content: string,
  language: string
): monaco.editor.ITextModel {
  const k = key(projectId, path)
  const existing = registry.get(k)
  if (existing && !existing.model.isDisposed()) return existing.model
  const uri = uriFor(projectId, path)
  monaco.editor.getModel(uri)?.dispose()
  const model = monaco.editor.createModel(content, language, uri)
  const entry: Entry = { model, saved: model.getAlternativeVersionId() }
  registry.set(k, entry)
  model.onDidChangeContent(() =>
    useCode.getState().setDirty(projectId, path, model.getAlternativeVersionId() !== entry.saved)
  )
  return model
}

export const versionOf = (projectId: string, path: string) =>
  registry.get(key(projectId, path))?.model.getAlternativeVersionId()

export function markSaved(projectId: string, path: string, version?: number): void {
  const e = registry.get(key(projectId, path))
  if (!e) return
  e.saved = version ?? e.model.getAlternativeVersionId()
  useCode.getState().setDirty(projectId, path, e.model.getAlternativeVersionId() !== e.saved)
}

export function replaceContent(projectId: string, path: string, content: string): void {
  const e = registry.get(key(projectId, path))
  if (!e) return
  const model = e.model
  const change = minimalChange(model.getValue(), content)
  if (change) {
    const start = model.getPositionAt(change.start)
    const end = model.getPositionAt(change.end)
    model.pushStackElement()
    model.pushEditOperations(
      [],
      [{ range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column), text: change.text }],
      () => null
    )
    model.pushStackElement()
  }
  markSaved(projectId, path)
}

export function disposeModel(projectId: string, path: string): void {
  const k = key(projectId, path)
  const e = registry.get(k)
  if (!e) return
  registry.delete(k)
  if (editor?.getModel() === e.model) editor.setModel(null)
  e.model.dispose()
}
