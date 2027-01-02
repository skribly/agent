/*
 * Demo data of the task drafts and the background start queue: WEB-142 comes with an estimate and a merge request
 * draft, saved drafts are kept in memory, and queued starts finish after a short pause, as the app's queue would.
 * `liftMockQueueItem` lifts a held demo queue item so it starts immediately. It is attached to mockApi in ./mock.
 */

import type { Api, QueueItem, QueueState, TaskDraft } from '@shared/types'
import { DEFAULT_QUEUE_LIMIT } from '@shared/start-queue'
import { mergeRequestLink } from '@shared/merge-request'
import { emitLocal } from './api'

type DraftsApi = Pick<
  Api,
  | 'taskDrafts'
  | 'taskDraftSave'
  | 'taskDraftRemove'
  | 'taskMergeRequest'
  | 'startQueueAdd'
  | 'startQueueState'
  | 'startQueueClear'
>

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

const drafts: Record<string, TaskDraft[]> = {
  'WEB-142': [
    {
      kind: 'estimate',
      updated: ago(35),
      text: [
        '### Szacunek: synchronizacja ulubionych przystanków',
        '',
        '- Zapis ulubionych na serwerze i odczyt po zalogowaniu: 3–5 h',
        '- Pole na kod przystanku i komunikat dla nieznanego kodu: 2–4 h',
        '- Testy (łączenie linii, limit 8 przystanków, scalanie): 2–3 h',
        '',
        '**Poza zakresem:** kolejność przystanków, udostępnianie listy.',
        '',
        '**Pytania, od których zależą godziny:** czy ulubione gościa scalamy bez pytania?'
      ].join('\n')
    },
    {
      kind: 'mr',
      updated: ago(12),
      text: 'feat(favorites): ulubione przystanki na wszystkich urządzeniach\n\nZapisuje ulubione na serwerze, scala je po zalogowaniu i dodaje przystanek po jego kodzie.\n\nJak przetestować: zaloguj się na dwóch urządzeniach, wpisz kod 1042.'
    }
  ]
}

let queue: QueueItem[] = []
const limit = DEFAULT_QUEUE_LIMIT

const state = (): QueueState => ({ limit, items: structuredClone(queue) })
const publish = () => emitLocal('queue:state', state())

const list = (key: string) => structuredClone(drafts[key] || [])

export function liftMockQueueItem(id: string): boolean {
  const item = queue.find((i) => i.id === id && i.status === 'waiting' && Boolean(i.hold))
  if (!item) return false
  delete item.hold
  item.status = 'starting'
  publish()
  setTimeout(() => {
    item.status = 'done'
    publish()
  }, 1500)
  return true
}

export function createDraftsMockApi(): DraftsApi {
  return {
    async taskDrafts(key) {
      return list(key)
    },
    async taskDraftSave({ key, kind, text }) {
      const rest = (drafts[key] || []).filter((d) => d.kind !== kind)
      drafts[key] = [...rest, { kind, text, updated: new Date().toISOString() }]
      return list(key)
    },
    async taskDraftRemove({ key, kind }) {
      drafts[key] = (drafts[key] || []).filter((d) => d.kind !== kind)
      return list(key)
    },
    async taskMergeRequest({ text }) {
      const link = mergeRequestLink({
        remote: 'git@github.com:annanowak/transit-board.git',
        branch: 'feature/WEB-142-ulubione',
        base: 'develop',
        draft: text
      })
      return link || { reason: 'unknown-forge' }
    },
    async startQueueAdd(jobs) {
      for (const job of jobs) {
        const item: QueueItem = {
          id: `${Date.now()}-${job.key}`,
          label:
            job.kind === 'estimate'
              ? `Pobierz i wyceń ${job.key}`
              : `${job.mode === 'last' ? 'Wznów' : 'Nowa sesja'}: ${job.key}`,
          status: 'waiting'
        }
        queue.push(item)
        setTimeout(
          () => {
            item.status = 'done'
            publish()
          },
          1500 + queue.length * 700
        )
      }
      queue.forEach((i) => i.status === 'waiting' && (i.status = 'starting'))
      publish()
      return state()
    },
    async startQueueState() {
      return state()
    },
    async startQueueClear() {
      queue = queue.filter((i) => i.status === 'starting')
      publish()
      return state()
    }
  }
}
