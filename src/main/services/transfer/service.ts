/*
 * Glue of "Import and export" in Settings between the pure modules and the app: the file dialogs, the data folder, the
 * stores of projects, pipelines, settings and extensions, and the session presets. A file the renderer sends back for
 * apply is accepted only if a dialog returned it in this run. Nothing here talks to the network; the other tools'
 * files are read only through the importers (read only, inside the home folder).
 */
import { BrowserWindow, app, dialog } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  ArchiveApply,
  ArchivePreview,
  ArchiveResult,
  ExportResult,
  ExportSection,
  ExportSectionInfo,
  SessionPreset,
  SourceInfo,
  SourcePreview,
  SourceResult
} from '@shared/transfer'
import type { Pipeline, Project } from '@shared/types'
import { readJson, dataDir, writeJson } from '../../store'
import { AGENTS, customAgent } from '../agents'
import { additionsStore } from '../additions'
import { listProjects } from '../projects'
import { pipelinesList } from '../pipelines'
import { getSettings, setSettings } from '../settings'
import { mt } from '../ui-language'
import { IMPORTERS, sourceApply, sourcePreview, sourcesList } from '../importers'
import type { ImportSink } from '../importers/types'
import { applyArchive, buildArchive, exportSections, previewArchive, TransferError, type TransferEnv } from './archive'
import { setTranslator } from './mt'

setTranslator(mt)

const knownAgent = (id: string): boolean =>
  AGENTS.some((a) => a.id === id) || (id.startsWith('custom:') && Boolean(customAgent(id as `custom:${string}`)))

const env = (): TransferEnv => ({
  dir: dataDir(),
  read: readJson,
  write: (name, value) => void writeJson(name, value),
  appVersion: app.getVersion(),
  platform: process.platform,
  now: () => new Date(),
  knownAgent,
  getSettings: () => getSettings() as unknown as Record<string, unknown>,
  setSettings: (patch) => void setSettings(patch),
  pipelines: (): Pipeline[] => pipelinesList()
})

const dialogOf = <T>(withWindow: (win: BrowserWindow) => Promise<T>, without: () => Promise<T>): Promise<T> => {
  const win = BrowserWindow.getFocusedWindow()
  return win ? withWindow(win) : without()
}

const COLORS = ['#B45309', '#2563EB', '#059669', '#9333EA', '#DC2626', '#0891B2', '#CA8A04', '#DB2777']

const picked = new Set<string>()

export const transferSections = (): ExportSectionInfo[] => exportSections(env())

export async function transferExport(sections: ExportSection[]): Promise<ExportResult | null> {
  const built = buildArchive(env(), sections)
  const options = {
    title: mt('Eksport danych'),
    defaultPath: `skribly-export-${new Date().toISOString().slice(0, 10)}.zip`,
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  }
  const result = await dialogOf(
    (win) => dialog.showSaveDialog(win, options),
    () => dialog.showSaveDialog(options)
  )
  if (result.canceled || !result.filePath) return null
  fs.writeFileSync(result.filePath, built.data)
  return { file: result.filePath, sections: built.sections }
}

export async function transferImportPick(): Promise<ArchivePreview | null> {
  const options = {
    title: mt('Import danych'),
    properties: ['openFile' as const],
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  }
  const result = await dialogOf(
    (win) => dialog.showOpenDialog(win, options),
    () => dialog.showOpenDialog(options)
  )
  if (result.canceled || !result.filePaths[0]) return null
  const preview = previewArchive(env(), result.filePaths[0])
  picked.add(result.filePaths[0])
  return preview
}

export function transferImportApply(opts: ArchiveApply): ArchiveResult {
  if (!picked.has(opts.file))
    throw new TransferError(mt('Ten plik nie został wybrany w oknie importu. Wybierz go jeszcze raz.'))
  return applyArchive(env(), opts)
}

const presets = (): SessionPreset[] => readJson<SessionPreset[]>('session-presets', [])

export const sessionPresetsList = (): SessionPreset[] => presets()

export function sessionPresetRemove(id: string): void {
  writeJson(
    'session-presets',
    presets().filter((p) => p.id !== id)
  )
}

const sink = (): ImportSink => ({
  hasProject: (dir) => listProjects().some((p: Project) => p.path === dir),
  addProject: (dir, name) => {
    const all = listProjects()
    const project: Project = {
      id: randomUUID(),
      name,
      path: dir,
      color: COLORS[all.length % COLORS.length],
      addedAt: new Date().toISOString(),
      config: {}
    }
    writeJson('projects', [...all, project])
  },
  hasPreset: (id) => presets().some((p) => p.id === id),
  addPreset: (preset) => void writeJson('session-presets', [...presets(), preset]),
  hasExtension: (kind, name, agent) =>
    additionsStore()
      .list()
      .some(
        (i) =>
          i.kind === kind && i.name === name && i.scope.kind === 'agent' && (i.scope as { id: string }).id === agent
      ),
  addExtension: (draft, from) => {
    additionsStore().save(draft, undefined, { type: 'import', detail: path.basename(from).slice(0, 120) })
  }
})

const context = () => ({ home: os.homedir(), sink: sink() })

export const sourcesDetect = (): SourceInfo[] => sourcesList(context())
export const sourceItems = (id: string): SourcePreview => sourcePreview(context(), id)
export const sourceTake = (id: string, ids: string[]): SourceResult => sourceApply(context(), id, ids)
export const knownSources = (): string[] => IMPORTERS.map((i) => i.id)
