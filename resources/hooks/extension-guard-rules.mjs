/*
 * The rules of the guard on the coding agent that builds a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md).
 * The agent may read anywhere and edit files only inside the plugin's folder, never an agent or package manager
 * configuration there (.claude/, .mcp.json, CLAUDE.md, AGENTS.md, .cursor/, .codex/, .gemini/, GEMINI.md, .npmrc,
 * .yarnrc*) and never a .git path. Shell commands are judged word by word: a short list of reading commands runs only
 * with the flags on its own allowlist (so no `sort -o`, `rg --pre`, `tree -o`, `file -C` or a `find` action that writes
 * or runs), `mkdir -p` and `touch` only on plain paths inside the folder, and `cd` only into a plain path inside it.
 * A word with an unquoted glob, brace, tilde or bracket, any `$`, backtick, redirect, background job, subshell or
 * variable assignment is refused, because the shell would turn it into something this parser did not see. Running the
 * plugin's own code (`node <file>`, `node --test`, `npm test`) is never allowed outright: the answer is "ask", so the
 * person decides in the agent's own prompt, and node may carry only the few options on its allowlist (no code-loading
 * flag in any spelling, no test reporter destination). A package install (npm, pnpm, yarn, bun) is always refused,
 * because a plugin is self-contained and third-party code is copied into its folder, where the review shows it. git,
 * gh, deleting, downloaders, anything that runs downloaded code (curl, wget, npx, bunx, deno, pip, npm exec) and the
 * web tools are refused. judgeTool answers a
 * tool call of Claude Code (its PreToolUse hook, extension-guard.mjs, prints the answer), judgeCommand one shell
 * command line, judgePath one path to write, and wrapCommand writes the same line back with the sandbox runner put in
 * front of every part that runs the plugin's code (plugin-sandbox-run.mjs), quoting every word for the shell. Every answer is { allow, ask, reason }; the reason goes back to the agent.
 * Paths are compared after rules.real when it is given (the hook passes the real path of the deepest existing folder),
 * so a link in the path or a folder reached through another spelling (/var and /private/var on macOS) is judged by
 * where it really is. The module is plain JavaScript without imports so the hook runs it with any Node and the app's
 * TypeScript reuses it.
 */

const READ_TOOLS = new Set([
  'Read',
  'Glob',
  'Grep',
  'LS',
  'TodoWrite',
  'TodoRead',
  'Task',
  'ExitPlanMode',
  'BashOutput',
  'KillShell',
  'KillBash'
])
const WRITE_TOOLS = { Edit: 'file_path', Write: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' }
const WEB_TOOLS = new Set(['WebFetch', 'WebSearch'])

const any = () => true
const flags = (pattern) => (word) => pattern.test(word)

const READ_COMMANDS = {
  ls: flags(/^-[A-Za-z1]+$|^--(?:all|almost-all|long|human-readable|recursive|classify|color(?:=\w+)?)$/),
  cat: flags(/^-[nAbestuv]+$/),
  head: flags(/^-(?:n|c)?\d*$|^--(?:lines|bytes)=\d+$/),
  tail: flags(/^-(?:n|c)?\d*$|^--(?:lines|bytes)=\d+$/),
  wc: flags(/^-[lwcm]+$/),
  pwd: flags(/^-[LP]$/),
  echo: flags(/^-[neE]+$/),
  which: flags(/^-a$/),
  stat: flags(/^-[Lfx]+$/),
  true: any,
  grep: flags(
    /^-[A-Za-z]+\d*$|^--(?:include|exclude|exclude-dir|color|line-number|ignore-case|recursive|count|files-with-matches|fixed-strings|extended-regexp|word-regexp|invert-match)(?:=[^\s]*)?$/
  ),
  rg: flags(
    /^-[nilcwFSsvHNuABCme]+\d*$|^--(?:hidden|no-ignore|files|json|line-number|ignore-case|files-with-matches|count|fixed-strings|glob=[^\s]*|type=\w+|max-count=\d+)$|^-[gt]$/
  ),
  tree: flags(/^-[adfFICsShpugDL]+$|^--(?:noreport|dirsfirst)$/),
  file: flags(/^-[biLz]+$|^--(?:mime|mime-type|brief)$/),
  diff: flags(/^-[uqrNwbB]+$|^-U\d+$|^--(?:brief|unified(?:=\d+)?|recursive)$/)
}
const FIND_TESTS = new Set([
  '-name',
  '-iname',
  '-type',
  '-maxdepth',
  '-mindepth',
  '-path',
  '-ipath',
  '-newer',
  '-size',
  '-mtime',
  '-empty',
  '-print',
  '-not',
  '-and',
  '-or',
  '-a',
  '-o',
  '!'
])
const INSTALLERS = {
  npm: ['install', 'i', 'ci', 'add'],
  pnpm: ['install', 'i', 'add'],
  yarn: ['install', 'add'],
  bun: ['install', 'add']
}
const CODE_DOWNLOADERS = new Set(['npx', 'bunx', 'deno', 'pip', 'pip3', 'pipx', 'uvx', 'curl', 'wget'])
const REFUSED_SUBCOMMANDS = new Set([
  'exec',
  'x',
  'dlx',
  'create',
  'init',
  'publish',
  'link',
  'update',
  'up',
  'run-script'
])
const TEST_SCRIPTS = new Set(['test', 'lint', 'check'])
const NODE_TEST_OPTION =
  /^--test-(?:only|name-pattern=[^\s]+|skip-pattern=[^\s]+|timeout=\d+|concurrency=\d+|reporter=(?:spec|tap|dot))$/
const CONFIG_NAMES = [
  '.claude',
  '.mcp.json',
  'claude.md',
  'claude.local.md',
  'agents.md',
  '.cursor',
  '.cursorrules',
  '.codex',
  '.gemini',
  'gemini.md',
  '.npmrc',
  '.yarnrc',
  '.yarnrc.yml',
  '.pnpmfile.cjs',
  '.git'
]

export const REASON = {
  outside: 'writes outside the plugin folder are refused; edit only files inside it',
  config:
    'agent and package manager configuration files (.claude, .mcp.json, CLAUDE.md, AGENTS.md, .npmrc ...) are refused in a plugin',
  git: 'git is refused: the app keeps the plugin history itself',
  install: "plugins can't install packages; copy the code into the plugin",
  downloader:
    "downloaders and tools that run downloaded code are refused; plugins can't install packages, copy the code into the plugin",
  web: 'web tools are refused for a plugin build',
  shell:
    'globs, braces, tilde, redirects, command substitution, variables and background jobs are refused; use plain words and the edit tools',
  delete: 'deleting files is refused; overwrite them with the edit tools instead',
  inline: 'node options that load or run other code are refused; run a file of the plugin with no option',
  flag: 'this option is not on the guard allowlist for this command',
  runs: 'this runs the plugin code on the machine, so the person is asked first',
  command: 'only reading commands, mkdir -p and touch in the folder, node on its files and the plugin tests may run',
  qualified: 'a program named by a path is refused; call the program by its bare name',
  tool: 'this tool is refused for a plugin build',
  unknown: 'the call could not be read, so it is refused'
}

const ok = { allow: true, ask: false, reason: '' }
const no = (reason) => ({ allow: false, ask: false, reason })
const ask = (reason = REASON.runs) => ({ allow: false, ask: true, reason })

const fold = (p) => {
  const slashed = String(p).replace(/\\/g, '/')
  const parts = []
  for (const part of slashed.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  const drive = /^[A-Za-z]:/.test(slashed) ? '' : '/'
  return drive + parts.join('/')
}

const isAbsolute = (p) => /^(?:[A-Za-z]:)?[\\/]/.test(String(p))

export function resolveIn(cwd, p) {
  const text = String(p)
  if (text.startsWith('~')) return undefined
  return fold(isAbsolute(text) ? text : `${cwd}/${text}`)
}

const caseless = (folder) => /^[A-Za-z]:/.test(String(folder)) || String(folder).startsWith('/Users/')

export function inside(folder, target) {
  if (!target) return false
  const base = fold(folder)
  const at = fold(target)
  const a = caseless(folder) ? base.toLowerCase() : base
  const b = caseless(folder) ? at.toLowerCase() : at
  return b === a || b.startsWith(`${a}/`)
}

const canon = (rules, p) => (typeof rules.real === 'function' && p ? rules.real(p) : p)

export const within = (rules, target) => Boolean(target) && inside(canon(rules, rules.folder), canon(rules, target))

const plainPart = (part) => {
  const value = part.toLowerCase().normalize('NFC')
  let end = value.length
  while (end > 0 && (value[end - 1] === '.' || value[end - 1] === ' ')) end -= 1
  return value.slice(0, end)
}

export function isConfigPath(folder, target) {
  const base = fold(folder).split('/').length
  return fold(target)
    .split('/')
    .slice(base)
    .some((part) => {
      const name = plainPart(part)
      return CONFIG_NAMES.some((c) => name === plainPart(c)) || name.startsWith('.yarnrc')
    })
}

export function judgePath(rules, target, cwd = rules.folder) {
  const at = resolveIn(cwd, target)
  if (!at || !within(rules, at)) return no(REASON.outside)
  const real = canon(rules, at)
  if (isConfigPath(rules.folder, at) || isConfigPath(canon(rules, rules.folder), real))
    return no(/(^|\/)\.git(\/|$)/i.test(fold(real)) ? REASON.git : REASON.config)
  return ok
}

const UNQUOTED_REFUSED = new Set(['{', '}', '*', '?', '[', ']', '~', '#', '!'])

function tokens(segment) {
  const out = []
  let current = ''
  let has = false
  let quote = ''
  for (const c of segment) {
    if (quote) {
      if (c === quote) quote = ''
      else current += c
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      has = true
    } else if (c === ' ' || c === '\t') {
      if (has) out.push(current)
      current = ''
      has = false
    } else if (UNQUOTED_REFUSED.has(c)) {
      return undefined
    } else {
      current += c
      has = true
    }
  }
  if (quote) return undefined
  if (has) out.push(current)
  return out
}

function segmentsOf(command, joins = []) {
  const text = String(command).replace(/\s2>&1(?=\s|$)/g, ' ')
  if (/[`<>\n\r$\\]/.test(text)) return undefined
  const parts = []
  let current = ''
  let quote = ''
  let join = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === quote) quote = ''
      current += c
      continue
    }
    if (c === "'" || c === '"') quote = c
    if (c === ';' || c === '|' || c === '&' || c === '(' || c === ')') {
      if (c === '(' || c === ')' || (c === '&' && text[i + 1] !== '&' && text[i - 1] !== '&')) return undefined
      if (current.trim()) {
        parts.push(current)
        joins.push(join)
        join = ''
      }
      join += c
      current = ''
      continue
    }
    current += c
  }
  if (quote) return undefined
  if (current.trim()) {
    parts.push(current)
    joins.push(join)
  }
  const list = parts.map(tokens)
  return list.some((t) => !t || t.length === 0) ? undefined : list
}

const base = (program) =>
  String(program)
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/\.(?:exe|cmd)$/i, '')

const strongest = (verdicts) => verdicts.find((v) => !v.allow && !v.ask) ?? verdicts.find((v) => v.ask) ?? ok

function judgeFind(rest) {
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i]
    if (!word.startsWith('-') && word !== '!') continue
    if (!FIND_TESTS.has(word))
      return no(['-delete', '-exec', '-execdir', '-ok', '-okdir'].includes(word) ? REASON.delete : REASON.flag)
    if (!['-print', '-not', '-and', '-or', '-a', '-o', '!', '-empty'].includes(word)) i++
  }
  return ok
}

function judgeNode(rules, rest, cwd) {
  if (rest[0] === '--test') {
    if (!within(rules, cwd)) return no(REASON.outside)
    for (const word of rest.slice(1)) {
      if (word.startsWith('-')) {
        if (!NODE_TEST_OPTION.test(word))
          return no(
            /^-(?:-?(?:e|p|r|i|c|C|-eval|-print|-require|-import|-loader|-experimental-loader|-conditions))/.test(word)
              ? REASON.inline
              : REASON.flag
          )
      } else if (!within(rules, resolveIn(cwd, word))) return no(REASON.outside)
    }
    return ask()
  }
  if (rest.length === 0) return no(REASON.inline)
  if (rest[0].startsWith('-')) return no(REASON.inline)
  return within(rules, resolveIn(cwd, rest[0])) ? ask() : no(REASON.outside)
}

function judgePackageManager(rules, program, rest, cwd) {
  const sub = rest.find((w) => !w.startsWith('-'))
  if (sub && REFUSED_SUBCOMMANDS.has(sub)) return no(REASON.downloader)
  if (sub && INSTALLERS[program].includes(sub)) {
    return no(REASON.install)
  }
  if (!sub && program === 'yarn') return no(REASON.install)
  if (rest.some((w) => w.startsWith('-'))) return no(REASON.flag)
  const script = sub === 'run' ? rest[rest.indexOf(sub) + 1] : sub
  if (sub === 't' || TEST_SCRIPTS.has(script ?? '')) return within(rules, cwd) ? ask() : no(REASON.outside)
  return no(REASON.command)
}

function judgeSegment(rules, words, cwd) {
  const [first, ...rest] = words
  const program = base(first)
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(first)) return { verdict: no(REASON.shell) }
  if (/[\\/]/.test(first)) return { verdict: no(REASON.qualified) }
  if (program === 'cd') {
    if (rest.length !== 1) return { verdict: no(REASON.outside) }
    const to = resolveIn(cwd, rest[0])
    if (!to || !within(rules, to)) return { verdict: no(REASON.outside) }
    return { verdict: ok, cwd: to }
  }
  if (program === 'git' || program === 'gh') return { verdict: no(REASON.git) }
  if (['rm', 'rmdir', 'unlink', 'shred'].includes(program)) return { verdict: no(REASON.delete) }
  if (Object.hasOwn(READ_COMMANDS, program)) {
    const allowed = READ_COMMANDS[program]
    const bad = rest.find((w) => w.startsWith('-') && w !== '-' && !allowed(w))
    return { verdict: bad ? no(REASON.flag) : ok }
  }
  if (program === 'find') return { verdict: judgeFind(rest) }
  if (program === 'mkdir' || program === 'touch') {
    const options = rest.filter((w) => w.startsWith('-'))
    if (options.some((w) => !(program === 'mkdir' && w === '-p'))) return { verdict: no(REASON.flag) }
    const paths = rest.filter((w) => !w.startsWith('-'))
    if (!paths.length) return { verdict: no(REASON.command) }
    return { verdict: strongest(paths.map((p) => judgePath(rules, p, cwd))) }
  }
  if (program === 'node') return { verdict: judgeNode(rules, rest, cwd) }
  if (Object.hasOwn(INSTALLERS, program)) return { verdict: judgePackageManager(rules, program, rest, cwd) }
  if (CODE_DOWNLOADERS.has(program)) return { verdict: no(REASON.downloader) }
  return { verdict: no(REASON.command) }
}

export function judgeCommand(rules, command, cwd = rules.folder) {
  const list = segmentsOf(command)
  if (!list) return no(REASON.shell)
  let at = resolveIn(rules.folder, cwd) ?? rules.folder
  const verdicts = []
  for (const words of list) {
    const { verdict, cwd: next } = judgeSegment(rules, words, at)
    if (!verdict.allow && !verdict.ask) return verdict
    verdicts.push(verdict)
    if (next) at = next
  }
  return strongest(verdicts)
}

const shellWord = (word) => (/^[A-Za-z0-9_./:=@%+,-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`)

export function wrapCommand(rules, command, cwd = rules.folder, prefix = []) {
  const joins = []
  const list = segmentsOf(command, joins)
  if (!list) return undefined
  let at = resolveIn(rules.folder, cwd) ?? rules.folder
  const out = []
  for (const [i, words] of list.entries()) {
    const { verdict, cwd: next } = judgeSegment(rules, words, at)
    if (!verdict.allow && !verdict.ask) return undefined
    const line = (verdict.ask ? [...prefix, ...words] : words).map(shellWord).join(' ')
    out.push(joins[i] ? `${joins[i]} ${line}` : line)
    if (next) at = next
  }
  return out.join(' ')
}

export function judgeTool(rules, call) {
  if (!call || typeof call !== 'object' || typeof call.tool_name !== 'string') return no(REASON.unknown)
  const name = call.tool_name
  const input = call.tool_input && typeof call.tool_input === 'object' ? call.tool_input : {}
  const cwd = typeof call.cwd === 'string' && call.cwd ? call.cwd : rules.folder
  if (READ_TOOLS.has(name)) return ok
  if (name in WRITE_TOOLS) {
    const target = input[WRITE_TOOLS[name]]
    return typeof target === 'string' && target ? judgePath(rules, target, cwd) : no(REASON.unknown)
  }
  if (WEB_TOOLS.has(name)) return no(REASON.web)
  if (name === 'Bash')
    return typeof input.command === 'string' ? judgeCommand(rules, input.command, cwd) : no(REASON.unknown)
  return no(REASON.tool)
}
