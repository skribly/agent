/*
 * The dialog that sends the notes of a review to an agent session as one message, or copies the message.
 *
 * The message is built by @shared/diff-notes and shown whole and read-only, so what the person reads is exactly what
 * is written into the terminal of the chosen session, through the same call as every other text sent to an agent. The
 * running session of the current task comes first; when no session runs, a new session of an installed agent can be
 * started with the message as its first prompt. The message can always be copied to the clipboard instead. Nothing is
 * sent before the send button. After a successful send the notes that were in the message are removed; a copy keeps them.
 */

import { Bot, ClipboardCopy, Plus, Send } from 'lucide-react'
import { useMemo, useState } from 'react'
import { buildReviewMessage, type DiffNote } from '@shared/diff-notes'
import { pickReviewSession } from '@shared/review'
import type { AgentId } from '@shared/types'
import { api } from '../../lib/api'
import { formatShortcut } from '../../lib/shortcuts'
import { attempt, useApp } from '../../store/app'
import { mayHandOver } from '../../store/hand-over'
import { useLayout } from '../../store/layout'
import { AgentAvatar, AGENT_NAMES, Modal } from '../ui'
import { avatarOf, liveAgents, norm, STATUS } from './AgentSend'
import { useNotes } from './notes'
import { Button } from '@skribly/ui/actions'

type Target = { type: 'term'; id: string } | { type: 'new'; agent: AgentId }

export function ReviewSend({ notes, onClose, onSent }: { notes: DiffNote[]; onClose: () => void; onSent: () => void }) {
  const { terminals, projects, projectId, agents, settings } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const live = useMemo(() => liveAgents(terminals, projectId), [terminals, projectId])
  const installed = agents.filter((a) => a.installed)
  const message = useMemo(() => buildReviewMessage(notes), [notes])
  const [target, setTarget] = useState<Target | undefined>(() => {
    const running = pickReviewSession(live, project)
    if (running) return { type: 'term', id: running.id }
    const def = installed.find((a) => a.id === settings?.defaultAgent) || installed[0]
    return def ? { type: 'new', agent: def.id } : undefined
  })
  const [busy, setBusy] = useState(false)
  const chosen = target?.type === 'term' ? live.find((t) => t.id === target.id) : undefined
  const canSend = target?.type === 'new' ? !!project : !!chosen
  const isOn = (t: Target) =>
    !!target &&
    target.type === t.type &&
    (t.type === 'term'
      ? target.type === 'term' && target.id === t.id
      : target.type === 'new' && target.agent === t.agent)

  const done = (text: string) => {
    useApp.getState().toast('ok', text)
    onSent()
    onClose()
  }

  const send = () =>
    attempt(async () => {
      if (!target || !message || busy || !(await mayHandOver(message))) return
      setBusy(true)
      try {
        if (target.type === 'term') {
          if (!chosen) throw new Error('Ta sesja została zamknięta — wybierz inną.')
          await api.termBroadcast([chosen.id], message)
          await useNotes.getState().remove(notes.map((n) => n.id))
          done(`Wysłano notatki (${notes.length}) do ${chosen.name ? `@${chosen.name}` : chosen.title}.`)
        } else {
          if (!project) return
          const t = await api.termCreate({
            kind: target.agent,
            cwd: project.path,
            projectId: project.id,
            prompt: message
          })
          await useNotes.getState().remove(notes.map((n) => n.id))
          const layout = useLayout.getState()
          await layout.load()
          layout.place({ type: 'term', id: t.id }, norm(project.path))
          await useApp.getState().refreshTerminals()
          useApp.getState().set({ view: 'agents', focusTerminal: t.id })
          done(`Uruchomiono nową sesję z notatkami (${notes.length}).`)
        }
      } finally {
        setBusy(false)
      }
    })

  const copy = () =>
    attempt(async () => {
      if (!message) return
      await navigator.clipboard.writeText(message)
      useApp.getState().toast('ok', `Skopiowano notatki (${notes.length}) do schowka.`)
    })

  return (
    <Modal
      title="Wyślij notatki do agenta"
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button variant="outline" isDisabled={!message} onPress={() => void copy()}>
            <ClipboardCopy /> Kopiuj do schowka
          </Button>
          <Button isDisabled={!canSend || busy} onPress={() => void send()}>
            <Send /> {target?.type === 'new' ? 'Uruchom i wyślij' : 'Wyślij'} <kbd>{formatShortcut('mod+enter')}</kbd>
          </Button>
        </>
      }
    >
      <div
        className="col"
        style={{ gap: 12 }}
        role="presentation"
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSend) {
            e.preventDefault()
            void send()
          }
        }}
      >
        <label className="field">
          <span>Wiadomość, która trafi do agenta (nic nie zostało jeszcze wysłane)</span>
          <textarea
            className="sk-textarea sk-textarea--mono"
            readOnly
            rows={Math.min(16, Math.max(6, message.split('\n').length + 1))}
            value={message}
            style={{ fontSize: 12 }}
          />
        </label>
        <div className="field">
          <span id="review-target">Do kogo</span>
          <div className="list agent-targets" role="radiogroup" aria-labelledby="review-target">
            {live.map((t) => (
              <div
                key={t.id}
                role="radio"
                aria-checked={isOn({ type: 'term', id: t.id })}
                tabIndex={0}
                className={`list-item ${isOn({ type: 'term', id: t.id }) ? 'active' : ''}`}
                onClick={() => setTarget({ type: 'term', id: t.id })}
                onKeyDown={(e) =>
                  (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setTarget({ type: 'term', id: t.id }))
                }
              >
                <AgentAvatar id={avatarOf(t)} size={18} />
                <span className="grow ellipsis">
                  {t.name ? `@${t.name} · ` : ''}
                  {t.title}
                </span>
                <span className="meta">
                  {t.taskKey ? `zadanie ${t.taskKey} · ` : ''}
                  {t.projectId === projectId
                    ? 'ten projekt'
                    : projects.find((p) => p.id === t.projectId)?.name || t.cwd}{' '}
                  · {STATUS[t.status] || t.status}
                </span>
              </div>
            ))}
            {installed.map((a) => (
              <div
                key={a.id}
                role="radio"
                aria-checked={isOn({ type: 'new', agent: a.id })}
                tabIndex={0}
                className={`list-item ${isOn({ type: 'new', agent: a.id }) ? 'active' : ''}`}
                onClick={() => setTarget({ type: 'new', agent: a.id })}
                onKeyDown={(e) =>
                  (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setTarget({ type: 'new', agent: a.id }))
                }
              >
                <Plus size={14} />
                <AgentAvatar id={a.id} size={18} />
                <span className="grow ellipsis">Nowa sesja: {AGENT_NAMES[a.id] || a.name}</span>
                <span className="meta">{project?.name}</span>
              </div>
            ))}
            {!live.length && !installed.length && (
              <div className="muted small" style={{ padding: 8 }}>
                <Bot size={14} style={{ verticalAlign: -2 }} /> Brak działającej sesji i zainstalowanego agenta. Skopiuj
                notatki do schowka i wklej je agentowi — notatki zostają zapisane.
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
