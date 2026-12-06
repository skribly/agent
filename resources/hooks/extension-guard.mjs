/*
 * The pre-tool hook of Claude Code while it builds a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md).
 * Skribly Agent starts that session with its own settings file, which runs this script before every tool call with the
 * path of the build's rules file (the plugin folder and whether installs are allowed) as its argument. The tool call
 * comes as JSON on standard input; the answer is a PreToolUse decision on standard output: allow for an edit inside the
 * folder, a reading tool or an allowed command, ask for a command that runs the plugin's code or installs packages (the
 * person answers in Claude Code's own prompt), deny with the reason for everything else (extension-guard-rules.mjs).
 * An asked shell command comes back rewritten so that every part that runs the plugin's code goes through the sandbox
 * runner (plugin-sandbox-run.mjs) with this build's rules file, and the reason tells the person which protection the
 * run gets: the macOS profile, bubblewrap, or no sandbox on this system.
 * Paths are judged by their real location (links and other spellings resolved up to the deepest existing folder).
 * Unreadable input, a missing rules file or any error denies, because this guard fails closed.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeTool, REASON, wrapCommand } from './extension-guard-rules.mjs'

const RUNNER = fileURLToPath(new URL('./plugin-sandbox-run.mjs', import.meta.url))
const slash = (p) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p)

const PROTECTION = {
  macos:
    'It runs in the macOS sandbox profile: it may write only inside the plugin folder and has no network (an allowed install gets it without this machine, with install scripts off).',
  bubblewrap:
    'It runs in bubblewrap: it may write only inside the plugin folder and has no network (an allowed install gets it through pasta, with install scripts off).',
  none: {
    windows: 'There is no OS sandbox on Windows, so it runs with your rights.',
    missing: 'No OS sandbox is available on this system (bubblewrap is not installed), so it runs with your rights.',
    broken: 'The OS sandbox did not work on this system, so it runs with your rights.',
    unsupported: 'No OS sandbox is available on this system, so it runs with your rights.'
  }
}

const protection = (sandbox) => {
  const kind = sandbox && typeof sandbox.kind === 'string' ? sandbox.kind : 'none'
  if (kind === 'macos' || kind === 'bubblewrap') return PROTECTION[kind]
  return PROTECTION.none[sandbox?.reason] ?? PROTECTION.none.unsupported
}

const real = (p) => {
  const rest = []
  let at = path.resolve(p)
  for (let guard = 0; guard < 200; guard++) {
    try {
      return path.join(fs.realpathSync.native(at), ...rest.toReversed())
    } catch {
      const up = path.dirname(at)
      if (up === at) return path.resolve(p)
      rest.push(path.basename(at))
      at = up
    }
  }
  return path.resolve(p)
}

const answer = (verdict, updatedInput) => {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: verdict.allow ? 'allow' : verdict.ask ? 'ask' : 'deny',
        permissionDecisionReason: verdict.allow
          ? 'Skribly plugin build guard'
          : `Skribly plugin build guard: ${verdict.reason}`,
        ...(updatedInput ? { updatedInput } : {})
      }
    })
  )
  process.exit(0)
}

const sandboxed = (rules, rulesFile, call, verdict) => {
  if (!verdict.ask || call.tool_name !== 'Bash') return [verdict]
  const input = call.tool_input
  const cwd = typeof call.cwd === 'string' && call.cwd ? call.cwd : rules.folder
  const prefix = ['node', slash(RUNNER), slash(path.resolve(rulesFile))]
  const command = wrapCommand(rules, input.command, cwd, prefix)
  if (!command) return [{ allow: false, ask: false, reason: REASON.unknown }]
  return [
    { ...verdict, reason: `${verdict.reason}. ${protection(rules.sandbox)}` },
    { ...input, command }
  ]
}

const chunks = []
const timer = setTimeout(() => answer({ allow: false, ask: false, reason: REASON.unknown }), 10_000)
process.stdin.on('data', (chunk) => chunks.push(chunk))
process.stdin.on('end', () => {
  clearTimeout(timer)
  try {
    const rules = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
    if (typeof rules.folder !== 'string' || !rules.folder) throw new Error('no folder')
    const call = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const judged = { folder: rules.folder, network: rules.network === true, real, sandbox: rules.sandbox }
    answer(...sandboxed(judged, process.argv[2], call, judgeTool(judged, call)))
  } catch {
    answer({ allow: false, ask: false, reason: REASON.unknown })
  }
})
