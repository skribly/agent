/*
 * Settings → Agents cards for task-size models and agent limits. StageModelsCard (Models tab) lets each installed
 * agent that accepts a model on the command line pick a model and effort for small, medium and large tasks, one model
 * for every stage, or no suggestion; the stage buttons and the start dialog of a task read it, and effort is offered
 * only where the agent has an effort switch. AgentLimitsCard (Limits tab) holds how many background sessions start at
 * once, the context size from which the session bar offers to compact an idle session with the switch that compacts by
 * itself (src/shared/compact.ts), keeping the computer awake while agents work, and named concurrency pools that cap
 * how many pipeline steps or runs of a kind work at once.
 */

import { useEffect, useState } from 'react'
import { parsePools, type ConcurrencyPool } from '@shared/concurrency-pools'
import type { AgentId, AgentToolbox } from '@shared/types'
import {
  SIZE_LABEL,
  validEffort,
  validModel,
  type AgentModelPlan,
  type ModelPick,
  type TaskSize
} from '@shared/task-stages'
import { COMPACT_STEPS } from '@shared/compact'
import { api } from '../lib/api'
import { formatTokens } from '../lib/session'
import { tr } from '../i18n'
import { attempt, useApp } from '../store/app'
import { AgentAvatar, Choice, Switch } from './ui'

const AGENT_EFFORT = 'agent'

const SLOTS: Array<TaskSize | 'always'> = ['small', 'medium', 'large']

function PickFields({
  agent,
  slot,
  value,
  efforts,
  models,
  onSave
}: {
  agent: string
  slot: TaskSize | 'always'
  value?: ModelPick
  efforts: string[]
  models: string[]
  onSave: (next: ModelPick) => void
}) {
  const [model, setModel] = useState(value?.model || '')
  const label = slot === 'always' ? 'wszystkie etapy' : SIZE_LABEL[slot]
  const list = `models-${agent}`
  return (
    <div className="stage-pick">
      <span className="tiny muted">{label}</span>
      <input
        className="sk-input"
        aria-label={`Model: ${label}`}
        list={models.length ? list : undefined}
        value={model}
        placeholder="model"
        onChange={(e) => setModel(e.target.value)}
        onBlur={() => {
          const m = model.trim()
          if (m && !validModel(m)) {
            useApp.getState().toast('error', 'Nazwa modelu może mieć litery, cyfry i znaki . : / @ - _.')
            return
          }
          if (m !== (value?.model || '')) onSave({ ...value, model: m || undefined })
        }}
      />
      {efforts.length > 0 && (
        <Choice
          label={`Wysiłek: ${label}`}
          value={value?.effort || AGENT_EFFORT}
          onChange={(next) => onSave({ ...value, effort: validEffort(next) ? next : undefined })}
          options={[{ value: AGENT_EFFORT, label: 'wysiłek agenta' }, ...efforts.map((e) => ({ value: e, label: e }))]}
        />
      )}
    </div>
  )
}

function AgentRow({ agent, name, plan }: { agent: AgentId; name: string; plan?: AgentModelPlan }) {
  const { settings, saveSettings, projects, projectId } = useApp()
  const [box, setBox] = useState<AgentToolbox>()
  const cwd = projects.find((p) => p.id === projectId)?.path || ''
  useEffect(() => {
    void api.agentToolbox(agent, cwd).then(setBox, () => undefined)
  }, [agent, cwd])
  if (box && !box.canPickModel) return null
  const current: AgentModelPlan = plan || { mode: 'none' }
  const save = (next: AgentModelPlan) =>
    void attempt(() => saveSettings({ stageModels: { ...settings?.stageModels, [agent]: next } }))
  const slots = current.mode === 'always' ? (['always'] as const) : current.mode === 'size' ? SLOTS : []
  const models = (box?.models || []).map((m) => m.id)
  return (
    <div className="stage-agent">
      <div className="row" style={{ gap: 8 }}>
        <AgentAvatar id={agent} size={18} />
        <strong className="grow">{name}</strong>
        <Choice
          label={`Podpowiedź modelu: ${name}`}
          value={current.mode}
          onChange={(mode: AgentModelPlan['mode']) => save({ ...current, mode })}
          options={[
            { value: 'size', label: 'Według rozmiaru' },
            { value: 'always', label: 'Zawsze ten sam' },
            { value: 'none', label: 'Bez podpowiedzi' }
          ]}
        />
      </div>
      {slots.length > 0 && (
        <div className="stage-picks">
          {slots.map((slot) => (
            <PickFields
              key={`${slot}:${current[slot]?.model || ''}`}
              agent={agent}
              slot={slot}
              value={current[slot]}
              efforts={box?.efforts || []}
              models={models}
              onSave={(pick) => save({ ...current, [slot]: pick })}
            />
          ))}
        </div>
      )}
      {models.length > 0 && (
        <datalist id={`models-${agent}`}>
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </datalist>
      )}
    </div>
  )
}

function renamePool(list: ConcurrencyPool[], current: string, nextName: string): ConcurrencyPool[] {
  const rows = list.map((pool) => (pool.name === current ? Object.assign({}, pool, { name: nextName }) : pool))
  return parsePools(rows)
}

export function StageModelsCard() {
  const { agents, settings } = useApp()
  const installed = agents.filter((a) => a.installed)
  if (!settings || !installed.length) return null
  return (
    <div className="card col" style={{ gap: 10, marginBottom: 14 }}>
      <div>
        <h3>Modele według rozmiaru zadania</h3>
        <p className="tiny muted" style={{ margin: '4px 0 0' }}>
          Podpowiedź dla etapów zadania. Plan, przegląd i wycena biorą model dla dużych zadań, start i implementacja
          rozmiar wpisany przez agenta w STATE.md (bez wpisu: średnie), szkice komentarza i merge requesta model dla
          małych.
        </p>
      </div>
      {installed.map((a) => (
        <AgentRow key={a.id} agent={a.id} name={a.name} plan={settings.stageModels?.[a.id]} />
      ))}
    </div>
  )
}

export function AgentLimitsCard() {
  const { settings, saveSettings } = useApp()
  if (!settings) return null
  return (
    <div className="card col" style={{ gap: 10, marginBottom: 14 }}>
      <div className="row" style={{ gap: 8 }}>
        <span className="grow small">
          Naraz startuje w tle
          <span className="tiny muted" style={{ display: 'block' }}>
            Wycena wielu zadań i wznawianie pracy czekają w kolejce i startują po kilka naraz.
          </span>
        </span>
        <Choice
          label="Ile sesji startuje naraz"
          className="choice-narrow"
          value={String(settings.startQueueLimit)}
          onChange={(value) => void attempt(() => saveSettings({ startQueueLimit: Number(value) }))}
          options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) }))}
        />
      </div>
      <div className="row" style={{ gap: 8 }}>
        <span className="grow small">
          Proponuj kompaktowanie od
          <span className="tiny muted" style={{ display: 'block' }}>
            Gdy kontekst bezczynnej sesji Claude Code (terminal albo czat) przekroczy ten próg albo 80% znanego okna
            kontekstu, pasek pokazuje przycisk Kompaktuj, który wpisuje /compact.
          </span>
        </span>
        <Choice
          label="Proponuj kompaktowanie od"
          value={String(settings.compactAt)}
          onChange={(value) => void attempt(() => saveSettings({ compactAt: Number(value) }))}
          options={COMPACT_STEPS.map((n) => ({
            value: String(n),
            label: n ? `${formatTokens(n)} ${tr('tokenów')}` : tr('Nigdy')
          }))}
        />
      </div>
      <div className="row" style={{ gap: 8 }}>
        <span className="grow small">
          Kompaktuj sam
          <span className="tiny muted" style={{ display: 'block' }}>
            Gdy tura Claude Code skończy się powyżej progu albo przy 80% znanego okna kontekstu, aplikacja sama wpisze
            /compact, raz na sesję, aż kontekst znowu spadnie poniżej progu. Działa w terminalu i w czacie.
          </span>
        </span>
        <Switch
          on={settings.autoCompact}
          disabled={!settings.compactAt}
          onChange={(autoCompact) => void attempt(() => saveSettings({ autoCompact }))}
          label="Kompaktuj sam"
        />
      </div>
      <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
        <span className="grow">
          <span className="small">Nie usypiaj komputera, gdy agenci pracują</span>
          <span className="tiny muted" style={{ display: 'block' }}>
            Dopóki któraś sesja pracuje, komputer nie przechodzi w uśpienie. Ekran może się wyłączyć.
          </span>
        </span>
        <Switch
          on={settings.keepAwake}
          onChange={(keepAwake) => void attempt(() => saveSettings({ keepAwake }))}
          label="Nie usypiaj komputera, gdy agenci pracują"
        />
      </div>
      <div className="col" style={{ gap: 8 }}>
        <div>
          <div className="small">Pule równoległości</div>
          <p className="tiny muted" style={{ margin: '4px 0 0' }}>
            Nazwana pula ogranicza, ile kroków lub uruchomień potoku o tej nazwie pracuje naraz. Reszta czeka w kolejce,
            tak jak sesje w kolejce startu.
          </p>
        </div>
        {parsePools(settings.concurrencyPools).map((pool) => (
          <div className="row" key={pool.name} style={{ gap: 8, alignItems: 'center' }}>
            <input
              className="sk-input grow"
              aria-label="Nazwa puli"
              defaultValue={pool.name}
              onBlur={(e) =>
                void attempt(() =>
                  saveSettings({
                    concurrencyPools: renamePool(parsePools(settings.concurrencyPools), pool.name, e.target.value)
                  })
                )
              }
            />
            <Choice
              label="Limit puli"
              className="choice-narrow"
              value={String(pool.limit)}
              onChange={(value) =>
                void attempt(() =>
                  saveSettings({
                    concurrencyPools: parsePools(
                      parsePools(settings.concurrencyPools).map((row) =>
                        row.name === pool.name ? Object.assign({}, row, { limit: Number(value) }) : row
                      )
                    )
                  })
                )
              }
              options={Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
            />
            <button
              type="button"
              className="sk-button"
              onClick={() =>
                void attempt(() =>
                  saveSettings({
                    concurrencyPools: parsePools(settings.concurrencyPools).filter((row) => row.name !== pool.name)
                  })
                )
              }
            >
              Usuń
            </button>
          </div>
        ))}
        <button
          type="button"
          className="sk-button"
          onClick={() => {
            const list = parsePools(settings.concurrencyPools)
            const used = new Set(list.map((row) => row.name.toLowerCase()))
            let n = 1
            while (used.has(`pula ${n}`)) n += 1
            void attempt(() =>
              saveSettings({ concurrencyPools: parsePools([...list, { name: `pula ${n}`, limit: 4 }]) })
            )
          }}
        >
          Dodaj pulę
        </button>
      </div>
    </div>
  )
}
