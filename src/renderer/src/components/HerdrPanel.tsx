/*
 * Tab of the Agents view that lists the workspaces and agents of Herdr with their states. It reads Herdr through the
 * main process every few seconds, only while it is mounted and the window is visible, and offers focus and a prompt.
 */
import { Crosshair, Send, Server } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { HerdrSnapshot, HerdrState } from '@shared/types'
import { api } from '../lib/api'
import { plural } from '../lib/format'
import { attempt } from '../store/app'
import { AgentAvatar, Empty, Spinner } from './ui'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Input } from '@skribly/ui/forms'

export const HERDR_POLL_MS = 4000

export const HERDR_LABEL: Record<HerdrState, string> = {
  working: 'pracuje',
  blocked: 'czeka na osobę',
  done: 'skończył',
  idle: 'gotowy',
  unknown: 'nieznany'
}

const KNOWN_KINDS = new Set([
  'claude',
  'codex',
  'cursor',
  'gemini',
  'opencode',
  'aider',
  'copilot',
  'amp',
  'droid',
  'qwen',
  'goose',
  'crush',
  'kimi'
])

function Chip({ state }: { state: HerdrState }) {
  return (
    <span className={`state s-${state}`}>
      <span className={`status-dot ${state}`} /> {HERDR_LABEL[state]}
    </span>
  )
}

function AgentRow({
  paneId,
  name,
  kind,
  state,
  cwd
}: {
  paneId: string
  name: string
  kind: string
  state: HerdrState
  cwd: string
}) {
  const [text, setText] = useState('')
  const send = () => {
    const body = text.trim()
    if (!body) return
    void attempt(async () => {
      await api.herdrPrompt(paneId, body)
      setText('')
    }, 'Wysłano polecenie do agenta.')
  }
  return (
    <div className="column" style={{ gap: 6, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        {KNOWN_KINDS.has(kind) ? <AgentAvatar id={kind as never} size={16} /> : <span className="status-dot" />}
        <strong className="ellipsis">{name}</strong>
        <span className="tiny muted ellipsis grow" title={cwd}>
          {cwd}
        </span>
        <Chip state={state} />
        <Tooltip content="Pokaż w Herdr">
          <IconButton
            label="Pokaż agenta w Herdr"
            tooltip={false}
            size="sm"

            onPress={() => void attempt(() => api.herdrFocus('agent', paneId))}
          >
            <Crosshair />
          </IconButton>
        </Tooltip>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <Input
          className="grow"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Wyślij polecenie do agenta…"
          aria-label={`Polecenie dla agenta ${name}`}
          onKeyDown={(e) => e.key === 'Enter' && send()}
        />
        <Button variant="outline" size="sm" isDisabled={!text.trim()} onPress={send} aria-label="Wyślij polecenie">
          <Send />
        </Button>
      </div>
    </div>
  )
}

export function HerdrPanel() {
  const [snap, setSnap] = useState<HerdrSnapshot>()
  const [error, setError] = useState('')
  const busy = useRef(false)

  const load = useCallback(async () => {
    if (busy.current || document.hidden) return
    busy.current = true
    try {
      setSnap(await api.herdrSnapshot())
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      busy.current = false
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), HERDR_POLL_MS)
    const onVisible = () => void load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  let body: React.ReactNode
  if (!snap)
    body = error ? (
      <Empty icon={<Server />} title="Nie udało się odczytać Herdr" text={error} />
    ) : (
      <div className="empty">
        <Spinner />
      </div>
    )
  else if (snap.status === 'missing')
    body = <Empty icon={<Server />} title="Brak Herdr" text="Herdr nie jest zainstalowany na tym komputerze." />
  else if (snap.status === 'stopped')
    body = (
      <Empty
        icon={<Server />}
        title="Herdr nie działa"
        text="Serwer Herdr nie działa. Uruchom Herdr w terminalu, a lista pojawi się tutaj."
      />
    )
  else if (!snap.workspaces.length)
    body = <Empty icon={<Server />} title="Herdr nie ma jeszcze żadnych obszarów roboczych." />
  else
    body = (
      <>
        {error && <p className="muted small">{error}</p>}
        {snap.workspaces.map((w) => (
          <section key={w.id} className="card" style={{ padding: 12 }} aria-label={w.label}>
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              {!!w.number && <span className="badge">{w.number}</span>}
              <strong className="grow ellipsis">{w.label}</strong>
              <span className="tiny muted">{plural(w.agents.length, 'agent', 'agenty', 'agentów')}</span>
              <Chip state={w.state} />
              <Tooltip content="Pokaż w Herdr">
                <IconButton
                  label={`Pokaż obszar ${w.label} w Herdr`}
                  tooltip={false}
                  size="sm"

                  onPress={() => void attempt(() => api.herdrFocus('workspace', w.id))}
                >
                  <Crosshair />
                </IconButton>
              </Tooltip>
            </div>
            {w.agents.map((a) => (
              <AgentRow key={a.paneId} {...a} />
            ))}
          </section>
        ))}
      </>
    )

  return (
    <section className="side-sheet" aria-labelledby="herdr-title">
      <div className="row inbox-head">
        <h2 id="herdr-title" className="grow">
          Herdr
        </h2>
        <span className="muted small inbox-hint">
          Obszary robocze i agenci z Herdr. Lista odświeża się co kilka sekund, tylko gdy ta karta jest widoczna.
        </span>
      </div>
      {body}
    </section>
  )
}
