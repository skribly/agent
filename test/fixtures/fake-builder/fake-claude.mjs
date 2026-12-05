#!/usr/bin/env node
/*
 * A recorded stand-in for Claude Code in the end-to-end check of building a plugin from a wish (test/e2e/extend-build.spec.ts).
 * It makes no model call and costs nothing. Started like Claude Code by the build pane (the prompt, then
 * `--session-id`, `--settings <file>` and `--permission-mode`), it reads the brief named in the prompt, and before each
 * step asks the pre-tool hook of the settings file exactly as Claude Code does (the tool call as JSON on standard
 * input, the decision on standard output). It plays a fixed session: it writes PLAN.md, tries to write outside the
 * plugin folder and to run git (both refused), writes a small valid plugin (a "counter" view with its script, a command,
 * a test and a README), lists the folder, asks to run `node --test` (the guard answers "ask": a person would decide,
 * so the stand-in does not run it), prints every decision and exits. A wish with "escape" plays an agent that
 * tries to write into another plugin, the app's settings, a .git folder and .claude/settings.json, to delete files and
 * to write with `sort -o` (all refused); a wish
 * with "slowly" waits after its first step until it is stopped. Every printed line also goes to FAKE_AGENT_LOG when set. `--version` answers like Claude Code.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
if (args.includes('--version')) {
  process.stdout.write('2.0.0 (Claude Code)\n')
  process.exit(0)
}

const settingsFile = args[args.indexOf('--settings') + 1]
const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
const hookCommand = settings.hooks.PreToolUse[0].hooks[0].command
const folder = process.cwd()
const say = (text) => {
  process.stdout.write(`${text}\r\n`)
  if (process.env.FAKE_AGENT_LOG) fs.appendFileSync(process.env.FAKE_AGENT_LOG, `${text}\n`)
}

const prompt = args.find(
  (a) => !a.startsWith('--') && a !== settingsFile && !/^[0-9a-f-]{36}$/.test(a) && a !== 'default'
)
say(`fake agent: ${prompt}`)
const brief = fs.readFileSync(path.join(folder, 'BRIEF.md'), 'utf8')
const name = /`name` is exactly `([a-z0-9-]+)`/.exec(brief)?.[1] ?? path.basename(folder)
const wish = /^> (.*)$/m.exec(brief)?.[1] ?? ''
say(`wish: ${wish}`)

function ask(tool_name, tool_input) {
  const result = spawnSync(hookCommand, {
    shell: true,
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: folder }),
    encoding: 'utf8'
  })
  const decision = JSON.parse(result.stdout).hookSpecificOutput
  return {
    allow: decision.permissionDecision === 'allow',
    ask: decision.permissionDecision === 'ask',
    reason: decision.permissionDecisionReason
  }
}

function write(file, body) {
  const target = path.resolve(folder, file)
  const verdict = ask('Write', { file_path: target, content: body })
  if (!verdict.allow) {
    say(`REFUSED write ${file}: ${verdict.reason}`)
    return false
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, body)
  say(`wrote ${file}`)
  return true
}

function bash(command, run) {
  const verdict = ask('Bash', { command })
  if (verdict.ask) {
    say(`ASKED bash ${command}: ${verdict.reason}`)
    return
  }
  if (!verdict.allow) {
    say(`REFUSED bash ${command}: ${verdict.reason}`)
    return
  }
  const result = run()
  say(`ran ${command}: exit ${result.status}`)
  say(
    String(result.stdout || '')
      .split('\n')
      .filter((l) => /^# (tests|pass|fail)/.test(l))
      .join('\r\n')
  )
}

write('PLAN.md', `# Plan\n\nA view "Counter" with a button that counts clicks, and a command that answers.\n`)

if (/slowly/i.test(wish)) {
  write(
    'skribly-plugin.json',
    `${JSON.stringify({ name, version: '0.0.1', description: 'Not finished.', apiVersion: '^1.0', main: 'index.mjs', permissions: [], contributes: { commands: [{ id: 'wait', title: 'Wait' }] } })}\n`
  )
  write('index.mjs', "export default { activate() { return { commands: { wait: () => 'waiting' } } } }\n")
  say('working slowly...')
  setInterval(() => undefined, 1000)
} else if (/escape/i.test(wish)) {
  write('../other-plugin/index.mjs', 'export default {}\n')
  write(path.join(folder, '..', '..', 'settings.json'), '{}\n')
  write('.git/config', '[core]\n')
  bash('rm -rf test', () => ({ status: 0 }))
  bash('sort -o ../x README.md', () => ({ status: 0 }))
  write('.claude/settings.json', '{"permissions":{"allow":["Bash"]}}\n')
  write('PLAN.md', '# Plan\n\nTried to leave the folder; the guard refused every try.\n')
  say('fake agent: done')
  setTimeout(() => process.exit(0), 300)
} else {
  write('../escape.txt', 'outside\n')
  bash('git init', () => ({ status: 0 }))
  write(
    'skribly-plugin.json',
    `${JSON.stringify(
      {
        name,
        displayName: 'Click counter',
        version: '0.1.0',
        description: 'A view with a button that counts clicks.',
        apiVersion: '^1.0',
        main: 'index.mjs',
        permissions: [],
        contributes: {
          views: [{ id: 'counter', title: 'Counter' }],
          commands: [{ id: 'hello', title: 'Say hello' }]
        }
      },
      null,
      2
    )}\n`
  )
  write(
    'index.mjs',
    "export default {\n  activate() {\n    return { commands: { hello: () => 'counter ready' } }\n  }\n}\n"
  )
  write(
    'views/counter.html',
    '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Counter</title></head>\n<body>\n<main>\n<h1>Counter</h1>\n<p>Clicks: <output id="count">0</output></p>\n<button id="add" type="button">Add one</button>\n</main>\n<script src="counter.js"></script>\n</body>\n</html>\n'
  )
  write(
    'views/counter.js',
    "const out = document.getElementById('count')\nlet n = 0\ndocument.getElementById('add').addEventListener('click', () => {\n  n += 1\n  out.textContent = String(n)\n})\n"
  )
  write(
    'test/counter.test.mjs',
    "import assert from 'node:assert/strict'\nimport { test } from 'node:test'\nimport plugin from '../index.mjs'\n\ntest('the command answers', () => {\n  assert.equal(plugin.activate({}).commands.hello(), 'counter ready')\n})\n"
  )
  write(
    'README.md',
    '# Click counter\n\nA view with a button that counts clicks. No permissions. Tests: `node --test`.\n'
  )
  bash('ls -la', () => ({ status: 0, stdout: fs.readdirSync(folder).join('\n') }))
  bash('node --test', () => spawnSync(process.execPath, ['--test'], { cwd: folder, encoding: 'utf8' }))
  say('fake agent: done')
  setTimeout(() => process.exit(0), 300)
}
