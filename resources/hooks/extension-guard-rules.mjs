/*
 * The rules of the guard on the coding agent that builds a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md):
 * the agent may read anywhere, edit files only inside the plugin's folder and run only the plugin's tests and a short list
 * of reading commands there. Writes elsewhere, git, deleting, a command that cannot be read safely (redirects, command
 * substitution, variables, an interpreter given code inline) and network installs are refused; installs and web tools
 * are allowed only when the person ticked "allow installing packages" for this build. judgeTool answers a tool call of
 * Claude Code (its PreToolUse hook, extension-guard.mjs, prints the answer), judgeCommand one shell command line, judgePath
 * one path to write. Every answer is { allow, reason }; the reason is shown to the agent so it can choose another way.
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

const READ_COMMANDS = new Set([
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'pwd',
  'grep',
  'rg',
  'tree',
  'echo',
  'which',
  'stat',
  'file',
  'diff',
  'sort',
  'uniq',
  'true',
  'test',
  'find'
])
const FIND_REFUSED = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fprintf', '-fls'])
const INSTALLERS = {
  npm: ['install', 'i', 'ci', 'add', 'update', 'exec', 'x'],
  pnpm: ['install', 'i', 'add', 'update', 'dlx'],
  yarn: ['install', 'add', 'dlx'],
  bun: ['install', 'add', 'x']
}
const NETWORK_PROGRAMS = new Set(['npx', 'bunx', 'curl', 'wget', 'pip', 'pip3', 'deno'])
const TEST_SCRIPTS = new Set(['test', 'lint', 'check'])

export const REASON = {
  outside: 'writes outside the plugin folder are refused; edit only files inside it',
  git: 'git is refused: the app keeps the plugin history itself',
  network: 'network installs and downloads are refused for this build',
  web: 'web tools are refused for this build',
  shell: 'redirects, pipes into files, command substitution and variables are refused; use the edit tools',
  delete: 'deleting files is refused; overwrite them with the edit tools instead',
  inline: 'running code given inline is refused; write it to a file in the plugin folder and test it',
  command: 'only reading commands, mkdir and touch in the folder, node on its files and the plugin tests may run',
  tool: 'this tool is refused for a plugin build',
  unknown: 'the call could not be read, so it is refused'
}

const ok = { allow: true, reason: '' }
const no = (reason) => ({ allow: false, reason })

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

const hasGitPart = (target) =>
  fold(target)
    .split('/')
    .some((part) => part.toLowerCase().replace(/[. ]+$/, '') === '.git')

export function judgePath(rules, target, cwd = rules.folder) {
  const at = resolveIn(cwd, target)
  if (!at || !within(rules, at)) return no(REASON.outside)
  if (hasGitPart(at)) return no(REASON.git)
  return ok
}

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
    } else {
      current += c
      has = true
    }
  }
  if (quote) return undefined
  if (has) out.push(current)
  return out
}

function segmentsOf(command) {
  const text = String(command).replace(/\s2>&1(?=\s|$)/g, ' ')
  if (/[`<>\n\r]|\$[({A-Za-z_]|\\/.test(text)) return undefined
  const parts = []
  let current = ''
  let quote = ''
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
      if (current.trim()) parts.push(current)
      current = ''
      continue
    }
    current += c
  }
  if (quote) return undefined
  if (current.trim()) parts.push(current)
  const list = parts.map(tokens)
  return list.some((t) => !t || t.length === 0) ? undefined : list
}

const base = (program) =>
  String(program)
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/\.(?:exe|cmd)$/i, '')

function judgeSegment(rules, words, cwd) {
  const [first, ...rest] = words
  const program = base(first)
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(first)) return { verdict: no(REASON.shell) }
  if (program === 'cd') {
    const to = rest.length ? resolveIn(cwd, rest[0]) : undefined
    if (!to || !within(rules, to)) return { verdict: no(REASON.outside) }
    return { verdict: ok, cwd: to }
  }
  if (program === 'git' || program === 'gh') return { verdict: no(REASON.git) }
  if (
    ['rm', 'rmdir', 'unlink', 'shred', 'mv', 'cp', 'ln', 'chmod', 'chown', 'dd', 'tee', 'sed', 'perl', 'awk'].includes(
      program
    )
  )
    return {
      verdict: no(program === 'rm' || program === 'rmdir' || program === 'unlink' ? REASON.delete : REASON.command)
    }
  if (READ_COMMANDS.has(program)) {
    if (program === 'find' && rest.some((w) => FIND_REFUSED.has(w))) return { verdict: no(REASON.delete) }
    return { verdict: ok }
  }
  if (program === 'mkdir' || program === 'touch') {
    const paths = rest.filter((w) => !w.startsWith('-'))
    if (!paths.length) return { verdict: no(REASON.command) }
    for (const p of paths) {
      const verdict = judgePath(rules, p, cwd)
      if (!verdict.allow) return { verdict }
    }
    return { verdict: ok }
  }
  if (program === 'node') {
    if (rest[0] === '--test') return { verdict: within(rules, cwd) ? ok : no(REASON.outside) }
    if (rest.some((w) => ['-e', '--eval', '-p', '--print', '-r', '--require', '--import'].includes(w)))
      return { verdict: no(REASON.inline) }
    const file = rest.find((w) => !w.startsWith('-'))
    if (!file) return { verdict: no(REASON.inline) }
    return { verdict: within(rules, resolveIn(cwd, file)) ? ok : no(REASON.outside) }
  }
  if (program in INSTALLERS) {
    const sub = rest.find((w) => !w.startsWith('-'))
    if (sub && INSTALLERS[program].includes(sub))
      return { verdict: rules.network ? (within(rules, cwd) ? ok : no(REASON.outside)) : no(REASON.network) }
    const script = sub === 'run' || sub === 'run-script' ? rest[rest.indexOf(sub) + 1] : sub
    if (sub === 't' || TEST_SCRIPTS.has(script ?? '')) return { verdict: within(rules, cwd) ? ok : no(REASON.outside) }
    return { verdict: no(REASON.command) }
  }
  if (NETWORK_PROGRAMS.has(program)) return { verdict: rules.network ? ok : no(REASON.network) }
  return { verdict: no(REASON.command) }
}

export function judgeCommand(rules, command, cwd = rules.folder) {
  const list = segmentsOf(command)
  if (!list) return no(REASON.shell)
  let at = resolveIn(rules.folder, cwd) ?? rules.folder
  for (const words of list) {
    const { verdict, cwd: next } = judgeSegment(rules, words, at)
    if (!verdict.allow) return verdict
    if (next) at = next
  }
  return ok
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
  if (WEB_TOOLS.has(name)) return rules.network ? ok : no(REASON.web)
  if (name === 'Bash')
    return typeof input.command === 'string' ? judgeCommand(rules, input.command, cwd) : no(REASON.unknown)
  return no(REASON.tool)
}
