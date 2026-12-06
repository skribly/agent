/*
 * Tests of building a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md): the name suggested from a
 * wish, the safe bounds of the limits, the request checks, the brief written from the versioned template, the clock
 * that stops at the time limit and the budget, the guard rules for paths, commands and tool calls, the pre-tool hook
 * of Claude Code run as a real process, and the build service with a fake terminal, a fake clock and a fake history:
 * the brief and the guard files, a commit for each finished step, the end by exit, stop, time and budget, one build at
 * a time and the change of an existing plugin.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  BRIEF_FILE,
  checkRequest,
  clampLimits,
  LIMITS,
  renderBrief,
  suggestName,
  tick,
  type BuildRequest,
  type BuildState
} from '../src/shared/extension-build'
import { judgeCommand, judgePath, judgeTool } from '../resources/hooks/extension-guard-rules.mjs'
import { configEntriesIn } from '../src/main/services/plugin-discovery'
import { claudeSettings, codexArgs, createBuildService, type TerminalEvent } from '../src/main/services/extension-build'

const ROOT = path.resolve(import.meta.dirname, '..')
const TEMPLATE = fs.readFileSync(path.join(ROOT, 'resources/extension-brief.md'), 'utf8')
const HOOK = path.join(ROOT, 'resources/hooks/extension-guard.mjs')

const hook = (rulesFile: string, input: string) => {
  const result = spawnSync(process.execPath, [HOOK, rulesFile], { input, encoding: 'utf8', timeout: 20_000 })
  expect(result.status).toBe(0)
  return JSON.parse(result.stdout).hookSpecificOutput as {
    permissionDecision: string
    permissionDecisionReason: string
    updatedInput?: { command: string; description?: string }
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))
const slash = (p: string) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p)
const quoted = (p: string) => (/^[A-Za-z0-9_./:=@%+,-]+$/.test(p) ? p : `'${p}'`)

describe('wish helpers', () => {
  it('suggests a plugin name from the wish and avoids taken names', () => {
    expect(suggestName('Chcę widok z licznikiem kliknięć')).toBe('widok-licznikiem-klikniec')
    expect(suggestName('A view that shows a click counter')).toBe('view-click-counter')
    expect(suggestName('A view that shows a click counter', ['view-click-counter'])).toBe('view-click-counter-2')
    expect(suggestName('123 go')).toBe('ext-123-go')
    expect(suggestName('!!!')).toBe('my-extension')
  })

  it('keeps the limits within their safe bounds, with the defaults of ADR 0005', () => {
    expect(LIMITS.minutes.default).toBe(30)
    expect(LIMITS.budget.default).toBe(2)
    expect(clampLimits(1, 100)).toEqual({ minutes: 5, budget: 10 })
    expect(clampLimits(Number.NaN, Number.NaN)).toEqual({ minutes: 30, budget: 2 })
    expect(clampLimits(45.4, 0.333)).toEqual({ minutes: 45, budget: 0.33 })
  })

  it('checks the request', () => {
    const base: BuildRequest = {
      wish: 'a counter',
      name: 'counter',
      agent: 'claude',
      minutes: 30,
      budget: 2,
      network: false
    }
    expect(checkRequest(base, [])).toBeUndefined()
    expect(checkRequest({ ...base, wish: ' ' }, [])).toMatch(/Opisz/)
    expect(checkRequest({ ...base, name: 'Bad Name' }, [])).toMatch(/Nazwa/)
    expect(checkRequest({ ...base, agent: 'gemini' }, [])).toMatch(/strażnika/)
    expect(checkRequest(base, ['counter'])).toMatch(/już jest/)
    expect(checkRequest({ ...base, change: true }, [])).toMatch(/Nie ma takiej/)
    expect(checkRequest({ ...base, change: true }, ['counter'])).toBeUndefined()
  })

  it('writes the brief from the template with every rule the build needs', () => {
    const brief = renderBrief(TEMPLATE, {
      wish: 'A view with a click counter',
      name: 'counter',
      folder: '/data/extensions/counter',
      change: false,
      network: false,
      sdk: '/res/agent-plugin/dist',
      guide: '/res/agent-plugin/plugins.md',
      knowledge: '/res/knowledge/SKILL.md',
      permissions: '  - files\n  - network\n  - commands'
    })
    expect(brief).not.toMatch(/\{\{\w+\}\}/)
    for (const text of [
      '> A view with a click counter',
      '`/data/extensions/counter`',
      '/res/agent-plugin/dist',
      '/res/agent-plugin/plugins.md',
      'name` is exactly `counter`',
      'PLAN.md',
      'README.md',
      'node --test',
      'No network',
      'Never touch the Skribly Agent app',
      'Never run git',
      'Nothing you wrote is enabled automatically'
    ])
      expect(brief).toContain(text)
    const change = renderBrief(TEMPLATE, {
      wish: 'x',
      name: 'n',
      folder: 'f',
      change: true,
      network: true,
      sdk: 's',
      guide: 'g',
      knowledge: 'k',
      permissions: ''
    })
    expect(change).toContain('This is a change to the existing plugin')
    expect(change).toContain('allowed package installs')
  })

  it('stops at the time limit and, when the cost is known, at the budget', () => {
    const state = {
      phase: 'running',
      startedAt: 0,
      minutes: 30,
      budget: 2,
      costKnown: true,
      cost: 1.99
    } as BuildState
    expect(tick(state, 29 * 60_000)).toEqual({})
    expect(tick(state, 30 * 60_000)).toEqual({ stop: 'time' })
    expect(tick({ ...state, cost: 2 }, 1000)).toEqual({ stop: 'budget' })
    expect(tick({ ...state, cost: 5, costKnown: false }, 1000)).toEqual({})
    expect(tick({ ...state, phase: 'stopped' }, 99 * 60_000)).toEqual({})
  })
})

describe('build guard rules', () => {
  const folder = '/data/extensions/counter'
  const rules = { folder, network: false }

  it('allows writes only inside the plugin folder and never into .git', () => {
    expect(judgePath(rules, 'index.mjs').allow).toBe(true)
    expect(judgePath(rules, `${folder}/views/counter.html`).allow).toBe(true)
    expect(judgePath(rules, '../other/index.mjs').allow).toBe(false)
    expect(judgePath(rules, '/data/extensions/counter-evil/x').allow).toBe(false)
    expect(judgePath(rules, `${folder}/../../settings.json`).allow).toBe(false)
    expect(judgePath(rules, '~/.bashrc').allow).toBe(false)
    expect(judgePath(rules, '.git/config').allow).toBe(false)
    expect(judgePath(rules, 'a/.GIT/hooks/x').allow).toBe(false)
    expect(
      judgePath({ folder: 'C:\\Data\\extensions\\counter', network: false }, 'c:/data/EXTENSIONS/counter/a.mjs').allow
    ).toBe(true)
  })

  it('allows reading commands with their plain options, mkdir -p, touch and cd inside the folder', () => {
    for (const command of [
      'ls -la',
      'cat README.md',
      'head -n 20 index.mjs',
      'mkdir -p views test',
      'touch test/a.test.mjs',
      'grep -rn "activate" .',
      'rg -n activate',
      "find . -name '*.mjs' -type f",
      'tree -a -L 2',
      'diff -u a.mjs b.mjs',
      `cd ${folder} && ls`,
      'cat /etc/hosts'
    ])
      expect({ command, verdict: judgeCommand(rules, command) }).toEqual({
        command,
        verdict: { allow: true, ask: false, reason: '' }
      })
  })

  it('asks before the plugin code runs and checks every node option', () => {
    for (const command of [
      'node --test',
      'node --test test/',
      'node --test --test-reporter=spec',
      'npm test',
      'npm run test',
      'node index.mjs',
      'node --test 2>&1 | tail -20',
      `cd ${folder} && node --test`
    ])
      expect(`${command} => ${JSON.stringify(judgeCommand(rules, command))}`).toMatch(/"ask":true/)
    expect(judgeCommand({ folder, network: true }, 'npm install left-pad').ask).toBe(true)
    for (const [command, reason] of [
      ['node -e "1"', /load or run/],
      ['node --eval=1', /load or run/],
      ['node -pe 1', /load or run/],
      ['node -r ./x index.mjs', /load or run/],
      ['node --require=./x index.mjs', /load or run/],
      ['node --import=data:text/javascript,1 index.mjs', /load or run/],
      ['node --loader ./l.mjs index.mjs', /load or run/],
      ['node --experimental-loader=./l.mjs index.mjs', /load or run/],
      ['node -C dev index.mjs', /load or run/],
      ['node --test --require=./x', /load or run/],
      ['node --test --import ./x', /load or run/],
      ['node --test --test-reporter-destination=../out.txt', /allowlist/],
      ['node --test --test-reporter=./reporter.mjs', /allowlist/],
      ['node --test ../other/test.mjs', /outside/],
      ['NODE_OPTIONS=--require=./x node --test', /globs, braces/],
      ['node ../other/index.mjs', /outside/],
      ['npm test --prefix ..', /allowlist/],
      ['npm install -g left-pad', /network installs/]
    ] as const)
      expect(`${command} => ${judgeCommand(rules, command).reason}`).toMatch(reason)
    expect(judgeCommand({ folder, network: true }, 'npm install -g left-pad').reason).toMatch(/allowlist/)
  })

  it('refuses every write or run escape of the reading commands', () => {
    for (const command of [
      'sort -o ../x README.md',
      'sort --output=../x README.md',
      'uniq README.md ../x',
      'rg --pre ./evil.sh x',
      'rg --pre-glob x --pre ./evil.sh y',
      'rg -z x',
      'rg --search-zip x',
      'find . -fprint ../x',
      'find . -fprint0 ../x',
      'find . -fls ../x',
      'find . -fprintf ../x %p',
      'find . -exec touch ../x ;',
      'find . -execdir sh x ;',
      'find . -ok rm x ;',
      'find . -delete',
      'file -C -m magic',
      'file -m ../magic x',
      'tree -o ../x',
      'diff --to-file=../x a',
      'ls --format=long --hyperlink',
      'cat -- ../x',
      './sort -o ../x a',
      '/tmp/x/cat a',
      'bin/node index.mjs',
      './node_modules/.bin/vitest',
      'node_modules\\.bin\\npm test',
      '/usr/bin/ls'
    ])
      expect(`${command} => ${JSON.stringify(judgeCommand(rules, command))}`).toMatch(/"allow":false,"ask":false/)
  })

  it('refuses unquoted globs, braces, tilde and brackets that the shell would expand', () => {
    for (const command of [
      'mkdir {a,../../x}',
      'touch ../*',
      'cd ~',
      'cd ..?',
      'touch a[1]',
      'mkdir ~/x',
      'cd /',
      'cd views extra',
      'ls * ',
      'echo $HOME',
      'echo `id`',
      'cat $(which node)',
      'echo hi > ../x',
      'echo hi >> x',
      'sleep 1 &',
      '(cd .. && ls)'
    ])
      expect(`${command} => ${JSON.stringify(judgeCommand(rules, command))}`).toMatch(/"allow":false,"ask":false/)
    expect(judgeCommand(rules, "find . -name '*.mjs'").allow).toBe(true)
  })

  it('refuses git, deleting, downloaders and code runners even with installs allowed', () => {
    const open = { folder, network: true }
    for (const [command, reason] of [
      ['git status', /git/],
      ['gh pr list', /git/],
      ['rm -rf test', /deleting/],
      ['curl -o ../x https://example.com', /downloaders/],
      ['wget -O /tmp/x https://example.com', /downloaders/],
      ['npx vitest', /downloaders/],
      ['bunx thing', /downloaders/],
      ['deno run https://x', /downloaders/],
      ['pip install x', /downloaders/],
      ['npm exec thing', /downloaders/],
      ['pnpm dlx thing', /downloaders/],
      ['python3 -c "print(1)"', /only reading/],
      ['npm run build', /only reading/]
    ] as const)
      expect(`${command} => ${judgeCommand(open, command).reason}`).toMatch(reason)
    expect(judgeCommand(rules, 'npm install left-pad').reason).toMatch(/network installs/)
    expect(judgeCommand({ folder, network: true }, `cd ${folder}/.. && npm install x`).reason).toMatch(/outside/)
  })

  it('refuses writes to agent and package manager configuration inside the folder', () => {
    for (const file of [
      '.claude/settings.json',
      '.Claude/settings.local.json',
      'sub/.claude/hooks.json',
      '.mcp.json',
      'CLAUDE.md',
      'claude.local.md',
      'AGENTS.md',
      '.cursor/rules',
      '.codex/config.toml',
      '.gemini/settings.json',
      'GEMINI.md',
      '.npmrc',
      '.yarnrc',
      '.yarnrc.yml'
    ])
      expect(`${file} => ${judgePath(rules, file).reason}`).toMatch(/configuration files/)
    expect(judgePath(rules, 'README.md').allow).toBe(true)
    expect(judgePath(rules, 'docs/agents-guide.md').allow).toBe(true)
  })

  it('judges the tool calls of Claude Code', () => {
    const call = (tool_name: string, tool_input: Record<string, unknown>) => ({ tool_name, tool_input, cwd: folder })
    expect(judgeTool(rules, call('Read', { file_path: '/etc/hosts' })).allow).toBe(true)
    expect(judgeTool(rules, call('Write', { file_path: `${folder}/index.mjs` })).allow).toBe(true)
    expect(judgeTool(rules, call('Edit', { file_path: '/data/settings.json' })).allow).toBe(false)
    expect(judgeTool(rules, call('MultiEdit', { file_path: 'lib/a.mjs' })).allow).toBe(true)
    expect(judgeTool(rules, call('NotebookEdit', { notebook_path: '/tmp/a.ipynb' })).allow).toBe(false)
    expect(judgeTool(rules, call('Bash', { command: 'node --test' })).ask).toBe(true)
    expect(judgeTool(rules, call('Write', { file_path: `${folder}/.claude/settings.json` })).allow).toBe(false)
    expect(judgeTool(rules, call('Bash', { command: 'git log' })).allow).toBe(false)
    expect(judgeTool(rules, call('WebFetch', { url: 'https://x' })).allow).toBe(false)
    expect(judgeTool({ folder, network: true }, call('WebFetch', { url: 'https://x' })).allow).toBe(true)
    expect(judgeTool(rules, call('mcp__server__tool', {})).allow).toBe(false)
    expect(judgeTool(rules, null).allow).toBe(false)
    expect(judgeTool(rules, call('Write', {})).allow).toBe(false)
  })
})

describe('the pre-tool hook of a build', () => {
  let dir = ''
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-guard-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('allows an edit in the folder and denies one outside, with the reason', () => {
    const folder = path.join(dir, 'counter')
    const rules = path.join(dir, 'guard.json')
    fs.writeFileSync(rules, JSON.stringify({ folder, network: false }))
    const inside = hook(
      rules,
      JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(folder, 'a.mjs') }, cwd: folder })
    )
    expect(inside.permissionDecision).toBe('allow')
    const outside = hook(
      rules,
      JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(dir, 'x') }, cwd: folder })
    )
    expect(outside.permissionDecision).toBe('deny')
    expect(outside.permissionDecisionReason).toMatch(/outside the plugin folder/)
  })

  it.skipIf(process.platform === 'win32')('judges paths by where they really are, through links', () => {
    const real = path.join(dir, 'real')
    const folder = path.join(real, 'counter')
    fs.mkdirSync(folder, { recursive: true })
    fs.symlinkSync(real, path.join(dir, 'alias'))
    fs.symlinkSync(dir, path.join(folder, 'up'))
    const rules = path.join(dir, 'guard.json')
    fs.writeFileSync(rules, JSON.stringify({ folder: path.join(dir, 'alias', 'counter'), network: false }))
    const call = (file: string) => JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file }, cwd: folder })
    expect(hook(rules, call(path.join(folder, 'new', 'a.mjs'))).permissionDecision).toBe('allow')
    expect(hook(rules, call(path.join(folder, 'up', 'x.txt'))).permissionDecision).toBe('deny')
  })

  it('lets the review find agent configuration a plugin brought along', () => {
    const folder = path.join(dir, 'counter')
    for (const file of ['index.mjs', '.claude/settings.json', 'docs/CLAUDE.md', '.npmrc', 'views/a.html']) {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true })
      fs.writeFileSync(path.join(folder, file), 'x')
    }
    expect(configEntriesIn(folder)).toEqual({ found: ['.claude', '.npmrc', 'docs/CLAUDE.md'], unreadable: false })
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('fails closed on a folder it cannot read', () => {
    const folder = path.join(dir, 'locked')
    fs.mkdirSync(path.join(folder, 'secret'), { recursive: true })
    fs.chmodSync(path.join(folder, 'secret'), 0o000)
    try {
      expect(configEntriesIn(folder).unreadable).toBe(true)
    } finally {
      fs.chmodSync(path.join(folder, 'secret'), 0o755)
    }
  })

  it('walks a large plugin tree whole, so configuration past many files is still found', () => {
    const folder = path.join(dir, 'big')
    for (let i = 0; i < 30; i++) {
      const sub = path.join(folder, `d${String(i).padStart(2, '0')}`)
      fs.mkdirSync(sub, { recursive: true })
      for (let j = 0; j < 80; j++) fs.writeFileSync(path.join(sub, `f${j}.txt`), '')
    }
    fs.mkdirSync(path.join(folder, 'zz', 'deep', '.claude'), { recursive: true })
    expect(configEntriesIn(folder)).toEqual({ found: ['zz/deep/.claude'], unreadable: false })
  })

  it('answers ask before the plugin code runs', () => {
    const folder = path.join(dir, 'counter')
    fs.mkdirSync(folder)
    const rules = path.join(dir, 'guard.json')
    fs.writeFileSync(rules, JSON.stringify({ folder, network: false }))
    const run = hook(rules, JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'node --test' }, cwd: folder }))
    expect(run.permissionDecision).toBe('ask')
    expect(run.permissionDecisionReason).toMatch(/runs the plugin code/)
  })

  it('sends an asked run through the sandbox runner and names the protection', () => {
    const folder = path.join(dir, 'counter')
    fs.mkdirSync(folder)
    const rules = path.join(dir, 'guard.json')
    const runner = path.join(ROOT, 'resources/hooks/plugin-sandbox-run.mjs')
    const prefix = `node ${quoted(slash(runner))} ${quoted(slash(rules))}`
    const ask = (command: string) =>
      hook(rules, JSON.stringify({ tool_name: 'Bash', tool_input: { command, description: 'd' }, cwd: folder }))

    fs.writeFileSync(rules, JSON.stringify({ folder, network: false, sandbox: { kind: 'macos' } }))
    const mac = ask('ls && node --test')
    expect(mac.permissionDecision).toBe('ask')
    expect(mac.updatedInput).toEqual({ command: `ls && ${prefix} node --test`, description: 'd' })
    expect(mac.permissionDecisionReason).toMatch(/macOS sandbox profile/)

    fs.writeFileSync(rules, JSON.stringify({ folder, network: true, sandbox: { kind: 'bubblewrap' } }))
    expect(ask('npm install left-pad').updatedInput?.command).toBe(`${prefix} npm install left-pad`)
    expect(ask('npm test').permissionDecisionReason).toMatch(/bubblewrap/)

    fs.writeFileSync(rules, JSON.stringify({ folder, network: false, sandbox: { kind: 'none', reason: 'windows' } }))
    expect(ask('node --test').permissionDecisionReason).toMatch(/no OS sandbox on Windows, so it runs with your rights/)
    fs.writeFileSync(rules, JSON.stringify({ folder, network: false, sandbox: { kind: 'none', reason: 'missing' } }))
    expect(ask('node --test').permissionDecisionReason).toMatch(/bubblewrap is not installed/)
    fs.writeFileSync(rules, JSON.stringify({ folder, network: false }))
    expect(ask('node --test').permissionDecisionReason).toMatch(/runs with your rights/)

    const allowed = ask('ls -la')
    expect(allowed.permissionDecision).toBe('allow')
    expect(allowed.updatedInput).toBeUndefined()
  })

  it('fails closed on unreadable input or a missing rules file', () => {
    expect(hook(path.join(dir, 'missing.json'), '{}').permissionDecision).toBe('deny')
    const rules = path.join(dir, 'guard.json')
    fs.writeFileSync(rules, JSON.stringify({ folder: dir }))
    expect(hook(rules, 'not json').permissionDecision).toBe('deny')
  })
})

describe('the build service', () => {
  let dir = ''
  let listeners: Array<(event: TerminalEvent) => void> = []
  let started: Array<{ id: string; agent: string; cwd: string; prompt: string; args: string[] }> = []
  let killed: string[] = []
  let commits: string[] = []
  let published: BuildState[] = []
  let clock = 0
  let cost: number | undefined
  let consent = true
  let ticking: (() => void) | undefined

  const make = () =>
    createBuildService({
      base: path.join(dir, 'extensions'),
      stateDir: path.join(dir, 'extension-builds'),
      template: () => TEMPLATE,
      docs: { sdk: '/sdk', guide: '/guide.md', knowledge: '/k.md', hook: '/hooks/extension-guard.mjs' },
      taken: () => (fs.existsSync(path.join(dir, 'extensions')) ? fs.readdirSync(path.join(dir, 'extensions')) : []),
      startTerminal: async (opts) => void started.push(opts),
      killTerminal: (id) => void killed.push(id),
      onTerminal: (listener) => {
        listeners.push(listener)
        return () => (listeners = listeners.filter((l) => l !== listener))
      },
      commit: async (_folder, message) => {
        commits.push(message)
        return `sha${commits.length}`
      },
      readCost: async () => cost,
      costKnown: () => consent,
      nodeAvailable: () => true,
      sandbox: () => ({ kind: 'bubblewrap' }),
      publish: (state) => void published.push(state),
      now: () => clock,
      every: (fn) => {
        ticking = fn
        return () => (ticking = undefined)
      },
      platform: 'linux'
    })

  const request: BuildRequest = {
    wish: 'A view with a click counter',
    name: 'counter',
    agent: 'claude',
    minutes: 30,
    budget: 2,
    network: false
  }
  const send = (event: TerminalEvent) => listeners.forEach((l) => l(event))

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-build-'))
    listeners = []
    started = []
    killed = []
    commits = []
    published = []
    clock = 1_000_000
    cost = undefined
    consent = true
    ticking = undefined
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('writes the brief and the guard, starts the agent with them and commits the wish', async () => {
    const service = make()
    const state = await service.start(request)
    expect(state.phase).toBe('running')
    const folder = path.join(dir, 'extensions', 'counter')
    expect(fs.readFileSync(path.join(folder, BRIEF_FILE), 'utf8')).toContain('> A view with a click counter')
    expect(commits).toEqual(['wish: A view with a click counter'])
    expect(started[0]).toMatchObject({ agent: 'claude', cwd: folder })
    expect(started[0].prompt).toContain(BRIEF_FILE)
    const args = started[0].args
    expect(args).toContain('--settings')
    expect(args.slice(args.indexOf('--session-id'), args.indexOf('--session-id') + 2)).toEqual([
      '--session-id',
      state.id
    ])
    const settings = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'))
    expect(settings).toEqual(
      claudeSettings(
        `node "/hooks/extension-guard.mjs" "${path.join(dir, 'extension-builds', 'counter', 'guard.json')}"`,
        false
      )
    )
    expect(settings.permissions.deny).toEqual(['WebFetch', 'WebSearch'])
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'extension-builds', 'counter', 'guard.json'), 'utf8'))).toEqual({
      folder,
      network: false,
      sandbox: { kind: 'bubblewrap' }
    })
    expect(state.sandbox).toEqual({ kind: 'bubblewrap' })
    expect(fs.existsSync(path.join(folder, 'guard.json'))).toBe(false)
    await expect(service.start({ ...request, name: 'other' })).rejects.toThrow(/Już trwa/)
  })

  it('runs Codex in its sandbox without network', async () => {
    const state = await make().start({ ...request, agent: 'codex' })
    expect(state.sandbox).toBeUndefined()
    expect(started[0].args).toEqual(codexArgs(false))
    expect(started[0].args).toContain('sandbox_workspace_write.network_access=false')
  })

  it('commits each finished step and ends when the agent exits', async () => {
    const service = make()
    const state = await service.start(request)
    send({ type: 'status', id: state.terminal, status: 'working' })
    send({ type: 'status', id: state.terminal, status: 'done' })
    send({ type: 'status', id: 'another-pane', status: 'done' })
    await settle()
    expect(commits.at(-1)).toBe('step 1: A view with a click counter')
    send({ type: 'exit', id: state.terminal })
    await settle()
    expect(service.current()).toMatchObject({ phase: 'finished', steps: 2 })
    expect(commits.at(-1)).toBe('build finished: A view with a click counter')
    expect(killed).toEqual([])
    expect(ticking).toBeUndefined()
  })

  it('stops the pane at the time limit', async () => {
    const service = make()
    const state = await service.start({ ...request, minutes: 5 })
    clock += 4 * 60_000
    await service.tick()
    expect(service.current()?.phase).toBe('running')
    clock += 60_000
    await service.tick()
    expect(service.current()?.phase).toBe('time')
    expect(killed).toEqual([state.terminal])
    expect(commits.at(-1)).toMatch(/^build stopped: time limit/)
  })

  it('stops the pane when the session cost reaches the budget, read every 15 seconds', async () => {
    const service = make()
    await service.start({ ...request, budget: 0.5 })
    cost = 0.6
    clock += 5_000
    await service.tick()
    expect(service.current()?.phase).toBe('running')
    clock += 15_000
    await service.tick()
    expect(service.current()).toMatchObject({ phase: 'budget', cost: 0.6 })
    expect(commits.at(-1)).toMatch(/^build stopped: budget spent/)
  })

  it('applies only the time limit without the history consent', async () => {
    consent = false
    const service = make()
    await service.start(request)
    cost = 100
    clock += 60_000
    await service.tick()
    expect(service.current()).toMatchObject({ phase: 'running', costKnown: false })
  })

  it('stops on request and changes an existing plugin with a new wish', async () => {
    const service = make()
    await service.start(request)
    expect((await service.stop())?.phase).toBe('stopped')
    expect(published.at(-1)?.phase).toBe('stopped')
    await expect(service.start(request)).rejects.toThrow(/już jest/)
    const change = await service.start({ ...request, wish: 'Count down instead', change: true })
    expect(change.change).toBe(true)
    expect(commits).toContain('change wish: Count down instead')
    expect(fs.readFileSync(path.join(dir, 'extensions', 'counter', BRIEF_FILE), 'utf8')).toContain(
      'This is a change to the existing plugin'
    )
  })
})
