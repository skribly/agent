/*
 * Turns a unified diff into a text summary that fits a character budget.
 * The summary starts with a statistics block that names every changed file (added, removed lines and a status letter),
 * then adds hunks file by file, source code first and generated or lock files last, until the budget is used.
 * A file name is never dropped: when even the bare list of names is larger than the budget, the names win and the
 * text is longer than the budget. Pure functions, no file or git access, so they are tested on plain strings.
 */

export type FileStatus = 'added' | 'deleted' | 'renamed' | 'modified' | 'binary'

export interface FileDiff {
  path: string
  oldPath?: string
  status: FileStatus
  added: number
  removed: number
  hunks: string[]
}

export interface DiffSummary {
  text: string
  files: string[]
  budget: number
  shownHunks: number
  totalHunks: number
  truncated: boolean
}

const unquote = (value: string): string => {
  const trimmed = value.replace(/\t.*$/, '')
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\(["\\])/g, '$1')
      .replace(/\\t/g, '\t')
  }
  return trimmed
}

const stripPrefix = (value: string, prefix: 'a/' | 'b/'): string => {
  const clean = unquote(value)
  return clean.startsWith(prefix) ? clean.slice(2) : clean
}

function parseSection(lines: string[]): FileDiff | undefined {
  const firstHunk = lines.findIndex((line) => line.startsWith('@@'))
  const header = firstHunk < 0 ? lines : lines.slice(0, firstHunk)
  const body = firstHunk < 0 ? [] : lines.slice(firstHunk)
  const find = (prefix: string) => header.find((line) => line.startsWith(prefix))?.slice(prefix.length)
  const gitLine = /^diff --git (.+)$/.exec(header[0] || '')?.[1] || ''
  const renameTo = find('rename to ')
  const renameFrom = find('rename from ')
  const plus = find('+++ ')
  const minus = find('--- ')
  const binary = header.find((line) => /^Binary files .* differ$/.test(line) || line.startsWith('GIT binary patch'))
  let path: string | undefined
  if (renameTo) path = unquote(renameTo)
  else if (plus && plus !== '/dev/null') path = stripPrefix(plus, 'b/')
  else if (minus && minus !== '/dev/null') path = stripPrefix(minus, 'a/')
  else {
    const both = /^"?a\/(.+?)"? "?b\/(.+?)"?$/.exec(gitLine)
    path = both ? both[2] : undefined
  }
  if (!path) return undefined
  const isNew = header.some((line) => line.startsWith('new file mode'))
  const isDeleted = header.some((line) => line.startsWith('deleted file mode'))
  const hunks: string[] = []
  let current: string[] = []
  let added = 0
  let removed = 0
  for (const line of body) {
    if (line.startsWith('@@')) {
      if (current.length) hunks.push(current.join('\n'))
      current = [line]
      continue
    }
    if (line.startsWith('+')) added++
    else if (line.startsWith('-')) removed++
    current.push(line)
  }
  if (current.length) hunks.push(current.join('\n'))
  const status: FileStatus = binary
    ? 'binary'
    : renameTo
      ? 'renamed'
      : isNew
        ? 'added'
        : isDeleted
          ? 'deleted'
          : 'modified'
  return {
    path,
    oldPath: renameFrom ? unquote(renameFrom) : undefined,
    status,
    added,
    removed,
    hunks: binary ? [] : hunks
  }
}

export function parseDiff(diff: string): FileDiff[] {
  const lines = diff.replace(/\r\n/g, '\n').split('\n')
  const sections: string[][] = []
  for (const line of lines) {
    if (line.startsWith('diff --git ')) sections.push([line])
    else if (sections.length) sections[sections.length - 1].push(line)
  }
  return sections.map(parseSection).filter((file): file is FileDiff => Boolean(file))
}

const GENERATED =
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|composer\.lock|poetry\.lock|Cargo\.lock|Gemfile\.lock|go\.sum|dist|build|out|vendor|node_modules|__snapshots__)\/|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|composer\.lock|poetry\.lock|Cargo\.lock|Gemfile\.lock|go\.sum)$|\.(min\.(js|css)|map|snap|lock)$/i
const TEST = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|_test\.(go|py)$|(^|\/)test_[^/]*\.py$/i
const DOC = /\.(md|mdx|rst|txt|adoc)$/i
const CONFIG =
  /(^|\/)(package\.json|tsconfig[^/]*\.json|Dockerfile|docker-compose[^/]*\.ya?ml|[^/]*\.config\.[a-z]+|\.github\/.*|[^/]*\.ya?ml|[^/]*\.toml)$/i

export function filePriority(path: string): number {
  if (GENERATED.test(path)) return 4
  if (DOC.test(path)) return 3
  if (TEST.test(path)) return 2
  if (CONFIG.test(path)) return 1
  return 0
}

const LETTER: Record<FileStatus, string> = { added: 'A', deleted: 'D', renamed: 'R', modified: 'M', binary: 'B' }
const HUNK_CAP = 1500
const NOTE_RESERVE = 110

function statBlock(files: FileDiff[], level: 0 | 1 | 2, counted: boolean): string {
  const rows = files.map((file) => {
    const name = file.oldPath && file.status === 'renamed' ? `${file.oldPath} -> ${file.path}` : file.path
    if (level === 2) return name
    if (level === 1) return `${LETTER[file.status]} ${name}`
    return `${LETTER[file.status]} ${name}${file.status === 'binary' ? ' (binary)' : `  +${file.added} -${file.removed}`}`
  })
  const added = files.reduce((n, f) => n + f.added, 0)
  const removed = files.reduce((n, f) => n + f.removed, 0)
  const title = `Staged changes: ${files.length} file${files.length === 1 ? '' : 's'}${counted ? `, +${added} -${removed}` : ''}`
  return `${title}\n${rows.join('\n')}`
}

const cut = (hunk: string, limit: number): string => {
  if (hunk.length <= limit) return hunk
  const lines = hunk.split('\n')
  const kept: string[] = []
  let size = 0
  for (const line of lines) {
    if (size + line.length + 1 > limit - 12) break
    kept.push(line)
    size += line.length + 1
  }
  return `${kept.join('\n')}\n[cut]`
}

export function summarizeFiles(files: FileDiff[], budget = 12_000, counted = true): DiffSummary {
  const names = files.map((f) => f.path)
  const totalHunks = files.reduce((n, f) => n + f.hunks.length, 0)
  if (!files.length)
    return { text: 'No staged changes.', files: [], budget, shownHunks: 0, totalHunks: 0, truncated: false }
  let stat = ''
  for (const level of counted ? ([0, 1, 2] as const) : ([2] as const)) {
    stat = statBlock(files, level, counted)
    if (stat.length <= budget * 0.6) break
  }
  const order = files
    .map((file, index) => ({ file, index }))
    .toSorted((a, b) => filePriority(a.file.path) - filePriority(b.file.path) || a.index - b.index)
  const picked = new Map<string, string[]>()
  let remaining = budget - stat.length - NOTE_RESERVE - 40
  let shown = 0
  const take = (file: FileDiff, hunk: string): boolean => {
    const header = picked.has(file.path) ? 0 : file.path.length + 5
    let text = cut(hunk, HUNK_CAP)
    if (text.length + 1 + header > remaining) {
      if (remaining - header < 300) return false
      text = cut(text, remaining - header - 1)
    }
    if (text.length + 1 + header > remaining) return false
    remaining -= text.length + 1 + header
    picked.set(file.path, [...(picked.get(file.path) || []), text])
    shown++
    return true
  }
  const most = Math.max(0, ...files.map((f) => f.hunks.length))
  for (let round = 0; round < most; round++) {
    for (const { file } of order) if (file.hunks[round] !== undefined) take(file, file.hunks[round])
  }
  const sections = order
    .filter(({ file }) => picked.has(file.path))
    .map(({ file }) => `### ${file.path}\n${(picked.get(file.path) ?? []).join('\n')}`)
  const hidden = totalHunks - shown
  const note = hidden > 0 ? `[${hidden} more hunk${hidden === 1 ? '' : 's'} not shown, see the list above]` : ''
  const text = [stat, sections.length ? `Hunks, most relevant files first:\n${sections.join('\n')}` : '', note]
    .filter(Boolean)
    .join('\n\n')
  return { text, files: names, budget, shownHunks: shown, totalHunks, truncated: hidden > 0 }
}

export function summarizeDiff(diff: string, budget = 12_000): DiffSummary {
  return summarizeFiles(parseDiff(diff), budget)
}

export function summarizeNames(paths: string[], budget = 12_000): DiffSummary {
  return summarizeFiles(
    paths.map((path) => ({ path, status: 'modified' as const, added: 0, removed: 0, hunks: [] })),
    budget,
    false
  )
}
