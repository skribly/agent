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
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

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

  it('allows reading commands, the plugin tests and node on its files', () => {
    for (const command of [
      'ls -la',
      'cat README.md',
      'node --test',
      'node --test test/',
      'npm test',
      'npm run test',
      'mkdir -p views test',
      'touch test/a.test.mjs',
      'node index.mjs',
      'node --test 2>&1 | tail -20',
      `cd ${folder} && node --test`,
      'grep -rn "activate" .'
    ])
      expect({ command, verdict: judgeCommand(rules, command) }).toEqual({
        command,
        verdict: { allow: true, reason: '' }
      })
  })

  it('refuses writes elsewhere, git, deleting, shell tricks, inline code and network installs', () => {
    for (const [command, reason] of [
      ['git status', /git/],
      ['git init', /git/],
      ['rm -rf test', /deleting/],
      ['echo hi > ../x', /redirects/],
      ['cat $(which node)', /redirects/],
      ['echo `id`', /redirects/],
      ['node -e "require(\'fs\')"', /inline/],
      ['node ../other/index.mjs', /outside/],
      ['cd .. && ls', /outside/],
      ['mkdir ../escape', /outside/],
      ['npm install left-pad', /network/],
      ['npx vitest', /network/],
      ['curl https://example.com', /network/],
      ['python3 -c "print(1)"', /only reading/],
      ['sleep 1 &', /redirects/],
      ['FOO=1 node --test', /redirects/],
      ['find . -delete', /deleting/],
      ['npm run build', /only reading/]
    ] as const)
      expect(`${command} => ${judgeCommand(rules, command).reason}`).toMatch(reason)
    expect(judgeCommand({ folder, network: true }, 'npm install left-pad').allow).toBe(true)
  })

  it('judges the tool calls of Claude Code', () => {
    const call = (tool_name: string, tool_input: Record<string, unknown>) => ({ tool_name, tool_input, cwd: folder })
    expect(judgeTool(rules, call('Read', { file_path: '/etc/hosts' })).allow).toBe(true)
    expect(judgeTool(rules, call('Write', { file_path: `${folder}/index.mjs` })).allow).toBe(true)
    expect(judgeTool(rules, call('Edit', { file_path: '/data/settings.json' })).allow).toBe(false)
    expect(judgeTool(rules, call('MultiEdit', { file_path: 'lib/a.mjs' })).allow).toBe(true)
    expect(judgeTool(rules, call('NotebookEdit', { notebook_path: '/tmp/a.ipynb' })).allow).toBe(false)
    expect(judgeTool(rules, call('Bash', { command: 'node --test' })).allow).toBe(true)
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
      network: false
    })
    expect(fs.existsSync(path.join(folder, 'guard.json'))).toBe(false)
    await expect(service.start({ ...request, name: 'other' })).rejects.toThrow(/Już trwa/)
  })

  it('runs Codex in its sandbox without network', async () => {
    await make().start({ ...request, agent: 'codex' })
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
