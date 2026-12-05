/*
 * The list of importers and the entry points the IPC layer calls. A new tool is one file that exports an Importer and
 * one line in IMPORTERS.
 */
import type { SourceInfo, SourcePreview, SourceResult } from '@shared/transfer'
import { agentFiles } from './agent-files'
import { herdrApp } from './herdr-app'
import { herdrTerminal } from './herdr-terminal'
import type { Importer, ImporterContext } from './types'

export const IMPORTERS: Importer[] = [herdrApp, herdrTerminal, agentFiles]

const find = (id: string): Importer => {
  const importer = IMPORTERS.find((i) => i.id === id)
  if (!importer) throw new Error('Nieznane źródło importu.')
  return importer
}

export const sourcesList = (ctx: ImporterContext): SourceInfo[] => IMPORTERS.map((i) => i.detect(ctx))

export function sourcePreview(ctx: ImporterContext, id: string): SourcePreview {
  const { items, warnings } = find(id).preview(ctx)
  return { source: id, items, warnings }
}

export const sourceApply = (ctx: ImporterContext, id: string, ids: string[]): SourceResult => find(id).apply(ctx, ids)
