/*
 * This component renders the agent guard section in Settings: the main switch (off by default), per agent the groups of
 * commands it may run without asking, the read-only list of commands that always ask, a preview of the exact files and
 * entries that will change, and the removal of everything Skribly added. Nothing is written to an agent's files before
 * the person confirms the preview. The Codex card shows only when the experimental switch codexGuard is on or Codex
 * rules written earlier are still in place (src/shared/settings-experimental.ts).
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  DANGER_IDS,
  DANGER_INFO,
  GUARD_AGENTS,
  GUARD_PRESET_INFO,
  type AgentGuardAgentState,
  type AgentGuardDraft,
  type AgentGuardPreview,
  type AgentGuardState,
  type GuardAgent,
  type GuardPreset
} from '@shared/agent-guard'
import type { Settings } from '@shared/types'
import { guardAgentsShown, normalizeExperimental } from '@shared/settings-experimental'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Modal, Spinner, Switch } from './ui'
import { Button } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'

const emptyGroups = (): AgentGuardDraft['groups'] => ({ claude: [], codex: [], opencode: [] })

const sameDraft = (a: AgentGuardDraft, b: AgentGuardDraft): boolean =>
  JSON.stringify([a.agents.toSorted(), GUARD_AGENTS.map((g) => a.groups[g].toSorted())]) ===
  JSON.stringify([b.agents.toSorted(), GUARD_AGENTS.map((g) => b.groups[g].toSorted())])

const draftOf = (state: AgentGuardState): AgentGuardDraft => {
  const groups = emptyGroups()
  for (const a of state.agents) groups[a.id] = a.groups
  return { agents: state.agents.filter((a) => a.installed).map((a) => a.id), groups }
}

const HOOK_TEXT: Record<AgentGuardAgentState['hook'], string> = {
  installed: 'Hak PreToolUse jest zainstalowany (łapie też curl | sh i usuwanie ze skryptów).',
  'node-missing': 'Nie znaleziono node w PATH: zostaną tylko reguły deklaratywne, bez haka.',
  none: 'Hak PreToolUse (curl | sh, usuwanie ze skryptów) zostanie dodany razem z regułami.',
  unsupported: 'Reguły deklaratywne; bez haka.'
}

function Preview({ preview, removing }: { preview: AgentGuardPreview; removing: boolean }) {
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="small muted">
        {removing
          ? 'Skribly usunie tylko wpisy, które sam dodał. Twoje własne reguły zostają bez zmian.'
          : 'Skribly zmieni tylko poniższe pliki. Przed pierwszą zmianą każdego z nich powstaje kopia w folderze danych aplikacji (backups/agent-guard). Twoje własne wpisy nie są zmieniane ani usuwane.'}
      </div>
      {preview.notes.map((n) => (
        <div key={n} className="small" style={{ color: 'var(--warn)' }}>
          {n}
        </div>
      ))}
      {preview.files.length === 0 && <div className="small muted">Nic się nie zmieni.</div>}
      {preview.files.map((f) => (
        <div key={f.agent} className="card col" style={{ gap: 6 }}>
          <strong>{f.name}</strong>
          <code className="small" style={{ overflowWrap: 'anywhere' }}>
            {f.file}
          </code>
          <div className="small muted">
            {f.deleteFile ? (
              'Plik zostanie usunięty (utworzył go Skribly i nic poza jego wpisami w nim nie ma).'
            ) : f.exists ? (
              <>Plik istnieje i zostanie uzupełniony.{f.backup ? ' Wcześniej powstanie jego kopia.' : ''}</>
            ) : (
              'Pliku nie ma, Skribly go utworzy.'
            )}
          </div>
          {f.extraFiles.map((x) => (
            <div key={x} className="small muted">
              Skrypt haka: <code>{x}</code>
            </div>
          ))}
          {f.add.length > 0 && (
            <>
              <div className="small">Dodane wpisy ({f.add.length})</div>
              <pre className="small" style={{ maxHeight: 150, overflow: 'auto', margin: 0 }}>
                {f.add.join('\n')}
              </pre>
            </>
          )}
          {f.remove.length > 0 && (
            <>
              <div className="small">Usunięte wpisy ({f.remove.length})</div>
              <pre className="small" style={{ maxHeight: 150, overflow: 'auto', margin: 0 }}>
                {f.remove.join('\n')}
              </pre>
            </>
          )}
          {f.skipped.length > 0 && (
            <div className="small muted">
              Pominięte, bo masz już własny wpis ({f.skipped.length}): {f.skipped.slice(0, 3).join('; ')}
              {f.skipped.length > 3 ? '…' : ''}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

const Option = ({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) => (
  <div className="setting">
    <div className="text">
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
    {children}
  </div>
)

export function AgentGuardSettings({ settings }: { settings: Settings }) {
  const [state, setState] = useState<AgentGuardState>()
  const [draft, setDraft] = useState<AgentGuardDraft>({
    agents: settings.agentGuard.agents,
    groups: { ...emptyGroups(), ...settings.agentGuard.groups }
  })
  const [dialog, setDialog] = useState<{ preview: AgentGuardPreview; remove: boolean; next: AgentGuardDraft }>()
  const [busy, setBusy] = useState(false)
  const experimental = normalizeExperimental(settings.experimental)

  useEffect(() => {
    void api.agentGuardState().then((s) => {
      setState(s)
      setDraft(draftOf(s))
      return s
    })
  }, [])

  const applied = state ? draftOf(state) : { agents: [], groups: emptyGroups() }
  const guardRequired = useApp((s) => s.policy?.effective.agentGuardRequired === true)
  const on = guardRequired || Boolean(state?.enabled)
  const dirty = on && !sameDraft(draft, applied)

  const review = async (next: AgentGuardDraft, remove: boolean) => {
    const preview = await attempt(() => api.agentGuardPreview(remove ? { agents: [], groups: emptyGroups() } : next))
    if (preview) setDialog({ preview, remove, next })
  }

  const toggleMain = (value: boolean) => {
    if (!value) return void review(draft, true)
    const agents = draft.agents.length
      ? draft.agents
      : (state?.agents.filter((a) => a.agentFound).map((a) => a.id) as GuardAgent[]) || []
    const next = { ...draft, agents }
    setDraft(next)
    void review(next, false)
  }

  const confirm = async () => {
    if (!dialog) return
    setBusy(true)
    const result = await attempt(
      () => (dialog.remove ? api.agentGuardRemove() : api.agentGuardApply(dialog.next)),
      dialog.remove ? 'Strażnik wyłączony, wpisy Skribly usunięte.' : 'Zapisano w plikach agentów.'
    )
    setBusy(false)
    if (result) {
      setState(result)
      setDialog(undefined)
    }
  }

  const toggleAgent = (id: GuardAgent, value: boolean) =>
    setDraft({ ...draft, agents: value ? [...new Set([...draft.agents, id])] : draft.agents.filter((a) => a !== id) })
  const toggleGroup = (id: GuardAgent, group: GuardPreset, value: boolean) =>
    setDraft({
      ...draft,
      groups: {
        ...draft.groups,
        [id]: value ? [...new Set([...draft.groups[id], group])] : draft.groups[id].filter((g) => g !== group)
      }
    })

  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Strażnik poleceń agentów</h1>
          <p>
            Zawsze pytaj przed usuwaniem plików, porzucaniem zmian w git, przepisywaniem historii, czyszczeniem baz,
            usuwaniem kontenerów, zabijaniem procesów, publikowaniem pakietów, sudo i uruchamianiem skryptów z sieci.
            Funkcja jest wyłączona i dopóki jej nie włączysz i nie potwierdzisz listy plików, Skribly niczego nie
            zapisuje w konfiguracji agentów.
          </p>
        </div>
      </div>
      <div className="small muted" style={{ marginBottom: 12 }}>
        To siatka bezpieczeństwa robiona w miarę możliwości, nie piaskownica. Pyta przy poleceniach, które rozpoznaje, a
        gdy nie jest pewna, o co chodzi (zmienna zamiast polecenia, alias, pętla), woli zapytać. Nie zastępuje kopii
        zapasowych ani ograniczeń systemu.
      </div>
      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
        <Option
          title="Włącz strażnika"
          text={
            on
              ? 'Włączony. Wyłączenie usuwa dokładnie wpisy, które dodał Skribly.'
              : 'Wyłączony. Włączenie pokaże dokładnie, które pliki i jak się zmienią, i zapyta o zgodę.'
          }
        >
          <Switch on={on} disabled={!state || guardRequired} onChange={toggleMain} label="Strażnik poleceń agentów" />
        </Option>
        {state && !state.nodeAvailable && (
          <div className="small" style={{ color: 'var(--warn)', padding: '8px 0' }}>
            Nie znaleziono polecenia node w PATH. Dla Claude Code zostaną zapisane tylko reguły deklaratywne, bez haka.
          </div>
        )}
      </div>
      {!state ? (
        <Spinner />
      ) : (
        guardAgentsShown(state.agents, experimental).map((a) => {
          const guarded = draft.agents.includes(a.id)
          return (
            <div key={a.id} className="card col" style={{ gap: 8, marginBottom: 14, padding: '12px 16px' }}>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <Checkbox isSelected={guarded} onChange={(v) => toggleAgent(a.id, v)}>
                  <strong>{a.name}</strong>
                </Checkbox>
                {a.experimental && <span className="badge">eksperymentalne</span>}
                {a.installed && <span className="badge">aktywny: {a.entries} wpisów</span>}
                {!a.agentFound && <span className="small muted">nie znaleziono konfiguracji agenta</span>}
              </div>
              <code className="small" style={{ overflowWrap: 'anywhere' }}>
                {a.file}
              </code>
              <div className="small muted">{HOOK_TEXT[a.hook]}</div>
              {a.experimental && (
                <div className="small muted">
                  Format reguł Codexa nie został sprawdzony na zainstalowanym Codeksie. Plik należy w całości do
                  Skribly.
                </div>
              )}
              <div className="small muted">Bez pytania, gdy zaznaczone (groźne polecenia zawsze pytają):</div>
              <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
                {a.presets.map((g) => (
                  <Checkbox
                    key={g}
                    isDisabled={!guarded}
                    isSelected={draft.groups[a.id].includes(g)}
                    onChange={(v) => toggleGroup(a.id, g, v)}
                  >
                    <span className="small" title={GUARD_PRESET_INFO[g].text}>
                      {GUARD_PRESET_INFO[g].title}
                    </span>
                  </Checkbox>
                ))}
              </div>
              {a.id === 'codex' && (
                <div className="small muted">Edycję plików w Codeksie ogranicza sandbox, nie reguły.</div>
              )}
            </div>
          )
        })
      )}
      {state && !experimental.codexGuard && !state.agents.some((a) => a.id === 'codex' && a.installed) && (
        <div className="small muted" style={{ marginBottom: 14 }}>
          Codex: strażnik jest funkcją eksperymentalną. Włącz go w Ustawienia → Eksperymentalne.
        </div>
      )}
      <div className="row" style={{ gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <Button
          isDisabled={!state || (!on && draft.agents.length === 0) || (on && !dirty)}
          onPress={() => void review(draft, false)}
        >
          {on ? 'Podgląd i zastosuj zmiany' : 'Podgląd i włącz'}
        </Button>
        {on && (
          <Button variant="outline" onPress={() => void review(draft, true)}>
            Odinstaluj: usuń wpisy Skribly
          </Button>
        )}
      </div>
      {state && state.unsupported.length > 0 && (
        <div className="small muted" style={{ marginBottom: 14 }}>
          Jeszcze nieobsługiwane: {state.unsupported.join(', ')}.
        </div>
      )}
      <div className="card" style={{ padding: '4px 16px 12px' }}>
        <Option
          title="Zawsze pytają"
          text="Lista tylko do odczytu. Grupy zaznaczone powyżej tego nie zmieniają, także „Wszystko”."
        />
        <ul className="col" style={{ gap: 6, padding: 0, margin: 0, listStyle: 'none' }}>
          {DANGER_IDS.map((id) => (
            <li key={id} className="small">
              <strong>{DANGER_INFO[id].title}</strong> <span className="muted">{DANGER_INFO[id].text}</span>
            </li>
          ))}
        </ul>
      </div>
      {dialog && (
        <Modal
          wide
          title={dialog.remove ? 'Usunąć wpisy Skribly z plików agentów?' : 'Zapisać w plikach agentów?'}
          onClose={() => setDialog(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setDialog(undefined)}>
                Anuluj
              </Button>
              <Button isDisabled={busy} onPress={() => void confirm()}>
                {busy ? <Spinner /> : null} {dialog.remove ? 'Usuń wpisy' : 'Zapisz w plikach'}
              </Button>
            </>
          }
        >
          <Preview preview={dialog.preview} removing={dialog.remove} />
        </Modal>
      )}
    </>
  )
}
