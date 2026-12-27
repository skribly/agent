/*
 * Shared model of the Extensions tab ("Rozszerzenia"): the kinds of additions a developer can bring to an agent or to
 * a technology, their scopes, the checks every addition passes before it is stored, and the one-file bundle used by
 * export and import. Pure functions only, no Node and no DOM, because this file is compiled into both the main
 * process and the renderer. The rules that keep secrets out live here: text that looks like a key, a token or a
 * password is refused, and an MCP entry names the environment variable to read instead of holding a value.
 * The screen mask and the work record use the same rules on texts of any length, so no rule may read a run of signs again
 * from each of its places: a rule is a pattern that begins once in a run, or a search of token-ranges.ts. It also
 * holds the rough token estimate shown next to additions and the read-only check report that repeats the save checks.
 *
 * The tokens added to every task are rules and skills only, because a prompt is sent when the person asks for it.
 */
import type { TextRange } from './pem-text'
import { urlCredentials, webTokens } from './token-ranges'

export type AdditionKind = 'prompt' | 'rule' | 'skill' | 'mcp' | 'command'

export const ADDITION_KINDS: AdditionKind[] = ['prompt', 'rule', 'skill', 'mcp', 'command']

export type AdditionScope =
  { kind: 'agents' } | { kind: 'projects' } | { kind: 'agent'; id: string } | { kind: 'tech'; id: string }

export interface AdditionMcp {
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
  envVars?: string[]
  bearerTokenEnv?: string
}

export type AdditionOrigin = { type: 'created' | 'import' | 'skill-folder' | 'team'; detail?: string }

export interface Addition {
  id: string
  kind: AdditionKind
  scope: AdditionScope
  name: string
  description?: string
  text?: string
  mcp?: AdditionMcp
  skill?: { files: number }
  origin: AdditionOrigin
  addedAt: string
  updatedAt?: string
}

export type AdditionLocation = 'user' | 'team'

export interface AdditionItem extends Addition {
  location: AdditionLocation
  writable: boolean
  enabled: boolean
  changed?: boolean
  contentHash?: string
  tokens?: number
}

export interface AdditionCheck {
  ok: boolean
  passed: string[]
  problems: string[]
}

export interface AdditionInput {
  id?: string
  kind: AdditionKind
  scope: AdditionScope
  name: string
  description?: string
  text?: string
  mcp?: AdditionMcp
  skillFolder?: string
  location?: AdditionLocation
}

export interface Technology {
  id: string
  name: string
  evidence: string
}

export interface AdditionsState {
  items: AdditionItem[]
  technologies: Technology[]
  userDir: string
  teamDir?: string
  teamWritable: boolean
  ignored: number
  teamRefused?: boolean
}

export interface AdditionsImportPreview {
  file: string
  items: Array<{ name: string; kind: AdditionKind; scope: AdditionScope; exists: boolean }>
}

export const BUNDLE_FORMAT = 'skribly-additions'
export const BUNDLE_VERSION = 1

export interface BundleSkillFile {
  path: string
  content: string
}

export interface BundleItem {
  kind: AdditionKind
  scope: AdditionScope
  name: string
  description?: string
  text?: string
  mcp?: AdditionMcp
  skill?: { files: BundleSkillFile[] }
}

export interface AdditionBundle {
  format: typeof BUNDLE_FORMAT
  version: typeof BUNDLE_VERSION
  exportedAt: string
  items: BundleItem[]
}

export const TECHNOLOGIES: Record<string, string> = {
  node: 'Node.js',
  typescript: 'TypeScript',
  react: 'React',
  next: 'Next.js',
  vue: 'Vue',
  nuxt: 'Nuxt',
  svelte: 'Svelte',
  angular: 'Angular',
  express: 'Express',
  nest: 'NestJS',
  vite: 'Vite',
  electron: 'Electron',
  tailwind: 'Tailwind CSS',
  php: 'PHP',
  laravel: 'Laravel',
  symfony: 'Symfony',
  wordpress: 'WordPress',
  python: 'Python',
  django: 'Django',
  flask: 'Flask',
  fastapi: 'FastAPI',
  pytest: 'pytest',
  go: 'Go',
  rust: 'Rust',
  ruby: 'Ruby',
  rails: 'Rails',
  java: 'Java',
  spring: 'Spring',
  dotnet: '.NET',
  docker: 'Docker'
}

export const technologyName = (id: string): string => TECHNOLOGIES[id] ?? id

export const ADDITION_ID = /^[ut]-[A-Za-z0-9]{1,32}$/

export const isAdditionId = (id: unknown, location?: AdditionLocation): id is string =>
  typeof id === 'string' && ADDITION_ID.test(id) && (!location || id[0] === (location === 'team' ? 't' : 'u'))

export const MAX_NAME = 80
export const MAX_DESCRIPTION = 300
export const MAX_TEXT = 20_000
export const MAX_COMMAND = 2_000
export const MAX_SKILL_FILES = 200
export const MAX_SKILL_FILE_BYTES = 512 * 1024
export const MAX_SKILL_BYTES = 2 * 1024 * 1024
export const MAX_BUNDLE_ITEMS = 500

export const sameMcpTarget = (
  a: Pick<AdditionMcp, 'transport' | 'command' | 'args' | 'url'>,
  b: Pick<AdditionMcp, 'transport' | 'command' | 'args' | 'url'>
): boolean =>
  a.transport === b.transport &&
  (a.command ?? '') === (b.command ?? '') &&
  (a.url ?? '') === (b.url ?? '') &&
  JSON.stringify(a.args ?? []) === JSON.stringify(b.args ?? [])

export const sameScope = (a: AdditionScope, b: AdditionScope): boolean =>
  a.kind === b.kind && ('id' in a ? 'id' in b && a.id === b.id : true)

export const scopeKey = (s: AdditionScope): string => ('id' in s ? `${s.kind}:${s.id}` : s.kind)

export interface ScopeContext {
  agent?: string
  technologies?: string[]
}

export function scopeApplies(scope: AdditionScope, ctx: ScopeContext): boolean {
  if (scope.kind === 'agents' || scope.kind === 'projects') return true
  if (scope.kind === 'agent') return ctx.agent === scope.id
  return Boolean(ctx.technologies?.includes(scope.id))
}

export class AdditionError extends Error {}

export const estimateTokens = (characters: number): number => (characters > 0 ? Math.ceil(characters / 4) : 0)

export const additionTokens = (
  a: Pick<Addition, 'kind' | 'text'>,
  skillMainCharacters?: number
): number | undefined => {
  if (a.kind === 'rule' || a.kind === 'prompt') return estimateTokens((a.text ?? '').length)
  if (a.kind === 'skill' && skillMainCharacters !== undefined) return estimateTokens(skillMainCharacters)
  return undefined
}

export const enabledTokens = (
  items: Array<Pick<AdditionItem, 'enabled' | 'tokens'> & { kind?: AdditionKind }>
): number => items.reduce((sum, i) => (i.enabled && i.tokens && i.kind !== 'prompt' ? sum + i.tokens : sum), 0)

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const MCP_NAME = /^[\w.-]{1,64}$/
const PLACEHOLDER = '(?!\\$|\\{|<|%|process\\.|os\\.|env[:.]|your|example|changeme|xxx|\\*{3})'
const KEY_WORD = '(?:token|secret|passw(?:or)?d|api[_-]?key|apikey|private[_-]?key|access[_-]?key)'

const SECRET_PATTERNS: Array<[label: string, rule: RegExp | ((text: string) => TextRange[])]> = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['api key', /\b(?:sk|pk|rk)-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}/],
  ['github token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['npm token', /\bnpm_[A-Za-z0-9]{30,}/],
  ['gitlab token', /\bglpat-[A-Za-z0-9_-]{20,}/],
  ['hugging face token', /\bhf_[A-Za-z0-9]{30,}/],
  ['aws key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['google key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['jwt', (text) => webTokens(text, true)],
  ['bearer token', new RegExp(`\\bBearer\\s+${PLACEHOLDER}[A-Za-z0-9._~+/-]{20,}=*`)],
  ['credentials in url', urlCredentials],
  [
    'token in url',
    new RegExp(`[?&](?:access_)?(?:token|key|api_?key|secret|password|auth)=${PLACEHOLDER}[^&\\s]{8,}`, 'i')
  ],
  [
    'secret flag',
    new RegExp(`(?:^|\\s)--(?=[\\w-]*${KEY_WORD})[\\w-]*\\s+["']?(?!-)${PLACEHOLDER}[^\\s"',;]{8,}`, 'i')
  ],
  [
    'secret assignment',
    new RegExp(
      `\\b(?<=(?<![\\w.-])[.-]*)(?=[\\w.-]*${KEY_WORD})[\\w.-]*["']?\\s*[:=]\\s*["']?${PLACEHOLDER}[^\\s"',;]{12,}`,
      'i'
    )
  ]
]

export function findSecret(text: string): string | undefined {
  for (const [label, rule] of SECRET_PATTERNS)
    if (typeof rule === 'function' ? rule(text).length : rule.test(text)) return label
  return undefined
}

export function secretRanges(text: string): TextRange[] {
  return SECRET_PATTERNS.flatMap(([, rule]) =>
    typeof rule === 'function'
      ? rule(text)
      : Array.from(text.matchAll(new RegExp(rule.source, `${rule.flags}g`)), (m): TextRange => [
          m.index,
          m.index + m[0].length
        ])
  )
}

const refuseSecret = (text: string | undefined): void => {
  if (text && findSecret(text))
    throw new AdditionError(
      'Odmowa: tekst wygląda na sekret (klucz, token lub hasło). Zamiast wartości podaj nazwę zmiennej środowiskowej.'
    )
}

function checkScope(scope: unknown, knownAgent: (id: string) => boolean): AdditionScope {
  const s = scope as { kind?: unknown; id?: unknown } | undefined
  if (s?.kind === 'agents' || s?.kind === 'projects') return { kind: s.kind }
  if (s?.kind === 'agent' && typeof s.id === 'string' && knownAgent(s.id)) return { kind: 'agent', id: s.id }
  if (s?.kind === 'tech' && typeof s.id === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(s.id))
    return { kind: 'tech', id: s.id }
  throw new AdditionError('Nieznany zakres dodatku.')
}

function checkMcp(raw: AdditionMcp | undefined): AdditionMcp {
  if (!raw || !['stdio', 'http', 'sse'].includes(raw.transport))
    throw new AdditionError('Podaj rodzaj serwera MCP: stdio, http albo sse.')
  const out: AdditionMcp = { transport: raw.transport }
  if (raw.transport === 'stdio') {
    const command = String(raw.command ?? '').trim()
    if (!command || command.length > MAX_COMMAND) throw new AdditionError('Podaj polecenie serwera MCP.')
    out.command = command
    out.args = (raw.args ?? []).map((a) => String(a)).slice(0, 50)
    for (const part of [command, ...out.args]) refuseSecret(part)
    refuseSecret([command, ...out.args].join(' '))
  } else {
    const url = String(raw.url ?? '').trim()
    if (!/^https?:\/\/[^\s]+$/.test(url) || url.length > MAX_COMMAND)
      throw new AdditionError('Podaj adres http(s) serwera MCP.')
    refuseSecret(url)
    out.url = url
  }
  const envVars = [...new Set((raw.envVars ?? []).map((v) => String(v).trim()).filter(Boolean))]
  if (envVars.some((v) => !ENV_NAME.test(v)))
    throw new AdditionError('Nazwa zmiennej środowiskowej: litery, cyfry i podkreślenie, bez wartości.')
  if (envVars.length) out.envVars = envVars.slice(0, 20)
  const token = String(raw.bearerTokenEnv ?? '').trim()
  if (token) {
    if (!ENV_NAME.test(token))
      throw new AdditionError('Nazwa zmiennej środowiskowej: litery, cyfry i podkreślenie, bez wartości.')
    if (raw.transport === 'stdio')
      throw new AdditionError(
        'Token typu Bearer dotyczy tylko serwerów zdalnych; dla stdio użyj zmiennych środowiskowych.'
      )
    out.bearerTokenEnv = token
  }
  return out
}

export interface CheckedAddition {
  kind: AdditionKind
  scope: AdditionScope
  name: string
  description?: string
  text?: string
  mcp?: AdditionMcp
}

const hasControl = (s: string) => Array.from(s).some((c) => c.charCodeAt(0) < 0x20)

export function checkAddition(
  input: Pick<AdditionInput, 'kind' | 'scope' | 'name' | 'description' | 'text' | 'mcp'>,
  knownAgent: (id: string) => boolean
): CheckedAddition {
  if (!ADDITION_KINDS.includes(input.kind)) throw new AdditionError('Nieznany rodzaj dodatku.')
  const name = String(input.name ?? '').trim()
  if (!name || name.length > MAX_NAME || hasControl(name))
    throw new AdditionError('Podaj nazwę dodatku (do 80 znaków).')
  const description = input.description?.trim() || undefined
  if (description && description.length > MAX_DESCRIPTION)
    throw new AdditionError('Opis jest za długi (limit 300 znaków).')
  refuseSecret(name)
  refuseSecret(description)
  const out: CheckedAddition = { kind: input.kind, scope: checkScope(input.scope, knownAgent), name }
  if (description) out.description = description
  if (input.kind === 'prompt' || input.kind === 'rule' || input.kind === 'command') {
    const text = String(input.text ?? '')
      .replace(/\r\n/g, '\n')
      .trim()
    const limit = input.kind === 'command' ? MAX_COMMAND : MAX_TEXT
    if (!text) throw new AdditionError('Podaj treść dodatku.')
    if (text.length > limit || text.includes('\u0000'))
      throw new AdditionError('Treść dodatku jest za długa albo zawiera znaki niedozwolone.')
    refuseSecret(text)
    out.text = text
  } else if (input.kind === 'mcp') {
    if (!MCP_NAME.test(name)) throw new AdditionError('Nazwa serwera: litery, cyfry, kropka, myślnik lub podkreślenie.')
    out.mcp = checkMcp(input.mcp)
  }
  return out
}

export function safeSkillPath(p: string): string | undefined {
  if (!p || p.includes('\0') || p.includes('\\') || p.startsWith('/') || /^[A-Za-z]:/.test(p)) return undefined
  const parts = p.split('/')
  if (parts.some((x) => !x || x === '.' || x === '..')) return undefined
  return parts.join('/')
}

export function buildBundle(items: BundleItem[], now: Date): AdditionBundle {
  return { format: BUNDLE_FORMAT, version: BUNDLE_VERSION, exportedAt: now.toISOString(), items }
}

export function parseBundle(
  text: string,
  knownAgent: (id: string) => boolean
): Array<CheckedAddition & { skill?: { files: BundleSkillFile[] } }> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new AdditionError('To nie jest plik z dodatkami Skribly (niepoprawny JSON).')
  }
  const bundle = data as Partial<AdditionBundle> | null
  if (!bundle || bundle.format !== BUNDLE_FORMAT || bundle.version !== BUNDLE_VERSION || !Array.isArray(bundle.items))
    throw new AdditionError('To nie jest plik z dodatkami Skribly albo ma nieobsługiwaną wersję.')
  if (bundle.items.length > MAX_BUNDLE_ITEMS) throw new AdditionError('Plik ma za dużo dodatków.')
  return bundle.items.map((raw) => {
    const item = checkAddition(raw as BundleItem, knownAgent) as CheckedAddition & {
      skill?: { files: BundleSkillFile[] }
    }
    if (item.kind === 'skill') {
      const files = (raw as BundleItem).skill?.files
      if (!Array.isArray(files) || files.length > MAX_SKILL_FILES)
        throw new AdditionError('Skill w pliku nie ma plików albo ma ich za dużo.')
      let total = 0
      const clean: BundleSkillFile[] = []
      for (const f of files) {
        const p = safeSkillPath(String(f?.path ?? ''))
        const content = typeof f?.content === 'string' ? f.content : undefined
        if (!p || content === undefined) throw new AdditionError('Skill w pliku ma niepoprawną ścieżkę pliku.')
        total += content.length
        if (content.length > MAX_SKILL_FILE_BYTES || total > MAX_SKILL_BYTES)
          throw new AdditionError('Skill w pliku jest za duży.')
        refuseSecret(content)
        clean.push({ path: p, content })
      }
      if (!clean.some((f) => f.path === 'SKILL.md')) throw new AdditionError('Skill w pliku nie ma pliku SKILL.md.')
      item.skill = { files: clean }
    }
    return item
  })
}

export function checkReport(
  a: Pick<Addition, 'kind' | 'scope' | 'name' | 'description' | 'text' | 'mcp'>,
  knownAgent: (id: string) => boolean
): AdditionCheck {
  try {
    const checked = checkAddition(a, knownAgent)
    const passed = ['Nazwa, opis i zakres są poprawne.', 'W tekście nie znaleziono sekretów.']
    if (checked.kind === 'mcp' && checked.mcp)
      passed.push(
        checked.mcp.transport === 'stdio'
          ? 'Polecenie serwera MCP jest poprawnie zapisane.'
          : 'Adres serwera MCP jest poprawnie zapisany.'
      )
    if (checked.text) passed.push('Treść mieści się w limicie.')
    return { ok: true, passed, problems: [] }
  } catch (error) {
    if (error instanceof AdditionError) return { ok: false, passed: [], problems: [error.message] }
    throw error
  }
}
