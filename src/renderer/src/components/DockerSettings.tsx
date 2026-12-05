/*
 * This component renders Docker monitoring preferences and daemon connection settings.
 * It configures alerts, Docker contexts, and an optional DOCKER_HOST value.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { DockerAlertKind, DockerContext, Settings } from '@shared/types'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Choice, Switch } from './ui'
import { Button } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'

const CURRENT_CONTEXT = '__current__'

const KINDS: Array<{ id: DockerAlertKind; title: string; text: string }> = [
  {
    id: 'crash',
    title: 'Awaria kontenera',
    text: 'Kontener zakończył się kodem innym niż 0 (bez zatrzymania przez Ciebie).'
  },
  { id: 'oom', title: 'Brak pamięci (OOM)', text: 'Jądro zabiło proces w kontenerze, bo przekroczył limit pamięci.' },
  { id: 'unhealthy', title: 'Nieudany health check', text: 'Kontener przeszedł w stan unhealthy.' },
  { id: 'restart-loop', title: 'Pętla restartów', text: 'Co najmniej 3 restarty w ciągu 2 minut.' }
]

const Option = ({ title, text, children }: { title: string; text?: ReactNode; children: ReactNode }) => (
  <div className="setting">
    <div className="text">
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
    {children}
  </div>
)

export function DockerSettings({ settings }: { settings: Settings }) {
  const { saveSettings, setView } = useApp()
  const docker = settings.docker || { enabled: true, notifyOn: KINDS.map((k) => k.id) }
  const save = (patch: Partial<Settings['docker']>) =>
    void attempt(() => saveSettings({ docker: { ...docker, ...patch } }))
  const [host, setHost] = useState(docker.host || '')
  const [contexts, setContexts] = useState<DockerContext[]>()
  const [seenHost, setSeenHost] = useState(docker.host)
  if (seenHost !== docker.host) {
    setSeenHost(docker.host)
    setHost(docker.host || '')
  }
  useEffect(() => void api.dockerContexts().then(setContexts, () => setContexts([])), [])
  const hostValid = !host.trim() || /^(unix|tcp|ssh|npipe):\/\/\S+$/.test(host.trim())

  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Docker</h1>
          <p>
            Strażnik w tle śledzi zdarzenia Dockera (docker events, a gdy strumień nie działa — docker ps co 15 s) i
            zgłasza problemy z kontenerami powiadomieniem systemowym i w aplikacji.
          </p>
        </div>
        <div className="toolbar">
          <Button variant="outline" onPress={() => setView('docker')}>
            Otwórz widok Docker
          </Button>
        </div>
      </div>
      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
        <Option
          title="Monitorowanie kontenerów"
          text="Wyłączone — Skribly nie uruchamia docker events ani nie odpytuje demona w tle. Widok Docker działa dalej."
        >
          <Switch on={docker.enabled} onChange={(enabled) => save({ enabled })} label="Monitorowanie kontenerów" />
        </Option>
        {KINDS.map((k) => (
          <Option key={k.id} title={`Powiadamiaj: ${k.title.toLowerCase()}`} text={k.text}>
            <Switch
              on={docker.notifyOn.includes(k.id)}
              disabled={!docker.enabled}
              onChange={(v) =>
                save({
                  notifyOn: v ? [...new Set([...docker.notifyOn, k.id])] : docker.notifyOn.filter((x) => x !== k.id)
                })
              }
              label={k.title}
            />
          </Option>
        ))}
        {!settings.notifications && (
          <div className="small" style={{ color: 'var(--warn)', padding: '8px 0' }}>
            Powiadomienia systemowe są wyłączone w „Edytor i powiadomienia” — alerty pojawią się tylko w aplikacji.
          </div>
        )}
      </div>
      <div className="card" style={{ padding: '4px 16px' }}>
        <Option
          title="Kontekst"
          text="Kontekst z docker context ls, z którym rozmawia Skribly (Docker Desktop, OrbStack, colima, zdalny serwer). Nie zmienia kontekstu w Twoim terminalu."
        >
          <Choice
            label="Kontekst Dockera"
            value={docker.context || CURRENT_CONTEXT}
            disabled={Boolean(docker.host)}
            onChange={(value) => save({ context: value === CURRENT_CONTEXT ? undefined : value })}
            options={[
              { value: CURRENT_CONTEXT, label: 'bieżący kontekst Dockera' },
              ...(contexts || [])
                .filter((c) => c.name !== CURRENT_CONTEXT)
                .map((c) => ({ value: c.name, label: c.name, description: c.endpoint }))
            ]}
          />
        </Option>
        <Option
          title="DOCKER_HOST"
          text="Adres demona, np. unix:///var/run/docker.sock, tcp://192.168.1.10:2376 albo ssh://user@serwer. Ma pierwszeństwo przed kontekstem."
        >
          <div className="row">
            <Input
              style={{ width: 280, fontFamily: 'var(--mono)', fontSize: 12 }}
              value={host}
              placeholder="(z kontekstu)"
              onChange={(e) => setHost(e.target.value)}
              spellCheck={false}
            />
            <Button
              variant="outline"
              size="sm"
              isDisabled={!hostValid || host.trim() === (docker.host || '')}
              onPress={() => save({ host: host.trim() || undefined })}
            >
              Zapisz
            </Button>
          </div>
        </Option>
        {!hostValid && (
          <div className="small" style={{ color: 'var(--danger)', paddingBottom: 8 }}>
            Adres musi zaczynać się od unix://, tcp://, ssh:// albo npipe://.
          </div>
        )}
      </div>
    </>
  )
}
