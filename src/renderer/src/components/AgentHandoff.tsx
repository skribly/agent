/*
 * The dialog that hands a plan item or a document to an agent as a task, the same way the Code view sends code:
 * the prompt is shown first and the person edits it, then it goes to a running session of the project (typed into
 * its terminal) or starts a new session of an installed agent in the Agents layout. Control characters are removed
 * from the prompt before it is shown and again before it is sent, since its text comes from the project's files. Targets are radio buttons, so
 * arrow keys move between them; Escape closes the dialog and Ctrl or Cmd with Enter sends.
 */

import { Bot, Send } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { cleanPromptText } from '@shared/prompt-text'
import type { AgentId } from '@shared/types'
import { api } from '../lib/api'
import { formatShortcut } from '../lib/shortcuts'
import { attempt, useApp } from '../store/app'
import { mayHandOver } from '../store/hand-over'
import { useLayout } from '../store/layout'
import { avatarOf, liveAgents, norm, STATUS } from './code/AgentSend'
import { AgentAvatar, AGENT_NAMES, Modal } from './ui'
import { Button } from '@skribly/ui/actions'

export function AgentHandoff({
  title,
  subject,
  prompt: initial,
  sessionTitle,
  onClose
}: {
  title: string
  subject: string
  prompt: string
  sessionTitle: string
  onClose: () => void
}) {
  const { terminals, agents, settings, projects, projectId } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const live = useMemo(() => liveAgents(terminals, projectId), [terminals, projectId])
  const installed = agents.filter((a) => a.installed)
  const [prompt, setPrompt] = useState(() => cleanPromptText(initial))
  const [busy, setBusy] = useState(false)
  const name = useId()
  const promptId = useId()
  const [target, setTarget] = useState<string>(() => {
    const same = live.find((t) => t.projectId === projectId)
    if (same) return `term:${same.id}`
    const def = installed.find((a) => a.id === settings?.defaultAgent) || installed[0]
    return def ? `new:${def.id}` : live[0] ? `term:${live[0].id}` : ''
  })

  const send = () =>
    attempt(async () => {
      const text = cleanPromptText(prompt)
      if (!target || !text.trim() || !project || !(await mayHandOver(text))) return
      setBusy(true)
      try {
        if (target.startsWith('term:')) {
          const t = live.find((x) => x.id === target.slice(5))
          if (!t) throw new Error('Ta sesja została zamknięta — wybierz inną.')
          await api.termBroadcast([t.id], text)
          useApp.getState().toast('ok', `Wysłano do ${t.name ? `@${t.name}` : t.title}.`)
          useApp.getState().set({ view: 'agents', focusTerminal: t.id })
        } else {
          const t = await api.termCreate({
            kind: target.slice(4) as AgentId,
            cwd: project.path,
            projectId: project.id,
            title: cleanPromptText(sessionTitle).replace(/\s+/g, ' '),
            prompt: text
          })
          const layout = useLayout.getState()
          await layout.load()
          layout.place({ type: 'term', id: t.id }, norm(project.path))
          await useApp.getState().refreshTerminals()
          useApp.getState().set({ view: 'agents', focusTerminal: t.id })
        }
        onClose()
      } finally {
        setBusy(false)
      }
    })

  return (
    <Modal
      title={
        <>
          <Bot size={16} style={{ verticalAlign: -2 }} aria-hidden="true" /> {title}
        </>
      }
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!target || busy || !prompt.trim()} onPress={() => void send()}>
            <Send aria-hidden="true" /> Wyślij <kbd>{formatShortcut('mod+enter')}</kbd>
          </Button>
        </>
      }
    >
      <div
        className="col"
        style={{ gap: 12 }}
        role="presentation"
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            void send()
          }
        }}
      >
        <div className="small muted ellipsis">
          Źródło: <code>{subject}</code>
        </div>
        <div className="field">
          <label htmlFor={promptId}>Polecenie — popraw je przed wysłaniem</label>
          <textarea
            id={promptId}
            className="sk-textarea sk-textarea--mono"
            rows={Math.min(14, Math.max(5, prompt.split('\n').length + 1))}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            style={{ fontSize: 12 }}
          />
        </div>
        <fieldset className="field handoff-targets">
          <legend>Do kogo</legend>
          {live.map((t) => (
            <label key={t.id} className={`list-item ${target === `term:${t.id}` ? 'active' : ''}`}>
              <input
                type="radio"
                name={name}
                checked={target === `term:${t.id}`}
                onChange={() => setTarget(`term:${t.id}`)}
              />
              <AgentAvatar id={avatarOf(t)} size={18} />
              <span className="grow ellipsis">
                {t.name ? `@${t.name} · ` : ''}
                {t.title}
              </span>
              <span className="meta">
                {t.projectId === projectId ? 'ten projekt' : projects.find((p) => p.id === t.projectId)?.name || t.cwd}{' '}
                · {STATUS[t.status] || t.status}
              </span>
            </label>
          ))}
          {installed.map((a) => (
            <label key={a.id} className={`list-item ${target === `new:${a.id}` ? 'active' : ''}`}>
              <input
                type="radio"
                name={name}
                checked={target === `new:${a.id}`}
                onChange={() => setTarget(`new:${a.id}`)}
              />
              <AgentAvatar id={a.id} size={18} />
              <span className="grow ellipsis">Nowa sesja: {AGENT_NAMES[a.id] || a.name}</span>
              <span className="meta">{project?.name}</span>
            </label>
          ))}
          {!live.length && !installed.length && (
            <div className="muted small" style={{ padding: 8 }}>
              Brak zainstalowanych agentów — zobacz Ustawienia → Agenci.
            </div>
          )}
        </fieldset>
      </div>
    </Modal>
  )
}
