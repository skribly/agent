/*
 * Tests of extension profiles as the Extend view uses them (src/main/services/extension-profiles.ts and the prompt
 * helpers of src/shared/plugin-profiles.ts). The wish is read back from a brief the build wrote, also a wish of
 * several lines and a change; the prompt of a plugin joins its first wish with the later changes, leaves the repair
 * brief of an update out and stays within the limit by keeping the latest changes; a profile id is made from any name;
 * the plugin's history gives its wishes oldest first with real git on a temporary folder. The integration part moves
 * a profile from one data folder to a fresh one through the export file: the draft carries the wishes from the
 * history (and the description of a plugin made by hand), the preview of the fresh folder writes nothing, the import
 * keeps the profile, enables nothing and refuses a second copy unless asked to replace it, the workspace picks it,
 * and the rebuild plan names the plugins that are missing or switched off for another API with the prompt to build them.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderBrief, BRIEF_FILE, type BriefValues } from '../src/shared/extension-build'
import { repairWish } from '../src/shared/plugin-compat'
import {
  installedOf,
  MAX_PROMPT,
  profileIdOf,
  profilePrompt,
  rebuildPlan,
  rebuildWish,
  wishFromBrief
} from '../src/shared/plugin-profiles'
import type { ExtPluginInfo } from '../src/shared/types'
import type { BrokerRun } from '../src/main/plugin-host/broker'
import type { ProjectRef } from '../src/main/services/additions-store'
import { createProfilesService } from '../src/main/services/extension-profiles'
import { createPluginGit } from '../src/main/services/plugin-git'
import { createProfilesStore } from '../src/main/services/profiles-store'

const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', 'resources', 'extension-brief.md'), 'utf8')

const brief = (wish: string, change = false): string =>
  renderBrief(TEMPLATE, {
    wish,
    name: 'word-count',
    folder: '/data/extensions/word-count',
    change,
    sdk: '/sdk',
    guide: '/guide.md',
    knowledge: '/knowledge',
    permissions: '  - none'
  } satisfies BriefValues)

const realRun: BrokerRun = async (program, args, options) => {
  const result = spawnSync(program, args, {
    cwd: options.cwd,
    timeout: options.timeoutMs,
    encoding: 'utf8',
    env: { ...process.env, ...options.env }
  })
  return { code: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

const plugin = (name: string, over: Partial<ExtPluginInfo> = {}): ExtPluginInfo => ({
  name,
  ok: true,
  problems: [],
  manifest: {
    name,
    displayName: name,
    version: '0.2.0',
    description: `The ${name} plugin.`,
    apiVersion: '^1.0',
    main: 'index.mjs',
    permissions: [],
    contributes: {
      views: [],
      commands: [],
      settingsSections: [],
      taskHooks: [],
      trackerHooks: [],
      pipelineSteps: [],
      auditRules: [],
      statusItems: [],
      languages: []
    }
  },
  enabled: false,
  changed: false,
  granted: [],
  running: false,
  log: [],
  ...over
})

describe('the prompt of a plugin', () => {
  it('reads the wish back from a new brief and from a change brief, also over several lines', () => {
    expect(wishFromBrief(brief('Count the words of the open file.'))).toBe('Count the words of the open file.')
    const long = 'Count the words.\n\nShow them in the status bar.'
    expect(wishFromBrief(brief(long))).toBe(long)
    expect(wishFromBrief(brief('Also count lines.', true))).toBe('Also count lines.')
    expect(wishFromBrief(brief('Windows line ends.').replace(/\n/g, '\r\n'))).toBe('Windows line ends.')
    expect(wishFromBrief('# Some other file\n\nNo wish here.')).toBeUndefined()
  })

  it('joins the first wish with the later changes and leaves the repair brief out', () => {
    expect(profilePrompt([])).toBe('')
    expect(profilePrompt(['Count words.'])).toBe('Count words.')
    expect(profilePrompt(['Count words.', repairWish('built for API ^0.9'), 'Also count lines.'])).toBe(
      'Count words.\n\nChanges asked for later, in order:\n- Also count lines.'
    )
  })

  it('stays within the limit and keeps the latest changes', () => {
    const changes = Array.from({ length: 60 }, (_, i) => `Change number ${i} ${'x'.repeat(80)}`)
    const prompt = profilePrompt(['First wish.', ...changes])
    expect(prompt.length).toBeLessThanOrEqual(MAX_PROMPT)
    expect(prompt.startsWith('First wish.')).toBe(true)
    expect(prompt).toContain('Change number 59')
    expect(prompt).not.toContain('Change number 0 ')
    expect(profilePrompt(['y'.repeat(MAX_PROMPT + 50)]).length).toBe(MAX_PROMPT)
  })

  it('makes a free profile id from any name', () => {
    expect(profileIdOf('Notatki zespołu')).toBe('notatki-zespolu')
    expect(profileIdOf('Local helpers', ['local-helpers'])).toBe('local-helpers-2')
    expect(profileIdOf('!!!')).toBe('profile')
    expect(profileIdOf('a'.repeat(80)).length).toBeLessThanOrEqual(40)
  })

  it('asks for a change with the repair brief when the plugin was built for another API', () => {
    expect(rebuildWish({ name: 'a', prompt: 'Count words.', reason: 'missing' })).toBe('Count words.')
    const text = rebuildWish({ name: 'a', prompt: 'Count words.', reason: 'api' }, 'built for API ^0.9')
    expect(text.startsWith(repairWish('built for API ^0.9'))).toBe(true)
    expect(text.endsWith('Count words.')).toBe(true)
  })
})

describe('profiles across data folders', () => {
  let tmp: string
  let project: ProjectRef

  const extensions = (data: string): string => path.join(tmp, data, 'extensions')

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ext-profiles-')))
    project = { id: 'notes-api', path: path.join(tmp, 'notes-api') }
    fs.mkdirSync(project.path, { recursive: true })
  })

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('reads the wishes of a plugin from its history, oldest first', async () => {
    const folder = path.join(extensions('one'), 'word-count')
    fs.mkdirSync(folder, { recursive: true })
    const git = createPluginGit(realRun, path.join(tmp, 'one', 'plugin-repos'))
    expect(await git.wishes(folder)).toEqual([])
    fs.writeFileSync(path.join(folder, BRIEF_FILE), brief('Count the words of the open file.'))
    await git.commitChanges(folder, 'wish: Count the words of the open file.')
    fs.writeFileSync(path.join(folder, 'index.mjs'), 'export default {}\n')
    await git.commitChanges(folder, 'step 1')
    fs.writeFileSync(path.join(folder, BRIEF_FILE), brief('Also count the lines.', true))
    await git.commitChanges(folder, 'change wish: Also count the lines.')
    expect(await git.wishes(folder)).toEqual(['Count the words of the open file.', 'Also count the lines.'])
  })

  it('exports a profile and imports it into a fresh data folder without enabling anything', async () => {
    const found = [plugin('word-count'), plugin('todo-scan')]
    const wishes: Record<string, string[]> = { 'word-count': ['Count words.', 'Also count lines.'] }
    const first = createProfilesService({
      store: createProfilesStore({ userRoot: extensions('one') }),
      plugins: async () => found,
      wishes: async (name) => wishes[name] ?? []
    })
    const draft = await first.draft()
    expect(draft).toEqual([
      {
        name: 'word-count',
        displayName: 'word-count',
        version: '0.2.0',
        prompt: 'Count words.\n\nChanges asked for later, in order:\n- Also count lines.',
        fromWish: true
      },
      {
        name: 'todo-scan',
        displayName: 'todo-scan',
        version: '0.2.0',
        prompt: 'The todo-scan plugin.',
        fromWish: false
      }
    ])
    first.save(
      {
        id: profileIdOf('Writing helpers'),
        name: 'Writing helpers',
        scope: 'project',
        plugins: draft.map(({ name, prompt, version }) => ({ name, prompt, version }))
      },
      project
    )
    const text = JSON.stringify(first.exportBundle(undefined, project))

    const fresh = extensions('two')
    const second = createProfilesService({
      store: createProfilesStore({ userRoot: fresh }),
      plugins: async () => [],
      wishes: async () => []
    })
    const preview = second.preview(text, '/tmp/profiles.json', project)
    expect(preview.problems).toEqual([])
    expect(preview.profiles).toEqual([
      { id: 'writing-helpers', name: 'Writing helpers', scope: 'project', plugins: 2, exists: false }
    ])
    expect(fs.existsSync(fresh)).toBe(false)

    expect(second.importBundle(text, false, project)).toEqual({
      added: ['writing-helpers'],
      replaced: [],
      kept: [],
      problems: []
    })
    expect(fs.readdirSync(fresh)).toEqual(['profiles.json'])
    second.pick(project, 'writing-helpers')
    const state = second.view(project)
    expect(state.picked).toBe('writing-helpers')
    expect(state.profiles[0]?.plugins.map((p) => p.name)).toEqual(['word-count', 'todo-scan'])
    const [saved] = state.profiles
    if (!saved) throw new Error('the imported profile is missing')
    expect(rebuildPlan(saved, installedOf([])).map((s) => [s.name, s.reason])).toEqual([
      ['word-count', 'missing'],
      ['todo-scan', 'missing']
    ])

    expect(second.preview(text, '/tmp/profiles.json', project).profiles[0]?.exists).toBe(true)
    expect(second.importBundle(text, false, project).kept).toEqual(['writing-helpers'])
    expect(second.importBundle(text, true, project).replaced).toEqual(['writing-helpers'])
  })

  it('names a plugin switched off for another API in the plan, and refuses an empty export or a bad file', () => {
    const service = createProfilesService({
      store: createProfilesStore({ userRoot: extensions('one') }),
      plugins: async () => [],
      wishes: async () => []
    })
    expect(() => service.exportBundle(undefined, project)).toThrow('Nie ma żadnych profili do wyeksportowania.')
    expect(service.preview('{ not json', '/tmp/x.json', project).problems).toEqual(['the file is not JSON'])
    const profile = service.save(
      { id: 'p', name: 'P', scope: 'project', plugins: [{ name: 'word-count', prompt: 'Count words.' }] },
      project
    )
    const old = plugin('word-count', { ok: false, manifest: undefined, incompatible: 'built for API ^0.9' })
    expect(rebuildPlan(profile, installedOf([old]))).toEqual([
      { name: 'word-count', prompt: 'Count words.', reason: 'api' }
    ])
    expect(rebuildPlan(profile, installedOf([plugin('word-count')]))).toEqual([])
  })
})
