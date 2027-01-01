/*
 * Pure helpers for schedules that start an agent, a pipeline or a task stage at a set time, or when a new issue or
 * pull request appears. The light rule is enforced by the main-process service: a schedule only fires while a window
 * is open. A schedule may carry a gate: a command of the person that runs first and says with its exit code whether
 * there is work (0), nothing to do (1) or that it broke (anything else); its last answer is kept in `lastGate`. A
 * due schedule whose Claude action is held by the limit brake carries the transient `hold` reason in memory while it
 * waits. This file only parses definitions, reads that answer and decides whether a clock trigger is due, so it is
 * easy to test.
 */
import type { LimitHold } from './limit-brake'
import { isStageId, type TaskStageId } from './task-stages'

export const SCHEDULE_TRIGGERS = ['at', 'daily', 'new-issue', 'new-pull-request'] as const
export type ScheduleTriggerKind = (typeof SCHEDULE_TRIGGERS)[number]

export const SCHEDULE_ACTIONS = ['pipeline', 'agent', 'task-stage'] as const
export type ScheduleActionKind = (typeof SCHEDULE_ACTIONS)[number]

export const MAX_SCHEDULES = 30
export const MAX_SCHEDULE_NAME = 80
export const MAX_GATE = 500

export const GATE_RESULTS = ['work', 'idle', 'failed'] as const
export type GateResult = (typeof GATE_RESULTS)[number]

export interface GateAnswer {
  at: string
  result: GateResult
}

export interface ScheduleTriggerAt {
  kind: 'at'
  at: string
}

export interface ScheduleTriggerDaily {
  kind: 'daily'
  time: string
}

export interface ScheduleTriggerEvent {
  kind: 'new-issue' | 'new-pull-request'
}

export type ScheduleTrigger = ScheduleTriggerAt | ScheduleTriggerDaily | ScheduleTriggerEvent

export interface ScheduleAction {
  kind: ScheduleActionKind
  projectId: string
  pipelineId?: string
  goal?: string
  agent?: string
  prompt?: string
  taskKey?: string
  stage?: Exclude<TaskStageId, 'start'>
}

export interface AppSchedule {
  id: string
  name?: string
  enabled: boolean
  trigger: ScheduleTrigger
  action: ScheduleAction
  gate?: string
  lastGate?: GateAnswer
  lastRunAt?: string
  seenIds?: string[]
  hold?: LimitHold
}

export function parseTime(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  if (!match) return
  return `${match[1].padStart(2, '0')}:${match[2]}`
}

export function parseIso(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const trimmed = value.trim()
  const time = Date.parse(trimmed)
  if (!Number.isFinite(time)) return
  return new Date(time).toISOString()
}

const isTriggerKind = (value: unknown): value is ScheduleTriggerKind =>
  typeof value === 'string' && (SCHEDULE_TRIGGERS as readonly string[]).includes(value)

const isActionKind = (value: unknown): value is ScheduleActionKind =>
  typeof value === 'string' && (SCHEDULE_ACTIONS as readonly string[]).includes(value)

export function parseTrigger(input: unknown): ScheduleTrigger | undefined {
  if (!input || typeof input !== 'object') return
  const row = input as { kind?: unknown; at?: unknown; time?: unknown }
  if (!isTriggerKind(row.kind)) return
  if (row.kind === 'at') {
    const at = parseIso(row.at)
    return at ? { kind: 'at', at } : undefined
  }
  if (row.kind === 'daily') {
    const time = parseTime(row.time)
    return time ? { kind: 'daily', time } : undefined
  }
  return { kind: row.kind }
}

export function parseAction(input: unknown): ScheduleAction | undefined {
  if (!input || typeof input !== 'object') return
  const row = input as ScheduleAction
  if (!isActionKind(row.kind) || typeof row.projectId !== 'string' || !row.projectId.trim()) return
  const action: ScheduleAction = { kind: row.kind, projectId: row.projectId.trim() }
  if (row.kind === 'pipeline') {
    const pipelineId = typeof row.pipelineId === 'string' ? row.pipelineId.trim() : ''
    const goal = typeof row.goal === 'string' ? row.goal.trim() : ''
    if (!pipelineId || !goal) return
    action.pipelineId = pipelineId
    action.goal = goal
    return action
  }
  if (row.kind === 'agent') {
    const agent = typeof row.agent === 'string' ? row.agent.trim() : ''
    const prompt = typeof row.prompt === 'string' ? row.prompt.trim() : ''
    if (!agent) return
    action.agent = agent
    if (prompt) action.prompt = prompt
    return action
  }
  const taskKey = typeof row.taskKey === 'string' ? row.taskKey.trim() : ''
  const rawStage = (input as { stage?: unknown }).stage
  const stage = isStageId(rawStage) && rawStage !== 'start' ? rawStage : undefined
  if (!taskKey || !stage) return
  const agent = typeof row.agent === 'string' ? row.agent.trim() : ''
  if (!agent) return
  action.taskKey = taskKey
  action.stage = stage
  action.agent = agent
  return action
}

export function gateResult(code: number, timedOut: boolean): GateResult {
  if (timedOut) return 'failed'
  if (code === 0) return 'work'
  return code === 1 ? 'idle' : 'failed'
}

function parseGateAnswer(input: unknown): GateAnswer | undefined {
  if (!input || typeof input !== 'object') return
  const row = input as { at?: unknown; result?: unknown }
  const at = parseIso(row.at)
  const result = GATE_RESULTS.find((item) => item === row.result)
  return at && result ? { at, result } : undefined
}

export function parseSchedule(input: unknown): AppSchedule | undefined {
  if (!input || typeof input !== 'object') return
  const row = input as {
    id?: unknown
    name?: unknown
    enabled?: unknown
    trigger?: unknown
    action?: unknown
    gate?: unknown
    lastGate?: unknown
    lastRunAt?: unknown
    seenIds?: unknown
  }
  const trigger = parseTrigger(row.trigger)
  const action = parseAction(row.action)
  if (!trigger || !action) return
  const id = typeof row.id === 'string' && row.id.trim() ? row.id.trim() : undefined
  if (!id) return
  const name = typeof row.name === 'string' ? row.name.trim().replace(/\s+/g, ' ').slice(0, MAX_SCHEDULE_NAME) : ''
  const schedule: AppSchedule = { id, enabled: row.enabled !== false, trigger, action }
  if (name) schedule.name = name
  const gate = typeof row.gate === 'string' ? row.gate.trim().slice(0, MAX_GATE) : ''
  if (gate) schedule.gate = gate
  const lastGate = gate ? parseGateAnswer(row.lastGate) : undefined
  if (lastGate) schedule.lastGate = lastGate
  const lastRunAt = parseIso(row.lastRunAt)
  if (lastRunAt) schedule.lastRunAt = lastRunAt
  if (Array.isArray(row.seenIds)) {
    schedule.seenIds = row.seenIds
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 50)
  }
  return schedule
}

export function parseSchedules(input: unknown): AppSchedule[] {
  if (!Array.isArray(input)) return []
  const out: AppSchedule[] = []
  const seen = new Set<string>()
  for (const item of input) {
    const schedule = parseSchedule(item)
    if (!schedule || seen.has(schedule.id)) continue
    seen.add(schedule.id)
    out.push(schedule)
    if (out.length >= MAX_SCHEDULES) break
  }
  return out
}

const minutesOf = (date: Date): number => date.getHours() * 60 + date.getMinutes()

const sameLocalDay = (left: Date, right: Date): boolean =>
  left.getFullYear() === right.getFullYear() &&
  left.getMonth() === right.getMonth() &&
  left.getDate() === right.getDate()

export function isClockDue(schedule: AppSchedule, now: Date): boolean {
  if (!schedule.enabled) return false
  if (schedule.trigger.kind === 'at') {
    const due = Date.parse(schedule.trigger.at)
    if (!Number.isFinite(due) || now.getTime() < due) return false
    if (schedule.lastRunAt && Date.parse(schedule.lastRunAt) >= due) return false
    return true
  }
  if (schedule.trigger.kind === 'daily') {
    const time = parseTime(schedule.trigger.time)
    if (!time) return false
    const [hours, mins] = time.split(':').map(Number)
    const target = (hours ?? 0) * 60 + (mins ?? 0)
    if (minutesOf(now) < target) return false
    if (schedule.lastRunAt) {
      const last = new Date(schedule.lastRunAt)
      if (sameLocalDay(last, now) && minutesOf(last) >= target) return false
    }
    return true
  }
  return false
}
