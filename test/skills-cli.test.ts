/*
 * Unit tests of the main-process adapter to the agent-skills CLI (src/main/services/skills-cli.ts).
 * A fake CLI in test/fixtures/agent-skills prints fixed JSON shaped like the real one, and runs in a worker thread exactly
 * as the app runs the real CLI; each test works on a fresh copy of the fixture workspace in test/fixtures/skills-workspace.
 * A recording runner proves the adapter passes argument arrays (no shell), and a runner that prints garbage proves a
 * broken CLI gives a plain error instead of a crash.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  initCommand,
  initProject,
  issuesOf,
  mergeSkills,
  projectSkills,
  readManifest,
  shortSummary,
  switchSkills,
  trainPrompt,
  type CliRunner,
  type SkillsCli
} from '../src/main/services/skills-cli'
import { runScriptWorker } from '../src/main/services/script-worker'

const repo = path.resolve(__dirname, 'fixtures/agent-skills')
const cli = path.join(repo, 'cli/agent-skills.mjs')
let root = ''
let calls: string[][] = []

const recording: CliRunner = (script, args, timeout) => {
  calls.push([...args])
  return runScriptWorker(script, args, timeout)
}
const garbage: CliRunner = async () => ({ code: 1, stdout: 'Error: boom\n    at x', stderr: 'boom' })
const fake = (): SkillsCli => ({ cli, repo, run: recording })

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skills-ws-'))
  fs.cpSync(path.resolve(__dirname, 'fixtures/skills-workspace'), root, { recursive: true })
  calls = []
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('skills.json', () => {
  it('reads name, title, stacks, tokens and budget', () => {
    const m = readManifest(repo)
    expect(m.map((s) => s.name)).toEqual(['commit', 'review', 'train-skills', 'wcag-audit'])
    expect(m[3]).toMatchObject({ stacks: ['web'], tokens: 1500, budget: 1700 })
  })

  it('gives an empty list for a folder without a manifest', () => {
    expect(readManifest(root)).toEqual([])
  })

  it('keeps the first sentence as the short description', () => {
    expect(shortSummary('Writes a commit. Use for "/commit".')).toBe('Writes a commit.')
    expect(shortSummary('x'.repeat(300)).length).toBe(180)
  })
})

describe('project skills through the CLI', () => {
  it('shows every skill with its stacks, cost and state before init, and the doctor problem', async () => {
    const state = await projectSkills(fake(), root)
    expect(state.cli).toBe(true)
    expect(state.tags).toEqual(['node'])
    expect(state.skills.find((s) => s.name === 'commit')).toMatchObject({
      title: 'Project-style commit',
      summary: "Writes a commit message in the project's convention and commits only after your OK.",
      tokens: 640,
      fits: true,
      installed: false,
      on: false,
      state: 'fits'
    })
    expect(state.skills.find((s) => s.name === 'wcag-audit')).toMatchObject({ stacks: ['web'], state: 'left out' })
    expect(state.issues).toEqual([
      { problem: 'no skill is installed for this project', fix: 'run agent-skills init --project .' }
    ])
    expect(calls).toContainEqual(['project', 'list', '--project', root, '--json'])
    expect(calls).toContainEqual(['doctor', '--project', root, '--json'])
  })

  it('init installs what fits, then enable and disable switch one skill', async () => {
    const summary = await initProject(fake(), root)
    expect(summary.skills).toEqual(['commit', 'review', 'train-skills'])
    expect(summary.leftOut).toEqual([{ name: 'wcag-audit', why: 'needs web' }])
    expect(fs.existsSync(path.join(root, '.agents/skills/review/SKILL.md'))).toBe(true)

    let state = await projectSkills(fake(), root)
    expect(state.issues).toEqual([])
    expect(state.skills.filter((s) => s.on).map((s) => s.name)).toEqual(['commit', 'review', 'train-skills'])

    await switchSkills(fake(), root, 'disable', ['review'])
    await switchSkills(fake(), root, 'enable', ['wcag-audit'])
    expect(calls).toContainEqual(['project', 'disable', 'review', '--project', root])
    state = await projectSkills(fake(), root)
    expect(state.skills.find((s) => s.name === 'review')).toMatchObject({ on: false, state: 'disabled' })
    expect(state.skills.find((s) => s.name === 'wcag-audit')).toMatchObject({ on: true, state: 'enabled' })
    expect(JSON.parse(fs.readFileSync(path.join(root, '.skribly/agent-skills.json'), 'utf8'))).toEqual({
      enabled: ['wcag-audit'],
      disabled: ['review']
    })
  })

  it('refuses a bad skill name before running anything', async () => {
    await expect(switchSkills(fake(), root, 'enable', ['../x'])).rejects.toThrow('Nieprawidłowa nazwa skilla.')
    await expect(switchSkills(fake(), root, 'enable', [])).rejects.toThrow('Nieprawidłowa nazwa skilla.')
    expect(calls).toEqual([])
  })

  it('passes the CLI error on for an unknown skill', async () => {
    await expect(switchSkills(fake(), root, 'enable', ['nope'])).rejects.toThrow('unknown skill: nope')
  })
})

describe('a missing or broken CLI', () => {
  it('lists the manifest with an error when the repository has no CLI', async () => {
    const state = await projectSkills({ repo }, root)
    expect(state.cli).toBe(false)
    expect(state.skills).toHaveLength(4)
    expect(state.error).toMatch(/agent-skills/)
  })

  it('turns output that is not JSON into a plain error', async () => {
    await expect(projectSkills({ cli, repo, run: garbage }, root)).rejects.toThrow('boom')
  })
})

describe('the pieces of the CLI output', () => {
  it('splits the plain problems of an older doctor into problem and fix', () => {
    expect(issuesOf({ problems: ['hook missing. Fix: run agent-skills hooks install'] })).toEqual([
      { problem: 'hook missing', fix: 'run agent-skills hooks install' }
    ])
  })

  it('keeps the rows of project list when skills.json is empty', () => {
    const rows = mergeSkills([], {
      rows: [{ name: 'x', stacks: ['php'], fits: false, installed: true, state: 'enabled' }]
    })
    expect(rows).toEqual([
      expect.objectContaining({ name: 'x', stacks: ['php'], on: true, state: 'enabled', tokens: undefined })
    ])
  })

  it('builds the init pane command and the train-skills prompt', () => {
    expect(initCommand(cli, root)).toEqual(['node', cli, 'init', '--project', root])
    expect(trainPrompt(cli)).toContain('train-skills')
    expect(trainPrompt(cli)).toContain(cli)
  })
})
