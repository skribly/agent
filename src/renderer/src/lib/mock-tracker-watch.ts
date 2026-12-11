/*
 * Demo data of the tracker watcher: WEB-142 is marked "changed in tracker" with a new comment from a colleague and
 * a changed description, and opening the task in the demo clears the mark, as the app does. It is attached to mockApi
 * in ./mock.
 */

import type { Api, TrackerChange } from '@shared/types'
import { emitLocal } from './api'
import { castPerson } from './mock-cast'

type WatchApi = Pick<Api, 'trackerChanges' | 'trackerChangeSeen'>

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

export const DEMO_CHANGE_COMMENT =
  'Po rozmowie w zespole: ulubione gościa scalamy dopiero po zalogowaniu, bez dodatkowego pytania. Zaktualizowałem opis.'

let changes: TrackerChange[] = [
  {
    trackerId: 'trk-jira',
    key: 'WEB-142',
    at: minutesAgo(12),
    comments: [{ author: castPerson('marta').name, date: minutesAgo(40), preview: DEMO_CHANGE_COMMENT }],
    descriptionChanged: true
  }
]

export function createTrackerWatchMockApi(): WatchApi {
  return {
    async trackerChanges() {
      return structuredClone(changes)
    },
    async trackerChangeSeen(trackerId, key) {
      const next = changes.filter((c) => !(c.trackerId === trackerId && c.key === key))
      if (next.length === changes.length) return
      changes = next
      emitLocal('tracker:changes', { changes: structuredClone(changes) })
    }
  }
}
