/*
 * Builds the dialog for sending selected code or files to an agent session.
 * It is used by the code view to broadcast prompts or create new agent terminals.
 *
 * Sends a code fragment to a running session (pasted into its terminal) or to a new session in the Agents
 * layout. The last choice is remembered when storage allows. Sessions of the current project come first.
 */

import { Bot, Plus, Send } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentId, TerminalInfo } from '@shared/types'
import { api } from '../../lib/api'
import { formatShortcut } from '../../lib/shortcuts'
import { attempt, useApp } from '../../store/app'
import { mayHandOver } from '../../store/hand-over'
import { useLayout } from '../../store/layout'
import { AgentAvatar, AGENT_NAMES, Modal } from '../ui'
import { ACTIONS, buildPrompt } from './prompt'
import type { AgentRequest } from './store'
import { Button } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'

type Target = { type: 'term'; id: string } | { type: 'new'; agent: AgentId }
const TARGET_KEY = 'skribly.code.agentTarget'
const GOTO_KEY = 'skribly.code.agentGoto'

const load = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
const save = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

export const STATUS: Record<string, string> = {
  starting: 'startuje',
  working: 'pracuje',
  blocked: 'czeka na decyzję',
  done: 'skończył',
  idle: 'gotowy',
  exited: 'zakończony'
}
export const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
export const avatarOf = (t: TerminalInfo): AgentId | 'shell' =>
  t.agent || (t.kind.startsWith('custom:') ? 'shell' : (t.kind as AgentId | 'shell'))

export function liveAgents(terminals: TerminalInfo[], projectId?: string): TerminalInfo[] {
  return terminals
    .filter((t) => !t.hidden && t.status !== 'exited' && (t.kind !== 'shell' || t.agent))
    .toSorted((a, b) => Number(b.projectId === projectId) - Number(a.projectId === projectId))
}

export function AgentSend({ request, onClose }: { request: AgentRequest; onClose: () => void }) {
  const { terminals, agents, settings, projects, projectId } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const live = useMemo(() => liveAgents(terminals, projectId), [terminals, projectId])
  const installed = agents.filter((a) => a.installed)
  const [question, setQuestion] = useState('')
  const [edited, setEdited] = useState<string | null>(null)
  const [goto, setGoto] = useState(load(GOTO_KEY, false))
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState<Target | undefined>(() => {
    const saved = load<Target | null>(TARGET_KEY, null)
    if (saved?.type === 'term' && live.some((t) => t.id === saved.id)) return saved
    if (saved?.type === 'new' && installed.some((a) => a.id === saved.agent)) return saved
    const same = live.find((t) => t.projectId === projectId)
    if (same) return { type: 'term', id: same.id }
    const def = installed.find((a) => a.id === settings?.defaultAgent) || installed[0]
    return def ? { type: 'new', agent: def.id } : live[0] ? { type: 'term', id: live[0].id } : undefined
  })
  const ask = useRef<HTMLTextAreaElement>(null)
  const label = ACTIONS.find((a) => a.id === request.action)?.label || 'Agent'
  const generated = buildPrompt({ ...request, question })
  const prompt = edited ?? generated
  const range = request.wholeFile
    ? request.path
    : `${request.path}:${request.startLine === request.endLine ? request.startLine : `${request.startLine}-${request.endLine}`}`

  useEffect(() => {
    if (request.action === 'ask') ask.current?.focus()
  }, [request.action])

  const send = () =>
    attempt(async () => {
      if (!target || !prompt.trim() || !project) return
      if (request.action === 'ask' && !question.trim() && edited === null) return ask.current?.focus()
      if (!(await mayHandOver(prompt))) return
      setBusy(true)
      try {
        save(TARGET_KEY, target)
        save(GOTO_KEY, goto)
        if (target.type === 'term') {
          const t = live.find((x) => x.id === target.id)
          if (!t) throw new Error('Ta sesja została zamknięta — wybierz inną.')
          await api.termBroadcast([t.id], prompt)
          useApp.getState().toast('ok', `Wysłano do ${t.name ? `@${t.name}` : t.title}.`)
          if (goto) useApp.getState().set({ view: 'agents', focusTerminal: t.id })
        } else {
          const t = await api.termCreate({ kind: target.agent, cwd: project.path, projectId: project.id, prompt })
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

  const pick = (t: Target) => setTarget(t)
  const isOn = (t: Target) =>
    !!target &&
    target.type === t.type &&
    (t.type === 'term'
      ? target.type === 'term' && target.id === t.id
      : target.type === 'new' && target.agent === t.agent)

  return (
    <Modal
      title={
        <>
          <Bot size={16} style={{ verticalAlign: -2 }} /> {label}
        </>
      }
      onClose={onClose}
      wide
      footer={
        <>
          {target?.type === 'term' && (
            <Checkbox className="small" style={{ marginInlineEnd: 'auto' }} isSelected={goto} onChange={setGoto}>
              Przejdź do agenta po wysłaniu
            </Checkbox>
          )}
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!target || busy || !prompt.trim()} onPress={() => void send()}>
            <Send /> Wyślij <kbd>{formatShortcut('mod+enter')}</kbd>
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
        <div className="small muted">
          Fragment: <code>{range}</code>{' '}
          {request.dirty && <span className="badge warn">niezapisane zmiany — kod trafi w poleceniu</span>}
        </div>
        {request.action === 'ask' && (
          <textarea
            ref={ask}
            className="sk-textarea"
            rows={3}
            placeholder="O co zapytać agenta? (np. „Dlaczego ta funkcja zwraca null przy pustej liście?”)"
            value={question}
            onChange={(e) => (setQuestion(e.target.value), setEdited(null))}
          />
        )}
        <label className="field">
          <span>
            Polecenie{' '}
            {edited !== null && (
              <Button variant="ghost" size="sm" style={{ height: 18 }} onPress={() => setEdited(null)}>
                przywróć
              </Button>
            )}
          </span>
          <textarea
            className="sk-textarea sk-textarea--mono"
            rows={Math.min(14, Math.max(4, prompt.split('\n').length + 1))}
            value={prompt}
            onChange={(e) => setEdited(e.target.value)}
            style={{ fontSize: 12 }}
          />
        </label>
        <div className="field">
          <span>Do kogo</span>
          <div className="list agent-targets" role="radiogroup">
            {live.map((t) => (
              <div
                key={t.id}
                role="radio"
                aria-checked={isOn({ type: 'term', id: t.id })}
                tabIndex={0}
                className={`list-item ${isOn({ type: 'term', id: t.id }) ? 'active' : ''}`}
                onClick={() => pick({ type: 'term', id: t.id })}
                onKeyDown={(e) =>
                  (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick({ type: 'term', id: t.id }))
                }
              >
                <AgentAvatar id={avatarOf(t)} size={18} />
                <span className="grow ellipsis">
                  {t.name ? `@${t.name} · ` : ''}
                  {t.title}
                </span>
                <span className="meta">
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
                onClick={() => pick({ type: 'new', agent: a.id })}
                onKeyDown={(e) =>
                  (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick({ type: 'new', agent: a.id }))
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
                Brak zainstalowanych agentów — zobacz Ustawienia → Agenci.
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
