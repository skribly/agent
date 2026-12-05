/*
 * The background start queue: jobs that start agent sessions (batch estimates, resuming recent work) wait here and
 * start a few at a time, so picking ten tasks does not open ten terminals at once. The limit is the setting
 * `startQueueLimit`. The queue lives in memory only; a finished list is kept short. Each job starts a normal terminal,
 * so the panes appear in the Agents view and in the waiting list like any other session. A job fetches the task from
 * the tracker itself, so nothing but a task key crosses the IPC boundary, and nothing is posted anywhere.
 */
import { randomUUID } from 'node:crypto'
import type { QueueItem, QueueJob, QueueState } from '@shared/types'
import { nextToStart, trimFinished } from '@shared/start-queue'
import { emit } from '../bus'
import { getSettings } from './settings'
import { runTaskStage } from './task-stage'
import { client } from './trackers'
import { freshTaskSession } from './recent-work'
import { historyResumeTask } from './session-history'

interface Entry {
  item: QueueItem
  job: QueueJob
}

let entries: Entry[] = []

const state = (): QueueState => ({ limit: getSettings().startQueueLimit, items: entries.map((e) => ({ ...e.item })) })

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

function pump(): void {
  for (const id of nextToStart(
    entries.map((e) => e.item),
    getSettings().startQueueLimit
  )) {
    const entry = entries.find((e) => e.item.id === id)
    if (!entry) continue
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
  publish()
  return state()
}
