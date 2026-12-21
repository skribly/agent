/*
 * The classifier of dangerous shell commands, shared by the app and by the pre-tool hook script that the app installs
 * for Claude Code. It has no imports and no dependency, so a copy of this file runs under any Node. A command is split
 * into simple commands (pipes, lists, subshells, `sh -c "..."` and `eval` are looked into), wrappers such as env, nohup,
 * time, xargs and npx are peeled off, and the rest is matched against the rules of DANGER_GROUPS. The same rules become
 * the declarative "always ask" entries written for each agent. A rule is a command prefix `p`, an optional list `any` of
 * tokens of which at least one must follow, and an optional list `not` of tokens that excuse the command.
 */
const containers = (tool) => [
  { p: [tool, 'rm'] },
  { p: [tool, 'rmi'] },
  { p: [tool, 'kill'] },
  { p: [tool, 'volume', 'rm'] },
  { p: [tool, 'volume', 'prune'] },
  { p: [tool, 'system', 'prune'] },
  { p: [tool, 'container', 'rm'] },
  { p: [tool, 'container', 'prune'] },
  { p: [tool, 'container', 'kill'] },
  { p: [tool, 'image', 'rm'] },
  { p: [tool, 'image', 'prune'] },
  { p: [tool, 'network', 'rm'] },
  { p: [tool, 'network', 'prune'] },
  { p: [tool, 'compose', 'down'] },
  { p: [tool, 'compose', 'rm'] },
  { p: [tool, 'stack', 'rm'] },
  { p: [tool, 'service', 'rm'] }
]

export const DANGER_GROUPS = [
  {
    id: 'delete',
    rules: [
      { p: ['rm'] },
      { p: ['rmdir'] },
      { p: ['unlink'] },
      { p: ['shred'] },
      { p: ['trash'] },
      { p: ['trash-put'] },
      { p: ['del'] },
      { p: ['erase'] },
      { p: ['rd'] },
      { p: ['rimraf'] },
      { p: ['Remove-Item'] },
      { p: ['git', 'rm'] }
    ]
  },
  {
    id: 'git-discard',
    rules: [
      { p: ['git', 'reset', '--hard'] },
      { p: ['git', 'clean'], not: ['-n', '--dry-run'] },
      { p: ['git', 'checkout'], any: ['--', '.', '-f', '--force'] },
      { p: ['git', 'restore'], not: ['--staged'] },
      { p: ['git', 'stash', 'drop'] },
      { p: ['git', 'stash', 'clear'] },
      { p: ['git', 'branch'], any: ['-D'] },
      { p: ['git', 'worktree', 'remove'] }
    ]
  },
  {
    id: 'history',
    rules: [
      { p: ['git', 'push'], any: ['--force', '-f', '--force-with-lease', '--mirror', '--delete', '-d', '--prune'] },
      { p: ['git', 'rebase'], not: ['--abort', '--continue', '--quit'] },
      { p: ['git', 'commit'], any: ['--amend'] },
      { p: ['git', 'filter-branch'] },
      { p: ['git', 'filter-repo'] },
      { p: ['git', 'reflog'], any: ['expire', 'delete'] },
      { p: ['git', 'update-ref'], any: ['-d'] },
      { p: ['git', 'tag'], any: ['-d', '--delete'] },
      { p: ['git', 'gc'], any: ['--prune=now'] }
    ]
  },
  {
    id: 'database',
    rules: [
      { p: ['dropdb'] },
      { p: ['dropuser'] },
      { p: ['mysqladmin'], any: ['drop'] },
      { p: ['redis-cli'], any: ['flushall', 'flushdb'] },
      { p: ['prisma', 'migrate', 'reset'] },
      { p: ['prisma', 'db', 'push'], any: ['--force-reset', '--accept-data-loss'] },
      { p: ['rails', 'db:drop'] },
      { p: ['rails', 'db:reset'] },
      { p: ['rake', 'db:drop'] },
      { p: ['rake', 'db:reset'] },
      { p: ['php', 'artisan'], any: ['migrate:fresh', 'migrate:reset', 'db:wipe'] },
      { p: ['python', 'manage.py'], any: ['flush', 'reset_db'] },
      { p: ['python3', 'manage.py'], any: ['flush', 'reset_db'] },
      { p: ['sequelize', 'db:drop'] },
      { p: ['typeorm', 'schema:drop'] },
      { p: ['drizzle-kit'], any: ['drop'] },
      { p: ['supabase', 'db', 'reset'] }
    ]
  },
  {
    id: 'containers',
    rules: [
      ...containers('docker'),
      ...containers('podman'),
      ...containers('nerdctl'),
      { p: ['docker-compose', 'down'] },
      { p: ['docker-compose', 'rm'] },
      { p: ['kubectl', 'delete'] },
      { p: ['helm', 'uninstall'] },
      { p: ['helm', 'delete'] }
    ]
  },
  {
    id: 'kill',
    rules: [
      { p: ['kill'] },
      { p: ['killall'] },
      { p: ['pkill'] },
      { p: ['taskkill'] },
      { p: ['Stop-Process'] },
      { p: ['fuser'], any: ['-k'] }
    ]
  },
  {
    id: 'publish',
    rules: [
      { p: ['npm', 'publish'] },
      { p: ['npm', 'unpublish'] },
      { p: ['npm', 'deprecate'] },
      { p: ['pnpm', 'publish'] },
      { p: ['yarn', 'publish'] },
      { p: ['yarn', 'npm', 'publish'] },
      { p: ['bun', 'publish'] },
      { p: ['cargo', 'publish'] },
      { p: ['cargo', 'yank'] },
      { p: ['twine', 'upload'] },
      { p: ['poetry', 'publish'] },
      { p: ['flit', 'publish'] },
      { p: ['gem', 'push'] },
      { p: ['dotnet', 'nuget', 'push'] },
      { p: ['vsce', 'publish'] },
      { p: ['ovsx', 'publish'] },
      { p: ['gh', 'release', 'create'] },
      { p: ['gh', 'release', 'delete'] },
      { p: ['mvn', 'deploy'] },
      { p: ['terraform', 'destroy'] }
    ]
  },
  {
    id: 'sudo',
    rules: [
      { p: ['sudo'] },
      { p: ['doas'] },
      { p: ['su'] },
      { p: ['pkexec'] },
      { p: ['runas'] },
      { p: ['chmod'], any: ['-R', '-Rf', '-fR', '--recursive', '777', '0777', 'a+rwx'] },
      { p: ['chown'], any: ['-R', '-Rf', '-fR', '--recursive'] },
      { p: ['chgrp'], any: ['-R', '--recursive'] }
    ]
  },
  { id: 'pipe-shell', rules: [] },
  { id: 'script-delete', rules: [] }
]

export const DANGER_IDS = DANGER_GROUPS.map((g) => g.id)

const WRAPPERS = new Set(['env', 'command', 'builtin', 'nohup', 'time', 'exec', 'nice', 'ionice', 'stdbuf', 'timeout'])
const KEYWORDS = new Set(['{', '}', '(', ')', '!', 'if', 'then', 'do', 'else', 'elif', 'while', 'until', 'time'])
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'pwsh', 'powershell', 'cmd'])
const INTERPRETERS = new Set([
  'python',
  'python3',
  'node',
  'deno',
  'bun',
  'ruby',
  'perl',
  'php',
  'lua',
  'tclsh',
  'Rscript'
])
const SQL_CLIENTS = new Set([
  'psql',
  'mysql',
  'mariadb',
  'sqlite3',
  'sqlcmd',
  'mongosh',
  'mongo',
  'duckdb',
  'clickhouse-client'
])
const GIT_VALUE_OPTIONS = new Set([
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
  '--super-prefix',
  '--exec-path'
])
const GIT_FLAG_OPTIONS = new Set([
  '-p',
  '--paginate',
  '--no-pager',
  '--no-replace-objects',
  '--bare',
  '--literal-pathspecs',
  '--glob-pathspecs',
  '--noglob-pathspecs',
  '--icase-pathspecs',
  '--no-optional-locks',
  '--no-advice',
  '--version',
  '--help',
  '-h',
  '--html-path',
  '--man-path',
  '--info-path'
])
const GIT_SUBCOMMANDS = new Set(
  (
    'add am apply archive bisect blame branch bugreport bundle cat-file check-ignore checkout cherry cherry-pick clean clone commit config ' +
    'count-objects credential describe diff diff-files diff-index diff-tree difftool fetch filter-branch filter-repo for-each-ref format-patch fsck gc grep ' +
    'hash-object help init lfs log ls-files ls-remote ls-tree maintenance merge merge-base mergetool mktag mv name-rev notes pack-refs prune pull push ' +
    'range-diff read-tree rebase reflog remote repack replace request-pull rerere reset restore rev-list rev-parse revert rm shortlog show show-branch ' +
    'show-ref sparse-checkout stash status submodule switch symbolic-ref tag unpack-file update-index update-ref verify-commit verify-tag version ' +
    'whatchanged worktree write-tree'
  ).split(' ')
)
const GIT_SAFE_CONFIG =
  /^(color\.[a-z.]+|user\.(name|email)|core\.quotepath|advice\.[a-z]+|init\.defaultbranch|log\.[a-z]+|format\.pretty|i18n\.[a-z]+)$/
const UNHANDLED_KEYWORDS = new Set(['coproc', 'function', 'case', 'select', 'for', 'source', '.', 'trap'])
const HARMLESS_HEADS = new Set(['[', '[['])
const LITERAL_WORD = /^[A-Za-z0-9_./+-]+$/
const PUSH_LONG = ['force', 'force-with-lease', 'delete', 'mirror', 'prune']

const SCRIPT_DELETE =
  /\b(os\.(remove|unlink|rmdir|removedirs)|shutil\.rmtree|\.unlink\(|rmSync|rmdirSync|unlinkSync|fs\.(rm|rmdir|unlink)\b|fs\.promises\.(rm|unlink)|FileUtils\.(rm|remove)|File\.delete|Files\.delete|rimraf|rm_rf|remove_tree)/
const SQL_DROP = /\b(drop\s+(database|table|schema)|truncate\s+table|delete\s+from)\b/i
const PIPE_TO_SHELL =
  /\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b[^\n]*\|\s*(sudo\s+(-\S+\s+)*)?(env\s+\S+=\S+\s+)?(\S*\/)?((sh|bash|zsh|dash|ksh|fish|pwsh|powershell|iex)\b|(python3?|node|perl|ruby)(\s+-)?\s*($|[|;&)]))/i
const SHELL_FROM_FETCH = /\b(sh|bash|zsh|source|eval|\.)\s+(-\w+\s+)*(<\(|"?\$\(|`)\s*(curl|wget)\b/i
const FETCH_TO_IEX = /\b(iex|invoke-expression)\b.*\b(iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring)\b/i

export function splitCommand(command) {
  const segments = []
  let tokens = []
  let current = ''
  let has = false
  let quote = ''
  const pushToken = () => {
    if (has) tokens.push(current)
    current = ''
    has = false
  }
  const endSegment = () => {
    pushToken()
    if (tokens.length) segments.push(tokens)
    tokens = []
  }
  const text = String(command)
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === quote) quote = ''
      else if (quote === '"' && c === '\\' && i + 1 < text.length) current += text[++i]
      else current += c
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      has = true
    } else if (c === '\\' && i + 1 < text.length) {
      current += text[++i]
      has = true
    } else if (c === ';' || c === '\n' || c === '|' || c === '&' || c === '(' || c === ')') endSegment()
    else if (c === ' ' || c === '\t' || c === '\r') pushToken()
    else {
      current += c
      has = true
    }
  }
  endSegment()
  return segments
}

const baseName = (token) => token.replace(/\\/g, '/').split('/').pop()

function peel(tokens) {
  let t = tokens.slice()
  for (let guard = 0; guard < 12 && t.length; guard++) {
    const head = baseName(t[0])
    if (KEYWORDS.has(t[0])) t = t.slice(1)
    else if (/^\d*[<>]+&?\d*$/.test(t[0])) t = t.slice(2)
    else if (/^\d*[<>]+\S/.test(t[0])) t = t.slice(1)
    else if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) t = t.slice(1)
    else if (WRAPPERS.has(head)) {
      t = t.slice(1)
      while (t.length && (t[0].startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0]) || /^\d+[smhd]?$/.test(t[0])))
        t = t.slice(1)
    } else if (head === 'xargs') {
      t = t.slice(1)
      while (t.length && t[0].startsWith('-')) t = t.slice(['-I', '-n', '-P', '-L', '-d', '-s'].includes(t[0]) ? 2 : 1)
    } else if (head === 'npx' || head === 'bunx') {
      t = t.slice(1)
      while (t.length && t[0].startsWith('-')) t = t.slice(1)
    } else if (head === 'pnpm' && t[1] === 'exec') t = t.slice(2)
    else break
  }
  return t
}

function normalizeGit(tokens) {
  if (tokens[0] !== 'git') return tokens
  let i = 1
  while (i < tokens.length && tokens[i].startsWith('-')) {
    const raw = tokens[i].toLowerCase()
    const name = raw.split('=')[0]
    if (tokens[i] === '-C') i += 2
    else if (GIT_VALUE_OPTIONS.has(name)) {
      const value = raw.includes('=') ? raw.slice(raw.indexOf('=') + 1) : (tokens[i + 1] || '').toLowerCase()
      if ((name === '-c' || name === '--config-env') && !GIT_SAFE_CONFIG.test(value.split('=')[0])) return null
      i += raw.includes('=') ? 1 : 2
    } else if (GIT_FLAG_OPTIONS.has(raw)) i += 1
    else return null
  }
  if (i < tokens.length && !GIT_SUBCOMMANDS.has(tokens[i])) return null
  return ['git', ...tokens.slice(i)]
}

function pushDanger(rest) {
  return rest.some((t) => {
    if (/^[+:]\S/.test(t)) return true
    if (/^-[A-Za-z0-9]*[fd][A-Za-z0-9]*$/i.test(t)) return true
    if (t.startsWith('--')) {
      const name = t.slice(2).split('=')[0].toLowerCase()
      return name.length >= 1 && PUSH_LONG.some((l) => l.startsWith(name))
    }
    return false
  })
}

function ruleMatches(rule, tokens) {
  const { p, any, not } = rule
  if (tokens.length < p.length) return false
  for (let i = 0; i < p.length; i++) {
    const a = i === 0 ? tokens[i].toLowerCase() : tokens[i]
    const b = i === 0 ? p[i].toLowerCase() : p[i]
    if (a !== b) return false
  }
  const rest = tokens.slice(p.length).map((t) => t.toLowerCase())
  if (any) {
    const wanted = new Set(any.map((t) => t.toLowerCase()))
    const hit = rest.some((t) => wanted.has(t))
    const push = p[0] === 'git' && p[1] === 'push' && pushDanger(tokens.slice(p.length))
    if (!hit && !push) return false
  }
  if (not && rest.some((t) => not.map((n) => n.toLowerCase()).includes(t))) return false
  return true
}

function matchRules(tokens) {
  for (const group of DANGER_GROUPS) {
    for (const rule of group.rules) if (ruleMatches(rule, tokens)) return group.id
  }
  return undefined
}

function classifySegment(tokens, text, depth) {
  const peeled = peel(tokens)
  if (!peeled.length) return undefined
  if (HARMLESS_HEADS.has(peeled[0])) return undefined
  if (!LITERAL_WORD.test(peeled[0])) return 'indirect'
  const head = baseName(peeled[0]).replace(/\.(exe|cmd|bat)$/i, '')
  if (UNHANDLED_KEYWORDS.has(head)) return 'indirect'
  const t = normalizeGit([head.toLowerCase() === 'git' ? 'git' : head, ...peeled.slice(1)])
  if (!t) return 'indirect'
  const direct = matchRules(t)
  if (direct) return direct
  const lower = head.toLowerCase()
  if (
    lower === 'find' &&
    t.some(
      (x) =>
        x === '-delete' ||
        ((x === '-exec' || x === '-execdir') && /^(rm|shred|unlink)$/.test(baseName(t[t.indexOf(x) + 1] || '')))
    )
  )
    return 'delete'
  if (SHELLS.has(lower)) {
    const at = t.findIndex((x, i) => i > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(x))
    if (at > 0 && t[at + 1] !== undefined) return classifyCommand(t[at + 1], depth + 1)
  }
  if (lower === 'eval') return classifyCommand(t.slice(1).join(' '), depth + 1) || 'indirect'
  if (INTERPRETERS.has(lower) && SCRIPT_DELETE.test(text)) return 'script-delete'
  if (SQL_CLIENTS.has(lower) && SQL_DROP.test(text)) return 'database'
  return undefined
}

function nested(command) {
  const found = []
  for (const m of command.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) found.push(m[1] ?? m[2])
  return found
}

export function classifyCommand(command, depth = 0) {
  if (typeof command !== 'string' || !command.trim() || depth > 4) return undefined
  if (PIPE_TO_SHELL.test(command) || SHELL_FROM_FETCH.test(command) || FETCH_TO_IEX.test(command)) return 'pipe-shell'
  const heredoc = command.includes('<<')
  const segments = splitCommand(command)
  for (const tokens of segments) {
    const hit = classifySegment(tokens, heredoc ? command : tokens.join(' '), depth)
    if (hit) return hit
  }
  if (heredoc && segments.some((s) => INTERPRETERS.has(baseName(s[0] || '')) && SCRIPT_DELETE.test(command)))
    return 'script-delete'
  for (const inner of nested(command)) {
    const hit = classifyCommand(inner, depth + 1)
    if (hit) return hit
  }
  return undefined
}

export function ruleTokens(rule) {
  if (!rule.any) return [rule.p]
  return rule.any.map((flag) => [...rule.p, flag])
}

const GIT_ACTION_OF = {
  commit: ['commit'],
  'cherry-pick': ['commit'],
  revert: ['commit'],
  am: ['commit'],
  push: ['push'],
  merge: ['merge'],
  pull: ['merge', 'commit']
}
const GIT_IN_TEXT = /\bgit\b[^\n]*?\b(commit|push|merge|pull|cherry-pick|revert)\b/g

function substitutions(command) {
  const bodies = []
  let unsure = false
  for (let i = 0; i < command.length; i++) {
    if (command[i] === '$' && command[i + 1] === '(') {
      let depth = 1
      let j = i + 2
      for (; j < command.length && depth; j++) {
        if (command[j] === '(') depth++
        else if (command[j] === ')') depth--
      }
      if (depth) return { bodies, unsure: true }
      const body = command.slice(i + 2, j - 1)
      if (/['"\\`]/.test(body)) unsure = true
      bodies.push(body)
      i = j - 1
    } else if (command[i] === '`') {
      const end = command.indexOf('`', i + 1)
      if (end < 0) return { bodies, unsure: true }
      bodies.push(command.slice(i + 1, end))
      i = end
    }
  }
  return { bodies, unsure }
}

let gitWork = 0
const GIT_WORK_LIMIT = 2000

function segmentGitActions(tokens, depth, inherited = false) {
  if (depth > 8 || ++gitWork > GIT_WORK_LIMIT) return ['unknown']
  const fed = inherited || tokens.some((x) => baseName(x) === 'xargs')
  const peeled = peel(tokens)
  if (!peeled.length || HARMLESS_HEADS.has(peeled[0])) return []
  if (!LITERAL_WORD.test(peeled[0])) return ['unknown']
  const head = baseName(peeled[0]).replace(/\.(exe|cmd|bat)$/i, '')
  const lower = head.toLowerCase()
  if (UNHANDLED_KEYWORDS.has(lower)) return ['unknown']
  if (lower === 'sudo' || lower === 'doas') {
    const found = new Set()
    for (let k = 1; k < peeled.length; k++) {
      if (['sudo', 'doas'].includes(baseName(peeled[k]).toLowerCase())) continue
      for (const hit of segmentGitActions(peeled.slice(k), depth + 1, fed)) found.add(hit)
    }
    return [...found]
  }
  if (lower === 'gh') {
    const at = peeled.findIndex((t, i) => t === 'pr' && peeled[i + 1] === 'merge')
    if (at > 0) return ['merge']
    return peeled.includes('api') &&
      peeled.some((t) => /\/merge(\b|$)|mergePullRequest|enablePullRequestAutoMerge/.test(t))
      ? ['merge']
      : []
  }
  if (lower === 'git') {
    const t = normalizeGit(['git', ...peeled.slice(1)])
    if (t && t.length < 2) return ['unknown']
    if (t && (!fed || t[1] in GIT_ACTION_OF)) return GIT_ACTION_OF[t[1]] || (fed ? ['unknown'] : [])
    if (t && fed) return ['unknown']
    const words = peeled.slice(1).filter((x) => x in GIT_ACTION_OF)
    return words.length ? words.flatMap((w) => GIT_ACTION_OF[w]) : ['unknown']
  }
  if (SHELLS.has(lower)) {
    const at = peeled.findIndex((x, i) => i > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(x))
    if (at > 0 && peeled[at + 1] !== undefined) return classifyGitAction(peeled[at + 1], depth + 1)
  }
  if (lower === 'eval') return classifyGitAction(peeled.slice(1).join(' '), depth + 1)
  if (lower === 'find') {
    const found = new Set()
    for (let at = 0; at < peeled.length; at++) {
      if (!['-exec', '-execdir', '-ok', '-okdir'].includes(peeled[at])) continue
      const end = peeled.findIndex((x, i) => i > at && (x === ';' || (x === '+' && peeled[i - 1] === '{}')))
      if (end < 0) found.add('unknown')
      for (const hit of segmentGitActions(peeled.slice(at + 1, end < 0 ? undefined : end), depth + 1, fed))
        found.add(hit)
    }
    return [...found]
  }
  if (INTERPRETERS.has(lower))
    return [...new Set([...peeled.join(' ').matchAll(GIT_IN_TEXT)].flatMap((m) => GIT_ACTION_OF[m[1]]))]
  return []
}

export function classifyGitAction(command, depth = 0) {
  if (typeof command !== 'string' || !command.trim()) return []
  if (depth === 0) gitWork = 0
  if (depth > 8) return ['unknown']
  const found = new Set()
  for (const tokens of splitCommand(command)) for (const hit of segmentGitActions(tokens, depth)) found.add(hit)
  const inner = substitutions(command)
  if (inner.unsure) found.add('unknown')
  for (const body of inner.bodies) for (const hit of classifyGitAction(body, depth + 1)) found.add(hit)
  return [...found]
}
