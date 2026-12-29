/*
 * Export and import of the person's own data as one archive (format in .docs/how-to/import-export.md).
 *
 * Export collects the ticked sections (projects, pipelines with their layout, the extensions with the per-agent and
 * per-technology scopes and the switches, settings, local tasks, activity numbers), masks anything that looks like a
 * secret, and writes a zip with manifest.json and one JSON file per section. No token, password, API key, MCP
 * environment value or agent session log goes in: the extensions hold only the names of environment variables, the
 * tracker keys live in the system keychain and are never read here, and a session folder is never opened.
 *
 * Import reads such an archive and builds a plan first: for each item the status (new, differs, same, blocked, info).
 * Nothing is written until the person ticks items; an item that differs is replaced only when ticked AND set to
 * "take theirs"; everything replaced is copied first into backups/import-<time>/ in the data folder. The plan is
 * built again from the file when it is applied, so the renderer can only choose among items the file really holds.
 * Extension switches are never switched on by an import, and settings that start programs or open ports are never
 * taken. The module reads and writes through the `TransferEnv` it is given and has no Electron import, so it is
 * tested on temporary folders.
 */
import fs from 'node:fs'
import { writeFresh } from '../task-files'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { buildBundle, parseBundle, type AdditionItem, type BundleItem } from '@shared/additions'
import { sanitizeLabels } from '@shared/labels'
import type { Pipeline, Project } from '@shared/types'
import {
  EXPORT_FORMAT,
  EXPORT_SECTIONS,
  EXPORT_VERSION,
  SECTION_FILES,
  maskDeep,
  sameJson,
  type ArchiveApply,
  type ArchivePreview,
  type ArchiveResult,
  type ExportManifest,
  type ExportSection,
  type ExportSectionInfo,
  type TransferChange
} from '@shared/transfer'
import { createAdditionsStore } from '../additions-store'
import { ensureDir, replaceFile } from '../contained'
import { readZip, writeZip, ZipError } from './zip'
import { mt } from './mt'

export class TransferError extends Error {}

export interface TransferEnv {
  dir: string
  read<T>(name: string, fallback: T): T
  write(name: string, value: unknown): void
  appVersion: string
  platform: string
  now: () => Date
  knownAgent: (id: string) => boolean
  getSettings: () => Record<string, unknown>
  setSettings: (patch: Record<string, unknown>) => void
  pipelines: () => Pipeline[]
}

const ARCHIVE_LIMIT = 50 * 1024 * 1024
const TASK_ROOTS = ['.skribly', '.skryba']
const SETTINGS_BLOCKED = new Set([
  'controlApi',
  'customAgents',
  'machines',
  'shareBrowserWithAgents',
  'cdpPort',
  'autoUpdateAgents'
])

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const rec = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined

const safeKey = (key: string): string =>
  key
    .replace(/[^\w.-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+/, '')
    .slice(0, 80)
    .replace(/[-.]+$/, '') || 'task'

const extensionsStore = (env: TransferEnv) =>
  createAdditionsStore({ userRoot: path.join(env.dir, 'extensions'), knownAgent: env.knownAgent })

const projectsOf = (env: TransferEnv): Project[] => env.read<Project[]>('projects', [])

interface TaskRecord {
  projectPath: string
  key: string
  meta: Record<string, unknown>
  state: string
}

function collectTasks(projects: Project[]): TaskRecord[] {
  const out: TaskRecord[] = []
  for (const project of projects) {
    const seen = new Set<string>()
    for (const root of TASK_ROOTS) {
      const base = path.join(project.path, root, 'tasks')
      let names: string[] = []
      try {
        names = fs.readdirSync(base)
      } catch {
        continue
      }
      for (const name of names) {
        if (seen.has(name)) continue
        try {
          const dir = path.join(base, name)
          const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'))
          let state = ''
          try {
            state = fs.readFileSync(path.join(dir, 'STATE.md'), 'utf8')
          } catch {}
          seen.add(name)
          out.push({ projectPath: project.path, key: str(meta.key) || name, meta, state })
        } catch {}
      }
    }
  }
  return out
}

interface ExtensionsFile {
  bundle: ReturnType<typeof buildBundle>
  switches: Array<{ kind: string; name: string; scope: unknown; projects: string[] }>
}

function collectExtensions(env: TransferEnv): ExtensionsFile {
  const store = extensionsStore(env)
  const items = store.list()
  const bundle = store.exportBundle(undefined)
  const paths = new Map(projectsOf(env).map((p) => [p.id, p.path]))
  let index: { enabled?: Record<string, Record<string, string>> } = {}
  try {
    index = JSON.parse(fs.readFileSync(path.join(env.dir, 'extensions', 'index.json'), 'utf8'))
  } catch {
    index = {}
  }
  const switches = items
    .map((i) => ({
      kind: i.kind,
      name: i.name,
      scope: i.scope,
      projects: Object.keys(index.enabled?.[i.id] ?? {})
        .map((id) => paths.get(id))
        .filter((p): p is string => Boolean(p))
    }))
    .filter((s) => s.projects.length)
  return { bundle, switches }
}

const cleanConfig = (config: Record<string, unknown>): Record<string, unknown> =>
  config.labels === undefined ? config : { ...config, labels: sanitizeLabels(config.labels) }

function collectSection(env: TransferEnv, id: ExportSection): { value: unknown; count: number } {
  switch (id) {
    case 'projects': {
      const list = projectsOf(env).map((p) => ({
        name: p.name,
        path: p.path,
        color: p.color,
        pinned: Boolean(p.pinned),
        archived: p.archived || undefined,
        config: p.config
      }))
      return { value: list, count: list.length }
    }
    case 'pipelines': {
      const saved = env.read<Pipeline[]>('pipelines', [])
      return { value: saved, count: saved.length }
    }
    case 'extensions': {
      const file = collectExtensions(env)
      return { value: file, count: file.bundle.items.length }
    }
    case 'settings': {
      const settings = env.getSettings()
      return { value: settings, count: Object.keys(settings).length }
    }
    case 'tasks': {
      const list = collectTasks(projectsOf(env))
      return { value: list, count: list.length }
    }
    case 'usage': {
      const activity = rec(env.read<unknown>('activity-cache', null))
      const days = Array.isArray(activity?.days) ? activity.days : []
      const value = activity
        ? {
            days,
            totalYear: activity.totalYear,
            week: activity.week,
            streak: activity.streak,
            longestStreak: activity.longestStreak,
            updatedAt: activity.updatedAt
          }
        : null
      return { value, count: days.length }
    }
  }
}

export function exportSections(env: TransferEnv): ExportSectionInfo[] {
  return EXPORT_SECTIONS.map((id) => ({ id, count: collectSection(env, id).count }))
}

export function buildArchive(
  env: TransferEnv,
  sections: ExportSection[]
): { data: Buffer; sections: ExportSectionInfo[] } {
  const chosen = EXPORT_SECTIONS.filter((s) => sections.includes(s))
  if (!chosen.length) throw new TransferError(mt('Zaznacz, co wyeksportować.'))
  const manifest: ExportManifest = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    appVersion: env.appVersion,
    createdAt: env.now().toISOString(),
    platform: env.platform,
    sections: {}
  }
  const files: Array<{ name: string; data: Buffer }> = []
  const infos: ExportSectionInfo[] = []
  for (const id of chosen) {
    const { value, count } = collectSection(env, id)
    manifest.sections[id] = { file: SECTION_FILES[id], count }
    infos.push({ id, count })
    files.push({ name: SECTION_FILES[id], data: Buffer.from(JSON.stringify(maskDeep(value), null, 2) + '\n') })
  }
  files.unshift({ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2) + '\n') })
  return { data: writeZip(files, env.now()), sections: infos }
}

interface PlanItem {
  change: TransferChange
  run?: (ctx: RunContext) => void
}

interface RunContext {
  env: TransferEnv
  backup: (name: string, value: unknown) => void
}

export function readArchive(file: string): { manifest: ExportManifest; files: Map<string, Buffer> } {
  let stat: fs.Stats
  try {
    stat = fs.statSync(file)
  } catch {
    throw new TransferError(mt('Nie można otworzyć tego pliku.'))
  }
  if (!stat.isFile() || stat.size > ARCHIVE_LIMIT)
    throw new TransferError(mt('Archiwum jest za duże albo nie jest plikiem.'))
  let files: Map<string, Buffer>
  try {
    files = readZip(fs.readFileSync(file))
  } catch (error) {
    if (error instanceof ZipError)
      throw new TransferError(mt('To nie jest archiwum eksportu Skribly albo jest uszkodzone.'))
    throw error
  }
  let manifest: ExportManifest
  try {
    manifest = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? '')
  } catch {
    throw new TransferError(mt('Archiwum nie ma poprawnego pliku manifest.json.'))
  }
  if (manifest?.format !== EXPORT_FORMAT || typeof manifest.version !== 'number' || !rec(manifest.sections))
    throw new TransferError(mt('To nie jest archiwum eksportu Skribly.'))
  if (manifest.version > EXPORT_VERSION)
    throw new TransferError(
      mt('Archiwum pochodzi z nowszej wersji aplikacji. Zaktualizuj aplikację i spróbuj jeszcze raz.')
    )
  return { manifest, files }
}

const sectionJson = (files: Map<string, Buffer>, id: ExportSection): unknown => {
  const raw = files.get(SECTION_FILES[id])
  if (!raw) throw new Error('missing')
  return JSON.parse(raw.toString('utf8'))
}

const broken = (id: ExportSection, note: string): PlanItem => ({
  change: { id: `${id}:broken`, section: id, label: SECTION_FILES[id], status: 'blocked', note }
})

function planProjects(env: TransferEnv, data: unknown): PlanItem[] {
  if (!Array.isArray(data)) throw new Error('shape')
  const current = projectsOf(env)
  const items: PlanItem[] = []
  for (const raw of data) {
    const r = rec(raw)
    if (!r || !path.isAbsolute(str(r.path)) || !str(r.name)) continue
    const p = {
      name: str(r.name),
      path: path.resolve(str(r.path)),
      color: str(r.color),
      pinned: Boolean(r.pinned),
      config: cleanConfig(rec(r.config) ?? {})
    }
    const id = `projects:${p.path}`
    const mine = current.find((c) => c.path === p.path)
    const here = fs.existsSync(p.path)
    if (!mine) {
      items.push({
        change: {
          id,
          section: 'projects',
          label: p.name,
          detail: p.path,
          status: 'new',
          note: here ? undefined : mt('Folderu nie ma na tym komputerze.')
        },
        run: ({ env: e }) => {
          const all = projectsOf(e)
          all.push({
            id: randomUUID(),
            name: p.name,
            path: p.path,
            color: p.color || '#6366f1',
            addedAt: e.now().toISOString(),
            pinned: p.pinned,
            ...(r.archived === true ? { archived: true } : {}),
            config: p.config
          } as Project)
          e.write('projects', all)
        }
      })
    } else if (
      sameJson(
        { n: mine.name, c: mine.color, p: Boolean(mine.pinned), g: mine.config },
        { n: p.name, c: p.color || mine.color, p: p.pinned, g: p.config }
      )
    ) {
      items.push({ change: { id, section: 'projects', label: p.name, detail: p.path, status: 'same' } })
    } else {
      items.push({
        change: {
          id,
          section: 'projects',
          label: p.name,
          detail: mt('{0} (u Ciebie: {1})', p.path, mine.name),
          status: 'differs'
        },
        run: ({ env: e, backup }) => {
          backup('projects', mine)
          e.write(
            'projects',
            projectsOf(e).map((c) =>
              c.path === p.path
                ? Object.assign({}, c, { name: p.name, color: p.color || c.color, pinned: p.pinned, config: p.config })
                : c
            )
          )
        }
      })
    }
  }
  return items
}

function planPipelines(env: TransferEnv, data: unknown): PlanItem[] {
  if (!Array.isArray(data)) throw new Error('shape')
  const current = env.pipelines()
  const items: PlanItem[] = []
  for (const raw of data) {
    const r = rec(raw)
    if (!r || !str(r.id) || !str(r.name) || !Array.isArray(r.steps)) continue
    const p = r as unknown as Pipeline
    const id = `pipelines:${p.id}`
    const label = `${p.name} (${p.steps.length})`
    const mine = current.find((c) => c.id === p.id)
    if (!mine) {
      items.push({
        change: { id, section: 'pipelines', label, status: 'new' },
        run: ({ env: e }) => e.write('pipelines', [...e.pipelines(), p])
      })
    } else if (sameJson(mine, p)) {
      items.push({ change: { id, section: 'pipelines', label, status: 'same' } })
    } else {
      items.push({
        change: { id, section: 'pipelines', label, detail: mt('u Ciebie: {0}', mine.name), status: 'differs' },
        run: ({ env: e, backup }) => {
          backup('pipelines', mine)
          e.write(
            'pipelines',
            e.pipelines().map((c) => (c.id === p.id ? p : c))
          )
        }
      })
    }
  }
  return items
}

const scopeText = (s: unknown): string => {
  const r = rec(s)
  return r ? (r.id ? `${str(r.kind)}:${str(r.id)}` : str(r.kind)) : ''
}

const itemSignature = (i: {
  text?: string
  description?: string
  mcp?: unknown
  skill?: { files: unknown } | undefined
}): string => JSON.stringify([i.text ?? '', i.description ?? '', i.mcp ?? null, i.skill ? i.skill.files : null])

function planExtensions(env: TransferEnv, data: unknown): PlanItem[] {
  const file = rec(data)
  if (!file) throw new Error('shape')
  let parsed: ReturnType<typeof parseBundle>
  try {
    parsed = parseBundle(JSON.stringify(file.bundle), env.knownAgent)
  } catch (error) {
    return [broken('extensions', (error as Error).message)]
  }
  const store = extensionsStore(env)
  const current = store.list()
  const raw = (rec(file.bundle)?.items ?? []) as BundleItem[]
  const items: PlanItem[] = []
  parsed.forEach((p, n) => {
    const source = raw[n]
    const id = `extensions:${p.kind}:${scopeText(p.scope)}:${p.name}`
    const label = `${p.name} (${p.kind}, ${scopeText(p.scope)})`
    const mine: AdditionItem | undefined = current.find(
      (c) => c.kind === p.kind && c.name === p.name && scopeText(c.scope) === scopeText(p.scope)
    )
    const bundleOf = (): string => JSON.stringify(buildBundle([source], env.now()))
    const importOne = (e: TransferEnv): void => {
      extensionsStore(e).importBundle(bundleOf(), 'archive')
    }
    if (!mine) {
      items.push({ change: { id, section: 'extensions', label, status: 'new' }, run: ({ env: e }) => importOne(e) })
      return
    }
    const mineBundle = store.exportBundle([mine.id]).items[0]
    if (itemSignature(mineBundle) === itemSignature(source)) {
      items.push({ change: { id, section: 'extensions', label, status: 'same' } })
      return
    }
    items.push({
      change: {
        id,
        section: 'extensions',
        label,
        status: 'differs',
        note: mt('Po zamianie dodatek jest wyłączony, dopóki go nie włączysz.')
      },
      run: ({ env: e, backup }) => {
        backup('extensions', mineBundle)
        extensionsStore(e).remove(mine.id)
        importOne(e)
      }
    })
  })
  const switches = Array.isArray(file.switches) ? file.switches.length : 0
  if (switches)
    items.push({
      change: {
        id: 'extensions:switches',
        section: 'extensions',
        label: mt('Przełączniki projektów: {0}', switches),
        status: 'info',
        note: mt('Zostają wyłączone. Włączasz je sam, bo dodatek wpływa na to, co robi agent.')
      }
    })
  return items
}

function planSettings(env: TransferEnv, data: unknown): PlanItem[] {
  const theirs = rec(data)
  if (!theirs) throw new Error('shape')
  const mine = env.getSettings()
  const items: PlanItem[] = []
  for (const [key, value] of Object.entries(theirs)) {
    if (!(key in mine)) continue
    const id = `settings:${key}`
    if (SETTINGS_BLOCKED.has(key)) {
      if (!sameJson(mine[key], value))
        items.push({
          change: {
            id,
            section: 'settings',
            label: key,
            status: 'blocked',
            note: mt('To ustawienie nie jest przenoszone z archiwum.')
          }
        })
      continue
    }
    if (sameJson(mine[key], value)) continue
    if (typeof mine[key] !== typeof value || Array.isArray(mine[key]) !== Array.isArray(value)) continue
    items.push({
      change: { id, section: 'settings', label: key, detail: JSON.stringify(value).slice(0, 120), status: 'differs' },
      run: ({ env: e, backup }) => {
        backup('settings', { [key]: mine[key] })
        e.setSettings({ [key]: value })
      }
    })
  }
  return items
}

function planTasks(env: TransferEnv, data: unknown): PlanItem[] {
  if (!Array.isArray(data)) throw new Error('shape')
  const projects = projectsOf(env)
  const items: PlanItem[] = []
  for (const raw of data) {
    const r = rec(raw)
    const meta = rec(r?.meta)
    if (!r || !meta || !str(r.key) || !path.isAbsolute(str(r.projectPath))) continue
    const projectPath = path.resolve(str(r.projectPath))
    const key = safeKey(str(r.key))
    const id = `tasks:${projectPath}:${key}`
    const label = `${key}: ${str(meta.title)}`.slice(0, 120)
    const project = projects.find((p) => p.path === projectPath)
    if (!project || !fs.existsSync(projectPath)) {
      items.push({
        change: {
          id,
          section: 'tasks',
          label,
          status: 'blocked',
          note: mt('Projektu nie ma na tym komputerze. Najpierw zabierz projekt.')
        }
      })
      continue
    }
    const parts = ['.skribly', 'tasks', key]
    const dir = path.join(projectPath, ...parts)
    const state = str(r.state)
    let haveMeta: string | undefined
    let haveState = ''
    try {
      haveMeta = fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')
      haveState = fs.existsSync(path.join(dir, 'STATE.md')) ? fs.readFileSync(path.join(dir, 'STATE.md'), 'utf8') : ''
    } catch {
      haveMeta = undefined
    }
    let haveParsed: unknown
    try {
      haveParsed = haveMeta === undefined ? undefined : JSON.parse(haveMeta)
    } catch {
      haveParsed = undefined
    }
    const write = (): void => {
      ensureDir(projectPath, parts)
      replaceFile(projectPath, [...parts, 'meta.json'], JSON.stringify(meta, null, 2))
      if (state) replaceFile(projectPath, [...parts, 'STATE.md'], state)
    }
    if (haveMeta === undefined) items.push({ change: { id, section: 'tasks', label, status: 'new' }, run: write })
    else if (haveState === state && haveParsed !== undefined && sameJson(haveParsed, meta))
      items.push({ change: { id, section: 'tasks', label, status: 'same' } })
    else
      items.push({
        change: { id, section: 'tasks', label, status: 'differs' },
        run: ({ backup }) => {
          backup('tasks', {
            projectPath,
            key,
            meta: haveParsed ?? null,
            ...(haveParsed === undefined ? { metaText: haveMeta } : {}),
            state: haveState
          })
          write()
        }
      })
  }
  return items
}

function planUsage(data: unknown): PlanItem[] {
  const r = rec(data)
  const days = Array.isArray(r?.days) ? r.days.length : 0
  return [
    {
      change: {
        id: 'usage:numbers',
        section: 'usage',
        label: mt('Liczby aktywności: {0} dni', days),
        status: 'info',
        note: mt('Zostają w archiwum jako zapis. Aplikacja liczy je od nowa z Twoich repozytoriów i nie nadpisuje ich.')
      }
    }
  ]
}

export function planArchive(env: TransferEnv, files: Map<string, Buffer>, manifest: ExportManifest): PlanItem[] {
  const out: PlanItem[] = []
  for (const id of EXPORT_SECTIONS) {
    if (!manifest.sections[id]) continue
    try {
      const data = sectionJson(files, id)
      const plan =
        id === 'projects'
          ? planProjects(env, data)
          : id === 'pipelines'
            ? planPipelines(env, data)
            : id === 'extensions'
              ? planExtensions(env, data)
              : id === 'settings'
                ? planSettings(env, data)
                : id === 'tasks'
                  ? planTasks(env, data)
                  : planUsage(data)
      out.push(...plan)
    } catch {
      out.push(broken(id, mt('Tego pliku nie da się odczytać. Pominięto całą sekcję.')))
    }
  }
  return out
}

export function previewArchive(env: TransferEnv, file: string): ArchivePreview {
  const { manifest, files } = readArchive(file)
  return { file, manifest, changes: planArchive(env, files, manifest).map((i) => i.change) }
}

export function applyArchive(env: TransferEnv, opts: ArchiveApply): ArchiveResult {
  const { manifest, files } = readArchive(opts.file)
  const plan = planArchive(env, files, manifest)
  let backupDir: string | undefined
  let n = 0
  const backup = (name: string, value: unknown): void => {
    if (!backupDir) {
      const stamp = env.now().toISOString().replace(/[:.]/g, '-')
      backupDir = path.join(env.dir, 'backups', `import-${stamp}`)
      fs.mkdirSync(backupDir, { recursive: true })
    }
    writeFresh(path.join(backupDir, `${name}-${++n}.json`), JSON.stringify({ replaced: value }, null, 2))
  }
  let applied = 0
  let skipped = 0
  for (const item of plan) {
    const { change } = item
    if (!opts.take.includes(change.id)) continue
    if (!item.run || change.status === 'same' || change.status === 'info' || change.status === 'blocked') {
      skipped++
      continue
    }
    if (change.status === 'differs' && opts.choices[change.id] !== 'take') {
      skipped++
      continue
    }
    item.run({ env, backup })
    applied++
  }
  return { applied, skipped, backup: backupDir }
}
