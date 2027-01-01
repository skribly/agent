/*
 * Scanner behind test/network-calls.test.ts and scripts/privacy-doc.mjs.
 *
 * It reads every file of src/main and reports what the privacy sheet (src/shared/privacy.ts) does not cover:
 * a network call that no entry names or that is not behind guard(), netFetch() or networkBlocked() of the entry's id;
 * a bare fetch outside services/network.ts; a `fetch:` option handed to a library client (such as core's
 * createTrackerClient) in a file that no entry names or that does not pass the entry's id to the gate; a folder
 * outside the data folder (home folder, agent folders, temp, downloads) that no entry names; a local port that no
 * entry names. It works on text, so a new call is caught whatever the helper around it is called. A window loaded
 * from pluginUrl() is the local `skribly-plugin:` scheme of the plugin host, which never leaves the machine.
 */
import fs from 'node:fs'
import path from 'node:path'
import { FOLDER_USES, LOCAL_LISTENERS, NETWORK_CALLS } from '../../src/shared/privacy.ts'

const GATE_FILE = 'src/main/services/network.ts'

export const NETWORK_PATTERNS = [
  { name: 'fetch', re: /(?<![\w.$'"-]|[{,]\s*)fetch(?![\w$'"-])|(?<![\w.$'"-])fetch(?![\w$'"-]|\s*:)/, ids: [] },
  { name: 'fetch option of a library client', re: /[{,]\s*fetch\s*:/ },
  { name: 'Electron net', re: /\bnet\.(?:fetch|request|connect|isOnline)\b/, ids: ['updates', 'translation'] },
  { name: 'autoUpdater', re: /\bautoUpdater\.(?:checkForUpdates|downloadUpdate)\b/, ids: ['updates'] },
  { name: 'loadURL', re: /\bloadURL\((?!process\.env\.ELECTRON_RENDERER_URL|pluginUrl\()/, ids: ['web-audit'] },
  {
    name: 'node network modules',
    re: /node:(?:https|net|tls|dgram|http2)['"]|from 'https?'|\bhttps?\.(?:request|get)\(|\bWebSocket\b|\bXMLHttpRequest\b|\bEventSource\b/,
    ids: []
  },
  {
    name: 'git or docker verb that talks to a server',
    re: /['"](?:push|pull|clone|fetch|ls-remote)['"]/,
    ids: ['git-clone', 'git-sync', 'skills-sync', 'docker-pull', 'agent-fork']
  },
  { name: 'gh pull request', re: /['"]pr['"]\s*,\s*['"](?:view|create)['"]/, ids: ['pull-requests', 'agent-fork'] },
  {
    name: 'gh, glab or agent login check',
    re: /['"]auth['"]\s*,\s*['"]status['"]/,
    ids: ['pull-requests', 'cli-login', 'agent-login']
  },
  { name: 'claude plugin', re: /['"]plugin['"]\s*,\s*['"](?:install|list)['"]/, ids: ['claude-plugins'] },
  { name: 'editor extension install', re: /--install-extension/, ids: ['editor-extension'] },
  { name: 'hidden install terminal', re: /createTerminal\([\s\S]{0,200}?hidden:\s*true/, ids: ['tool-install'] }
]

export const LISTENER_PATTERNS = [
  { name: 'http server', re: /\bcreateServer\(|\.listen\(/, ids: ['control-api', 'remote-view', 'agent-hooks'] },
  { name: 'remote debugging port', re: /remote-debugging-port/, ids: ['browser-share'] }
]

export const FOLDER_PATTERNS = [
  { name: 'home folder', re: /\bos\.homedir\(\)/ },
  {
    name: 'agent folder variable',
    re: /\b(?:CLAUDE_CONFIG_DIR|CODEX_HOME|COPILOT_HOME|LOCALAPPDATA|XDG_CONFIG_HOME)\b/
  },
  { name: 'temp folder', re: /\bos\.tmpdir\(\)/ },
  { name: 'system folder', re: /\bgetPath\(\s*['"](?:downloads|home|temp|documents|desktop)['"]/ }
]

const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.name.endsWith('.ts')) out.push(full)
  }
  return out
}

const COMMENT_LINE_END = new Set(['\n', '\r', '\u2028', '\u2029'])

const withoutLineComments = (code) => {
  const parts = []
  let copied = 0
  let candidate = 0
  for (let at = 0; at < code.length; at += 1) {
    const char = code[at]
    if (candidate >= 0 && char === '/' && code[at + 1] === '/') {
      let end = at + 2
      while (end < code.length && !COMMENT_LINE_END.has(code[end])) end += 1
      parts.push(code.slice(copied, candidate))
      copied = end
      at = end - 1
      candidate = -1
      continue
    }
    if (COMMENT_LINE_END.has(char)) {
      if (candidate < 0) candidate = at + 1
    } else if (candidate >= 0 && !/\s/.test(char)) {
      candidate = -1
    }
  }
  parts.push(code.slice(copied))
  return parts.join('')
}

export const withoutComments = (code) => withoutLineComments(code.replace(/\/\*[\s\S]*?\*\//g, ''))

const gateFor = (code, id) =>
  new RegExp(`\\b(?:guard|netFetch|networkBlocked)\\(\\s*'${id}'|\\bnet\\s*[:=]\\s*'${id}'`).test(code)

const hasEntry = (entries, ids, file) =>
  entries.filter((e) => (ids ? ids.includes(e.id) : true) && e.files.includes(file))

export function scanSources(root, sheet = { NETWORK_CALLS, LOCAL_LISTENERS, FOLDER_USES }) {
  const problems = []
  const files = new Map(
    walk(path.join(root, 'src/main')).map((f) => [
      path.relative(root, f).split(path.sep).join('/'),
      withoutComments(fs.readFileSync(f, 'utf8'))
    ])
  )
  for (const [file, code] of files) {
    if (file === GATE_FILE) continue
    for (const p of NETWORK_PATTERNS) {
      if (!p.re.test(code)) continue
      const entries = hasEntry(sheet.NETWORK_CALLS, p.ids, file)
      if (!entries.length)
        problems.push(`${file}: ${p.name} is not named by an entry of the privacy sheet (src/shared/privacy.ts)`)
      else if (!entries.some((e) => gateFor(code, e.id)))
        problems.push(`${file}: ${p.name} is not behind guard(), netFetch() or networkBlocked() of its entry`)
    }
    for (const p of LISTENER_PATTERNS)
      if (p.re.test(code) && !hasEntry(sheet.LOCAL_LISTENERS, p.ids, file).length)
        problems.push(`${file}: ${p.name} is not named by a local port entry of the privacy sheet`)
    for (const p of FOLDER_PATTERNS)
      if (p.re.test(code) && !sheet.FOLDER_USES.some((e) => e.files.includes(file)))
        problems.push(`${file}: ${p.name} is not named by a folder entry of the privacy sheet`)
  }

  for (const [kind, entries] of [
    ['network call', sheet.NETWORK_CALLS],
    ['local port', sheet.LOCAL_LISTENERS],
    ['folder', sheet.FOLDER_USES]
  ])
    for (const e of entries)
      for (const f of e.files) {
        if (!files.has(f) && !fs.existsSync(path.join(root, f))) problems.push(`${kind} ${e.id}: ${f} does not exist`)
        else if (kind === 'network call' && !gateFor(files.get(f) ?? '', e.id))
          problems.push(`${kind} ${e.id}: ${f} never passes '${e.id}' to guard(), netFetch() or networkBlocked()`)
      }
  return problems
}
