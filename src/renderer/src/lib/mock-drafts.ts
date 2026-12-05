/*
 * Demo data of the task drafts and the background start queue: SKLEP-142 comes with an estimate and a merge request
 * draft, saved drafts are kept in memory, and queued starts finish after a short pause, as the app's queue would.
 * It is attached to mockApi in ./mock.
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
  'SKLEP-142': [
    {
      kind: 'estimate',
      updated: ago(35),
      text: [
        '### Wycena: kod rabatowy w koszyku',
        '',
        '- Pole na kod i sprawdzenie kodu w koszyku: 3–5 h',
        '- Przeliczenie sumy i pokazanie rabatu w podsumowaniu: 2–4 h',
        '- Testy (kod ważny, wygasły, już użyty): 2–3 h',
        '',
        '**Poza zakresem:** kody łączone, kody jednorazowe dla klienta.',
        '',
        '**Pytania, od których zależą godziny:** czy kod działa dla koszyka gościa?'
      ].join('\n')
    },
    {
      kind: 'mr',
      updated: ago(12),
      text: 'feat(cart): kod rabatowy w koszyku\n\nDodaje pole kodu, sprawdzanie go po stronie serwera i rabat w podsumowaniu.\n\nJak przetestować: dodaj produkt, wpisz kod TEST10.'
    }
  ]
}

let queue: QueueItem[] = []
const limit = DEFAULT_QUEUE_LIMIT

const state = (): QueueState => ({ limit, items: structuredClone(queue) })
const publish = () => emitLocal('queue:state', state())

const list = (key: string) => structuredClone(drafts[key] || [])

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
        remote: 'git@github.com:example/demo-shop.git',
        branch: 'feature/SKLEP-142-koszyk',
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
