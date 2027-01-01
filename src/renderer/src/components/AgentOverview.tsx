/*
 * This component shows a keyboard navigable overview of active agent sessions.
 * It polls terminal previews and highlights sessions that need the user's attention.
 *
 * Sessions that need the user come first, so the most urgent card is always the first one. Previews are
 * polled only while a preview is on screen. A terminal preview always looks like a dark terminal: it takes the kit's
 * dark theme through data-theme, except in the contrast theme, whose black and white it keeps.
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { TerminalInfo, TerminalPreview, TerminalStatus } from '@shared/types'
import { api } from '../lib/api'
import { useApp } from '../store/app'
import { fitBox } from '../lib/fit'
import { AgentAvatar, Empty, Modal } from './ui'
import { Bot } from 'lucide-react'
import { ToggleButton } from '@skribly/ui/actions'
import { isAway, sortByParkThen, type SessionParks } from '@shared/session-park'
import { SessionParkControls, SnoozeBadge, useNow } from './SessionParkControls'

const ORDER: TerminalStatus[] = ['blocked', 'done', 'working', 'starting', 'idle', 'exited']
const WAITING: ReadonlySet<TerminalStatus> = new Set(['blocked', 'done'])

export const urgencyOrder = (a: TerminalInfo, b: TerminalInfo): number =>
  ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.startedAt.localeCompare(b.startedAt)

export const byUrgency = (list: TerminalInfo[]): TerminalInfo[] => [...list].toSorted(urgencyOrder)

export const byParkedUrgency = (list: TerminalInfo[], parks: SessionParks, now: number): TerminalInfo[] =>
  sortByParkThen(list, parks, now, urgencyOrder)

export const isWaiting = (t: TerminalInfo, parks: SessionParks, now: number): boolean =>
  WAITING.has(t.status) && !isAway(parks[t.id], now)

export function usePreviews(active: boolean, every = 1500): Record<string, string[]> {
  const [previews, setPreviews] = useState<Record<string, string[]>>({})
  useEffect(() => {
    if (!active) return
    let stop = false
    const load = () =>
      void api
        .termPreviews()
        .then((list: TerminalPreview[]) => {
          if (!stop) setPreviews(Object.fromEntries(list.map((p) => [p.id, p.lines])))
          return undefined
        })
        .catch(() => undefined)
    load()
    const timer = setInterval(load, every)
    return () => {
      stop = true
      clearInterval(timer)
    }
  }, [active, every])
  return previews
}

const useScreenTheme = () => useApp((s) => (s.theme.type === 'hc' ? undefined : 'dark'))

interface Props {
  terminals: TerminalInfo[]
  labels: Record<TerminalStatus, string>
  onOpen: (id: string) => void
  onClose: () => void
}

export function AgentOverview({ terminals, labels, onOpen, onClose }: Props) {
  const screenTheme = useScreenTheme()
  const parks = useApp((s) => s.parks)
  const now = useNow()
  const previews = usePreviews(true)
  const [waitingOnly, setWaitingOnly] = useState(false)
  const [cursor, setCursor] = useState(0)
  const list = useMemo(
    () => byParkedUrgency(terminals, parks, now).filter((t) => !waitingOnly || isWaiting(t, parks, now)),
    [terminals, waitingOnly, parks, now]
  )
  const waiting = terminals.filter((t) => isWaiting(t, parks, now)).length
  const at = Math.min(cursor, Math.max(list.length - 1, 0))

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') setCursor((c) => Math.min(c + 1, list.length - 1))
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') setCursor((c) => Math.max(c - 1, 0))
      else if (e.key === 'Enter' && list[at]) onOpen(list[at].id)
      else if (/^[1-9]$/.test(e.key) && list[Number(e.key) - 1]) onOpen(list[Number(e.key) - 1].id)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [list, at, onOpen])

  return (
    <Modal title="Podgląd agentów" wide onClose={onClose}>
      <div className="row" style={{ marginBottom: 12 }}>
        <span className="muted small grow">
          Ekrany odświeżają się same. Strzałki wybierają sesję, Enter albo cyfra ją otwiera.
        </span>
        <ToggleButton size="sm" isSelected={waitingOnly} onChange={(v) => (setWaitingOnly(v), setCursor(0))}>
          Czeka na Ciebie ({waiting})
        </ToggleButton>
      </div>
      {list.length ? (
        <div className="overview-grid">
          {list.map((t, i) => {
            const lines = previews[t.id] || []
            return (
              <button
                key={t.id}
                type="button"
                className={`overview-card s-${t.status} ${i === at ? 'active' : ''}`}
                onClick={() => onOpen(t.id)}
                onMouseEnter={() => setCursor(i)}
              >
                <span className="overview-head">
                  <AgentAvatar id={t.agent || t.kind} size={18} />
                  <strong className="grow ellipsis">{t.name ? `@${t.name}` : t.title}</strong>
                  <SnoozeBadge id={t.id} />
                  <SessionParkControls id={t.id} />
                  {i < 9 && <kbd>{i + 1}</kbd>}
                </span>
                <span className={`state s-${t.status}`}>
                  <span className={`status-dot ${t.status}`} /> {labels[t.status]}
                </span>
                <span className="tiny muted ellipsis" translate="no">
                  {t.cwd}
                </span>
                <pre className="overview-screen" data-theme={screenTheme} translate="no">
                  {lines.length ? lines.join('\n') : ' '}
                </pre>
              </button>
            )
          })}
        </div>
      ) : (
        <Empty icon={<Bot />} title={waitingOnly ? 'Nikt na Ciebie nie czeka' : 'Żaden agent jeszcze nie pracuje'} />
      )}
    </Modal>
  )
}

const PEEK_AFTER = 700
const PEEK_GAP = 10

export interface PeekAt {
  id: string
  top: number
  from: DOMRect
}

export function useSessionPeek() {
  const [peek, setPeek] = useState<PeekAt>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const hide = () => {
    clearTimeout(timer.current)
    setPeek(undefined)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const rowProps = (id: string) => ({
    onMouseMove: (e: MouseEvent<HTMLElement>) => {
      const row = e.currentTarget
      if (!row.contains(e.target as Node) || (e.target as Element).closest('button, input, [role="button"]'))
        return hide()
      if (peek?.id === id) return
      hide()
      timer.current = setTimeout(() => {
        const list = row.closest('.pane') ?? row
        if (row.isConnected) setPeek({ id, top: row.getBoundingClientRect().top, from: list.getBoundingClientRect() })
      }, PEEK_AFTER)
    },
    onMouseLeave: hide
  })
  return { peek, hide, rowProps }
}

export function SessionPeek({ id, top, from }: PeekAt) {
  const screenTheme = useScreenTheme()
  const previews = usePreviews(true, 1000)
  const lines = previews[id]
  const place = (el: HTMLPreElement | null) => {
    if (!el) return
    const rtl = getComputedStyle(el).direction === 'rtl'
    const room = (rtl ? from.left : window.innerWidth - from.right) - 2 * PEEK_GAP
    el.style.maxWidth = `${Math.max(0, room)}px`
    if (rtl) el.style.right = `${window.innerWidth - from.left + PEEK_GAP}px`
    else el.style.left = `${from.right + PEEK_GAP}px`
    const size = el.getBoundingClientRect()
    el.style.top = `${fitBox(size.left, top, size, { width: window.innerWidth, height: window.innerHeight }).top}px`
  }
  if (!lines?.length) return null
  return (
    <pre ref={place} className="session-peek" data-theme={screenTheme} translate="no" aria-hidden="true">
      {lines.join('\n')}
    </pre>
  )
}
