/*
 * Demo data of the extension profiles: a profile of the open project that names the demo plugin and one plugin that
 * is not there yet (so the rebuild plan shows), and a team profile kept in the repository. Saving, picking, removing
 * and importing only change the demo state; export answers with a file name and import with a small sample file. It
 * is attached to mockApi in ./mock.
 */

import type { Api, ExtPluginInfo } from '@shared/types'
import { checkProfile, type ExtensionProfile, type StoredProfile } from '@shared/plugin-profiles'

type ProfilesApi = Pick<
  Api,
  | 'extProfiles'
  | 'extProfileDraft'
  | 'extProfileSave'
  | 'extProfileRemove'
  | 'extProfilePick'
  | 'extProfilesExport'
  | 'extProfilesImportPick'
  | 'extProfilesImportApply'
>

const AT = '2026-12-01T09:00:00.000Z'

const SAMPLE: ExtensionProfile = {
  id: 'docs-helpers',
  name: 'Docs helpers',
  scope: 'project',
  plugins: [
    { name: 'link-check', prompt: 'Check the links of the Markdown file I have open and list the broken ones.' }
  ],
  updatedAt: AT
}

export function createProfilesMockApi(plugins: () => ExtPluginInfo[], home: string): ProfilesApi {
  let profiles: StoredProfile[] = [
    {
      id: 'transit-board',
      name: 'Transit board',
      scope: 'project',
      location: 'user',
      plugins: [
        { name: 'sprint-panel', prompt: 'Show the days left in the sprint as a status item.', version: '0.1.0' },
        { name: 'stop-notes', prompt: 'A view with my notes per stop id, kept in the plugin data folder.' }
      ],
      updatedAt: AT
    },
    {
      id: 'team-basics',
      name: 'Team basics',
      scope: 'team',
      location: 'team',
      plugins: [{ name: 'sprint-panel', prompt: 'Show the days left in the sprint as a status item.' }],
      updatedAt: AT
    }
  ]
  let picked: string | null = 'transit-board'
  return {
    async extProfiles() {
      return { profiles: structuredClone(profiles), picked, ignored: 0, teamWritable: true }
    },
    async extProfileDraft() {
      return plugins().map((p) => ({
        name: p.name,
        displayName: p.manifest?.displayName ?? p.name,
        version: p.manifest?.version,
        prompt: p.manifest?.description ?? '',
        fromWish: false
      }))
    },
    async extProfileSave(input) {
      const result = checkProfile({ ...input, updatedAt: new Date().toISOString() })
      if (!result.ok) throw new Error(`Profil rozszerzeń jest niepoprawny: ${result.problems.join('; ')}`)
      const saved = result.profile
      profiles = [
        ...profiles.filter((p) => p.id !== saved.id),
        { ...saved, location: saved.scope === 'team' ? 'team' : 'user' }
      ]
      return saved
    },
    async extProfileRemove(id) {
      profiles = profiles.filter((p) => p.id !== id)
      if (picked === id) picked = null
    },
    async extProfilePick(_projectId, id) {
      picked = id
    },
    async extProfilesExport() {
      return `${home}/Downloads/skribly-extension-profiles.json`
    },
    async extProfilesImportPick() {
      return {
        file: `${home}/Downloads/docs-profiles.json`,
        profiles: [{ id: SAMPLE.id, name: SAMPLE.name, scope: SAMPLE.scope, plugins: 1, exists: false }],
        problems: []
      }
    },
    async extProfilesImportApply() {
      if (profiles.some((p) => p.id === SAMPLE.id)) return { added: [], replaced: [], kept: [SAMPLE.id], problems: [] }
      profiles = [...profiles, { ...SAMPLE, location: 'user' }]
      return { added: [SAMPLE.id], replaced: [], kept: [], problems: [] }
    }
  }
}
