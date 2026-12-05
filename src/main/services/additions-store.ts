/*
 * Plain-file store of the Extensions tab. The person's own additions live in one folder (`extensions/` in the app's
 * data folder): an `index.json` with the additions and the per-project switches, and one folder per imported skill
 * under `skills/<id>/`. A team's additions live in the repository, in `.skribly/extensions/` with the same shape and
 * no switches, and are listed with that source; the folder is read-only for the store when it cannot be written.
 * Switches are always kept on the person's side, never in the repository, and everything is off until it is switched
 * on for a project, so a cloned repository cannot hand instructions to an agent by itself. Each switch is bound to a
 * SHA-256 of the content it was given for: when the content changes in any way other than an edit in the app (a git
 * pull, a hand edit), the addition counts as off and is marked as changed until the person switches it on again.
 * Every index entry is checked again when it is read (the id form, then the same checks a new addition passes), and
 * an entry that fails is ignored and counted. Every path is resolved through the containment helper, so no read,
 * write or removal goes through a symbolic link or leaves its folder; a team folder with a link in it is treated as
 * absent. Nothing here runs a command and no secret is stored. The module takes its folders as arguments and has no
 * Electron import, so it is tested on temporary folders.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import {
  AdditionError,
  MAX_SKILL_BYTES,
  MAX_SKILL_FILES,
  MAX_SKILL_FILE_BYTES,
  additionTokens,
  buildBundle,
  checkAddition,
  checkReport,
  findSecret,
  isAdditionId,
  parseBundle,
  safeSkillPath,
  scopeApplies,
  type Addition,
  type AdditionBundle,
  type AdditionCheck,
  type AdditionInput,
  type AdditionItem,
  type AdditionLocation,
  type AdditionOrigin,
  type AdditionScope,
  type AdditionsImportPreview,
  type BundleItem,
  type BundleSkillFile,
  type CheckedAddition
} from '@shared/additions'
import {
  ensureDir,
  inside,
  readInside,
  readNoFollow,
  removeInside,
  replaceFile,
  segmentOk,
  writeNew
} from './contained'

export { AdditionError }

type Switches = Record<string, Record<string, string>>

interface IndexFile {
  items: Addition[]
  enabled: Switches
  kept: unknown[]
  ignored: number
  broken: boolean
}

interface Root {
  location: AdditionLocation
  base: string
  parts: string[]
}

export interface StoreOptions {
  userRoot: string
  knownAgent: (id: string) => boolean
  now?: () => Date
  newId?: () => string
}

export interface ProjectRef {
  id: string
  path: string
}

export interface StoreState {
  items: AdditionItem[]
  ignored: number
  teamRefused: boolean
}

const TEAM_PARTS = ['.skribly', 'extensions']
const INDEX = 'index.json'
const USER_INDEX_VERSION = 2
const MAX_INDEX_BYTES = 16 * 1024 * 1024
const HASH = /^[a-f0-9]{64}$/
const PROJECT_ID = /^[A-Za-z0-9][\w.:-]{0,127}$/
const ORIGINS: ReadonlySet<AdditionOrigin['type']> = new Set(['created', 'import', 'skill-folder', 'team'])
const MARKER = '.skribly-extension'
const SKILL_BASES = [
  ['.claude', 'skills'],
  ['.agents', 'skills']
]
const SKIP_DIRS = new Set(['.git', 'node_modules', '__MACOSX'])

export const teamRoot = (projectPath: string): string => path.join(projectPath, ...TEAM_PARTS)

export function isWritable(dir: string, stop: string): boolean {
  let at = dir
  while (!fs.existsSync(at)) {
    if (at === stop || path.dirname(at) === at) break
    at = path.dirname(at)
  }
  try {
    fs.accessSync(at, fs.constants.W_OK)
    const index = path.join(dir, INDEX)
    if (fs.existsSync(index)) fs.accessSync(index, fs.constants.W_OK)
    return true
  } catch {
    return false
  }
}

const CONTROL = new RegExp(`[${String.fromCharCode(0)}-${String.fromCharCode(31)}]`)
const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const optionalString = (v: unknown): boolean => v === undefined || v === null || typeof v === 'string'
const stamp = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length <= 40 && !CONTROL.test(v) ? v : undefined

function storedAddition(
  raw: unknown,
  location: AdditionLocation,
  knownAgent: (id: string) => boolean
): Addition | undefined {
  if (!isObject(raw) || !isAdditionId(raw.id, location)) return undefined
  if (typeof raw.name !== 'string' || !optionalString(raw.description) || !optionalString(raw.text)) return undefined
  let checked: CheckedAddition
  try {
    checked = checkAddition(
      {
        kind: raw.kind as AdditionInput['kind'],
        scope: raw.scope as AdditionScope,
        name: raw.name,
        description: (raw.description as string | null) ?? undefined,
        text: (raw.text as string | null) ?? undefined,
        mcp: raw.mcp as AdditionInput['mcp']
      },
      knownAgent
    )
  } catch {
    return undefined
  }
  const o = isObject(raw.origin) ? raw.origin : {}
  let type: AdditionOrigin['type'] = ORIGINS.has(o.type as AdditionOrigin['type'])
    ? (o.type as AdditionOrigin['type'])
    : 'created'
  if (location === 'team' && type === 'created') type = 'team'
  const origin: AdditionOrigin = { type }
  if (typeof o.detail === 'string' && o.detail.length <= 120 && !CONTROL.test(o.detail)) origin.detail = o.detail
  const addition: Addition = { id: raw.id, ...checked, origin, addedAt: stamp(raw.addedAt) ?? '' }
  if (checked.kind === 'skill') {
    const n = isObject(raw.skill) ? raw.skill.files : undefined
    addition.skill = { files: typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_SKILL_FILES ? n : 0 }
  }
  const updated = stamp(raw.updatedAt)
  if (updated) addition.updatedAt = updated
  return addition
}

const emptyIndex = (): IndexFile => ({ items: [], enabled: {}, kept: [], ignored: 0, broken: false })

const brokenIndex = (): IndexFile => ({ ...emptyIndex(), broken: true })

function readIndex(root: Root, knownAgent: (id: string) => boolean): IndexFile {
  const buffer = readInside(root.base, [...root.parts, INDEX], MAX_INDEX_BYTES)
  if (!buffer) return emptyIndex()
  let data: unknown
  try {
    data = JSON.parse(buffer.toString('utf8'))
  } catch {
    return brokenIndex()
  }
  if (!isObject(data) || (data.items !== undefined && !Array.isArray(data.items))) return brokenIndex()
  const out = emptyIndex()
  const seen = new Set<string>()
  for (const raw of Array.isArray(data.items) ? data.items : []) {
    const addition = storedAddition(raw, root.location, knownAgent)
    if (addition && !seen.has(addition.id)) {
      seen.add(addition.id)
      out.items.push(addition)
    } else {
      out.ignored++
      out.kept.push(raw)
    }
  }
  if (root.location === 'user' && data.version === USER_INDEX_VERSION && isObject(data.enabled)) {
    for (const [id, per] of Object.entries(data.enabled)) {
      if (!isAdditionId(id) || !isObject(per)) {
        out.ignored++
        continue
      }
      const clean: Record<string, string> = {}
      for (const [projectId, hash] of Object.entries(per)) {
        if (PROJECT_ID.test(projectId) && typeof hash === 'string' && HASH.test(hash)) clean[projectId] = hash
        else out.ignored++
      }
      if (Object.keys(clean).length) out.enabled[id] = clean
    }
  }
  return out
}

function requireIntact(index: IndexFile): void {
  if (index.broken)
    throw new AdditionError(
      'Plik index.json dodatków nie daje się odczytać (na przykład zostały w nim znaczniki konfliktu git), więc go nie nadpisuję. Napraw go ręcznie.'
    )
}

function writeIndex(root: Root, index: IndexFile): void {
  requireIntact(index)
  const items = [...index.items, ...index.kept]
  const body =
    root.location === 'user' ? { version: USER_INDEX_VERSION, items, enabled: index.enabled } : { version: 1, items }
  replaceFile(root.base, [...root.parts, INDEX], JSON.stringify(body, null, 2) + '\n')
}

const isText = (buffer: Buffer): boolean => !buffer.subarray(0, 8000).includes(0)

const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex')

function frontmatter(text: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, '\n'))
  const out: Record<string, string> = {}
  if (!m) return out
  for (const line of m[1].split('\n')) {
    const kv = /^(\w[\w-]*):\s*(.*)$/.exec(line)
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '')
  }
  return out
}

export interface SkillFile {
  path: string
  data: Buffer
}

export function contentHash(
  a: Pick<Addition, 'kind' | 'scope' | 'name' | 'description' | 'text' | 'mcp'>,
  files?: SkillFile[]
): string {
  const m = a.mcp
  const skill = files
    ? files.map((f) => [f.path, sha256(f.data)]).toSorted((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
    : null
  return sha256(
    JSON.stringify({
      kind: a.kind,
      scope: [a.scope.kind, 'id' in a.scope ? a.scope.id : null],
      name: a.name,
      description: a.description ?? null,
      text: a.text ?? null,
      mcp: m
        ? [m.transport, m.command ?? null, m.args ?? [], m.url ?? null, m.envVars ?? [], m.bearerTokenEnv ?? null]
        : null,
      skill
    })
  )
}

function walkSkill(folder: string, stored: boolean): SkillFile[] {
  const files: SkillFile[] = []
  let total = 0
  const walk = (dir: string, rel: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.DS_Store' || entry.name === MARKER) continue
      const relPath = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory())) {
        if (stored)
          throw new AdditionError(
            'Odmowa: skill w folderze dodatków zawiera dowiązanie symboliczne albo plik specjalny.'
          )
        continue
      }
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, relPath)
        continue
      }
      if (!safeSkillPath(relPath)) throw new AdditionError('Skill ma niepoprawną ścieżkę pliku.')
      const size = fs.lstatSync(full).size
      total += size
      if (files.length >= MAX_SKILL_FILES || size > MAX_SKILL_FILE_BYTES || total > MAX_SKILL_BYTES)
        throw new AdditionError('Folder skilla jest za duży.')
      const data = readNoFollow(full, MAX_SKILL_FILE_BYTES)
      if (isText(data) && findSecret(data.toString('utf8')))
        throw new AdditionError(
          'Odmowa: plik skilla wygląda na zawierający sekret (klucz, token lub hasło). Usuń go z folderu i spróbuj ponownie.'
        )
      files.push({ path: relPath, data })
    }
  }
  walk(folder, '')
  return files
}

export function readSkillFolder(folder: string): { files: SkillFile[]; name: string; description?: string } {
  let stat: fs.Stats
  try {
    stat = fs.statSync(folder)
  } catch {
    throw new AdditionError('Nie ma takiego folderu skilla.')
  }
  if (!stat.isDirectory()) throw new AdditionError('Wskaż folder skilla, a nie plik.')
  const files = walkSkill(folder, false)
  const main = files.find((f) => f.path === 'SKILL.md')
  if (!main) throw new AdditionError('W folderze skilla brakuje pliku SKILL.md.')
  const meta = frontmatter(main.data.toString('utf8'))
  return { files, name: meta.name?.trim() || path.basename(folder), description: meta.description?.trim() || undefined }
}

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'skill'

const teamOf = (project: ProjectRef): Root => ({ location: 'team', base: project.path, parts: [...TEAM_PARTS] })

const exists = (item: { kind: string; name: string; scope: AdditionScope }, current: AdditionItem[]) =>
  current.some(
    (i) => i.kind === item.kind && i.name === item.name && JSON.stringify(i.scope) === JSON.stringify(item.scope)
  )

function projectSkillDirs(scope: AdditionScope, name: string): string[] {
  const n = slug(name)
  if (scope.kind === 'agent') return [scope.id === 'claude' ? `.claude/skills/${n}` : `.agents/skills/${n}`]
  return [`.claude/skills/${n}`, `.agents/skills/${n}`]
}

const isOurs = (base: string, parts: string[], id: string): boolean => {
  try {
    const marker = readInside(base, [...parts, MARKER], 4096)
    return Boolean(marker) && (JSON.parse((marker as Buffer).toString('utf8')) as { id?: string }).id === id
  } catch {
    return false
  }
}

function uninstallSkill(id: string, project: ProjectRef): string[] {
  const removed: string[] = []
  for (const base of SKILL_BASES) {
    let skills: string | undefined
    try {
      skills = inside(project.path, base, 'dir')
    } catch {
      continue
    }
    if (!skills) continue
    for (const entry of fs.readdirSync(skills, { withFileTypes: true })) {
      if (!entry.isDirectory() || !segmentOk(entry.name)) continue
      const parts = [...base, entry.name]
      try {
        if (!isOurs(project.path, parts, id)) continue
        removeInside(project.path, parts)
        removed.push(path.join(project.path, ...parts))
      } catch {
        continue
      }
    }
  }
  return removed
}

export function createAdditionsStore(opts: StoreOptions) {
  const now = opts.now ?? (() => new Date())
  const newId = opts.newId ?? (() => randomUUID().replace(/-/g, '').slice(0, 8))
  const user: Root = { location: 'user', base: opts.userRoot, parts: [] }
  const read = (root: Root): IndexFile => readIndex(root, opts.knownAgent)

  const rootOf = (location: AdditionLocation, project?: ProjectRef): Root => {
    if (location === 'user') return user
    if (!project) throw new AdditionError('Dodatki zespołu wymagają wybranego projektu.')
    return teamOf(project)
  }

  function skillDir(root: Root, id: string): string[] {
    if (!isAdditionId(id, root.location)) throw new AdditionError('Niepoprawny identyfikator dodatku.')
    const parts = [...root.parts, 'skills', id]
    const skills = path.resolve(root.base, ...root.parts, 'skills')
    if (!path.resolve(root.base, ...parts).startsWith(skills + path.sep))
      throw new AdditionError('Niepoprawny identyfikator dodatku.')
    return parts
  }

  function checkTeamTree(root: Root): void {
    if (!inside(root.base, root.parts, 'dir')) return
    const skills = inside(root.base, [...root.parts, 'skills'], 'dir')
    if (!skills) return
    for (const entry of fs.readdirSync(skills, { withFileTypes: true })) {
      if (entry.isSymbolicLink())
        throw new AdditionError('Odmowa: folder dodatków zespołu zawiera dowiązanie symboliczne.')
    }
  }

  function teamState(project: ProjectRef): { root: Root; index: IndexFile; refused: boolean } {
    const root = teamOf(project)
    try {
      checkTeamTree(root)
      const index = read(root)
      return index.broken ? { root, index: emptyIndex(), refused: true } : { root, index, refused: false }
    } catch (error) {
      if (error instanceof AdditionError) return { root, index: emptyIndex(), refused: true }
      throw error
    }
  }

  const teamWritable = (project?: ProjectRef): boolean =>
    project ? !teamState(project).refused && isWritable(teamRoot(project.path), project.path) : false

  function find(id: string, project?: ProjectRef): { addition: Addition; root: Root } | undefined {
    if (!isAdditionId(id)) return undefined
    if (id.startsWith('u-')) {
      const own = read(user).items.find((i) => i.id === id)
      return own ? { addition: own, root: user } : undefined
    }
    if (!project) return undefined
    const team = teamState(project)
    const hit = team.refused ? undefined : team.index.items.find((i) => i.id === id)
    return hit ? { addition: hit, root: team.root } : undefined
  }

  const requireWritable = (location: AdditionLocation, project?: ProjectRef): void => {
    if (location === 'team' && !project) throw new AdditionError('Dodatki zespołu wymagają wybranego projektu.')
    if (location === 'team' && !teamWritable(project))
      throw new AdditionError('Folder dodatków zespołu jest tylko do odczytu.')
  }

  function storedSkillFiles(root: Root, id: string): SkillFile[] {
    const dir = inside(root.base, skillDir(root, id), 'dir')
    return dir ? walkSkill(dir, true) : []
  }

  const hashOf = (root: Root, a: Addition): string =>
    contentHash(a, a.kind === 'skill' ? storedSkillFiles(root, a.id) : undefined)

  const softHashOf = (root: Root, a: Addition): string | undefined => {
    try {
      return hashOf(root, a)
    } catch {
      return undefined
    }
  }

  function softSkillMainSize(root: Root, id: string): number | undefined {
    try {
      const main = storedSkillFiles(root, id).find((f) => f.path === 'SKILL.md')
      return main ? main.data.toString('utf8').length : undefined
    } catch {
      return undefined
    }
  }

  function check(id: string, project?: ProjectRef): AdditionCheck {
    const hit = find(id, project)
    if (!hit) throw new AdditionError('Nie znaleziono dodatku do sprawdzenia.')
    const report = checkReport(hit.addition, opts.knownAgent)
    if (hit.addition.kind !== 'skill') return report
    const passed = [...report.passed]
    const problems = [...report.problems]
    let files: SkillFile[] = []
    try {
      files = storedSkillFiles(hit.root, id)
      if (files.length > MAX_SKILL_FILES) problems.push('Skill ma za dużo plików.')
      else passed.push('Liczba i rozmiar plików skilla mieszczą się w limitach, a w plikach nie ma sekretów.')
    } catch (error) {
      if (!(error instanceof AdditionError)) throw error
      problems.push(error.message)
    }
    if (!problems.length || files.length) {
      const main = files.find((f) => f.path === 'SKILL.md')
      if (!main) problems.push('W folderze skilla brakuje pliku SKILL.md.')
      else {
        passed.push('Plik SKILL.md istnieje.')
        const meta = frontmatter(main.data.toString('utf8'))
        if (meta.name?.trim()) passed.push('SKILL.md ma nazwę.')
        else problems.push('W SKILL.md brakuje nazwy (pole name w nagłówku).')
        if (meta.description?.trim()) passed.push('SKILL.md ma opis.')
        else problems.push('W SKILL.md brakuje opisu (pole description w nagłówku).')
      }
    }
    return { ok: !problems.length, passed, problems }
  }

  function itemOf(a: Addition, root: Root, writable: boolean, switches: Switches, project?: ProjectRef): AdditionItem {
    const bound = project ? switches[a.id]?.[project.id] : undefined
    const hash = softHashOf(root, a)
    const enabled = Boolean(bound && hash && bound === hash)
    const item: AdditionItem = { ...a, location: root.location, writable, enabled }
    const tokens = additionTokens(a, a.kind === 'skill' ? softSkillMainSize(root, a.id) : undefined)
    if (tokens !== undefined) item.tokens = tokens
    if (bound && !enabled) item.changed = true
    if (hash) item.contentHash = hash
    return item
  }

  function state(project?: ProjectRef): StoreState {
    const own = read(user)
    let ignored = own.ignored
    let teamRefused = false
    const items = own.items.map((a) => itemOf(a, user, true, own.enabled, project))
    if (project) {
      const team = teamState(project)
      teamRefused = team.refused
      ignored += team.index.ignored
      const writable = !team.refused && isWritable(teamRoot(project.path), project.path)
      for (const a of team.index.items) items.push(itemOf(a, team.root, writable, own.enabled, project))
    }
    items.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
    return { items, ignored, teamRefused }
  }

  const list = (project?: ProjectRef): AdditionItem[] => state(project).items

  function copySkill(files: SkillFile[], root: Root, id: string): void {
    const parts = skillDir(root, id)
    const rels = files.map((f) => safeSkillPath(f.path))
    if (rels.some((r) => !r) || new Set(rels).size !== rels.length)
      throw new AdditionError('Skill ma niepoprawną ścieżkę pliku.')
    removeInside(root.base, parts)
    ensureDir(root.base, parts)
    files.forEach((f, i) => writeNew(root.base, [...parts, ...(rels[i] as string).split('/')], f.data))
  }

  function rebind(id: string, before: string | undefined, after: string): Switches {
    const own = read(user)
    const per = own.enabled[id]
    if (per && before && before !== after) {
      let touched = false
      for (const [projectId, hash] of Object.entries(per)) {
        if (hash === before) {
          per[projectId] = after
          touched = true
        }
      }
      if (touched) writeIndex(user, own)
    }
    return own.enabled
  }

  function save(input: AdditionInput, project?: ProjectRef, origin?: AdditionOrigin): AdditionItem {
    const checked = checkAddition(input, opts.knownAgent)
    const existing = input.id ? find(input.id, project) : undefined
    if (input.id && !existing) throw new AdditionError('Nie znaleziono dodatku do zmiany.')
    if (existing && existing.addition.kind !== checked.kind)
      throw new AdditionError('Rodzaju dodatku nie można zmienić. Dodaj nowy i usuń stary.')
    const location = existing?.root.location ?? input.location ?? 'user'
    requireWritable(location, project)
    const root = existing?.root ?? rootOf(location, project)
    const index = read(root)
    requireIntact(index)
    const id = existing?.addition.id ?? `${location === 'team' ? 't' : 'u'}-${newId()}`
    if (!isAdditionId(id, location)) throw new AdditionError('Niepoprawny identyfikator dodatku.')
    const before = existing ? softHashOf(root, existing.addition) : undefined
    const stamped = now().toISOString()

    let skillFiles: SkillFile[] | undefined
    let source: AdditionOrigin | undefined
    if (checked.kind === 'skill') {
      if (input.skillFolder) {
        const folder = readSkillFolder(input.skillFolder)
        skillFiles = folder.files
        source = { type: 'skill-folder', detail: path.basename(input.skillFolder).slice(0, 120) }
        if (!checked.description && folder.description) checked.description = folder.description.slice(0, 300)
      } else if (!existing || existing.addition.kind !== 'skill') {
        throw new AdditionError('Wskaż folder skilla z plikiem SKILL.md.')
      }
    }

    const addition: Addition = {
      id,
      ...checked,
      ...(checked.kind === 'skill'
        ? { skill: { files: skillFiles ? skillFiles.length : (existing?.addition.skill?.files ?? 0) } }
        : {}),
      origin: existing?.addition.origin ?? origin ?? source ?? { type: location === 'team' ? 'team' : 'created' },
      addedAt: existing?.addition.addedAt ?? stamped,
      ...(existing ? { updatedAt: stamped } : {})
    }
    if (skillFiles) copySkill(skillFiles, root, id)
    const at = index.items.findIndex((i) => i.id === id)
    if (at >= 0) index.items[at] = addition
    else index.items.push(addition)
    writeIndex(root, index)
    const switches = rebind(id, before, hashOf(root, addition))
    return itemOf(addition, root, true, switches, project)
  }

  function remove(id: string, project?: ProjectRef): void {
    const hit = find(id, project)
    if (!hit) throw new AdditionError('Nie znaleziono dodatku do usunięcia.')
    requireWritable(hit.root.location, project)
    removeInside(hit.root.base, skillDir(hit.root, id))
    const index = read(hit.root)
    index.items = index.items.filter((i) => i.id !== id)
    writeIndex(hit.root, index)
    const own = read(user)
    if (own.enabled[id]) {
      delete own.enabled[id]
      writeIndex(user, own)
    }
  }

  function setEnabled(id: string, projectId: string, enabled: boolean, project?: ProjectRef, expect?: string): void {
    const hit = find(id, project)
    if (!hit) throw new AdditionError('Nie znaleziono dodatku.')
    if (!PROJECT_ID.test(projectId)) throw new AdditionError('Nie znaleziono projektu.')
    const own = read(user)
    const per = { ...own.enabled[id] }
    if (enabled) {
      const hash = hashOf(hit.root, hit.addition)
      if (expect && expect !== hash)
        throw new AdditionError(
          'Ten dodatek zmienił się od chwili, gdy go pokazano. Przeczytaj go jeszcze raz i dopiero wtedy włącz.'
        )
      per[projectId] = hash
    } else {
      delete per[projectId]
    }
    if (Object.keys(per).length) own.enabled[id] = per
    else delete own.enabled[id]
    writeIndex(user, own)
  }

  function enabledFor(
    kind: Addition['kind'],
    project: ProjectRef,
    ctx: { agent?: string; technologies: string[] }
  ): AdditionItem[] {
    return list(project).filter((i) => i.kind === kind && i.enabled && scopeApplies(i.scope, ctx))
  }

  function skillFilesOf(id: string, project?: ProjectRef): SkillFile[] {
    const hit = find(id, project)
    if (!hit || hit.addition.kind !== 'skill') throw new AdditionError('Nie znaleziono skilla.')
    return storedSkillFiles(hit.root, id)
  }

  function exportBundle(ids: string[] | undefined, project?: ProjectRef): AdditionBundle {
    const items = list(project).filter((i) => !ids || ids.includes(i.id))
    const out: BundleItem[] = items.map((i) => {
      const base: BundleItem = { kind: i.kind, scope: i.scope, name: i.name }
      if (i.description) base.description = i.description
      if (i.text) base.text = i.text
      if (i.mcp) base.mcp = i.mcp
      if (i.kind === 'skill') {
        const files: BundleSkillFile[] = skillFilesOf(i.id, project)
          .filter((f) => isText(f.data))
          .map((f) => ({ path: f.path, content: f.data.toString('utf8') }))
        base.skill = { files }
      }
      return base
    })
    return buildBundle(out, now())
  }

  function previewImport(text: string, file: string, project?: ProjectRef): AdditionsImportPreview {
    const parsed = parseBundle(text, opts.knownAgent)
    const current = list(project)
    return {
      file,
      items: parsed.map((p) => ({ name: p.name, kind: p.kind, scope: p.scope, exists: exists(p, current) }))
    }
  }

  function importBundle(text: string, file: string, project?: ProjectRef): AdditionItem[] {
    const parsed = parseBundle(text, opts.knownAgent)
    const added: AdditionItem[] = []
    for (const p of parsed) {
      if (exists(p, list(project))) continue
      const { skill, ...rest } = p
      const origin: AdditionOrigin = { type: 'import', detail: path.basename(file).slice(0, 120) }
      if (skill) added.push(saveImportedSkill(rest, skill.files, origin))
      else added.push(save(rest, project, origin))
    }
    return added
  }

  function saveImportedSkill(
    checked: Pick<AdditionInput, 'kind' | 'scope' | 'name' | 'description'>,
    files: BundleSkillFile[],
    origin: AdditionOrigin
  ): AdditionItem {
    const clean = checkAddition(checked, opts.knownAgent)
    const id = `u-${newId()}`
    if (!isAdditionId(id, 'user')) throw new AdditionError('Niepoprawny identyfikator dodatku.')
    const index = read(user)
    requireIntact(index)
    copySkill(
      files.map((f) => ({ path: f.path, data: Buffer.from(f.content, 'utf8') })),
      user,
      id
    )
    const addition: Addition = { id, ...clean, skill: { files: files.length }, origin, addedAt: now().toISOString() }
    index.items.push(addition)
    writeIndex(user, index)
    return { ...addition, location: 'user', writable: true, enabled: false }
  }

  function installSkillBound(id: string, project: ProjectRef, expect?: string): { dirs: string[]; hash: string } {
    const hit = find(id, project)
    if (!hit || hit.addition.kind !== 'skill') throw new AdditionError('Nie znaleziono skilla.')
    const files = storedSkillFiles(hit.root, id)
    if (!files.length) throw new AdditionError('Skill nie ma plików.')
    const hash = contentHash(hit.addition, files)
    if (expect && hash !== expect)
      throw new AdditionError(
        'Ten dodatek zmienił się od chwili, gdy go pokazano. Przeczytaj go jeszcze raz i dopiero wtedy włącz.'
      )
    const targets = projectSkillDirs(hit.addition.scope, hit.addition.name).map((rel) => rel.split('/'))
    for (const parts of targets) {
      if (inside(project.path, parts, 'dir') && !isOurs(project.path, parts, id))
        throw new AdditionError('W projekcie jest już skill o tej nazwie, którego Skribly nie dodało.')
    }
    uninstallSkill(id, project)
    for (const parts of targets) {
      removeInside(project.path, parts)
      ensureDir(project.path, parts)
      for (const f of files) writeNew(project.path, [...parts, ...f.path.split('/')], f.data)
      writeNew(project.path, [...parts, MARKER], JSON.stringify({ id }) + '\n')
    }
    return { dirs: targets.map((parts) => path.join(project.path, ...parts)), hash }
  }

  const installSkill = (id: string, project: ProjectRef, expect?: string): string[] =>
    installSkillBound(id, project, expect).dirs

  return {
    list,
    state,
    check,
    find,
    save,
    remove,
    setEnabled,
    enabledFor,
    exportBundle,
    previewImport,
    importBundle,
    installSkill,
    installSkillBound,
    uninstallSkill,
    teamWritable,
    skillFilesOf,
    projectSkillDirs
  }
}

export type AdditionsStore = ReturnType<typeof createAdditionsStore>
