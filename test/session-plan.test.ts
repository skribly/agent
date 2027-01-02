/*
 * What the New session dialog starts: one plan for each chosen model with a branch and a session name of its own that
 * are free, one model that keeps the typed branch, the branch proposed for the next draft, and the branch named after the
 * message when none was typed.
 */
import { describe, expect, it } from 'vitest'
import {
  branchFrom,
  freeBranch,
  modelTags,
  nextBranch,
  plansOf,
  type ModelChoice,
  type SessionDraft
} from '../src/renderer/src/lib/session-plan'

const draft = (patch: Partial<SessionDraft> = {}): SessionDraft => ({
  kind: 'claude',
  mode: 'chat',
  projectId: 'p1',
  tree: { branch: 'feature/login', base: 'develop' },
  machine: '',
  name: '',
  prompt: 'Fix the login',
  permissionMode: 'supervised',
  acpAgent: '',
  ...patch
})

const pick = (agent: ModelChoice['agent'], model?: string): ModelChoice => ({
  agent,
  model,
  label: model ? `${agent} · ${model}` : agent
})

const branchesOf = (choices: ModelChoice[], taken: string[] = [], patch: Partial<SessionDraft> = {}) =>
  plansOf(draft(patch), choices, taken).map((plan) => plan.tree.branch)

const LONG = 'some-provider/a-model-with-a-very-long-name'
const names = (name: string) =>
  plansOf(draft({ name }), [pick('claude', 'opus'), pick('opencode', LONG), pick('opencode', `${LONG}-2`)], []).map(
    (p) => p.name
  )

describe('one prompt for several models', () => {
  it('gives each model its own session, agent and branch and the same message', () => {
    const plans = plansOf(draft(), [pick('claude', 'opus'), pick('codex', 'gpt-5.2')], [])
    expect(plans.map((p) => [p.kind, p.choice?.model, p.tree, p.prompt])).toEqual([
      ['claude', 'opus', { branch: 'feature/login-opus', base: 'develop' }, 'Fix the login'],
      ['codex', 'gpt-5.2', { branch: 'feature/login-gpt-5-2', base: 'develop' }, 'Fix the login']
    ])
  })

  it('numbers a branch that exists here or on origin, whatever its case', () => {
    const taken = ['Feature/Login-Opus', 'origin/feature/login-sonnet', 'feature/login-sonnet-2']
    expect(branchesOf([pick('claude', 'opus'), pick('claude', 'sonnet')], taken)).toEqual([
      'feature/login-opus-2',
      'feature/login-sonnet-3'
    ])
  })

  it('names the agent when two agents have the same model, and for the default model', () => {
    expect(modelTags([pick('codex', 'gpt-5'), pick('copilot', 'gpt-5'), pick('claude')])).toEqual([
      'codex-gpt-5',
      'copilot-gpt-5',
      'claude'
    ])
  })

  it('never gives two models one branch, also when their names differ only in signs', () => {
    const branches = branchesOf([pick('opencode', 'a/b.1'), pick('opencode', 'a/b-1'), pick('opencode', '模型')])
    expect(new Set(branches).size).toBe(3)
    expect(branches.every((branch) => /^feature\/login-[a-z0-9-]+$/.test(branch ?? ''))).toBe(true)
  })

  it('keeps the session names apart and within 32 characters', () => {
    expect(names('')).toEqual(['', '', ''])
    expect(names('reviewer')).toEqual(['reviewer-opus', 'reviewer-opencode-2', 'reviewer-opencode-3'])
    for (const name of names('a-very-long-session-name-indeed')) expect(name).toMatch(/^[a-z][a-z0-9_-]{0,31}$/)
    expect(new Set(names('a-very-long-session-name-indeed')).size).toBe(3)
  })

  it('keeps the typed branch and name for one model', () => {
    const [plan, ...rest] = plansOf(draft({ name: 'reviewer' }), [pick('codex', 'gpt-5')], ['feature/login'])
    expect(rest).toEqual([])
    expect(plan).toMatchObject({ kind: 'codex', name: 'reviewer', tree: { branch: 'feature/login' } })
  })

  it('starts the draft as it is when no model was chosen', () => {
    const plain = draft({ tree: { path: '/work' } })
    expect(plansOf(plain, [], [])).toEqual([plain])
  })
})

describe('the branch of the next draft', () => {
  it('is the first one with the next free number', () => {
    expect(nextBranch('feature/login', [])).toBe('feature/login-2')
    expect(nextBranch('feature/login', ['origin/feature/login-2', 'Feature/login-3'])).toBe('feature/login-4')
    expect(nextBranch('  ', ['a'])).toBe('')
  })

  it('leaves the number of a task alone', () => {
    expect(nextBranch('fix/WEB-142', ['fix/WEB-143'])).toBe('fix/WEB-142-2')
  })
})

describe('a branch for a person who typed none', () => {
  it('takes the first words of the message in plain letters', () => {
    expect(branchFrom('Dodaj łączną sumę: koszyk i płatności (pilne!)')).toBe('agents/dodaj-laczna-sume')
    expect(branchFrom('修正')).toBe('agents/task')
    expect(branchFrom('  ')).toBe('')
    expect(branchFrom('x'.repeat(200)).length).toBeLessThan(33)
  })

  it('gets a number when the name is taken, also on the remote', () => {
    expect(freeBranch('agents/fix', ['main'])).toBe('agents/fix')
    expect(freeBranch('agents/fix', ['agents/Fix', 'origin/agents/fix-2'])).toBe('agents/fix-3')
  })
})
