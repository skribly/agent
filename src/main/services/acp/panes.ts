/*
 * ACP session mode in a pane (W3-A-T15): starts an agent from the ACP Registry list in a pane of the Agents layout
 * through AcpClient, beside the PTY sessions. Each ACP pane is a TerminalInfo with the field acp set, so the layout,
 * the state chip and the approval bar treat it like any other pane; termList, termKill and termSeen in ipc.ts route
 * ACP ids here. The agent's process starts only when the person picks it in the start dialog and it comes only from
 * the registry's validated launch spec (registry.ts), spawned without a shell; a binary agent starts only when a
 * program of its name is on PATH. The pane keeps a transcript of prompts, agent messages, tool calls and notes.
 * session/update moves the pane: a prompt, a plan or a tool call means working; session/request_permission puts it
 * in blocked with an Approval built from the agent's own options (allow once, allow always, reject), answered only
 * while the same request is still open (the fingerprint); the stopReason of session/prompt ends the turn as done
 * (finished), or as idle when the person cancelled it; a process that ends makes the pane exited. A message sent
 * while the agent works waits in a queue and goes out when the turn ends. acpPrompt returns once the prompt is sent
 * or queued, because a turn can wait for the person's permission and must not hold the caller. Every session/update also
 * goes to the watch over sessions (work-feed.ts), and cancelAcpTurn ends the turn the agent is in; messages still in
 * the queue are not sent then, the transcript keeps their text.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { emit } from '../../bus'
import { terminalEvents } from '../pty'
import { mt } from '../ui-language'
import { workFeed } from '../work-feed'
import { which, windowsCommand } from '../../env'
import { fingerprint } from '@shared/hash'
import type { Approval, ApprovalKind, ApprovalOption, ApprovalResult } from '@shared/approval'
import type { AcpLine, AcpPaneStart, AcpPlanItem, AcpRegistryChoice, AcpTranscript } from '@shared/acp-pane'
import type { TerminalInfo, TerminalStatus } from '@shared/types'
import {
  AcpClient,
  type AcpPermissionOption,
  type AcpPermissionRequest,
  type AcpPermissionResponse,
  type AcpSessionUpdateNotification,
  type AcpStopReason
} from './client'
import { acpSessionMcpFor } from '../session-mcp'
import { fetchAcpRegistry, type AcpLaunch, type AcpRegistryAgent } from './registry'

interface Pending {
  key: string
  request: AcpPermissionRequest
  resolve: (response: AcpPermissionResponse) => void
}

interface Pane {
  info: TerminalInfo
  client?: AcpClient
  lines: AcpLine[]
  plan: AcpPlanItem[]
  pending?: Pending
  queue: string[]
  busy: boolean
  tools: Map<string, number>
  nextLine: number
  closed: boolean
}

const panes = new Map<string, Pane>()
const LINE_LIMIT = 2000
const TEXT_LIMIT = 20_000
let registry: { at: number; agents: AcpRegistryAgent[] } | undefined
let permissionCount = 0

export const isAcpPaneId = (id: string): boolean => panes.has(id)

export function setAcpRegistryForTests(agents: AcpRegistryAgent[] | undefined): void {
  registry = agents ? { at: Date.now(), agents } : undefined
}

async function registryAgents(refresh = false): Promise<AcpRegistryAgent[]> {
  if (!refresh && registry && Date.now() - registry.at < 10 * 60_000) return registry.agents
  const agents = await fetchAcpRegistry()
  registry = { at: Date.now(), agents }
  return agents
}

const programOf = (command: string): string | undefined =>
  path.isAbsolute(command) ? (fs.existsSync(command) ? command : undefined) : which(command)

const canStart = (launch: AcpLaunch | undefined): launch is AcpLaunch => !!launch && !!programOf(launch.command)

export async function acpRegistryChoices(refresh = false): Promise<AcpRegistryChoice[]> {
  const agents = await registryAgents(refresh)
  return agents.map((agent) => {
    const choice: AcpRegistryChoice = {
      id: agent.id,
      name: agent.name,
      version: agent.version,
      description: agent.description,
      startable: canStart(agent.launch)
    }
    if (agent.installCommandText) choice.installCommandText = agent.installCommandText
    return choice
  })
}

function publish(pane: Pane): void {
  emit('term:status', { ...pane.info })
  terminalEvents.emit('status', { ...pane.info })
}

function setStatus(pane: Pane, status: TerminalStatus): void {
  if (pane.closed) return
  pane.info.status = status
  if (status !== 'blocked') delete pane.info.approval
  publish(pane)
}

function addLine(pane: Pane, line: Omit<AcpLine, 'id'>): void {
  const last = pane.lines[pane.lines.length - 1]
  if (line.kind === 'agent' && last?.kind === 'agent') {
    last.text = (last.text + line.text).slice(-TEXT_LIMIT)
  } else {
    pane.nextLine += 1
    pane.lines.push(Object.assign({}, line, { id: pane.nextLine, text: line.text.slice(0, TEXT_LIMIT) }))
    if (pane.lines.length > LINE_LIMIT) pane.lines.splice(0, pane.lines.length - LINE_LIMIT)
  }
  emit('acp:transcript', pane.info.id)
}

const KIND_OF: Record<AcpPermissionOption['kind'], ApprovalKind> = {
  allow_once: 'yes',
  allow_always: 'always',
  reject_once: 'no',
  reject_always: 'no'
}

function approvalOf(pending: Pending): Approval {
  const seen = new Set<ApprovalKind>()
  const options: ApprovalOption[] = []
  for (const option of pending.request.options ?? []) {
    const kind = KIND_OF[option.kind]
    if (!kind || seen.has(kind) || typeof option.optionId !== 'string') continue
    seen.add(kind)
    options.push({ label: String(option.name || option.optionId).slice(0, 120), kind, keys: option.optionId })
  }
  const title = String(pending.request.toolCall?.title ?? '')
  const question = title ? 'Agent prosi o zgodę: ' + title : 'Agent prosi o zgodę'
  return {
    question: question.slice(0, 240),
    ...(title ? { command: title.slice(0, 600) } : {}),
    options,
    fingerprint: pending.key,
    complete: title.length <= 600,
    questionWhole: question.length <= 240
  }
}

function onPermission(pane: Pane, request: AcpPermissionRequest): Promise<AcpPermissionResponse> {
  if (pane.closed) return Promise.resolve({ outcome: { outcome: 'cancelled' } })
  pane.pending?.resolve({ outcome: { outcome: 'cancelled' } })
  return new Promise((resolve) => {
    permissionCount += 1
    const pending: Pending = {
      key: fingerprint(pane.info.id + ':' + permissionCount + ':' + JSON.stringify(request)),
      request,
      resolve
    }
    pane.pending = pending
    pane.info.approval = approvalOf(pending)
    const title = request.toolCall?.title
    addLine(pane, { kind: 'note', text: title ? 'Zgoda: ' + title : 'Zgoda' })
    setStatus(pane, 'blocked')
  })
}

function onUpdate(pane: Pane, note: AcpSessionUpdateNotification): void {
  const update = note?.update
  if (!update || pane.closed) return
  workFeed.emit('acp', pane.info.id, update)
  if (update.sessionUpdate === 'agent_message_chunk') {
    const text = update.content?.type === 'text' ? update.content.text : ''
    if (text) addLine(pane, { kind: 'agent', text })
  } else if (update.sessionUpdate === 'plan') {
    pane.plan = (Array.isArray(update.entries) ? update.entries : []).map((entry) => ({
      content: String(entry.content ?? '').slice(0, 600),
      status: entry.status === 'completed' || entry.status === 'in_progress' ? entry.status : 'pending'
    }))
    emit('acp:transcript', pane.info.id)
  } else if (update.sessionUpdate === 'tool_call') {
    pane.tools.set(update.toolCallId, pane.lines.length)
    addLine(pane, { kind: 'tool', text: String(update.title ?? update.toolCallId), status: update.status })
  } else if (update.sessionUpdate === 'tool_call_update') {
    const at = pane.tools.get(update.toolCallId)
    const line = at === undefined ? undefined : pane.lines[at]
    if (line?.kind === 'tool') {
      if (update.title) line.text = String(update.title)
      if (update.status) line.status = update.status
      emit('acp:transcript', pane.info.id)
    }
  }
  if (pane.busy && pane.info.status !== 'blocked') setStatus(pane, 'working')
}

function finishTurn(pane: Pane, reason: AcpStopReason): void {
  pane.busy = false
  pane.pending?.resolve({ outcome: { outcome: 'cancelled' } })
  pane.pending = undefined
  if (reason !== 'end_turn' && reason !== 'cancelled') addLine(pane, { kind: 'note', text: 'stopReason: ' + reason })
  setStatus(pane, reason === 'cancelled' ? 'idle' : 'done')
  const next = pane.queue.shift()
  if (next !== undefined) void sendPrompt(pane, next)
}

async function sendPrompt(pane: Pane, text: string): Promise<void> {
  if (!pane.client || pane.closed) return
  pane.busy = true
  pane.info.seen = true
  addLine(pane, { kind: 'user', text })
  setStatus(pane, 'working')
  try {
    const result = await pane.client.prompt(text)
    if (!pane.closed) finishTurn(pane, result.stopReason)
  } catch (error) {
    if (pane.closed) return
    pane.busy = false
    addLine(pane, { kind: 'note', text: error instanceof Error ? error.message : String(error) })
    setStatus(pane, pane.client ? 'idle' : 'exited')
  }
}

export async function startAcpPane(input: AcpPaneStart): Promise<TerminalInfo> {
  const agentId = String(input?.agentId ?? '')
  const cwd = String(input?.cwd ?? '')
  if (!cwd || !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error('Ten folder nie istnieje.')
  const agent = (await registryAgents()).find((a) => a.id === agentId)
  if (!agent) throw new Error('Nie udało się uruchomić agenta')
  const launch = agent.launch
  if (!canStart(launch)) throw new Error('Nie udało się uruchomić agenta')
  const id = 'acp-' + randomUUID()
  const info: TerminalInfo = {
    id,
    kind: 'shell',
    title: agent.name + ' (ACP)',
    cwd,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    ...(input.worktree ? { worktree: input.worktree } : {}),
    status: 'starting',
    startedAt: new Date().toISOString(),
    seen: true,
    acp: { agentId: agent.id, name: agent.name }
  }
  const pane: Pane = { info, lines: [], plan: [], queue: [], busy: false, tools: new Map(), closed: false, nextLine: 0 }
  panes.set(id, pane)
  const file = programOf(launch.command)
  if (!file) {
    panes.delete(id)
    throw new Error('Nie znaleziono polecenia ' + launch.command + '.')
  }
  const win = windowsCommand(file, launch.args)
  const client = new AcpClient({
    command: win.file,
    args: win.args,
    ...(win.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    cwd,
    env: launch.env,
    mcpServers: acpSessionMcpFor(agent.id, cwd),
    onPermission: (request) => onPermission(pane, request)
  })
  pane.client = client
  client.on('update', (note: AcpSessionUpdateNotification) => onUpdate(pane, note))
  client.on('exit', () => {
    if (pane.closed) return
    pane.client = undefined
    pane.busy = false
    pane.pending?.resolve({ outcome: { outcome: 'cancelled' } })
    pane.pending = undefined
    delete pane.info.approval
    pane.info.status = 'exited'
    publish(pane)
  })
  publish(pane)
  try {
    await client.initialize()
    await client.newSession()
  } catch (error) {
    addLine(pane, { kind: 'note', text: error instanceof Error ? error.message : String(error) })
    if (!pane.closed && pane.info.status !== 'exited') setStatus(pane, 'exited')
    void client.close()
    return { ...info }
  }
  if (!pane.closed && pane.info.status === 'starting') setStatus(pane, 'idle')
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
  if (prompt && !pane.closed) void sendPrompt(pane, prompt)
  return { ...pane.info }
}

export const listAcpPanes = (): TerminalInfo[] => [...panes.values()].map((pane) => Object.assign({}, pane.info))

export function acpTranscript(id: string): AcpTranscript {
  const pane = panes.get(id)
  if (!pane) throw new Error('Nie udało się uruchomić agenta')
  return {
    id,
    lines: pane.lines.map((line) => Object.assign({}, line)),
    plan: pane.plan.map((item) => Object.assign({}, item))
  }
}

export async function acpPrompt(id: string, text: string): Promise<void> {
  const pane = panes.get(id)
  if (!pane || pane.closed || !pane.client) throw new Error('Nie udało się uruchomić agenta')
  const body = String(text ?? '').trim()
  if (!body) return
  if (pane.busy) {
    pane.queue.push(body)
    return
  }
  void sendPrompt(pane, body)
}

export function approveAcpPane(id: string, key: string, kind: ApprovalKind): ApprovalResult {
  const pane = panes.get(id)
  const pending = pane?.pending
  if (!pane || !pending) return { ok: false, reason: 'unavailable' }
  if (pending.key !== key) return { ok: false, reason: 'already-answered' }
  const option = (pending.request.options ?? []).find(
    (o) => KIND_OF[o.kind] === kind && pane.info.approval?.options.some((a) => a.kind === kind && a.keys === o.optionId)
  )
  if (!option) return { ok: false, reason: 'no-option' }
  pane.pending = undefined
  addLine(pane, { kind: 'note', text: '→ ' + option.name })
  pending.resolve({ outcome: { outcome: 'selected', optionId: option.optionId } })
  setStatus(pane, 'working')
  return { ok: true }
}

export function markAcpSeen(id: string): void {
  const pane = panes.get(id)
  if (!pane || pane.closed) return
  pane.info.seen = true
  if (pane.info.status === 'done') setStatus(pane, 'idle')
  else publish(pane)
}

export function cancelAcpTurn(id: string): boolean {
  const pane = panes.get(id)
  if (!pane?.busy || !pane.client) return false
  for (const text of pane.queue.splice(0)) addLine(pane, { kind: 'note', text: `${mt('Nie wysłano')}: ${text}` })
  pane.client.cancel()
  pane.pending?.resolve({ outcome: { outcome: 'cancelled' } })
  pane.pending = undefined
  return true
}

export function killAcpPane(id: string): void {
  const pane = panes.get(id)
  if (!pane) return
  pane.closed = true
  pane.queue = []
  pane.pending?.resolve({ outcome: { outcome: 'cancelled' } })
  pane.pending = undefined
  void pane.client?.close()
  panes.delete(id)
}

export function killAllAcpPanes(): void {
  for (const id of panes.keys()) killAcpPane(id)
}
