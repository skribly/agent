/*
 * The managed policy section in Settings: the effective caps for the open project, the files they come from, and a
 * form that writes only the machine file in the app data directory. A team file in the repository is shown, never
 * rewritten here. A cap from any file cannot be loosened from the other settings.
 */
import { useState } from 'react'
import type { AgentPolicy } from '@shared/agent-policy'
import { PERMISSION_MODES, type PermissionMode } from '@shared/permission-mode'
import { tr } from '../i18n'
import { MODE_LABEL } from './PermissionModePicker'
import { attempt, useApp } from '../store/app'
import { api } from '../lib/api'
import { Choice, Switch } from './ui'
import { Button } from '@skribly/ui/actions'

const NO_LIMIT = 'none'

const SOURCE_LABEL: Record<string, string> = {
  machine: 'Plik maszyny (katalog danych aplikacji)',
  home: 'Plik maszyny (~/.skribly/policy.json)',
  project: 'Plik zespołu w projekcie'
}

const capsOf = (machine?: AgentPolicy): AgentPolicy => ({
  version: 1,
  maxPermissionMode: machine?.maxPermissionMode,
  agentGuardRequired: machine?.agentGuardRequired,
  networkOffRequired: machine?.networkOffRequired,
  denyAutoUpdate: machine?.denyAutoUpdate,
  allowedAgents: machine?.allowedAgents
})

export function PolicySettings() {
  const policy = useApp((s) => s.policy)
  const projectId = useApp((s) => s.projectId)
  const set = useApp((s) => s.set)
  const [draft, setDraft] = useState<AgentPolicy>(() => capsOf(policy?.machine))
  const [agentsText, setAgentsText] = useState(() => (policy?.machine?.allowedAgents || []).join(', '))
  const seen = policy?.machine
  const [seenKey, setSeenKey] = useState(seen)
  if (seen !== seenKey) {
    setSeenKey(seen)
    setDraft(capsOf(seen))
    setAgentsText((seen?.allowedAgents || []).join(', '))
  }
  const effective = policy?.effective
  const save = () =>
    void attempt(async () => {
      const allowed = agentsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const next: AgentPolicy = {
        version: 1,
        maxPermissionMode: draft.maxPermissionMode,
        agentGuardRequired: draft.agentGuardRequired || undefined,
        networkOffRequired: draft.networkOffRequired || undefined,
        denyAutoUpdate: draft.denyAutoUpdate || undefined,
        allowedAgents: allowed.length ? (allowed as AgentPolicy['allowedAgents']) : undefined
      }
      const snapshot = await api.agentPolicySetMachine(next, projectId)
      set({ policy: snapshot })
    }, 'Zapisano politykę maszyny.')

  return (
    <div className="col" style={{ gap: 14, marginBottom: 22 }}>
      <div className="view-head">
        <div className="titles">
          <h1>{tr('Polityka uprawnień')}</h1>
          <p>
            {tr(
              'Plik polityki ogranicza tryby uprawnień i wybrane ustawienia agentów we wszystkich projektach na tej maszynie albo w zespole. Obowiązuje zawsze najściślejszy limit; nie da się go poluzować w innych ustawieniach.'
            )}
          </p>
        </div>
      </div>
      <div className="card col" style={{ gap: 8, padding: 14 }}>
        <strong>{tr('Obowiązujące limity')}</strong>
        {effective?.sources.length ? (
          <ul className="col" style={{ gap: 4, paddingLeft: 18, margin: 0 }}>
            {effective.sources.map((s) => (
              <li key={s.path} className="small">
                {tr(SOURCE_LABEL[s.kind] || s.kind)}: <code>{s.path}</code>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted">
            {tr('Nie wczytano żadnego pliku polityki. Obowiązują Twoje zwykłe ustawienia.')}
          </p>
        )}
        <p className="small">
          {tr('Najwyższy tryb')}:{' '}
          {effective?.maxPermissionMode ? tr(MODE_LABEL[effective.maxPermissionMode]) : tr('bez limitu')}.
          {effective?.agentGuardRequired ? ' ' + tr('Strażnik poleceń jest wymagany.') : ''}
          {effective?.networkOffRequired ? ' ' + tr('Połączenia sieciowe aplikacji są wyłączone.') : ''}
          {effective?.denyAutoUpdate ? ' ' + tr('Automatyczne aktualizacje są wyłączone.') : ''}
          {effective?.allowedAgents
            ? ` ${tr('Dozwoleni agenci')}: ${effective.allowedAgents.length ? effective.allowedAgents.join(', ') : tr('nikt')}.`
            : ''}
        </p>
      </div>
      <div className="card col" style={{ gap: 10, padding: 14 }}>
        <strong>{tr('Polityka tej maszyny')}</strong>
        <p className="small muted">
          {tr(
            'Zapis trafia tylko do pliku w katalogu danych aplikacji. Pliku zespołu (w repozytorium) tu nie zmieniam.'
          )}
        </p>
        <div className="field">
          <span aria-hidden="true">{tr('Najwyższy dozwolony tryb uprawnień')}</span>
          <Choice
            label={tr('Najwyższy dozwolony tryb uprawnień')}
            value={draft.maxPermissionMode || NO_LIMIT}
            onChange={(value) =>
              setDraft({ ...draft, maxPermissionMode: value === NO_LIMIT ? undefined : (value as PermissionMode) })
            }
            options={[
              { value: NO_LIMIT, label: tr('Bez limitu') },
              ...PERMISSION_MODES.map((mode) => ({ value: mode, label: tr(MODE_LABEL[mode]) }))
            ]}
          />
        </div>
        <Switch
          on={Boolean(draft.agentGuardRequired)}
          onChange={(agentGuardRequired) => setDraft({ ...draft, agentGuardRequired })}
          label={tr('Wymagaj włączonego strażnika poleceń')}
        />
        <Switch
          on={Boolean(draft.networkOffRequired)}
          onChange={(networkOffRequired) => setDraft({ ...draft, networkOffRequired })}
          label={tr('Wymagaj wyłączonych połączeń sieciowych aplikacji')}
        />
        <Switch
          on={Boolean(draft.denyAutoUpdate)}
          onChange={(denyAutoUpdate) => setDraft({ ...draft, denyAutoUpdate })}
          label={tr('Zabroń automatycznych aktualizacji')}
        />
        <label className="field">
          <span>{tr('Dozwoleni agenci (identyfikatory po przecinku, puste = wszyscy)')}</span>
          <input className="sk-input" value={agentsText} onChange={(e) => setAgentsText(e.target.value)} />
        </label>
        <div>
          <Button size="sm" onPress={() => save()}>
            {tr('Zapisz politykę maszyny')}
          </Button>
        </div>
      </div>
    </div>
  )
}
