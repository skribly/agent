/*
 * The extension profiles of the running app (src/main/services/extension-profiles.ts) with their Electron parts: the
 * profiles of a project live in `profiles.json` of the extensions folder in the data folder, a team's in the open
 * repository, the plugins come from the one plugin service and each plugin's wishes from its history in the app's
 * repositories folder. Export writes one JSON file where the save dialog points; import reads only a file the open
 * dialog returned (remembered here, and a path the renderer sends back is accepted only if it was one of them), at
 * most 1 MB, first as a preview that writes nothing, then on the person's confirmation.
 */
import { BrowserWindow, dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {
  MAX_BUNDLE_BYTES,
  type ExtensionProfile,
  type ProfileDraftEntry,
  type ProfilesImportPreview,
  type ProfilesImportSummary,
  type ProfilesState
} from '@shared/plugin-profiles'
import { getProject } from '../services/projects'
import { mt } from '../services/ui-language'
import type { ProjectRef } from '../services/additions-store'
import { createProfilesService } from '../services/extension-profiles'
import { createProfilesStore } from '../services/profiles-store'
import { extensionsDir, pluginGit, plugins } from './app'

const service = createProfilesService({
  store: createProfilesStore({ userRoot: extensionsDir() }),
  plugins: () => plugins.list(),
  wishes: (name) => pluginGit.wishes(path.join(extensionsDir(), name))
})

const picked = new Set<string>()

const refOf = (projectId?: string): ProjectRef | undefined => {
  if (!projectId) return undefined
  const p = getProject(projectId)
  return { id: p.id, path: p.path }
}

const dialogOf = <T>(withWindow: (win: BrowserWindow) => Promise<T>, without: () => Promise<T>): Promise<T> => {
  const win = BrowserWindow.getFocusedWindow()
  return win ? withWindow(win) : without()
}

function readBundleFile(file: string): string {
  const stat = fs.statSync(file)
  if (!stat.isFile() || stat.size > MAX_BUNDLE_BYTES)
    throw new Error('Plik profili jest za duży (ponad 1 MB) albo nie jest plikiem.')
  return fs.readFileSync(file, 'utf8')
}

export const profilesView = (projectId?: string): ProfilesState => service.view(refOf(projectId))

export const profileDraft = (): Promise<ProfileDraftEntry[]> => service.draft()

export const profileSave = (input: unknown, projectId?: string): ExtensionProfile =>
  service.save(input, refOf(projectId))

export const profileRemove = (id: string, projectId?: string): void => service.remove(id, refOf(projectId))

export function profilePick(projectId: string, id: string | null): void {
  const project = refOf(projectId)
  if (!project) throw new Error('Profil wybiera się dla otwartego projektu.')
  service.pick(project, id)
}

export async function profilesExport(opts: { ids?: string[]; projectId?: string }): Promise<string | null> {
  const bundle = service.exportBundle(opts.ids, refOf(opts.projectId))
  const options = {
    title: mt('Eksport profili rozszerzeń'),
    defaultPath: 'skribly-extension-profiles.json',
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

export async function profilesImportPick(projectId?: string): Promise<ProfilesImportPreview | null> {
  const options = {
    title: mt('Import profili rozszerzeń'),
    properties: ['openFile' as const],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  }
  const result = await dialogOf(
    (win) => dialog.showOpenDialog(win, options),
    () => dialog.showOpenDialog(options)
  )
  if (result.canceled || !result.filePaths[0]) return null
  const file = result.filePaths[0]
  const preview = service.preview(readBundleFile(file), file, refOf(projectId))
  picked.add(file)
  return preview
}

export function profilesImportApply(opts: {
  file: string
  replace: boolean
  projectId?: string
}): ProfilesImportSummary {
  if (!picked.has(opts.file)) throw new Error('Ten plik nie został wybrany w oknie importu. Wybierz go jeszcze raz.')
  const summary = service.importBundle(readBundleFile(opts.file), opts.replace === true, refOf(opts.projectId))
  picked.delete(opts.file)
  return summary
}
