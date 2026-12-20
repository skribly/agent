/*
 * The Settings card of agent state from hooks in the "Sesje i sterowanie" section. For each agent with hooks (Claude
 * Code, Gemini CLI, Codex) it shows whether Skribly's hooks are in the agent's settings file and installs or removes
 * them only after a confirmation that names the file; for Codex it adds that new hooks run only after the person trusts
 * them in Codex's /hooks view. With the hooks in place, "Waiting for you" and "done" in that agent's pane come from the
 * agent itself instead of from reading the screen.
 */
import { useEffect, useState } from 'react'
import {
  AGENT_HOOK_EVENTS,
  HOOK_AGENT_NAMES,
  HOOK_AGENTS,
  type AgentHooksAction,
  type AgentHooksState,
  type HookAgent,
  type HookStatus
} from '@shared/agent-hooks'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { attempt } from '../store/app'

const STATUS: Record<HookStatus, string> = {
  none: 'Wyłączone: stan panelu pochodzi z ekranu.',
  installed: 'Włączone: agent sam zgłasza pracę, pytanie o zgodę i koniec tury.',
  partial: 'Część hooków Skribly zmieniono albo usunięto ręcznie. Usuń je i włącz ponownie.'
}

export function AgentHooksSettings() {
  const [state, setState] = useState<AgentHooksState>()
  const [confirm, setConfirm] = useState<{ agent: HookAgent; action: AgentHooksAction }>()
  useEffect(() => {
    api.agentHooks('state').then(setState, () => setState(undefined))
  }, [])
  const run = (agent: HookAgent, action: AgentHooksAction) =>
    void attempt(async () => {
      setState(await api.agentHooks(action, agent))
      setConfirm(undefined)
    })
  return (
    <>
      <h3 style={{ margin: '22px 0 8px' }}>Stan agentów z hooków</h3>
      <div className="card col" style={{ padding: '12px 16px', gap: 10 }}>
        {state && !state.nodeAvailable && (
          <span className="tiny muted">Brak polecenia node w PATH, a hooki go potrzebują.</span>
        )}
        {HOOK_AGENTS.map((agent) => {
          const view = state?.agents[agent]
          const on = view && view.status !== 'none'
          const asking = confirm?.agent === agent ? confirm.action : undefined
          return (
            <div key={agent} className="col" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <span className="grow small">
                  {HOOK_AGENT_NAMES[agent]}
                  <span className="tiny muted" style={{ display: 'block' }}>
                    {view ? tr(STATUS[view.status]) : '…'}
                  </span>
                  {agent === 'codex' && on && (
                    <span className="tiny muted" style={{ display: 'block' }}>
                      Codex uruchomi nowe hooki dopiero, gdy zaufasz im w /hooks.
                    </span>
                  )}
                </span>
                {state && view && !asking && (
                  <Button
                    variant="outline"
                    size="sm"
                    isDisabled={!on && !state.nodeAvailable}
                    onPress={() => setConfirm({ agent, action: on ? 'remove' : 'install' })}
                  >
                    {on ? 'Usuń hooki' : 'Włącz hooki'}
                  </Button>
                )}
              </div>
              {view && asking && (
                <div className="card col" style={{ gap: 8, padding: 12 }}>
                  <p className="small" style={{ margin: 0 }}>
                    {asking === 'install'
                      ? `Skribly dopisze do pliku ${view.file} hooki ${AGENT_HOOK_EVENTS[agent].join(', ')} uruchamiające skrypt z folderu danych aplikacji i najpierw odłoży kopię tego pliku. Skrypt działa tylko w panelach Skribly i wysyła do aplikacji na 127.0.0.1 wyłącznie id panelu i nazwę zdarzenia, z sekretem tej instalacji. Twoje własne hooki zostają.`
                      : `Skribly usunie z pliku ${view.file} tylko swoje hooki; gdy żaden agent ich nie ma, skasuje skrypt i zatrzyma lokalny punkt odbioru.`}
                  </p>
                  <div className="row" style={{ gap: 8 }}>
                    <Button variant="primary" size="sm" onPress={() => run(agent, asking)}>
                      {asking === 'install' ? 'Włącz' : 'Usuń'}
                    </Button>
                    <Button variant="ghost" size="sm" onPress={() => setConfirm(undefined)}>
                      Anuluj
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
