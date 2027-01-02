/*
 * This component renders the privacy sheet in Settings: the switch "no network calls by the app", the per-agent
 * answers for reading history files, and the lists of network calls, folders and local ports. The lists come from
 * src/shared/privacy.ts, the same data that test/network-calls.test.ts checks against the code of the main process.
 * Above them, the 90-day ledger lists the calls the app let out or the switch stopped, kept on disk for 90 days, read
 * on demand and exported as JSON or CSV.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { HISTORY_AGENTS } from '@shared/history'
import {
  FOLDER_USES,
  LOCAL_LISTENERS,
  NETWORK_CALLS,
  UNREACHED_BY_SWITCH,
  type FolderUse,
  type NetworkLedgerEntry
} from '@shared/privacy'
import type { HistoryConsent } from '@shared/history-consent'
import type { Settings } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { tr } from '../i18n'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { SettingsTabs } from './SettingsTabs'
import { Switch } from './ui'

const ACCESS: Record<FolderUse['access'], string> = {
  read: 'tylko odczyt',
  write: 'zapis',
  'read-write': 'odczyt i zapis',
  start: 'tylko start panelu'
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="small" style={{ display: 'grid', gridTemplateColumns: '84px 1fr', gap: 8 }}>
    <span className="muted">{label}</span>
    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children}</span>
  </div>
)

const Entry = ({ title, badges, children }: { title: string; badges?: ReactNode; children: ReactNode }) => (
  <li className="card col" style={{ gap: 6, listStyle: 'none' }}>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <strong>{title}</strong>
      {badges}
    </div>
    {children}
  </li>
)

const List = ({ children }: { children: ReactNode }) => (
  <ul className="col" style={{ gap: 8, padding: 0, margin: 0 }}>
    {children}
  </ul>
)

const consentLabel = (value: boolean | undefined): string =>
  value === true ? 'Zgoda dana' : value === false ? 'Zgoda odmówiona' : 'Jeszcze nie pytano'

function HistoryConsentList({ settings }: { settings: Settings }) {
  const { saveSettings } = useApp()
  const agents = useApp((s) => s.agents)
  const consent = settings.historyConsent ?? {}
  const save = (id: (typeof HISTORY_AGENTS)[number], allowed: boolean) => {
    const historyConsent: HistoryConsent = { ...consent, [id]: allowed }
    void attempt(() => saveSettings({ historyConsent }))
  }
  return (
    <List>
      {HISTORY_AGENTS.map((id) => {
        const name = agents.find((a) => a.id === id)?.name || id
        const value = consent[id]
        return (
          <li key={id} className="card row" style={{ gap: 8, flexWrap: 'wrap', listStyle: 'none' }}>
            <strong>{name}</strong>
            <span className="badge">{consentLabel(value)}</span>
            <span className="grow" />
            <Button
              variant={value === true ? 'ghost' : 'outline'}
              size="sm"
              aria-label={`${tr(value === true ? 'Cofnij zgodę' : 'Zezwól')}: ${name}`}
              onPress={() => save(id, value !== true)}
            >
              {value === true ? 'Cofnij zgodę' : 'Zezwól'}
            </Button>
          </li>
        )
      })}
    </List>
  )
}

function NetworkLedger() {
  const [entries, setEntries] = useState<NetworkLedgerEntry[] | undefined>()
  const toast = useApp((s) => s.toast)
  const load = () => void attempt(async () => setEntries(await api.networkLedger()))
  const exportAs = (format: 'json' | 'csv') =>
    void attempt(async () => {
      const saved = await api.networkLedgerExport(format)
      if (saved) toast('info', `Zapisano rejestr sieciowy: ${saved}`)
    })
  useEffect(load, [])
  return (
    <>
      <div className="row" style={{ margin: '0 0 8px', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 14 }}>Rejestr połączeń (90 dni)</h2>
        <div className="row" style={{ gap: 6 }}>
          <Button variant="outline" size="sm" onPress={() => exportAs('json')}>
            Eksportuj JSON
          </Button>
          <Button variant="outline" size="sm" onPress={() => exportAs('csv')}>
            Eksportuj CSV
          </Button>
          <Button variant="outline" size="sm" onPress={load}>
            Odśwież
          </Button>
        </div>
      </div>
      <p className="small muted" style={{ margin: '0 0 8px' }}>
        Każde połączenie wychodzące, które aplikacja wysłała albo które zatrzymał przełącznik, zapisane lokalnie na 90
        dni z hostem, liczbą bajtów, czasem i opcjonalnym zadaniem lub panelem. Adresy localhost są pominięte.
      </p>
      {entries && !entries.length ? (
        <p className="small muted">W ostatnich 90 dniach nie było jeszcze żadnych połączeń wychodzących.</p>
      ) : (
        <List>
          {(entries ?? []).map((e) => {
            const call = NETWORK_CALLS.find((c) => c.id === e.id)
            return (
              <Entry
                key={`${e.id}|${e.host}|${e.first}|${e.last}|${e.bytesOut}|${e.bytesIn}`}
                title={call?.title ?? e.id}
                badges={e.blocked ? <span className="badge warn">zatrzymane przez przełącznik</span> : undefined}
              >
                <Row label="Dokąd">{e.host || call?.hosts}</Row>
                <Row label="Bajty">{`${e.bytesOut} B wysłane / ${e.bytesIn} B odebrane`}</Row>
                {e.taskId || e.paneId ? (
                  <Row label="Kontekst">{[e.taskId, e.paneId].filter(Boolean).join(' · ')}</Row>
                ) : null}
                <Row label="Kiedy">{ago(new Date(e.last).toISOString())}</Row>
              </Entry>
            )
          })}
        </List>
      )}
    </>
  )
}

export function PrivacySettings({ settings }: { settings: Settings }) {
  const { saveSettings } = useApp()
  const networkOffRequired = useApp((s) => s.policy?.effective.networkOffRequired === true)
  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Prywatność i sieć</h1>
          <p>
            Skribly działa lokalnie i nie wymaga konta. Poniżej jest wszystko, z czym aplikacja łączy się sama i gdzie
            na dysku zagląda poza własnym folderem danych. Listy powstają z tego samego rejestru, który test porównuje z
            kodem, więc nowe połączenie nie może pojawić się bez wpisu tutaj.
          </p>
        </div>
      </div>
      <SettingsTabs
        section="privacy"
        label="Prywatność i sieć"
        panels={{
          protection: (
            <>
              <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }} data-tour="privacy-network">
                <div className="setting">
                  <div className="text">
                    <strong>Ukryj dane prywatne na czas udostępniania ekranu</strong>
                    <span>
                      Zasłania w oknie klucze, tokeny, adresy e-mail, nazwy Twoich kont, kody logowania i linki zdalnego
                      podglądu, także w terminalach. Aplikacja nie wykrywa sama, że ekran jest nagrywany, więc włącz to
                      przed udostępnieniem. Nie działa w podglądzie stron ani na obrazach.
                    </span>
                  </div>
                  <Switch
                    on={settings.maskPrivate}
                    onChange={(maskPrivate) => void attempt(() => saveSettings({ maskPrivate }))}
                    label="Ukryj dane prywatne na czas udostępniania ekranu"
                  />
                </div>
                <div className="setting">
                  <div className="text">
                    <strong>Bez połączeń sieciowych aplikacji</strong>
                    <span>
                      Gdy włączone, aplikacja nie wysyła żadnych zapytań do sieci: każde z poniższych połączeń kończy
                      się spokojnym komunikatem, że sieć jest wyłączona, zanim cokolwiek zostanie wysłane. Adresy
                      localhost zostają otwarte, bo nie opuszczają komputera. Domyślnie wyłączone.
                    </span>
                  </div>
                  <Switch
                    on={networkOffRequired || settings.networkOff}
                    onChange={(networkOff) => !networkOffRequired && void attempt(() => saveSettings({ networkOff }))}
                    disabled={networkOffRequired}
                    label="Bez połączeń sieciowych aplikacji"
                  />
                </div>
                <div className="setting">
                  <div className="text">
                    <strong>Zaufaj magazynowi certyfikatów systemu</strong>
                    <span>
                      Do certyfikatów wbudowanych w aplikację dodaje certyfikaty główne systemu (także firmowe), żeby
                      trackery i serwisy za firmowym VPN albo proxy z inspekcją TLS działały. Certyfikaty są czytane z
                      systemu i trzymane tylko w pamięci; połączenie z niezaufanym certyfikatem nadal jest odrzucane.
                      Panele agentów dostają NODE_USE_SYSTEM_CA=1. Zmiana dotyczy agentów uruchomionych po niej.
                      Domyślnie włączone.
                    </span>
                  </div>
                  <Switch
                    on={settings.systemCertificates !== false}
                    onChange={(systemCertificates) => void attempt(() => saveSettings({ systemCertificates }))}
                    label="Zaufaj magazynowi certyfikatów systemu"
                  />
                </div>
              </div>

              <h2 style={{ margin: '22px 0 8px', fontSize: 14 }}>Czego przełącznik nie obejmuje</h2>
              <List>
                {UNREACHED_BY_SWITCH.map((u) => (
                  <Entry key={u.id} title={u.title}>
                    <div className="small">{u.text}</div>
                  </Entry>
                ))}
              </List>
            </>
          ),
          connections: (
            <>
              <NetworkLedger />

              <h2 style={{ margin: '22px 0 8px', fontSize: 14 }}>Połączenia sieciowe aplikacji</h2>
              <List>
                {NETWORK_CALLS.map((c) => (
                  <Entry
                    key={c.id}
                    title={c.title}
                    badges={c.token ? <span className="badge warn">wysyła token</span> : undefined}
                  >
                    <Row label="Dokąd">{c.hosts}</Row>
                    <Row label="Co">{c.what}</Row>
                    <Row label="Kiedy">{c.when}</Row>
                    <Row label="Po co">{c.why}</Row>
                  </Entry>
                ))}
              </List>

              <h2 style={{ margin: '22px 0 8px', fontSize: 14 }}>Porty lokalne</h2>
              <List>
                {LOCAL_LISTENERS.map((l) => (
                  <Entry key={l.id} title={l.title}>
                    <Row label="Adres">{l.address}</Row>
                    <Row label="Co">{l.what}</Row>
                    <Row label="Kiedy">{l.when}</Row>
                    <Row label="Po co">{l.why}</Row>
                  </Entry>
                ))}
              </List>
            </>
          ),
          files: (
            <>
              <h2 style={{ margin: '0 0 8px', fontSize: 14 }}>Pliki historii agentów</h2>
              <p className="small muted" style={{ margin: '0 0 8px' }}>
                Zanim tablica użycia, szacunek kosztu albo lista sesji pierwszy raz przeczyta pliki historii agenta,
                aplikacja pyta raz o zgodę. Odpowiedź jest zapisana tutaj; możesz ją zmienić.
              </p>
              <HistoryConsentList settings={settings} />
              <div className="card" style={{ padding: '4px 16px', marginTop: 10 }}>
                <div className="setting">
                  <div className="text">
                    <strong>Wczytuj wcześniejsze wiadomości</strong>
                    <span>
                      Gdy otwierasz sesję z historii jako czat, aplikacja czyta koniec jej pliku i pokazuje ostatnie
                      wiadomości Twoje i agenta. Wiadomości zostają w oknie czatu: nie trafiają do sieci ani do logów.
                      Bez tej opcji otwarcie sesji nie czyta jej wiadomości. Domyślnie wyłączone.
                    </span>
                  </div>
                  <Switch
                    on={settings.historyTranscript === true}
                    onChange={(historyTranscript) => void attempt(() => saveSettings({ historyTranscript }))}
                    label="Wczytuj wcześniejsze wiadomości"
                  />
                </div>
              </div>

              <h2 style={{ margin: '22px 0 8px', fontSize: 14 }}>Foldery poza folderem danych aplikacji</h2>
              <List>
                {FOLDER_USES.map((f) => (
                  <Entry key={f.id} title={f.title} badges={<span className="badge">{ACCESS[f.access]}</span>}>
                    <Row label="Gdzie">{f.paths}</Row>
                    <Row label="Co">{f.what}</Row>
                    <Row label="Kiedy">{f.when}</Row>
                    <Row label="Po co">{f.why}</Row>
                  </Entry>
                ))}
              </List>
            </>
          )
        }}
      />
    </>
  )
}
