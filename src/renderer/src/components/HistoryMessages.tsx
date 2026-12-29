/*
 * The search in the message text of the session history window (SessionHistory.tsx).
 *
 * useMessageSearch asks the main process for the listed sessions whose messages hold the words of the search box. It is
 * off until the person switches it on, and the choice is remembered on this computer. It waits until the typing pauses,
 * drops an answer to an older question, and stops a search that nobody waits for any more, also when the window closes.
 * MessageSnippet shows the part of a message around the hit, as written: it is never translated, and keys are masked in
 * the main process. messageSearchNote says what the search is doing or how far it got.
 */
import { useEffect, useMemo, useState } from 'react'
import type { HistoryFilter } from '@shared/history'
import { searchTerms } from '@shared/history-search'
import type { HistoryMatch, HistoryResult, HistorySearchResult } from '@shared/types'
import { api } from '../lib/api'
import { tr } from '../i18n/current'

const KEY = 'skribly.history.messages'
const PAUSE_MS = 300
const NO_MATCHES: ReadonlyMap<string, HistoryMatch> = new Map()

export interface MessageSearch {
  on: boolean
  setOn: (on: boolean) => void
  state: 'off' | 'searching' | 'done' | 'failed'
  matches: ReadonlyMap<string, HistoryMatch>
  searched: number
  total: number
}

const stop = (): void => void api.historySearch({ query: '', agent: 'all', project: '' }).catch(() => undefined)

export function useMessageSearch(filter: HistoryFilter, list: HistoryResult | undefined): MessageSearch {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1'
    } catch {
      return false
    }
  })
  const [answer, setAnswer] = useState<{ asked: string; list: HistoryResult; result?: HistorySearchResult }>()
  const { query, agent, project } = filter
  const asked = on && list && searchTerms(query).length ? JSON.stringify([query, agent, project]) : ''
  useEffect(() => {
    if (!asked || !list) return
    let current = true
    let waiting = false
    const timer = setTimeout(() => {
      waiting = true
      void api
        .historySearch({ query, agent, project })
        .then((result) => current && setAnswer({ asked, list, result }))
        .catch(() => current && setAnswer({ asked, list }))
        .finally(() => (waiting = false))
    }, PAUSE_MS)
    return () => {
      current = false
      clearTimeout(timer)
      if (waiting) stop()
    }
  }, [asked, list, query, agent, project])
  const own = answer && answer.asked === asked && answer.list === list ? answer : undefined
  const result = own?.result
  const matches = useMemo(() => (result ? new Map(result.matches.map((m) => [m.key, m])) : NO_MATCHES), [result])
  return {
    on,
    setOn: (next) => {
      setOn(next)
      try {
        localStorage.setItem(KEY, next ? '1' : '0')
      } catch {}
    },
    state: !asked ? 'off' : !own ? 'searching' : result ? 'done' : 'failed',
    matches,
    searched: result?.searched ?? 0,
    total: result?.total ?? 0
  }
}

export function messageSearchNote({ state, searched, total }: MessageSearch): string {
  if (state === 'searching') return tr('Szukam w wiadomościach…')
  if (state === 'failed') return tr('Nie udało się przeszukać wiadomości.')
  if (state !== 'done' || searched >= total) return ''
  return tr('Przeszukano wiadomości {0} z {1} sesji. Zawęź listę agentem albo projektem.')
    .replace('{0}', String(searched))
    .replace('{1}', String(total))
}

export function MessageSnippet({ match }: { match: HistoryMatch }) {
  return (
    <div className="history-snippet">
      <span className="muted">{match.role === 'user' ? 'Ty:' : 'Agent:'}</span>{' '}
      <span translate="no" dir="auto">
        {match.before}
        {match.hit && <mark className="hl">{match.hit}</mark>}
        {match.after}
      </span>
    </div>
  )
}
