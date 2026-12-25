/*
 * Reads an approval question off the screen of an agent session that waits for a decision: the question, the command or file it is about, the name of a subagent when the screen names one, and the choices (yes, yes and do not ask again, no) with the keys that answer each of them.
 *
 * The parser takes the visible lines of the screen and the agent. It knows the numbered menus of Claude Code, Codex,
 * Gemini CLI, Qwen Code and Copilot CLI (the answer is the digit of the choice) and the yes or no prompt of Aider. It is
 * cautious: when the question is not followed by a well formed list that ends the screen, when a choice is neither a
 * yes nor a no, or when yes or no is missing, it returns nothing, so a button is never offered for a screen it did not
 * understand. A choice counts as a plain yes only when its whole label says nothing more than yes (an unknown "Yes, …"
 * is left out), and the buttons carry the agent's own label. The fingerprint stands for what is asked: it is taken over
 * the whole prompt seen on screen, from the command header to the last choice, before any text is shortened for display,
 * so two questions that differ only past the display limits never share one. Answering is allowed only while the screen
 * read again still gives the same fingerprint (guardAnswer), so a button pressed late never answers a different
 * question. An approval is complete only when the command or file it is about was read whole; an incomplete one (no
 * command seen, a command that had to be shortened, or Aider, whose command sits outside the prompt) offers no answer
 * on a notification, and a notification never offers "do not ask again". A command of Codex goes on over every row
 * between its `$` and the first choice. questionWhole says that the question itself was read whole: it was not shortened,
 * and the prompt of Aider, read from one row, starts with a word its questions start with, so it is not the end of a
 * longer row. This file imports nothing from Node or Electron.
 */
import { fingerprint } from './hash'
import type { AgentId } from './types'

export type ApprovalKind = 'yes' | 'always' | 'no'

export interface ApprovalOption {
  label: string
  kind: ApprovalKind
  keys: string
}

export interface Approval {
  question: string
  command?: string
  subagent?: string
  options: ApprovalOption[]
  fingerprint: string
  complete: boolean
  questionWhole: boolean
}

export type ApprovalResult = { ok: true } | { ok: false; reason: 'already-answered' | 'no-option' | 'unavailable' }

export type Decision = { ok: true; keys: string } | Exclude<ApprovalResult, { ok: true }>

const NUMBERED: ReadonlySet<AgentId> = new Set(['claude', 'codex', 'gemini', 'qwen', 'copilot'])
const EDGE = /^[\s│┃║]+|[\s│┃║]+$/g
const BORDER_ONLY = /^[\s─-╿▀-▟]*$/
const QUESTION = /^(do you want to|would you like to|allow|apply this change|do you allow|approve)\b.*\?$/i
const OPTION = /^(?:[❯›>●→*]\s*)?(\d{1,2})[.)]\s+(\S.*)$/
const HEADER =
  /^(bash command|bash|shell command|run command|command|edit file|create file|write file|update file|delete file|write|edit|read file|fetch|web fetch)\b/i
const FILE_HEADER = /^(edit|create|write|update|delete|read)\b/i
const LIMITS = { lines: 40, question: 240, label: 120, command: 600, after: 4, above: 14, block: 6 } as const

const PLAIN_YES =
  /^(yes|allow once|approve once|allow|approve|run|proceed)(,\s*(proceed|once|run it|continue))?(\s*\([^()]{1,12}\))?$/i

const clean = (line: string): string => (BORDER_ONLY.test(line) ? '' : line.replace(EDGE, ''))

function kindOf(label: string): ApprovalKind | undefined {
  if (/^(no|deny|skip|reject|cancel)\b/i.test(label)) return 'no'
  if (/don'?t ask again|do not ask again|allow all|always|for (this|the) session|during this session/i.test(label)) {
    return /^(yes|allow|approve|run|proceed)/i.test(label) ? 'always' : undefined
  }
  if (PLAIN_YES.test(label.trim())) return 'yes'
  return undefined
}

interface Above {
  header: number
  command?: string
  cut: boolean
}

function commandAbove(lines: string[], question: number): Above | undefined {
  const from = Math.max(0, question - LIMITS.above)
  for (let h = question - 1; h >= from; h--) {
    if (!HEADER.test(lines[h])) continue
    const block: string[] = []
    let cut = false
    for (let i = h + 1; i < question; i++) {
      if (!lines[i]) {
        if (block.length) break
        continue
      }
      if (FILE_HEADER.test(lines[h]) && block.length) break
      if (block.length >= LIMITS.block) {
        cut = true
        break
      }
      block.push(lines[i])
    }
    const text = block.join('\n')
    return {
      header: h,
      ...(text ? { command: text.slice(0, LIMITS.command) } : {}),
      cut: cut || text.length > LIMITS.command
    }
  }
  return undefined
}

const SUBAGENT_LIMIT = 60
const SUBAGENT_REJECT = /^(bash|shell|command|edit|create|write|update|delete|read|fetch|yes|no|agent|subagent|task)$/i
const SUBAGENT_NAME = '([A-Za-z][\\w .:+/-]{0,58}[\\w.]|[A-Za-z])'
const SUBAGENT_QUOTED = '["\'«“]([^"\'”»]{1,60})["\'»”]'
const SUBAGENT_LINE = [
  new RegExp(`^(?:task|subagent|agent)\\s*[:\\-–]\\s*${SUBAGENT_QUOTED}\\s*$`, 'i'),
  new RegExp(`^(?:task|subagent|agent)\\s*[:\\-–]\\s*${SUBAGENT_NAME}\\s*$`, 'i'),
  new RegExp(`^(?:task|subagent|agent)\\s*\\(\\s*${SUBAGENT_QUOTED}\\s*\\)\\s*$`, 'i'),
  new RegExp(`^(?:task|subagent|agent)\\s*\\(\\s*${SUBAGENT_NAME}\\s*\\)\\s*$`, 'i'),
  new RegExp(`^${SUBAGENT_QUOTED}\\s*\\(\\s*(?:task|subagent|agent)\\s*\\)\\s*$`, 'i'),
  new RegExp(`^${SUBAGENT_NAME}\\s*\\(\\s*(?:task|subagent|agent)\\s*\\)\\s*$`, 'i'),
  new RegExp(`^[●•]\\s+${SUBAGENT_QUOTED}\\s*\\(\\s*(?:task|subagent|agent)\\s*\\)\\s*$`, 'i'),
  new RegExp(`^[●•]\\s+${SUBAGENT_NAME}\\s*\\(\\s*(?:task|subagent|agent)\\s*\\)\\s*$`, 'i')
]
const SUBAGENT_IN_QUESTION = [
  new RegExp(`\\b(?:sub)?agent\\s+${SUBAGENT_QUOTED}`, 'i'),
  new RegExp(`\\bthe\\s+([A-Za-z][\\w.+/-]{0,40})\\s+(?:sub)?agent\\b`, 'i')
]

const tidyName = (raw: string | undefined): string | undefined => {
  const name = raw
    ?.replace(/\s+/g, ' ')
    .replace(/\s*(?:·|-)?\s*(?:running|pracuje).*$/i, '')
    .trim()
  if (!name || name.length > SUBAGENT_LIMIT || SUBAGENT_REJECT.test(name)) return undefined
  return name
}

function nameFrom(line: string, patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const m = pattern.exec(line)
    const name = tidyName((m?.[1] || '').trim())
    if (name) return name
  }
  return undefined
}

export function readSubagent(
  lines: string[],
  question: number,
  header?: number
): { name: string; line: number } | undefined {
  const from = Math.max(0, (header ?? question) - 8)
  for (let i = question - 1; i >= from; i--) {
    const name = nameFrom(lines[i], SUBAGENT_LINE)
    if (name) return { name, line: i }
  }
  const inQuestion = nameFrom(lines[question] || '', SUBAGENT_IN_QUESTION)
  return inQuestion ? { name: inQuestion, line: question } : undefined
}

function build(
  agent: AgentId,
  region: string[],
  question: string,
  command: string | undefined,
  options: ApprovalOption[],
  complete: boolean,
  subagent?: string,
  questionWhole = true
): Approval {
  const key = [agent, region.join('\n'), options.map((o) => `${o.kind}:${o.keys}:${o.label}`).join('|')].join('\u0000')
  return {
    question: question.slice(0, LIMITS.question),
    ...(command ? { command } : {}),
    ...(subagent ? { subagent } : {}),
    options,
    fingerprint: fingerprint(key),
    complete: complete && question.length <= LIMITS.question,
    questionWhole: questionWhole && question.length <= LIMITS.question
  }
}

function parseNumbered(rows: string[], agent: AgentId): Approval | undefined {
  const lines = rows.slice(-LIMITS.lines).map(clean)
  for (let q = lines.length - 1; q >= 0; q--) {
    if (!QUESTION.test(lines[q])) continue
    const found: Array<{ no: number; label: string }> = []
    const asked: string[] = []
    let i = q + 1
    for (; i < lines.length; i++) {
      const m = OPTION.exec(lines[i])
      if (m) found.push({ no: Number(m[1]), label: m[2].trim() })
      else if (lines[i] && !found.length) asked.push(lines[i])
      else if (lines[i]) break
    }
    if (found.length < 2 || found.some((o, n) => o.no !== n + 1)) return undefined
    const after = lines.slice(i).filter(Boolean)
    if (after.length > LIMITS.after || after.some((l) => OPTION.test(l) || QUESTION.test(l))) return undefined
    const options: ApprovalOption[] = []
    for (const o of found) {
      const kind = kindOf(o.label)
      if (kind) options.push({ label: o.label.slice(0, LIMITS.label), kind, keys: String(o.no) })
    }
    const kinds = new Set(options.map((o) => o.kind))
    if (!kinds.has('yes') || !kinds.has('no') || options.length < found.length - 1) return undefined
    const dollar = asked.findIndex((l) => l.startsWith('$ '))
    const above = dollar >= 0 ? undefined : commandAbove(lines, q)
    const full = dollar >= 0 ? asked.slice(dollar).join('\n').slice(2).trim() : undefined
    const command = full !== undefined ? full.slice(0, LIMITS.command) : above?.command
    const cut = full !== undefined ? full.length > LIMITS.command : !!above?.cut
    const labelsCut = found.some((o) => o.label.length > LIMITS.label)
    const start = above ? above.header : q
    const foundSub = readSubagent(lines, q, start)
    const regionFrom = foundSub && foundSub.line < start ? foundSub.line : start
    const region = lines.slice(regionFrom, i).map((l) => {
      const m = OPTION.exec(l)
      return m ? `${m[1]}. ${m[2].trim()}` : l
    })
    return build(
      agent,
      region,
      lines[q],
      command || undefined,
      options,
      !!command && !cut && !labelsCut,
      foundSub?.name
    )
  }
  return undefined
}

const AIDER_START = /^(?:add|allow|apply|attempt|commit|create|do|drop|edit|fix|install|is|open|run|update|would)\s/i
const AIDER = /^(.*?)\s*\(Y\)es\/\(N\)o(?:\/[^[]*)?\s*\[(?:Yes|No)\]:\s*$/

function parseAider(rows: string[]): Approval | undefined {
  const lines = rows.map((l) => l.trimEnd())
  let end = lines.length
  while (end > 0 && !lines[end - 1].trim()) end--
  const last = lines[end - 1]
  const m = last && AIDER.exec(last.trim())
  if (!m || !m[1]) return undefined
  const options: ApprovalOption[] = [
    { label: 'Yes', kind: 'yes', keys: 'y\r' },
    ...(/\(D\)on.?t ask again/i.test(last) ? [{ label: "Don't ask again", kind: 'always' as const, keys: 'd\r' }] : []),
    { label: 'No', kind: 'no', keys: 'n\r' }
  ]
  const question = m[1].trim()
  return build('aider', [last.trim()], question, undefined, options, false, undefined, AIDER_START.test(question))
}

export function parseApproval(lines: string[], agent: AgentId | undefined): Approval | undefined {
  if (!agent) return undefined
  if (agent === 'aider') return parseAider(lines)
  return NUMBERED.has(agent) ? parseNumbered(lines, agent) : undefined
}

export function guardAnswer(current: Approval | undefined, expected: string, kind: ApprovalKind): Decision {
  if (!current || current.fingerprint !== expected) return { ok: false, reason: 'already-answered' }
  const option = current.options.find((o) => o.kind === kind)
  return option ? { ok: true, keys: option.keys } : { ok: false, reason: 'no-option' }
}

export function nextWaiting<T extends { id: string; status: string }>(
  panes: readonly T[],
  focused: string | undefined
): T | undefined {
  const waiting = panes.filter((p) => p.status === 'blocked')
  if (!waiting.length) return undefined
  const at = waiting.findIndex((p) => p.id === focused)
  return waiting[(at + 1) % waiting.length]
}

export function approvalBody(approval: Approval, max = 200): string {
  const who = approval.subagent ? `Subagent ${approval.subagent}: ` : ''
  const text = who + (approval.command ? `${approval.question}\n${approval.command}` : approval.question)
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export function notificationOptions(approval: Approval, max = 200): ApprovalOption[] {
  if (!approval.complete) return []
  const whole = approval.command ? `${approval.question}\n${approval.command}` : approval.question
  if (whole.length > max) return []
  return approval.options.filter((o) => o.kind !== 'always')
}
