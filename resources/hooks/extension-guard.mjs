/*
 * The pre-tool hook of Claude Code while it builds a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md).
 * Skribly Agent starts that session with its own settings file, which runs this script before every tool call with the
 * path of the build's rules file (the plugin folder and whether installs are allowed) as its argument. The tool call
 * comes as JSON on standard input; the answer is a PreToolUse decision on standard output: allow for an edit inside the
 * folder, a reading tool or an allowed command, ask for a command that runs the plugin's code or installs packages (the
 * person answers in Claude Code's own prompt), deny with the reason for everything else (extension-guard-rules.mjs).
 * Paths are judged by their real location (links and other spellings resolved up to the deepest existing folder).
 * Unreadable input, a missing rules file or any error denies, because this guard fails closed.
 */
import fs from 'node:fs'
import path from 'node:path'
import { judgeTool, REASON } from './extension-guard-rules.mjs'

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

const answer = (verdict) => {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: verdict.allow ? 'allow' : verdict.ask ? 'ask' : 'deny',
        permissionDecisionReason: verdict.allow
          ? 'Skribly plugin build guard'
          : `Skribly plugin build guard: ${verdict.reason}`
      }
    })
  )
  process.exit(0)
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
    answer(judgeTool({ folder: rules.folder, network: rules.network === true, real }, call))
  } catch {
    answer({ allow: false, ask: false, reason: REASON.unknown })
  }
})
