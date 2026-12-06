/*
 * The runner the build guard puts in front of a plugin code run the person approved while Claude Code builds a plugin
 * (.docs/adr/0005-extension-runtime-and-review.md): `node plugin-sandbox-run.mjs <guard.json> <program> [args...]`.
 * The guard file, written by the app when the build started, names the plugin folder and the sandbox the app found
 * then. A code run starts in the current folder, which must be inside the plugin folder, under the always offline
 * sandbox of plugin-sandbox.mjs. When the sandbox the person was told about is not there any more, the runner refuses
 * instead of running without it; when there is none, it runs with the allowlisted environment and the limits only and
 * says so first. A package install is always refused: plugins are self-contained.
 * The exit code is the program's; a timeout or a signal to the runner kills the process group.
 */
import fs from 'node:fs'
import {
  chooseSandbox,
  detectSandbox,
  INSTALL_REFUSED,
  isInstall,
  killTree,
  runSandboxed,
  SANDBOX_LABEL
} from './plugin-sandbox.mjs'

const fail = (message) => {
  process.stderr.write(`Skribly sandbox: ${message}\n`)
  process.exit(126)
}

const [rulesFile, program, ...args] = process.argv.slice(2)
let rules
try {
  rules = JSON.parse(fs.readFileSync(rulesFile, 'utf8'))
} catch {
  fail('the build rules could not be read, so nothing runs')
}
if (typeof rules.folder !== 'string' || !rules.folder || !program)
  fail('the build rules are incomplete, so nothing runs')
let child
const stop = () => {
  if (child) killTree(child)
  process.exit(143)
}
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, stop)
const finish = (result) => {
  if (result.stderr) process.stderr.write(`${result.stderr}\n`)
  if (result.timedOut) process.stderr.write('Skribly sandbox: the time limit was reached and the run was stopped\n')
  process.exit(result.code)
}
if (isInstall(program, args)) fail(INSTALL_REFUSED)
const chosen = chooseSandbox(rules.sandbox, detectSandbox())
if (chosen.refuse) fail(chosen.refuse)
const sandbox = chosen.sandbox
process.stderr.write(
  `Skribly: ${SANDBOX_LABEL[sandbox.kind]}${
    sandbox.kind === 'none' ? ', so this runs with your rights' : '; offline, writes only inside the plugin folder'
  }\n`
)
finish(
  await runSandboxed({
    folder: rules.folder,
    cwd: process.cwd(),
    program,
    args,
    sandbox,
    stdio: 'inherit',
    onChild: (c) => (child = c)
  })
)
