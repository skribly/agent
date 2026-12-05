/*
 * Compacts a large Claude Code session by itself when Settings → Agents → "Kompaktuj sam" (autoCompact) is on. When a
 * turn ends (working, then done, or idle on a pane the person watches) the context is read from the session transcript,
 * and at or above the threshold (compactAt) /compact is typed into the pane once, unless the person typed in it in the
 * last few seconds. The session is remembered until its context falls below the threshold again, so a transcript that
 * has not caught up yet never makes it type /compact twice; a closed pane is forgotten.
 */
import type { TerminalInfo } from '@shared/types'
import { autoCompactDue } from '@shared/compact'
import { terminalStats } from './agent-tools'
import { lastInputAt, sendText, terminalEvents } from './pty'
import { getSettings } from './settings'

const sent = new Set<string>()
const last = new Map<string, TerminalInfo['status']>()
const TYPING_MS = 5000

export function onTerminalStatus(info: TerminalInfo): void {
  const previous = last.get(info.id)
  last.set(info.id, info.status)
  if (info.status === 'exited') {
    sent.delete(info.id)
    last.delete(info.id)
    return
  }
  if (previous !== 'working' || info.agent !== 'claude') return
  if (info.status !== 'done' && info.status !== 'idle') return
  const settings = getSettings()
  if (!settings.autoCompact || !settings.compactAt) return
  const tokens = terminalStats(info.id).contextTokens
  if (sent.has(info.id) && (!tokens || tokens < settings.compactAt)) sent.delete(info.id)
  const due = autoCompactDue({
    enabled: settings.autoCompact,
    threshold: settings.compactAt,
    tokens,
    previous,
    status: info.status,
    agent: info.agent,
    hidden: info.hidden,
    limited: Boolean(info.limit),
    typing: Date.now() - lastInputAt(info.id) < TYPING_MS,
    sent: sent.has(info.id)
  })
  if (!due) return
  sent.add(info.id)
  try {
    sendText(info.id, '/compact')
  } catch {
    sent.delete(info.id)
  }
}

export function watchAutoCompact(): () => void {
  terminalEvents.on('status', onTerminalStatus)
  return () => terminalEvents.off('status', onTerminalStatus)
}
