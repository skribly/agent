/*
 * Settings → ACP Registry: lists the agents of the official Agent Client Protocol registry (fetched through the main
 * process only when this page opens, honouring the "no network calls" switch) with their name, version, description,
 * repository link and the registry's install instructions as read-only text. Install asks first: a confirmation shows
 * the exact package install command (npm install -g or uv tool install, built in the main process from the validated
 * package name), and only the confirmation starts it, in the install terminal of Install.tsx, by the agent's id and the
 * command it showed, which the main process must resolve to the same text. A binary distribution has no install button,
 * because its archive is never downloaded. A filter narrows the list.
 */
import { Download, ExternalLink, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AcpRegistryEntry } from '@shared/acp-registry'
import { api } from '../lib/api'
import { tr } from '../i18n/current'
import { Modal, Spinner } from './ui'
import { runInstall } from './Install'
import { Button } from '@skribly/ui/actions'
import { SearchField } from '@skribly/ui/forms'

export function AcpRegistrySettings() {
  const [agents, setAgents] = useState<AcpRegistryEntry[]>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [ask, setAsk] = useState<AcpRegistryEntry>()

  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    api
      .acpRegistryList(attempt > 0)
      .then((list) => {
        if (live) {
          setAgents(list)
          setError('')
        }
        return list
      })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [attempt])
  const load = () => {
    setLoading(true)
    setAttempt((n) => n + 1)
  }

  const q = query.trim().toLowerCase()
  const shown = (agents ?? []).filter(
    (a) => !q || [a.id, a.name, a.description].some((text) => text.toLowerCase().includes(q))
  )

  return (
    <div data-section="acp">
      <h2 id="acp-registry-title">Rejestr agentów ACP</h2>
      <p className="muted small" style={{ marginBottom: 10 }}>
        Agenci z oficjalnego rejestru Agent Client Protocol. Instrukcja instalacji jest tylko tekstem do odczytu.
        Skribly instaluje agenta dopiero po Twoim potwierdzeniu, a archiwów wydań binarnych nigdy nie pobiera.
      </p>
      <div className="row" style={{ gap: 8, marginBottom: 10 }}>
        <SearchField
          className="grow"
          aria-label="Szukaj agenta w rejestrze"
          placeholder="Szukaj agenta"
          value={query}
          onChange={setQuery}
        />
        <Button variant="outline" size="sm" isDisabled={loading} onPress={load}>
          <RefreshCw /> Odśwież
        </Button>
      </div>
      {loading && !agents ? (
        <Spinner />
      ) : error ? (
        <p role="alert" className="small">
          Nie udało się pobrać rejestru agentów ACP: {error}
        </p>
      ) : shown.length === 0 ? (
        <p className="muted small">Brak agentów do pokazania.</p>
      ) : (
        <div className="card" style={{ padding: 0 }} data-testid="acp-registry-list">
          {shown.map((a) => (
            <div key={a.id} className="plugin-row" style={{ alignItems: 'flex-start' }} data-agent={a.id}>
              <div className="grow col" style={{ gap: 4, minWidth: 0 }}>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <strong>{a.name}</strong>
                  <span className="badge">{a.version}</span>
                  <code className="tiny muted">{a.id}</code>
                </div>
                {a.description && <div className="small muted">{a.description}</div>}
                {a.installCommandText ? (
                  <div className="col" style={{ gap: 2 }}>
                    <span className="tiny muted">Instalacja (tylko tekst)</span>
                    <code className="output-box" data-testid="acp-install-text">
                      {a.installCommandText}
                    </code>
                  </div>
                ) : (
                  <span className="tiny muted">Rejestr nie podaje instrukcji instalacji.</span>
                )}
              </div>
              <div className="row" style={{ gap: 6 }}>
                {a.repository && (
                  <Button variant="ghost" size="sm" onPress={() => void api.openExternal(a.repository ?? '')}>
                    <ExternalLink /> Repozytorium
                  </Button>
                )}
                {a.installCommand && (
                  <Button variant="outline" size="sm" onPress={() => setAsk(a)}>
                    <Download /> Zainstaluj
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {ask && (
        <Modal
          title={tr(`Zainstalować ${ask.name}?`)}
          onClose={() => setAsk(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setAsk(undefined)}>
                Anuluj
              </Button>
              <Button
                onPress={() => {
                  const { id, installCommand } = ask
                  setAsk(undefined)
                  void runInstall(`acp:${id}`, undefined, installCommand)
                }}
              >
                Zainstaluj
              </Button>
            </>
          }
        >
          <p>
            Skribly uruchomi to polecenie w swoim terminalu instalacji. Pakiet pochodzi z rejestru ACP, więc sprawdź je
            przed potwierdzeniem:
          </p>
          <pre className="install-cmd">
            <code>{ask.installCommand}</code>
          </pre>
          {ask.installCommandText && (
            <p className="small muted">
              Instrukcja z rejestru (tylko tekst): <code>{ask.installCommandText}</code>
            </p>
          )}
        </Modal>
      )}
    </div>
  )
}
