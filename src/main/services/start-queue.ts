/*
 * The background start queue: jobs that start agent sessions (batch estimates, resuming recent work) wait here and
 * start a few at a time, so picking ten tasks does not open ten terminals at once. The limit is the setting
 * `startQueueLimit`. The queue lives in memory only; a finished list is kept short. Each job starts a normal terminal,
 * so the panes appear in the Agents view and in the waiting list like any other session. A job fetches the task from
 * the tracker itself, so nothing but a task key crosses the IPC boundary, and nothing is posted anywhere.
 *
 * When the limit brake holds Claude, waiting Claude jobs keep status `waiting` with their `hold` reason while jobs of
 * other agents behind them still start. A single timer re-checks at the earliest reset time (clamped to the safe
 * setTimeout range) and is cleared when no held job remains; settings changes and title-bar plan-limit reads also wake
 * the queue without polling. `liftQueueItem` releases one held job and forgets the lift as soon as it starts.
 */
import { randomUUID } from 'node:crypto'
import type { QueueItem, QueueJob, QueueState } from '@shared/types'
import { nextToStart, trimFinished } from '@shared/start-queue'
import { emit } from '../bus'
import { claudeHold, onBrakeTrigger } from './limit-brake'
import { getSettings } from './settings'
import { runTaskStage } from './task-stage'
import { client } from './trackers'
import { freshTaskSession } from './recent-work'
import { historyResumeTask } from './session-history'

interface Entry {
  item: QueueItem
  job: QueueJob
}

const MAX_TIMEOUT_MS = 2_147_483_647

let entries: Entry[] = []
const lifted = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined
let armedFor: number | undefined

const cloneItem = (item: QueueItem): QueueItem => (item.hold ? { ...item, hold: { ...item.hold } } : { ...item })

const state = (): QueueState => ({
  limit: getSettings().startQueueLimit,
  items: entries.map((e) => cloneItem(e.item))
})

const publish = (): void => emit('queue:state', state())

const labelOf = (job: QueueJob): string => {
  switch (job.kind) {
    case 'estimate':
      return `Pobierz i wyceń ${job.key}`
    case 'resume':
      return `${job.mode === 'last' ? 'Wznów' : 'Nowa sesja'}: ${job.key}`
  }
}

async function run(job: QueueJob): Promise<string | undefined> {
  switch (job.kind) {
    case 'estimate': {
      const task = await (await client(job.trackerId)).get(job.key)
      const r = await runTaskStage({
        projectId: job.projectId,
        task,
        agent: job.agent,
        stage: 'estimate',
        model: job.model,
        effort: job.effort
      })
      return r.terminal.id
    }
    case 'resume': {
      const terminal =
        job.mode === 'last' && job.sessionId
          ? await historyResumeTask(job.agent, job.sessionId, job.key)
          : await freshTaskSession(job)
      return terminal.id
    }
  }
}

function clearTimer(): void {
  if (timer) clearTimeout(timer)
  timer = undefined
  armedFor = undefined
}

function syncTimer(): void {
  let target: number | undefined
  for (const entry of entries) {
    const at = entry.item.status === 'waiting' ? entry.item.hold?.resetsAt : undefined
    if (at !== undefined && (target === undefined || at < target)) target = at
  }
  if (target === undefined) {
    clearTimer()
    return
  }
  if (timer && armedFor === target) return
  clearTimer()
  armedFor = target
  const delay = Math.max(1, Math.min(MAX_TIMEOUT_MS, target - Date.now()))
  timer = setTimeout(() => {
    timer = undefined
    armedFor = undefined
    pump()
  }, delay)
}

function pump(): void {
  const needsCheck = entries.some(
    (e) => e.item.status === 'waiting' && e.job.agent === 'claude' && !lifted.has(e.item.id)
  )
  const hold = needsCheck ? claudeHold('claude') : undefined
  for (const entry of entries) {
    if (entry.item.status !== 'waiting') continue
    if (entry.job.agent === 'claude' && !lifted.has(entry.item.id) && hold) {
      entry.item.hold = { ...hold }
    } else {
      delete entry.item.hold
    }
  }
  for (const id of nextToStart(
    entries.map((e) => e.item),
    getSettings().startQueueLimit
  )) {
    const entry = entries.find((e) => e.item.id === id)
    if (!entry) continue
    lifted.delete(id)
    delete entry.item.hold
    entry.item.status = 'starting'
    void run(entry.job).then(
      (terminalId) => {
        entry.item.status = 'done'
        if (terminalId) entry.item.terminalId = terminalId
        finish()
        return undefined
      },
      (error: unknown) => {
        entry.item.status = 'failed'
        entry.item.error = error instanceof Error ? error.message : String(error)
        finish()
        return undefined
      }
    )
  }
  syncTimer()
  publish()
}

function finish(): void {
  const kept = new Set(trimFinished(entries.map((e) => e.item)).map((i) => i.id))
  entries = entries.filter((e) => kept.has(e.item.id))
  pump()
}

const validJob = (job: QueueJob): boolean =>
  Boolean(job.key && job.projectId) &&
  (job.kind === 'estimate'
    ? Boolean(job.trackerId)
    : job.kind === 'resume' && (job.mode === 'fresh' || Boolean(job.sessionId)))

export function addToQueue(jobs: QueueJob[]): QueueState {
  for (const job of jobs.slice(0, 50)) {
    if (!validJob(job)) continue
    entries.push({ item: { id: randomUUID(), label: labelOf(job), status: 'waiting' }, job })
  }
  pump()
  return state()
}

export const queueState = (): QueueState => state()

export function clearQueue(): QueueState {
  entries = entries.filter((e) => e.item.status === 'starting')
  lifted.clear()
  clearTimer()
  publish()
  return state()
}

export function liftQueueItem(id: string): boolean {
  const entry = entries.find((e) => e.item.id === id && e.item.status === 'waiting' && Boolean(e.item.hold))
  if (!entry) return false
  lifted.add(id)
  pump()
  return true
}

onBrakeTrigger(() => {
  if (entries.some((e) => e.item.status === 'waiting')) pump()
})
