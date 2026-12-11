/*
 * The one door of the main process to the agent-skills data of a project.
 *
 * Everything the Skills view shows for the open workspace comes from the agent-skills CLI's own JSON output
 * (`project list --json`, `doctor --json`, `init --json`, `project --json` for the project profile) and from the repository's `skills.json` (title, description,
 * stacks, tokens, budget); the per-project switches stay in the project's `.skribly/agent-skills.json`, written by
 * `project enable|disable`. No second format is kept here. The CLI runs with an argument array and no shell, by default in
 * a worker thread of the running app (script-worker.ts); a test passes its own runner and a fake CLI. Nothing here
 * imports Electron, so the adapter runs in plain Node tests.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { ProjectSkill, ProjectSkillsState, ProjectSkillState, SkillsInitSummary, SkillsIssue } from '@shared/types'
import { runScriptWorker, type ScriptResult } from './script-worker'

export type CliRunner = (script: string, args: readonly string[], timeoutMs: number) => Promise<ScriptResult>

export interface SkillsCli {
  cli?: string
  repo: string
  run?: CliRunner
}

interface ManifestEntry {
  name: string
  title?: string
  description?: string
  stacks?: string[]
  tokens?: number
  budget?: number
}

const STATES = new Set<ProjectSkillState>(['fits', 'left out', 'enabled', 'disabled'])
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

const lastLine = (text: string): string => text.trim().split('\n').pop()?.trim() ?? ''
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

export function shortSummary(description: string, max = 180): string {
  const clean = description.replace(/\s+/g, ' ').trim()
  const cut = clean.split(/(?<=\.)\s+(?=Use (?:for|when|it|after|before)\b)/)[0]
  const first = /^(.+?\.)(\s|$)/.exec(cut)?.[1] ?? cut
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first
}

export function readManifest(repo: string): ManifestEntry[] {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(repo, 'skills.json'), 'utf8')) as { skills?: unknown }
    return (Array.isArray(data.skills) ? data.skills : [])
      .map(record)
      .filter((s) => typeof s.name === 'string')
      .map((s) => ({
        name: s.name as string,
        title: typeof s.title === 'string' ? s.title : undefined,
        description: typeof s.description === 'string' ? s.description : undefined,
        stacks: strings(s.stacks),
        tokens: typeof s.tokens === 'number' ? s.tokens : undefined,
        budget: typeof s.budget === 'number' ? s.budget : undefined
      }))
  } catch {
    return []
  }
}

async function call(
  c: SkillsCli,
  args: string[],
  timeoutMs = 60_000
): Promise<{ data: unknown; result: ScriptResult }> {
  if (!c.cli) throw new Error('W repozytorium skilli brakuje polecenia agent-skills. Zsynchronizuj repozytorium.')
  const result = await (c.run ?? runScriptWorker)(c.cli, args, timeoutMs)
  try {
    return { data: JSON.parse(result.stdout.trim()), result }
  } catch {
    throw new Error(lastLine(result.stderr) || lastLine(result.stdout) || 'Polecenie agent-skills nie zwróciło danych.')
  }
}

export function issuesOf(doctor: unknown): SkillsIssue[] {
  const d = record(doctor)
  if (Array.isArray(d.issues))
    return d.issues
      .map(record)
      .filter((i) => typeof i.problem === 'string')
      .map((i) => ({ problem: i.problem as string, fix: typeof i.fix === 'string' ? i.fix : '' }))
  return strings(d.problems).map((p) => {
    const [problem, fix = ''] = p.split(/\.\s+Fix:\s+/)
    return { problem, fix }
  })
}

export function mergeSkills(manifest: ManifestEntry[], list: unknown): ProjectSkill[] {
  const rows = new Map(
    (Array.isArray(record(list).rows) ? (record(list).rows as unknown[]) : [])
      .map(record)
      .filter((r) => typeof r.name === 'string')
      .map((r) => [r.name as string, r])
  )
  const names = manifest.length ? manifest.map((m) => m.name) : [...rows.keys()]
  return names.map((name) => {
    const m = manifest.find((x) => x.name === name)
    const r = rows.get(name) ?? {}
    const state = STATES.has(r.state as ProjectSkillState) ? (r.state as ProjectSkillState) : 'fits'
    const installed = r.installed === true
    return {
      name,
      title: m?.title || name,
      summary: shortSummary(m?.description ?? ''),
      stacks: m?.stacks?.length ? m.stacks : strings(r.stacks),
      tokens: m?.tokens,
      budget: m?.budget,
      fits: r.fits === true,
      installed,
      state,
      on: installed && state !== 'disabled'
    }
  })
}

export async function projectSkills(c: SkillsCli, root: string): Promise<ProjectSkillsState> {
  const manifest = readManifest(c.repo)
  if (!c.cli)
    return {
      root,
      tags: [],
      skills: mergeSkills(manifest, {}),
      issues: [],
      cli: false,
      error: 'W repozytorium skilli brakuje polecenia agent-skills. Zsynchronizuj repozytorium.'
    }
  const [list, doctor] = await Promise.all([
    call(c, ['project', 'list', '--project', root, '--json']),
    call(c, ['doctor', '--project', root, '--json'])
  ])
  return {
    root: typeof record(list.data).root === 'string' ? (record(list.data).root as string) : root,
    tags: strings(record(list.data).tags),
    skills: mergeSkills(manifest, list.data),
    issues: issuesOf(doctor.data),
    cli: true
  }
}

export async function initProject(c: SkillsCli, root: string): Promise<SkillsInitSummary> {
  const { data, result } = await call(c, ['init', '--project', root, '--json'], 180_000)
  const d = record(data)
  if (result.code !== 0 && !Array.isArray(d.skills))
    throw new Error(lastLine(result.stderr) || 'Polecenie agent-skills nie zwróciło danych.')
  return {
    root: typeof d.root === 'string' ? d.root : root,
    targets: strings(d.targets),
    skills: strings(d.skills),
    leftOut: (Array.isArray(d.leftOut) ? d.leftOut : [])
      .map(record)
      .filter((x) => typeof x.name === 'string')
      .map((x) => ({ name: x.name as string, why: typeof x.why === 'string' ? x.why : '' })),
    changed: typeof d.changed === 'number' ? d.changed : 0
  }
}

export async function switchSkills(
  c: SkillsCli,
  root: string,
  action: 'enable' | 'disable',
  names: string[]
): Promise<string[]> {
  if (action !== 'enable' && action !== 'disable') throw new Error('Nieznana akcja skilli.')
  if (!names.length || names.some((n) => !NAME.test(n))) throw new Error('Nieprawidłowa nazwa skilla.')
  if (!c.cli) throw new Error('W repozytorium skilli brakuje polecenia agent-skills. Zsynchronizuj repozytorium.')
  const result = await (c.run ?? runScriptWorker)(
    c.cli,
    ['project', action, names.join(','), '--project', root],
    120_000
  )
  if (result.code !== 0) throw new Error(lastLine(result.stderr) || lastLine(result.stdout) || 'Nieznana akcja skilli.')
  return result.stdout.trim().split('\n').filter(Boolean)
}

export async function detectProfile(
  c: SkillsCli,
  root: string
): Promise<{ written: boolean; changed: string[]; kept: string[]; skipped: number }> {
  const { data, result } = await call(c, ['project', '--project', root, '--json'], 120_000)
  const d = record(data)
  if (result.code !== 0 && !('profile' in d))
    throw new Error(lastLine(result.stderr) || 'Polecenie agent-skills nie zwróciło danych.')
  return {
    written: d.written === true,
    changed: strings(d.changed),
    kept: strings(d.kept),
    skipped: Array.isArray(d.skipped) ? d.skipped.length : 0
  }
}

export const initCommand = (cli: string, root: string): string[] => ['node', cli, 'init', '--project', root]

export const trainPrompt = (cli: string): string =>
  [
    'Use the train-skills skill for this project.',
    `Its first step, agent-skills init, runs in the pane "agent-skills init"; run it once more yourself with \`node "${cli}" init --project .\` (a second run changes nothing) and wait for its summary.`,
    'Then follow train-skills: confirm the profile, run the checks once, propose lessons and project skills, and write nothing without my OK.'
  ].join(' ')
