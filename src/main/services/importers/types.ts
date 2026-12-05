/*
 * The one interface every importer of another tool's files implements: detect() says whether the tool left files on
 * this machine, preview() reads them (read only, nothing is ever written to the other tool's folders) and returns
 * the items that could be brought in with secrets masked, and apply() brings in the items the person ticked. Items
 * are always rebuilt from the files in apply(), so only an item that preview() can produce can be applied. A new tool
 * is one more file that exports an Importer and one line in index.ts.
 */
import type { SessionPreset, SourceInfo, SourceItem, SourceResult } from '@shared/transfer'

export interface ExtensionDraft {
  kind: 'rule' | 'prompt' | 'skill' | 'mcp'
  scope: { kind: 'agent'; id: string }
  name: string
  description?: string
  text?: string
  mcp?: {
    transport: 'stdio' | 'http' | 'sse'
    command?: string
    args?: string[]
    url?: string
    envVars?: string[]
    bearerTokenEnv?: string
  }
  skillFolder?: string
}

export interface ImportSink {
  hasProject(dir: string): boolean
  addProject(dir: string, name: string): void
  hasPreset(id: string): boolean
  addPreset(preset: SessionPreset): void
  hasExtension(kind: string, name: string, agent: string): boolean
  addExtension(draft: ExtensionDraft, from: string): void
}

export interface ImporterContext {
  home: string
  sink: ImportSink
}

export interface Importer {
  id: string
  name: string
  docs?: string
  detect(ctx: ImporterContext): SourceInfo
  preview(ctx: ImporterContext): { items: SourceItem[]; warnings: string[] }
  apply(ctx: ImporterContext, ids: string[]): SourceResult
}
