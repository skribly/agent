/*
 * The warnings about an agent session: another session changes the same files at the same time, or the agent keeps
 * running a command that keeps failing.
 *
 * SessionWarningBar sits above the message field of a pane, a chat and a session window. It names the files and the other
 * session with a way to open it, or the command with an offer to stop the agent; each part can be put away for this
 * turn. Nothing is stopped without a click. SessionWarningMark is the sign on the row of the session. SessionWarningHost
 * is mounted once in a window and keeps the list. A new warning is read to screen readers, or shown as a message with a
 * link when none of the sessions it is about is on the screen. The window of one session hears only about that session
 * and has no way to the other one.
 */
import { TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { SessionWarning, SessionWarnings } from '@shared/session-warnings'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { isPaneVisible } from '../lib/visible-panes'
import { useApp } from '../store/app'
import { useLayout } from '../store/layout'
import {
  followSessionWarnings,
  openSessionPane,
  putAway,
  stopAgent,
  titleOfSession,
  useSessionWarnings
} from '../store/session-warnings'

const SAME_FILES = 'Inna sesja zmienia teraz te same pliki'
const SAME_COMMAND = 'Agent powtarza polecenie, które się nie udaje'
const FILES_SHOWN = 3

const shortList = (files: string[]): string =>
  files.slice(0, FILES_SHOWN).join(', ') + (files.length > FILES_SHOWN ? ` (+${files.length - FILES_SHOWN})` : '')

export function SessionWarningBar({ id, jump = true }: { id: string; jump?: boolean }) {
  const warning = useSessionWarnings((s) => s.warnings[id])
  useApp((s) => s.terminals)
  if (!warning) return null
  const { conflict, retry } = warning
  const others = (conflict?.sessions ?? []).flatMap((other) => {
    const title = titleOfSession(other)
    return title ? [{ id: other, title }] : []
  })
  return (
    <>
      {retry && (
        <section className="approval-bar session-warning" aria-label={SAME_COMMAND}>
          <TriangleAlert size={16} aria-hidden="true" />
          <div className="approval-text">
            <span className="approval-question">
              {SAME_COMMAND} <span className="muted">({retry.times}×)</span>
            </span>
            <code className="approval-command ellipsis" title={retry.command} data-no-i18n>
              {retry.command.split('\n')[0].slice(0, 160)}
            </code>
          </div>
          <div className="row approval-actions">
            <Button size="sm" onPress={() => stopAgent(id)}>
              Zatrzymaj agenta
            </Button>
            <Button size="sm" variant="outline" onPress={() => void putAway(id, 'retry')}>
              Niech pracuje dalej
            </Button>
          </div>
        </section>
      )}
      {conflict && (
        <section className="approval-bar session-warning" aria-label={SAME_FILES}>
          <TriangleAlert size={16} aria-hidden="true" />
          <div className="approval-text">
            <span className="approval-question">{SAME_FILES}</span>
            <code className="approval-command ellipsis" title={conflict.files.join('\n')} data-no-i18n>
              {shortList(conflict.files)}
            </code>
            {others.length > 0 && (
              <span className="small ellipsis">
                <span>Zmienia je też:</span> <span data-no-i18n>{others.map((other) => other.title).join(', ')}</span>
              </span>
            )}
          </div>
          <div className="row approval-actions">
            {jump && others.length > 0 && (
              <Button size="sm" onPress={() => openSessionPane(others[0].id)}>
                Pokaż drugą sesję
              </Button>
            )}
            <Button size="sm" variant="outline" onPress={() => void putAway(id, 'conflict')}>
              Rozumiem
            </Button>
          </div>
        </section>
      )}
    </>
  )
}

export function SessionWarningMark({ id }: { id: string }) {
  const warning = useSessionWarnings((s) => s.warnings[id])
  if (!warning) return null
  const text = tr(warning.retry ? SAME_COMMAND : SAME_FILES)
  return (
    <span className="session-warning-mark" title={text}>
      <TriangleAlert size={12} aria-hidden="true" />
      <span className="sr-only">{text}</span>
    </span>
  )
}

const isNew = (now: SessionWarning, before: SessionWarning | undefined): boolean =>
  Boolean((now.retry && !before?.retry) || (now.conflict && !before?.conflict))

function tellUnseen(id: string, warning: SessionWarning): boolean {
  const { settings, terminals, toast } = useApp.getState()
  const about = [id, ...(warning.retry ? [] : (warning.conflict?.sessions ?? []))]
  const known = terminals.some((t) => t.id === id && !t.hidden) || Boolean(useLayout.getState().locate(id))
  if (!known || settings?.notifyEvents.toasts === false || about.some(isPaneVisible)) return false
  toast('info', `${titleOfSession(id) ?? ''}: ${tr(warning.retry ? SAME_COMMAND : SAME_FILES)}`, {
    label: 'Pokaż',
    run: () => openSessionPane(id)
  })
  return true
}

export function SessionWarningHost({ only }: { only?: string }) {
  const [said, setSaid] = useState('')
  useEffect(
    () =>
      followSessionWarnings((now: SessionWarnings, before) => {
        const told = new Set<string>()
        let aloud = ''
        for (const [id, warning] of Object.entries(now)) {
          if (!isNew(warning, before[id]) || (only && only !== id) || (!warning.retry && told.has(id))) continue
          warning.conflict?.sessions.forEach((other) => told.add(other))
          if (only || !tellUnseen(id, warning)) aloud = tr(warning.retry ? SAME_COMMAND : SAME_FILES)
        }
        setSaid((had) => aloud || (Object.keys(now).length ? had : ''))
      }),
    [only]
  )
  return (
    <output className="sr-only" aria-live="polite" data-no-i18n>
      {said}
    </output>
  )
}
