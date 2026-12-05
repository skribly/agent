/*
 * The two dialogs behind the buttons of an MCP server row: the health check and the copy of one entry to another
 * agent. The check first shows what would be started (the command or the address, never a secret value) and runs only
 * after the button is pressed; the result says how long the first answer took and which tools came back, or why not.
 * The copy shows the one entry that would be written and the file that gets a backup, and writes after a confirmation.
 * Everything works from the keyboard: buttons and selects are native and Escape closes the dialog.
 */
import { Activity, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { McpAgent, McpCopyPreview, McpPlan, McpServer, McpTestResult, PluginScope } from '@shared/types'
import { AGENT_NAMES, Modal, Spinner } from './ui'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { Select } from '@skribly/ui/forms'

const BLOCKED: Record<NonNullable<McpPlan['blocked']>, string> = {
  disabled: 'Serwer jest wyłączony. Włącz go, żeby go sprawdzić.',
  missing: 'Konfiguracja tego serwera zniknęła z pliku.',
  'network-off':
    'Serwer ma adres zdalny, a połączenia sieciowe aplikacji są wyłączone (Ustawienia → Prywatność i sieć). Niczego nie wysłano.'
}

const FAILED: Record<NonNullable<McpTestResult['reason']>, string> = {
  ...BLOCKED,
  timeout: 'Serwer nie odpowiedział w limicie czasu.',
  exit: 'Serwer zakończył działanie, zanim odpowiedział.',
  garbage: 'Serwer wypisuje coś, co nie jest wiadomością MCP (JSON-RPC).',
  'not-found': 'Nie znaleziono polecenia serwera.',
  auth: 'Serwer wymaga logowania albo tokenu.',
  error: 'Serwer nie odpowiedział poprawnie.'
}

export const testBadge = (r?: McpTestResult) =>
  r ? (
    <span className={`badge ${r.ok ? 'ok' : r.reason === 'network-off' ? 'warn' : 'danger'}`}>
      {r.ok ? `${r.ms} ms · ${r.tools.length}` : 'błąd'}
    </span>
  ) : null

export function McpTestButton({ onClick, name }: { onClick: () => void; name: string }) {
  return (
    <IconButton
      label={`Sprawdź serwer ${name}`}
      size="sm"

      onPress={onClick}
    >
      <Activity />
    </IconButton>
  )
}

export function McpCopyButton({ onClick, name }: { onClick: () => void; name: string }) {
  return (
    <IconButton
      label={`Skopiuj serwer ${name} do innego agenta`}
      size="sm"

      onPress={onClick}
    >
      <Copy />
    </IconButton>
  )
}

export function McpTestDialog({
  server,
  projectId,
  onClose,
  onResult
}: {
  server: McpServer
  projectId?: string
  onClose: () => void
  onResult: (r: McpTestResult) => void
}) {
  const [plan, setPlan] = useState<McpPlan>()
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<McpTestResult>()
  useEffect(() => {
    void api
      .mcpPlan({ server, projectId })
      .then(setPlan)
      .catch((e) => useApp.getState().toast('error', (e as Error).message))
  }, [server, projectId])
  const run = async () => {
    setRunning(true)
    try {
      const r = await api.mcpTest({ server, projectId })
      setResult(r)
      onResult(r)
    } catch (e) {
      useApp.getState().toast('error', (e as Error).message)
    } finally {
      setRunning(false)
    }
  }
  return (
    <Modal
      wide
      title={`Sprawdź serwer ${server.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            {result ? 'Zamknij' : 'Anuluj'}
          </Button>
          {!result && (
            <Button isDisabled={!plan || Boolean(plan.blocked) || running} onPress={() => void run()}>
              {running ? <Spinner /> : <Activity />} Uruchom test
            </Button>
          )}
        </>
      }
    >
      {!plan && <Spinner />}
      {plan && (
        <div className="col" style={{ gap: 10 }}>
          <p className="muted">
            {plan.command
              ? 'Test uruchomi ten program tak, jak zrobiłby to agent, przywita się z nim, poprosi o listę narzędzi i zatrzyma go. Limit czasu: 20 sekund.'
              : 'Test wyśle do tego serwera powitanie i prośbę o listę narzędzi. Limit czasu: 20 sekund.'}
          </p>
          {plan.command && (
            <div>
              <div className="tiny muted">Polecenie</div>
              <pre className="card" style={{ padding: 8, whiteSpace: 'pre-wrap', margin: 0 }}>
                {plan.command}
              </pre>
              <div className="tiny muted">Katalog</div>
              <code>{plan.cwd}</code>
            </div>
          )}
          {plan.url && (
            <div>
              <div className="tiny muted">Adres</div>
              <pre className="card" style={{ padding: 8, whiteSpace: 'pre-wrap', margin: 0 }}>
                {plan.url}
              </pre>
            </div>
          )}
          {(plan.envNames.length > 0 || plan.headerNames.length > 0) && (
            <p className="small muted">
              Z konfiguracji pójdą zmienne i nagłówki: <code>{[...plan.envNames, ...plan.headerNames].join(', ')}</code>
              . Ich wartości nie są nigdzie pokazywane ani zapisywane.
            </p>
          )}
          {plan.blocked && <output className="badge warn">{BLOCKED[plan.blocked]}</output>}
          {running && (
            <output style={{ display: 'block' }}>
              <Spinner /> Trwa test…
            </output>
          )}
          {result && (
            <output aria-live="polite" className="col" style={{ gap: 6 }}>
              {result.ok ? (
                <>
                  <p>
                    <span className="badge ok">działa</span> Odpowiedź po <strong>{result.ms} ms</strong>,{' '}
                    <strong>{result.tools.length}</strong> narzędzi
                    {result.serverName
                      ? ` (${result.serverName}${result.serverVersion ? ` ${result.serverVersion}` : ''})`
                      : ''}
                    .
                  </p>
                  {result.tools.length > 0 && (
                    <div className="tiny muted" style={{ fontFamily: 'var(--mono)' }}>
                      {result.tools.slice(0, 40).join(', ')}
                      {result.tools.length > 40 ? ' …' : ''}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>
                    <span className={`badge ${result.reason === 'network-off' ? 'warn' : 'danger'}`}>błąd</span>{' '}
                    {FAILED[result.reason || 'error']}
                  </p>
                  {result.detail && (
                    <div className="tiny muted" style={{ fontFamily: 'var(--mono)' }}>
                      {result.detail}
                    </div>
                  )}
                </>
              )}
            </output>
          )}
        </div>
      )}
    </Modal>
  )
}

const AGENTS: McpAgent[] = ['claude', 'codex', 'cursor', 'gemini']
const SCOPES: Array<[PluginScope, string]> = [
  ['user', 'wszędzie'],
  ['project', 'projekt (repo)'],
  ['local', 'projekt (tylko ja)']
]

export function McpCopyDialog({
  server,
  projectId,
  onClose,
  onDone
}: {
  server: McpServer
  projectId?: string
  onClose: () => void
  onDone: () => void
}) {
  const [toAgent, setToAgent] = useState<McpAgent>(AGENTS.find((a) => a !== server.agent) || 'codex')
  const [toScope, setToScope] = useState<PluginScope>('user')
  const [preview, setPreview] = useState<McpCopyPreview>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const scope: PluginScope = toAgent === 'codex' ? 'user' : toScope
  useEffect(() => {
    setPreview(undefined)
    setProblem('')
    let live = true
    api
      .mcpCopyPreview({ server, toAgent, toScope: scope, projectId })
      .then((p) => live && setPreview(p))
      .catch((e) => live && setProblem((e as Error).message))
    return () => {
      live = false
    }
  }, [server, toAgent, scope, projectId])
  const write = () =>
    attempt(async () => {
      setBusy(true)
      try {
        const done = await api.mcpCopyApply({ server, toAgent, toScope: scope, projectId })
        useApp
          .getState()
          .toast('ok', `Zapisano ${server.name} w ${done.file}${done.backup ? `\nKopia pliku: ${done.backup}` : ''}`)
        onDone()
        onClose()
      } finally {
        setBusy(false)
      }
    })
  return (
    <Modal
      wide
      title={`Skopiuj serwer ${server.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!preview || preview.exists || busy} onPress={() => void write()}>
            {busy ? <Spinner /> : <Copy />} Zapisz ten wpis
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 10 }}>
          <Select
            label="Do agenta"
            items={AGENTS.map((a) => ({ id: a, label: AGENT_NAMES[a] }))}
            selectedKey={toAgent}
            onSelectionChange={(k) => setToAgent(String(k) as McpAgent)}
          />
          <Select
            label="Zakres"
            items={SCOPES.filter(([s]) => toAgent === 'claude' || s !== 'local').map(([s, label]) => ({
              id: s,
              label
            }))}
            selectedKey={scope}
            isDisabled={toAgent === 'codex'}
            onSelectionChange={(k) => setToScope(String(k) as PluginScope)}
          />
        </div>
        {!preview && !problem && <Spinner />}
        {problem && <output className="badge warn">{problem}</output>}
        {preview && (
          <output className="col" style={{ gap: 6 }}>
            <div className="tiny muted">Plik, do którego trafi jeden wpis</div>
            <code>{preview.file}</code>
            <div className="tiny muted">Wpis (wartości zmiennych i nagłówków są ukryte)</div>
            <pre className="card" style={{ padding: 8, margin: 0, whiteSpace: 'pre-wrap' }}>
              {preview.entry}
            </pre>
            {preview.exists ? (
              <p className="badge warn">
                Ten agent ma już serwer o tej nazwie w tym zakresie. Nic nie zostanie zmienione.
              </p>
            ) : (
              <p className="small muted">
                Przed zapisem Skribly odłoży kopię pliku obok niego (<code>{preview.backup}</code>). Inne wpisy zostają
                bez zmian. Wartości zmiennych przejdą do nowego wpisu tak, jak są w konfiguracji źródłowej.
              </p>
            )}
          </output>
        )}
      </div>
    </Modal>
  )
}
