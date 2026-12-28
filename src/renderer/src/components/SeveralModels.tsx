/*
 * The model choice of the New session dialog: the models of the chosen agent as checkboxes, a field for a model the
 * list does not have, and the chosen ones with the git branch each will get. A choice stays when the person switches to
 * another agent, so one prompt can go to models of several agents. The first checkbox is the agent's default model,
 * also for an agent that takes no model name.
 */
import { GitBranch, X } from 'lucide-react'
import { useState } from 'react'
import { IconButton, Button } from '@skribly/ui/actions'
import { Checkbox, Input } from '@skribly/ui/forms'
import { agentLabel } from '@shared/session-handoff'
import type { AgentId } from '@shared/types'
import { tr } from '../i18n'
import { sameChoice, type ModelChoice } from '../lib/session-plan'
import { useToolbox } from './AgentToolbar'
import { AgentAvatar, Spinner } from './ui'

const LONG_LIST = 12

export function SeveralModels({
  agent,
  cwd,
  chosen,
  branches,
  onChange
}: {
  agent?: AgentId
  cwd?: string
  chosen: ModelChoice[]
  branches: string[]
  onChange: (chosen: ModelChoice[]) => void
}) {
  const { toolbox, loading } = useToolbox(agent, cwd)
  const [query, setQuery] = useState('')
  const [other, setOther] = useState('')
  const name = agent ? agentLabel(agent) : ''
  const known = toolbox?.agent === agent && toolbox?.canPickModel ? toolbox.models : []
  const wanted = query.trim().toLowerCase()
  const shown = known.filter((m) => !wanted || `${m.label} ${m.id}`.toLowerCase().includes(wanted))
  const choiceOf = (model?: string, label = model): ModelChoice => ({
    agent: agent as AgentId,
    ...(model ? { model } : {}),
    label: model ? `${name} · ${label}` : name
  })
  const has = (choice: ModelChoice) => chosen.some((c) => sameChoice(c, choice))
  const toggle = (choice: ModelChoice, on: boolean) =>
    onChange(on ? [...chosen, choice] : chosen.filter((c) => !sameChoice(c, choice)))
  const addOther = () => {
    const model = other.trim()
    if (!model) return
    const choice = choiceOf(model, known.find((m) => m.id === model)?.label ?? model)
    if (!has(choice)) toggle(choice, true)
    setOther('')
  }
  const box = (choice: ModelChoice, label: string, hint?: string) => (
    <Checkbox key={choice.model ?? ''} isSelected={has(choice)} onChange={(on) => toggle(choice, on)}>
      {label}
      {hint && <span className="tiny muted"> {hint}</span>}
    </Checkbox>
  )

  return (
    <div className="card flat col several-models">
      {agent ? (
        <fieldset>
          <legend className="small">{tr(`Modele agenta ${name}`)}</legend>
          {known.length > LONG_LIST && (
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj modelu…"
              aria-label="Szukaj modelu"
              spellCheck={false}
            />
          )}
          <div className="several-models-list">
            {!wanted && box(choiceOf(), tr('Domyślny'))}
            {shown.map((m) => box(choiceOf(m.id, m.label), m.label, m.hint))}
            {loading && !toolbox && <Spinner />}
          </div>
          {toolbox?.canPickModel && (
            <form className="row" onSubmit={(e) => (e.preventDefault(), addOther())}>
              <Input
                value={other}
                onChange={(e) => setOther(e.target.value)}
                placeholder="Inny model, np. pełna nazwa"
                aria-label="Inny model"
                spellCheck={false}
              />
              <Button type="submit" variant="outline" size="sm" isDisabled={!other.trim()}>
                Dodaj model
              </Button>
            </form>
          )}
        </fieldset>
      ) : (
        <span className="small muted">Wybierz zainstalowanego agenta, żeby zobaczyć jego modele.</span>
      )}
      {chosen.length > 0 ? (
        <ul className="several-models-chosen" aria-label="Wybrane modele">
          {chosen.map((c, i) => (
            <li key={`${c.agent}:${c.model ?? ''}`} className="badge" data-no-i18n>
              <AgentAvatar id={c.agent} size={14} />
              <span className="ellipsis">{c.model ? c.label : `${c.label} · ${tr('Domyślny')}`}</span>
              {branches[i] && (
                <span className="tiny muted ellipsis">
                  <GitBranch size={10} aria-hidden="true" /> {branches[i]}
                </span>
              )}
              <IconButton
                label={tr(`Usuń ${c.label}`)}
                size="sm"
                onPress={() => onChange(chosen.filter((x) => !sameChoice(x, c)))}
              >
                <X size={11} />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <span className="small muted">
          Każdy wybrany model dostanie tę samą wiadomość, osobną sesję i osobny worktree.
        </span>
      )}
    </div>
  )
}
