/*
 * What the New session dialog starts, as plain data. A draft is the dialog as the person filled it in; a plan is one
 * session. A draft with chosen models becomes one plan for each model, each with a git branch and a worktree of its own:
 * the branch and the name of the session get the model at the end, and a number when that is taken. A draft with one
 * model keeps the branch as it was typed. nextBranch proposes the branch of the next draft after a session was started
 * in the background: the first typed one with the next free number, so the next prompt can be written at once.
 * branchFrom names a branch after the first words of the message, for a person who typed no name, and freeBranch gives it
 * a number when it is taken.
 */
import type { PermissionMode } from '@shared/permission-mode'
import { agentLabel } from '@shared/session-handoff'
import type { AgentId, SessionKind } from '@shared/types'

export type SessionMode = 'terminal' | 'chat' | 'acp'

export interface ModelChoice {
  agent: AgentId
  model?: string
  label: string
}

export interface SessionDraft {
  kind: SessionKind
  mode: SessionMode
  projectId: string
  tree: { branch: string; base?: string } | { path: string; branch?: string }
  machine: string
  name: string
  prompt: string
  permissionMode: PermissionMode
  acpAgent: string
}

export interface SessionPlan extends SessionDraft {
  choice?: ModelChoice
}

export const norm = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')

export const sameChoice = (a: ModelChoice, b: ModelChoice): boolean => a.agent === b.agent && a.model === b.model

export const defaultChoice = (agent: AgentId): ModelChoice => ({ agent, label: agentLabel(agent) })

const NAME_LENGTH = 32
const LONG_TAG = 20

const tagOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const withTag = (name: string, tag: string): string => name && `${name.slice(0, NAME_LENGTH - tag.length - 1)}-${tag}`

function free(name: string, taken: { has: (name: string) => boolean }): string {
  let next = name
  for (let n = 2; taken.has(next.toLowerCase()); n++) next = `${name}-${n}`
  return next
}

const lower = (names: Iterable<string>) => new Set([...names].map((name) => name.toLowerCase()))

const localName = (branch: string): string => branch.replace(/^origin\//, '')

const WORDS = 3
const BRANCH_LENGTH = 24

export function branchFrom(prompt: string): string {
  const plain = prompt.replace(/ł/gi, 'l').normalize('NFD').replace(/\p{M}/gu, '')
  const words = tagOf(plain).split('-').filter(Boolean).slice(0, WORDS).join('-').slice(0, BRANCH_LENGTH)
  return prompt.trim() && `agents/${words.replace(/-+$/, '') || 'task'}`
}

export const freeBranch = (name: string, branches: Iterable<string>): string =>
  free(name, lower([...branches].map(localName)))

export function modelTags(choices: readonly ModelChoice[]): string[] {
  const plain = choices.map((c) => tagOf(c.model || '') || c.agent)
  const used = new Set<string>()
  return choices.map((c, i) => {
    const shared = plain.filter((tag) => tag === plain[i]).length > 1
    const tag = free(shared && c.model ? `${c.agent}-${plain[i]}` : plain[i], used)
    used.add(tag)
    return tag
  })
}

export function plansOf(
  draft: SessionDraft,
  choices: readonly ModelChoice[],
  branches: Iterable<string>
): SessionPlan[] {
  if (!choices.length) return [draft]
  const { tree } = draft
  const typed = tree.branch?.trim() ?? ''
  const base = 'path' in tree ? undefined : tree.base
  if (choices.length === 1)
    return [{ ...draft, kind: choices[0].agent, choice: choices[0], tree: { branch: typed, base } }]
  const taken = lower([...branches].map(localName))
  const tags = modelTags(choices)
  return choices.map((choice, i) => {
    const branch = free(`${typed}-${tags[i]}`, taken)
    taken.add(branch.toLowerCase())
    const tag = tags[i].length > LONG_TAG ? `${choice.agent}-${i + 1}` : tags[i]
    return { ...draft, kind: choice.agent, choice, tree: { branch, base }, name: withTag(draft.name, tag) }
  })
}

export function nextBranch(first: string, branches: Iterable<string>): string {
  const stem = first.trim()
  if (!stem) return ''
  const taken = lower([...branches].map(localName))
  taken.add(stem.toLowerCase())
  return free(stem, taken)
}

export const planTitle = (plan: SessionPlan): string | undefined => plan.name || plan.choice?.label
