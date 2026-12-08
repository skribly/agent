/*
 * The extension profiles as the "Extend the Agent" view uses them (.docs/adr/0005-extension-runtime-and-review.md,
 * "Profiles"), over the plain-file store of profiles-store.ts and the plugin service. view lists the profiles of the
 * open project with the pick of its workspace; the rebuild plan of each is worked out where the plugins are listed
 * (rebuildPlan of the shared module). draft proposes a profile from the plugins found now, each with the prompt
 * read back from its own history (the first wish and the changes asked later); a plugin made by hand has no wish, so
 * its manifest description stands in and the person edits it. preview reads an import file without writing anything
 * and names the profiles that already exist; importBundle keeps those unless asked to replace them. Nothing here
 * enables a plugin, grants a permission or starts an agent. The module has no Electron import: the plugin list and
 * the wishes are handed in, so it is tested on temporary folders.
 */
import {
  isProfileVersion,
  MAX_PROMPT,
  parseProfileBundle,
  profilePrompt,
  type ProfileBundle,
  type ProfileDraftEntry,
  type ProfilesImportPreview,
  type ProfilesImportSummary,
  type ProfilesState,
  type ExtensionProfile
} from '@shared/plugin-profiles'
import type { ExtPluginInfo } from '@shared/types'
import type { ProjectRef } from './additions-store'
import type { ProfilesStore } from './profiles-store'

export interface ProfilesServiceOptions {
  store: ProfilesStore
  plugins: () => Promise<ExtPluginInfo[]>
  wishes: (name: string) => Promise<string[]>
}

export function createProfilesService(options: ProfilesServiceOptions) {
  const { store } = options
  return {
    view: (project?: ProjectRef): ProfilesState => store.list(project),

    async draft(): Promise<ProfileDraftEntry[]> {
      const list = await options.plugins()
      const wishes = await Promise.all(list.map((p) => options.wishes(p.name).catch(() => [])))
      return list.map((p, i): ProfileDraftEntry => {
        const prompt = profilePrompt(wishes[i] ?? [])
        const entry: ProfileDraftEntry = {
          name: p.name,
          displayName: p.manifest?.displayName ?? p.name,
          prompt: prompt || (p.manifest?.description ?? '').trim().slice(0, MAX_PROMPT),
          fromWish: Boolean(prompt)
        }
        if (isProfileVersion(p.manifest?.version)) entry.version = p.manifest.version
        return entry
      })
    },

    save: (input: unknown, project?: ProjectRef): ExtensionProfile => store.save(input, project),
    remove: (id: string, project?: ProjectRef): void => store.remove(id, project),
    pick: (project: ProjectRef, id: string | null): void => store.pick(project, id),

    exportBundle(ids: string[] | undefined, project?: ProjectRef): ProfileBundle {
      const bundle = store.exportBundle(ids, project)
      if (!bundle.profiles.length) throw new Error('Nie ma żadnych profili do wyeksportowania.')
      return bundle
    },

    preview(text: string, file: string, project?: ProjectRef): ProfilesImportPreview {
      const parsed = parseProfileBundle(text)
      if (!parsed.ok) return { file, profiles: [], problems: parsed.problems }
      const dry = store.importBundle(text, false, project, true)
      return {
        file,
        profiles: parsed.profiles.map((p) => ({
          id: p.id,
          name: p.name,
          scope: p.scope,
          plugins: p.plugins.length,
          exists: dry.kept.includes(p.id)
        })),
        problems: dry.problems
      }
    },

    importBundle: (text: string, replace: boolean, project?: ProjectRef): ProfilesImportSummary =>
      store.importBundle(text, replace, project)
  }
}

export type ProfilesService = ReturnType<typeof createProfilesService>
