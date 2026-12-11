/*
 * The Settings card of agent state from hooks in the "Sesje i sterowanie" section. For Claude Code it shows whether
 * Skribly's hooks are in settings.json and the local endpoint is listening, and installs or removes them only after a
 * confirmation that names the file. With the hooks in place, "Waiting for you" and "done" in a Claude Code pane come
 * from Claude Code itself instead of from reading the screen.
 */
import { useEffect, useState } from 'react'
import type { AgentHooksAction, AgentHooksState } from '@shared/agent-hooks'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { attempt } from '../store/app'

const STATUS: Record<AgentHooksState['claude'], string> = {
  none: 'Wyłączone: stan panelu Claude Code pochodzi z ekranu.',
  installed: 'Włączone: Claude Code sam zgłasza pracę, pytanie o zgodę i koniec tury.',
  partial: 'Część hooków Skribly zmieniono albo usunięto ręcznie. Usuń je i włącz ponownie.'
}

export function AgentHooksSettings() {
  const [state, setState] = useState<AgentHooksState>()
  const [confirm, setConfirm] = useState<AgentHooksAction>()
  useEffect(() => {
    api.agentHooks('state').then(setState, () => setState(undefined))
  }, [])
  const run = (action: AgentHooksAction) =>
    void attempt(async () => {
      setState(await api.agentHooks(action))
      setConfirm(undefined)
    })
  const on = state && state.claude !== 'none'
  return (
    <>
      <h3 style={{ margin: '22px 0 8px' }}>Stan agentów z hooków</h3>
      <div className="card col" style={{ padding: '12px 16px', gap: 10 }}>
        <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <span className="grow small">
            Claude Code
            <span className="tiny muted" style={{ display: 'block' }}>
              {state ? tr(STATUS[state.claude]) : '…'}
            </span>
            {state && !state.nodeAvailable && !on && (
              <span className="tiny muted" style={{ display: 'block' }}>
                Brak polecenia node w PATH, a hooki go potrzebują.
              </span>
            )}
          </span>
          {state && !confirm && (
            <Button
              variant="outline"
              size="sm"
              isDisabled={!on && !state.nodeAvailable}
              onPress={() => setConfirm(on ? 'remove' : 'install')}
            >
              {on ? 'Usuń hooki' : 'Włącz hooki'}
            </Button>
          )}
        </div>
        {state && confirm && (
          <div className="card col" style={{ gap: 8, padding: 12 }}>
            <p className="small" style={{ margin: 0 }}>
              {confirm === 'install'
                ? `Skribly dopisze do pliku ${state.settingsFile} cztery hooki (UserPromptSubmit, PostToolUse, Notification, Stop) uruchamiające skrypt z folderu danych aplikacji i najpierw odłoży kopię tego pliku. Skrypt działa tylko w panelach Skribly i wysyła do aplikacji na 127.0.0.1 wyłącznie id panelu i nazwę zdarzenia, z sekretem tej instalacji. Twoje własne hooki zostają.`
                : `Skribly usunie z pliku ${state.settingsFile} tylko swoje hooki, skasuje skrypt i zatrzyma lokalny punkt odbioru.`}
            </p>
            <div className="row" style={{ gap: 8 }}>
              <Button variant="primary" size="sm" onPress={() => run(confirm)}>
                {confirm === 'install' ? 'Włącz' : 'Usuń'}
              </Button>
              <Button variant="ghost" size="sm" onPress={() => setConfirm(undefined)}>
                Anuluj
              </Button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
