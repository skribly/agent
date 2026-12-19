/*
 * Prepares and applies Git commit proposals for project changes.
 * It reads changed files, formats commit metadata, and preserves legacy hook backups when committing.
 * The commit message proposal needs no model: the pattern comes from the project history (or the settings), type and scope
 * from the changed files, the subject from the task or the branch name. A model is needed only for the improve step, and
 * it still gets a ready draft: tens of tokens instead of the whole history. Agent names match as whole words (so "Ali
 * Haider" stays) and "Generated with" only at a line start. The commit-msg hook below uses the same pattern in grep -E
 * syntax, strips agent footers also for commits made by agents themselves, and a project hook set aside before the rename
 * keeps running because the new hook looks for it under the new name. installHook never writes through a symbolic link:
 * a linked `hooks` folder is refused, and a linked `commit-msg` is removed as a link and replaced by a new file.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { CommitProposal, GitFile } from '@shared/types'
import { LEGACY_HOOK_BACKUP_SUFFIX, LEGACY_HOOK_MARK } from '../legacy'

const AI_TRAILER =
  /^(co-authored-by:.*(\b(claude|anthropic|openai|codex|copilot|cursor|gemini|aider|devin[- ]ai)\b|noreply@|\bbot\b).*|generated (with|by) \[?(claude|codex|cursor|copilot|gemini|aider)\b.*|🤖.*)$/i

export function stripTrailers(message: string): string {
  const lines = message
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !AI_TRAILER.test(line.trim()))
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return lines.join('\n')
}

export type TemplateKind = 'conventional' | 'conventional-scope' | 'hash-key' | 'key-colon' | 'bracket-key' | 'plain'

export const TEMPLATES: Record<TemplateKind, string> = {
  'conventional-scope': '{type}({scope}): {subject}',
  conventional: '{type}: {subject}',
  'hash-key': '#{key} - {subject}',
  'key-colon': '{key}: {subject}',
  'bracket-key': '[{key}] {subject}',
  plain: '{subject}'
}

const PATTERNS: Array<[TemplateKind, RegExp]> = [
  ['conventional-scope', /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]+\))!?: /i],
  ['conventional', /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)!?: /i],
  ['hash-key', /^#\d+(\s*[-:]|\s)/],
  ['key-colon', /^[A-Z][A-Z0-9]+-\d+:? /],
  ['bracket-key', /^\[[A-Z0-9#-]+\]/]
]

export interface HistoryStyle {
  template: string
  kind: TemplateKind
  language: 'pl' | 'en'
  capitalized: boolean
  confidence: number
}

const POLISH = /[ąćęłńóśźż]|\b(dodano|dodaj|popraw|poprawka|zmiana|usuni|aktualizacja|nowy|nowa|obsługa|błąd|bez)\b/i

export function detectStyle(subjects: string[]): HistoryStyle {
  const clean = subjects.filter((s) => s && !/^Merge (branch|pull request|remote)/.test(s)).slice(0, 80)
  const counts = new Map<TemplateKind, number>()
  for (const subject of clean) {
    const kind = PATTERNS.find(([, re]) => re.test(subject))?.[0] ?? 'plain'
    counts.set(kind, (counts.get(kind) || 0) + 1)
  }
  const conv = (counts.get('conventional') || 0) + (counts.get('conventional-scope') || 0)
  let kind: TemplateKind = 'plain'
  let best = 0
  for (const [k, n] of counts) {
    const score = k.startsWith('conventional') ? conv : n
    if (score > best) {
      best = score
      kind = k
    }
  }
  if (kind.startsWith('conventional'))
    kind =
      (counts.get('conventional-scope') || 0) >= (counts.get('conventional') || 0)
        ? 'conventional-scope'
        : 'conventional'
  const polish = clean.filter((s) => POLISH.test(s)).length
  const bodies = clean.map((s) => s.replace(/^(#\d+|[A-Z][A-Z0-9]+-\d+|\[[^\]]+\])\s*[-:]?\s*|^[^:]*:\s*/, ''))
  const capitalized = bodies.filter((s) => /^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(s)).length > bodies.length / 2
  return {
    template: TEMPLATES[kind],
    kind,
    language: polish > clean.length * 0.3 ? 'pl' : 'en',
    capitalized,
    confidence: clean.length ? best / clean.length : 0
  }
}

const isTest = (f: string) =>
  /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|_test\.(go|py)$|(^|\/)test_[^/]*\.py$/i.test(f)
const isCi = (f: string) => /(^|\/)\.github\/workflows\/|\.gitlab-ci\.yml$|Jenkinsfile$|\.circleci\//i.test(f)
const isBuild = (f: string) =>
  /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|composer\.(json|lock)|requirements.*\.txt|pyproject\.toml|poetry\.lock|Gemfile(\.lock)?|go\.(mod|sum)|Cargo\.(toml|lock)|Dockerfile|docker-compose.*\.ya?ml|[^/]*\.config\.(js|ts|mjs|cjs)|tsconfig.*\.json|electron-builder\.ya?ml)$/i.test(
    f
  )
const isDoc = (f: string) =>
  !isBuild(f) && (/\.(md|mdx|rst|txt|tex|adoc)$/i.test(f) || /(^|\/)(docs?|\.docs)\//i.test(f))

export function inferType(files: Pick<GitFile, 'path' | 'kind'>[], branch: string): { type: string; reason: string } {
  const paths = files.map((f) => f.path)
  const fromBranch = /^(feat|feature|fix|bugfix|hotfix|refactor|docs|chore|test|perf|ci|build)[/-]/i
    .exec(branch)?.[1]
    ?.toLowerCase()
  if (fromBranch) {
    const map: Record<string, string> = { feature: 'feat', bugfix: 'fix', hotfix: 'fix' }
    return { type: map[fromBranch] || fromBranch, reason: `gałąź „${branch}”` }
  }
  if (paths.length && paths.every(isDoc)) return { type: 'docs', reason: 'zmieniona tylko dokumentacja' }
  if (paths.length && paths.every(isTest)) return { type: 'test', reason: 'zmienione tylko testy' }
  if (paths.length && paths.every(isCi)) return { type: 'ci', reason: 'zmieniona tylko konfiguracja CI' }
  if (paths.length && paths.every((p) => isBuild(p) || isCi(p)))
    return { type: 'build', reason: 'zależności i konfiguracja budowania' }
  const added = files.filter((f) => f.kind === 'added' || f.kind === 'untracked').length
  if (added && added >= files.length / 2) return { type: 'feat', reason: `${added} nowych plików` }
  if (files.length && files.every((f) => f.kind === 'deleted'))
    return { type: 'refactor', reason: 'tylko usunięte pliki' }
  return { type: 'fix', reason: 'zmiany w istniejącym kodzie' }
}

export function inferScope(paths: string[]): string | undefined {
  if (!paths.length) return undefined
  const parts = paths.map((p) => p.split('/'))
  const mono = parts.map((p) => (['packages', 'apps', 'libs', 'services', 'modules'].includes(p[0]) ? p[1] : undefined))
  if (mono[0] && mono.every((m) => m === mono[0])) return mono[0]
  if (paths.length === 1) {
    const base = path.basename(paths[0]).replace(/\.[^.]+$/, '')
    return base && base.length <= 24 ? base.toLowerCase() : undefined
  }
  const generic = new Set([
    'src',
    'app',
    'lib',
    'main',
    'renderer',
    'components',
    'views',
    'pages',
    'resources',
    'js',
    'ts'
  ])
  let common: string[] = parts[0].slice(0, -1)
  for (const p of parts.slice(1)) {
    let i = 0
    while (i < common.length && i < p.length - 1 && common[i] === p[i]) i++
    common = common.slice(0, i)
  }
  const meaningful = common.filter((c) => !generic.has(c.toLowerCase()))
  return meaningful.length ? meaningful[meaningful.length - 1].toLowerCase() : undefined
}

export function keyFromBranch(branch: string): string | undefined {
  return /\b([A-Z][A-Z0-9]+-\d+)\b/.exec(branch)?.[1] || /(?:^|[/_-])#?(\d{2,})(?:[_-]|$)/.exec(branch)?.[1]
}

const STOP = new Set([
  'feature',
  'feat',
  'fix',
  'bugfix',
  'hotfix',
  'chore',
  'refactor',
  'docs',
  'task',
  'issue',
  'ticket'
])

export function subjectFromBranch(branch: string, key?: string): string | undefined {
  const tail = branch.split('/').pop() || ''
  const words = tail
    .replace(key || '\u0000', '')
    .split(/[-_]+/)
    .filter((w) => w && !STOP.has(w.toLowerCase()) && !/^\d+$/.test(w))
  return words.length >= 2 ? words.join(' ') : undefined
}

function describeFiles(paths: string[], language: 'pl' | 'en'): string {
  const names = [...new Set(paths.map((p) => path.basename(p).replace(/\.[^.]+$/, '')))].slice(0, 3)
  const more =
    paths.length > 3 ? (language === 'pl' ? ` i ${paths.length - 3} innych` : ` and ${paths.length - 3} more`) : ''
  return (language === 'pl' ? 'zmiany w ' : 'update ') + names.join(', ') + more
}

export interface ProposalInput {
  files: Pick<GitFile, 'path' | 'kind'>[]
  branch: string
  subjects: string[]
  projectTemplate?: string
  projectLanguage?: 'pl' | 'en' | 'auto'
  taskTitle?: string
  taskKey?: string
}

const fill = (template: string, parts: Record<string, string | undefined>) =>
  template
    .replace(/\(\{scope\}\)/, parts.scope ? `(${parts.scope})` : '')
    .replace(/\{(\w+)\}/g, (_, k) => parts[k] ?? '')
    .replace(/\s+/g, ' ')
    .trim()

export function propose(input: ProposalInput): CommitProposal {
  const style = detectStyle(input.subjects)
  const template = input.projectTemplate || style.template
  const templateSource: CommitProposal['templateSource'] = input.projectTemplate
    ? 'project'
    : input.subjects.filter(Boolean).length >= 5
      ? 'history'
      : 'default'
  const language = input.projectLanguage && input.projectLanguage !== 'auto' ? input.projectLanguage : style.language
  const paths = input.files.map((f) => f.path)
  const { type, reason } = inferType(input.files, input.branch)
  const scope = inferScope(paths)
  const key = input.taskKey || keyFromBranch(input.branch)
  let subject = input.taskTitle || subjectFromBranch(input.branch, key) || describeFiles(paths, language)
  const reasons = [`typ „${type}”: ${reason}`]
  if (scope) reasons.push(`zakres „${scope}”: wspólny katalog zmian`)
  reasons.push(
    templateSource === 'project'
      ? 'wzór z ustawień projektu'
      : templateSource === 'history'
        ? `wzór wykryty z historii (${Math.round(style.confidence * 100)}% ostatnich commitów)`
        : 'za mało historii — wzór domyślny'
  )
  subject = subject.replace(/\.$/, '')
  if (style.capitalized || /\{key\}/.test(template)) subject = subject[0].toUpperCase() + subject.slice(1)
  else if (!/^\p{Lu}{2}/u.test(subject)) subject = subject[0].toLowerCase() + subject.slice(1)
  const parts = { type, scope, subject, key: key || '' }
  if (/\{key\}/.test(template) && !key) reasons.push('brak numeru zadania w nazwie gałęzi — uzupełnij go')
  const message = fill(template, parts)
  const alternatives = [
    fill(TEMPLATES['conventional-scope'], parts),
    fill(TEMPLATES.conventional, parts),
    key ? fill(TEMPLATES['hash-key'], parts) : fill(TEMPLATES.plain, parts)
  ].filter((m, i, all) => m !== message && all.indexOf(m) === i)
  return { message, template, templateSource, type, scope, reasons, alternatives }
}

export const HOOK_MARK = '# skribly: usuwa stopki agentów'
const HOOK_BACKUP_SUFFIX = '.przed-skribly'
export const COMMIT_MSG_HOOK = `#!/bin/sh
${HOOK_MARK}
# Zostawia wiadomość bez zmian poza liniami Co-Authored-By agentów i dopiskami „Generated with …”.
file="$1"
tmp="$file.skribly"
grep -viE '^[[:space:]]*(co-authored-by:(.*[^[:alnum:]_])?(claude|anthropic|openai|codex|copilot|cursor|gemini|aider|devin[- ]ai|bot)([^[:alnum:]_]|$)|co-authored-by:.*noreply@|generated (with|by) \\[?(claude|codex|cursor|copilot|gemini|aider)([^[:alnum:]_]|$)|🤖)' "$file" > "$tmp" || true
mv "$tmp" "$file"
# Wcześniejszy hook projektu (jeśli był) nadal działa.
if [ -x "$0${HOOK_BACKUP_SUFFIX}" ]; then exec "$0${HOOK_BACKUP_SUFFIX}" "$@"; fi
`

const ours = (text: string) => text.includes(HOOK_MARK) || text.includes(LEGACY_HOOK_MARK)

export function installHook(gitDir: string): string {
  const hooks = path.join(gitDir, 'hooks')
  fs.mkdirSync(hooks, { recursive: true })
  if (fs.lstatSync(hooks).isSymbolicLink() || fs.lstatSync(gitDir).isSymbolicLink())
    throw new Error('Folder hooków jest dowiązaniem symbolicznym; hook nie został zainstalowany.')
  const file = path.join(hooks, 'commit-msg')
  const existing = fs.lstatSync(file, { throwIfNoEntry: false })
  if (existing?.isSymbolicLink()) fs.unlinkSync(file)
  else if (existing && !ours(fs.readFileSync(file, 'utf8'))) fs.renameSync(file, `${file}${HOOK_BACKUP_SUFFIX}`)
  const legacyBackup = `${file}${LEGACY_HOOK_BACKUP_SUFFIX}`
  if (fs.existsSync(legacyBackup) && !fs.existsSync(`${file}${HOOK_BACKUP_SUFFIX}`))
    fs.renameSync(legacyBackup, `${file}${HOOK_BACKUP_SUFFIX}`)
  fs.rmSync(file, { force: true })
  fs.writeFileSync(file, COMMIT_MSG_HOOK, { mode: 0o755, flag: 'wx' })
  return file
}
