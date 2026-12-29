/*
 * The body and the composer of an ACP session pane in the Agents layout (W3-A-T15): the transcript of the person's
 * prompts, the agent's messages, its tool calls with their status and notes, the agent's current plan beside them, and
 * a composer that sends the next prompt through acpPrompt (a prompt sent while the agent works waits in the main
 * process until the turn ends). The transcript is read again whenever the main process reports a change for this pane.
 * Files dropped on the row of the session in the sidebar leave their paths in the prompt (lib/session-drop.ts).
 * The pane header, the state chip and the approval bar are the same as for a PTY pane (views/Agents.tsx).
 */
import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import type { AcpRegistryChoice, AcpTranscript } from '@shared/acp-pane'
import { draftWithPath } from '@shared/large-attachment'
import type { TerminalInfo } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { Select, Textarea } from '@skribly/ui/forms'
import { api, on } from '../lib/api'
import { attempt } from '../store/app'
import { useWaitingFiles } from '../store/composer-files'
import { mayHandOver } from '../store/hand-over'
import { tr } from '../i18n'

const PLAN_MARK: Record<string, string> = { completed: '✓', in_progress: '›', pending: '·' }

function useTranscript(id: string): AcpTranscript | undefined {
  const [transcript, setTranscript] = useState<AcpTranscript>()
  useEffect(() => {
    let alive = true
    const load = () =>
      api.acpTranscript(id).then(
        (t) => alive && setTranscript(t),
        () => undefined
      )
    void load()
    const off = on('acp:transcript', (changed) => {
      if (changed === id) void load()
    })
    return () => {
      alive = false
      off()
    }
  }, [id])
  return transcript
}

export function AcpPaneBody({ t }: { t: TerminalInfo }) {
  const transcript = useTranscript(t.id)
  const end = useRef<HTMLDivElement>(null)
  const lineCount = transcript?.lines.length ?? 0
  useEffect(() => {
    if (lineCount >= 0) end.current?.scrollIntoView({ block: 'end' })
  }, [lineCount])
  return (
    <div className="acp-pane" style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      <div
        className="acp-transcript"
        role="log"
        aria-live="polite"
        aria-label="Sesja"
        style={{ flex: 1, overflow: 'auto', padding: 8, whiteSpace: 'pre-wrap' }}
      >
        {transcript?.lines.map((line) => (
          <div key={line.id} className={'acp-line acp-' + line.kind} style={{ marginBottom: 6 }}>
            {line.kind === 'tool' && <span className="muted">{tr('Narzędzie')}: </span>}
            <span>{line.text}</span>
            {line.kind === 'tool' && line.status && <span className="tiny muted"> ({line.status})</span>}
          </div>
        ))}
        <div ref={end} />
      </div>
      {transcript && transcript.plan.length > 0 && (
        <ol
          className="acp-plan small"
          aria-label="Plan"
          style={{ width: 220, overflow: 'auto', padding: 8, margin: 0, listStyle: 'none' }}
        >
          {transcript.plan.map((item) => (
            <li key={item.content}>
              <span aria-hidden="true">{PLAN_MARK[item.status] ?? '·'} </span>
              {item.content}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function AcpComposer({ t }: { t: TerminalInfo }) {
  const [text, setText] = useState('')
  const disabled = t.status === 'exited' || t.status === 'starting'
  useWaitingFiles(t.id, (paths) => setText((current) => paths.reduce(draftWithPath, current)))
  const send = () =>
    attempt(async () => {
      const body = text.trim()
      if (!body || !(await mayHandOver(body))) return
      await api.acpPrompt(t.id, body)
      setText('')
    })
  return (
    <form
      className="acp-composer row"
      style={{ gap: 6, padding: 6, alignItems: 'flex-end' }}
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      <Textarea
        label="Wiadomość do"
        placeholder="Wiadomość do"
        rows={2}
        value={text}
        isDisabled={disabled}
        onChange={setText}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void send()
          }
        }}
      />
      <Button type="submit" size="sm" isDisabled={disabled || !text.trim()} aria-label="Wyślij">
        <Send size={13} />
      </Button>
    </form>
  )
}

export function AcpAgentSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [agents, setAgents] = useState<AcpRegistryChoice[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    api.acpRegistry().then(setAgents, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])
  const chosen = agents?.find((a) => a.id === value)
  return (
    <div className="field" style={{ minWidth: 260 }}>
      <Select
        label="Rejestr agentów ACP"
        items={(agents ?? []).map((a) => ({ id: a.id, label: a.name + ' ' + a.version }))}
        selectedKey={value || null}
        onSelectionChange={(k) => onChange(k === null ? '' : String(k))}
        placeholder={agents ? 'Wybierz agenta' : 'Wczytywanie…'}
      />
      {error && (
        <span className="small" role="alert">
          {error}
        </span>
      )}
      {chosen && !chosen.startable && (
        <span className="small muted">
          {tr('Nie udało się uruchomić agenta')}
          {chosen.installCommandText ? ' ' + chosen.installCommandText : ''}
        </span>
      )}
    </div>
  )
}
