/*
 * Glue of the Extensions tab between the plain-file store and the rest of the app: the folder in the app's data
 * folder, the agent registry that decides which agent scopes exist, the projects, the file dialogs, the MCP
 * integration code and the terminals. Nothing an addition brings runs by itself. A prompt is sent by the person's
 * click in the renderer, a rule is read when a task is started from the app, a skill is copied into a project only
 * when it is switched on there, an MCP entry is written only on an explicit call, and a shell command runs only when
 * the caller passes back exactly the text that was stored, after the confirmation that showed it. An addition whose
 * content changed since it was switched on counts as off for all of these. The import file and the skill folder are
 * remembered here when a dialog returns them, and a path the renderer sends back is accepted only if it was one of
 * them.
 */
import { BrowserWindow, dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type {
  AdditionCheck,
  AdditionInput,
  AdditionItem,
  AdditionsImportPreview,
  AdditionsState
} from '@shared/additions'
import { AdditionError, sameMcpTarget, technologyName } from '@shared/additions'
import type { McpAgent, PluginScope, TerminalInfo } from '@shared/types'
import { dataDir } from '../store'
import { mt } from './ui-language'
import { AGENTS, customAgent } from './agents'
import { mcpAdd } from './integrations'
import { getProject } from './projects'
import { createTerminal, writeTerminal } from './pty'
import { createAdditionsStore, teamRoot, type AdditionsStore, type ProjectRef } from './additions-store'
import { detectTechnologies } from './tech-detect'

const knownAgent = (id: string): boolean =>
  AGENTS.some((a) => a.id === id) || (id.startsWith('custom:') && Boolean(customAgent(id as `custom:${string}`)))

let cached: { dir: string; store: AdditionsStore } | undefined

export function additionsStore(): AdditionsStore {
  const dir = path.join(dataDir(), 'extensions')
  if (!cached || cached.dir !== dir) cached = { dir, store: createAdditionsStore({ userRoot: dir, knownAgent }) }
  return cached.store
}

const refOf = (projectId?: string): ProjectRef | undefined => {
  if (!projectId) return undefined
  const p = getProject(projectId)
  return { id: p.id, path: p.path }
}

const IMPORT_LIMIT = 10 * 1024 * 1024

const picked = { imports: new Set<string>(), skillFolders: new Set<string>() }

const changedError = (): AdditionError =>
  new AdditionError('Ten dodatek zmienił się od chwili, gdy go włączono. Przeczytaj go i włącz ponownie.')

export function additionsList(projectId?: string): AdditionsState {
  const project = refOf(projectId)
  const store = additionsStore()
  const technologies = project ? detectTechnologies(project.path) : []
  const { items, ignored, teamRefused } = store.state(project)
  for (const i of items) {
    const scope = i.scope
    if (scope.kind === 'tech' && !technologies.some((t) => t.id === scope.id))
      technologies.push({ id: scope.id, name: technologyName(scope.id), evidence: '' })
  }
  return {
    items,
    technologies,
    userDir: path.join(dataDir(), 'extensions'),
    teamDir: project ? teamRoot(project.path) : undefined,
    teamWritable: store.teamWritable(project),
    ignored,
    ...(teamRefused ? { teamRefused } : {})
  }
}

export function additionSave(input: AdditionInput, opts: { projectId?: string; enable?: boolean } = {}): AdditionItem {
  if (input.skillFolder && !picked.skillFolders.has(input.skillFolder))
    throw new AdditionError('Ten folder skilla nie został wybrany w oknie wyboru. Wybierz go jeszcze raz.')
  const project = refOf(opts.projectId)
  const store = additionsStore()
  const before = input.id ? store.list(project).find((i) => i.id === input.id) : undefined
  const reinstall = Boolean(before && before.kind === 'skill' && before.enabled && project)
  const item = store.save(input, project)
  if (input.skillFolder) picked.skillFolders.delete(input.skillFolder)
  if (reinstall && project && before) {
    store.uninstallSkill(item.id, project)
    try {
      store.installSkill(item.id, project, item.contentHash)
    } catch (error) {
      store.setEnabled(item.id, project.id, false, project)
      throw error
    }
    return item
  }
  if (opts.enable && project && !item.enabled) {
    additionEnable({ id: item.id, projectId: project.id, enabled: true, hash: item.contentHash })
    return { ...item, enabled: true }
  }
  return item
}

export function additionCheck(id: string, projectId?: string): AdditionCheck {
  return additionsStore().check(id, refOf(projectId))
}

export function additionRemove(id: string, projectId?: string): void {
  const project = refOf(projectId)
  const store = additionsStore()
  const hit = store.list(project).find((i) => i.id === id)
  if (hit?.kind === 'skill' && (hit.enabled || hit.changed) && project) store.uninstallSkill(id, project)
  store.remove(id, project)
}

export function additionEnable(opts: { id: string; projectId: string; enabled: boolean; hash?: string }): void {
  const project = refOf(opts.projectId)
  const store = additionsStore()
  const hit = store.list(project).find((i) => i.id === opts.id)
  if (!hit) throw new AdditionError('Nie znaleziono dodatku.')
  if (!opts.enabled) {
    if (hit.kind === 'skill' && project) store.uninstallSkill(opts.id, project)
    store.setEnabled(opts.id, opts.projectId, false, project)
    return
  }
  if (!opts.hash || !hit.contentHash)
    throw new AdditionError(
      'Nie da się włączyć dodatku bez potwierdzenia jego treści. Odśwież listę i włącz go jeszcze raz.'
    )
  if (opts.hash !== hit.contentHash)
    throw new AdditionError(
      'Ten dodatek zmienił się od chwili, gdy go pokazano. Przeczytaj go jeszcze raz i dopiero wtedy włącz.'
    )
  if (hit.kind === 'skill' && project) {
    const { hash } = store.installSkillBound(opts.id, project, opts.hash)
    try {
      store.setEnabled(opts.id, opts.projectId, true, project, hash)
    } catch (error) {
      store.uninstallSkill(opts.id, project)
      throw error
    }
    return
  }
  store.setEnabled(opts.id, opts.projectId, true, project, opts.hash)
}

const dialogOf = <T>(withWindow: (win: BrowserWindow) => Promise<T>, without: () => Promise<T>): Promise<T> => {
  const win = BrowserWindow.getFocusedWindow()
  return win ? withWindow(win) : without()
}

export async function additionsExport(opts: { ids?: string[]; projectId?: string }): Promise<string | null> {
  const bundle = additionsStore().exportBundle(opts.ids, refOf(opts.projectId))
  if (!bundle.items.length) throw new AdditionError('Nie ma dodatków do wyeksportowania.')
  const options = {
    title: mt('Eksport dodatków'),
    defaultPath: 'skribly-additions.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  }
  const result = await dialogOf(
    (win) => dialog.showSaveDialog(win, options),
    () => dialog.showSaveDialog(options)
  )
  if (result.canceled || !result.filePath) return null
  fs.writeFileSync(result.filePath, JSON.stringify(bundle, null, 2) + '\n')
  return result.filePath
}

function readBundleFile(file: string): string {
  const stat = fs.statSync(file)
  if (!stat.isFile() || stat.size > IMPORT_LIMIT)
    throw new AdditionError('Plik z dodatkami jest za duży albo nie jest plikiem.')
  return fs.readFileSync(file, 'utf8')
}

export async function additionsImportPick(projectId?: string): Promise<AdditionsImportPreview | null> {
  const options = {
    title: mt('Import dodatków'),
    properties: ['openFile' as const],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  }
  const result = await dialogOf(
    (win) => dialog.showOpenDialog(win, options),
    () => dialog.showOpenDialog(options)
  )
  if (result.canceled || !result.filePaths[0]) return null
  const file = result.filePaths[0]
  const preview = additionsStore().previewImport(readBundleFile(file), file, refOf(projectId))
  picked.imports.add(file)
  return preview
}

export function additionsImportApply(opts: { file: string; projectId?: string }): number {
  if (!picked.imports.has(opts.file))
    throw new AdditionError('Ten plik nie został wybrany w oknie importu. Wybierz go jeszcze raz.')
  const added = additionsStore().importBundle(readBundleFile(opts.file), opts.file, refOf(opts.projectId)).length
  picked.imports.delete(opts.file)
  return added
}

export async function additionPickSkillFolder(): Promise<string | null> {
  const options = { title: mt('Wybierz folder skilla (z plikiem SKILL.md)'), properties: ['openDirectory' as const] }
  const result = await dialogOf(
    (win) => dialog.showOpenDialog(win, options),
    () => dialog.showOpenDialog(options)
  )
  if (result.canceled || !result.filePaths[0]) return null
  picked.skillFolders.add(result.filePaths[0])
  return result.filePaths[0]
}

export async function additionMcpApply(opts: {
  id: string
  projectId?: string
  agents: McpAgent[]
  scope: PluginScope
  shown: { transport: 'stdio' | 'http' | 'sse'; command?: string; args?: string[]; url?: string }
}): Promise<string[]> {
  const project = refOf(opts.projectId)
  const hit = additionsStore()
    .list(project)
    .find((i) => i.id === opts.id)
  if (!hit || hit.kind !== 'mcp' || !hit.mcp) throw new AdditionError('Nie znaleziono serwera MCP.')
  if (!opts.agents.length) throw new AdditionError('Wybierz agenta, któremu zapisać serwer.')
  if (project && hit.changed) throw changedError()
  if (project && !hit.enabled) throw new AdditionError('Najpierw włącz ten dodatek dla projektu.')
  const m = hit.mcp
  if (!sameMcpTarget(opts.shown, m))
    throw new AdditionError('Serwer MCP zmienił się od chwili, gdy go pokazano. Otwórz potwierdzenie jeszcze raz.')
  return mcpAdd({
    agents: opts.agents,
    scope: opts.scope,
    projectId: opts.projectId,
    spec: {
      name: hit.name,
      transport: m.transport,
      command: m.command,
      args: m.args,
      url: m.url,
      envVars: m.envVars,
      bearerTokenEnv: m.bearerTokenEnv
    }
  })
}

export async function additionCommandRun(opts: {
  id: string
  projectId: string
  command: string
}): Promise<TerminalInfo> {
  const project = getProject(opts.projectId)
  const hit = additionsStore()
    .list({ id: project.id, path: project.path })
    .find((i) => i.id === opts.id)
  if (!hit || hit.kind !== 'command' || !hit.text) throw new AdditionError('Nie znaleziono polecenia.')
  if (hit.changed) throw changedError()
  if (!hit.enabled) throw new AdditionError('Najpierw włącz to polecenie dla projektu.')
  if (opts.command !== hit.text)
    throw new AdditionError('Polecenie zmieniło się od chwili, gdy je pokazano. Otwórz potwierdzenie jeszcze raz.')
  const terminal = await createTerminal({
    kind: 'shell',
    cwd: project.path,
    projectId: project.id,
    title: hit.name.slice(0, 48)
  })
  writeTerminal(terminal.id, hit.text + '\r')
  return terminal
}

export function additionRulesFor(projectId: string, agent: string): Array<{ name: string; text: string }> {
  const project = getProject(projectId)
  const ref = { id: project.id, path: project.path }
  const technologies = detectTechnologies(project.path).map((t) => t.id)
  return additionsStore()
    .enabledFor('rule', ref, { agent, technologies })
    .map((r) => ({ name: r.name, text: r.text ?? '' }))
}
