/*
 * The strip under a pane with the messages people wrote to its session on the issue page of Skribly Tracker: who wrote
 * each one, when, and the text, as plain text that is never translated and never drawn as Markdown.
 *
 * Nothing goes to the agent by itself (services/tracker-replies.ts). Between turns each message has its own button that
 * hands over that one message, and the strip says that a text not sent in the pane goes with it. "Nie przekazuj" drops
 * it. While the agent works or asks a question there is no such button, because typed text would answer that question. A
 * message the agent already got stays until it is hidden. The strip never takes focus.
 */
import { MessageSquare, X } from 'lucide-react'
import type { PaneMessage, PaneMessageAction } from '@shared/pane-message'
import type { TerminalInfo } from '@shared/types'
import { Button, IconButton } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { dateTime } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { mayHandOver } from '../store/hand-over'

const rests = (t: TerminalInfo): boolean => t.status === 'idle' || t.status === 'done'

function stateOf(t: TerminalInfo, message: PaneMessage): string {
  if (message.state === 'handed') return 'Przekazano agentowi'
  if (t.status === 'exited') return 'Agent skończył pracę i nie dostał tej wiadomości.'
  if (!rests(t)) return 'Gdy agent skończy turę, możesz przekazać mu tę wiadomość. Sama do niego nie trafi.'
  return 'Czeka na Ciebie. „Przekaż teraz” wyśle ją razem z niewysłanym tekstem, jeśli jakiś jest w panelu.'
}

function When({ at }: { at: string }) {
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? null : (
    <time dateTime={date.toISOString()} translate="no">
      {dateTime(date)}
    </time>
  )
}

export function PaneMessages({ t }: { t: TerminalInfo }) {
  if (!t.messages?.length) return null
  const act = (message: PaneMessage, action: PaneMessageAction) =>
    void attempt(async () => {
      if (action === 'now' && !(await mayHandOver(message.text, message.keys))) return
      const done = await api.termMessage(t.id, message.id, action)
      if (!done) useApp.getState().toast('info', 'Agent nie może teraz przyjąć wiadomości. Nic nie wysłano.')
    })
  return (
    <section className="pane-messages" aria-label="Wiadomości ze Skribly Trackera">
      <ul aria-live="polite">
        {t.messages.map((message) => {
          const waits = message.state === 'waiting' && t.status !== 'exited'
          return (
            <li key={message.id}>
              <MessageSquare size={14} aria-hidden />
              <div className="pane-message">
                <div className="pane-message-head">
                  {message.author ? (
                    <strong translate="no">{message.author}</strong>
                  ) : (
                    <strong>Osoba, której konta już nie ma</strong>
                  )}
                  <span className="meta">w Skribly Trackerze</span>
                  <span className="meta">
                    <When at={message.at} />
                  </span>
                </div>
                <p className="pane-message-text" translate="no">
                  {message.text}
                </p>
                {message.cut && <div className="meta">To początek wiadomości. Agent dostaje ją w całości.</div>}
                <div className="meta">{stateOf(t, message)}</div>
              </div>
              <div className="row pane-message-actions">
                {waits && rests(t) && (
                  <Button size="sm" onPress={() => act(message, 'now')}>
                    Przekaż teraz
                  </Button>
                )}
                {waits ? (
                  <Button variant="ghost" size="sm" onPress={() => act(message, 'drop')}>
                    Nie przekazuj
                  </Button>
                ) : (
                  <IconButton label="Ukryj" size="sm" onPress={() => act(message, 'drop')}>
                    <X size={13} />
                  </IconButton>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
