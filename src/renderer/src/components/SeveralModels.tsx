/*
 * The models of the agents that get one message together, in the New session dialog. Every chosen agent has a row that
 * opens its models as checkboxes and a field for a model the list does not have; the list is read only when the row is
 * open. An agent starts with its default model, which also serves an agent that takes no model name, and always keeps at
 * least one: taking the last one away brings the default back, and the agent itself is removed on its card. The row names
 * the chosen models and the git branch that each of them gets.
 */
import { GitBranch } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@skribly/ui/actions'
import { Checkbox, Input } from '@skribly/ui/forms'
import { agentLabel } from '@shared/session-handoff'
import type { AgentId } from '@shared/types'
import { tr } from '../i18n'
import { defaultChoice, sameChoice, type ModelChoice } from '../lib/session-plan'
import { useToolbox } from './AgentToolbar'
import { AgentAvatar, Spinner } from './ui'

const LONG_LIST = 12

interface ListProps {
  agent: AgentId
  cwd?: string
  chosen: ModelChoice[]
  onChange: (chosen: ModelChoice[]) => void
}

function ModelList({ agent, cwd, chosen, onChange }: ListProps) {
  const { toolbox, loading } = useToolbox(agent, cwd)
  const [query, setQuery] = useState('')
  const [other, setOther] = useState('')
  const name = agentLabel(agent)
  const known = toolbox?.agent === agent && toolbox?.canPickModel ? toolbox.models : []
  const wanted = query.trim().toLowerCase()
  const shown = known.filter((m) => !wanted || `${m.label} ${m.id}`.toLowerCase().includes(wanted))
  const typed = chosen.filter((c) => c.model && !known.some((m) => m.id === c.model))
  const plain = defaultChoice(agent)
  const choiceOf = (model: string, label = model): ModelChoice => ({ agent, model, label: `${name} · ${label}` })
  const has = (choice: ModelChoice) => chosen.some((c) => sameChoice(c, choice))
  const toggle = (choice: ModelChoice, on: boolean) => {
    const rest = on ? [...chosen, choice] : chosen.filter((c) => !sameChoice(c, choice))
    onChange(rest.length ? rest : [plain])
  }
  const addOther = () => {
    const model = other.trim()
    if (!model) return
    const choice = choiceOf(model, known.find((m) => m.id === model)?.label ?? model)
    if (!has(choice)) toggle(choice, true)
    setOther('')
  }
  const box = (choice: ModelChoice, label: string, hint?: string) => (
    <Checkbox
      key={choice.model ?? ''}
      isSelected={has(choice)}
      isDisabled={!choice.model && chosen.length === 1 && has(choice)}
      onChange={(on) => toggle(choice, on)}
    >
      {label}
      {hint && <span className="tiny muted"> {hint}</span>}
    </Checkbox>
  )
  return (
    <fieldset>
      <legend className="sr-only">{tr(`Modele agenta ${name}`)}</legend>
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
        {!wanted && box(plain, tr('Domyślny'))}
        {shown.map((m) => box(choiceOf(m.id, m.label), m.label, m.hint))}
        {typed.map((c) => box(c, c.model ?? ''))}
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
  )
}

interface RowProps extends ListProps {
  branches: string[]
}

function AgentModels({ branches, ...props }: RowProps) {
  const { agent, chosen } = props
  const [open, setOpen] = useState(false)
  const name = agentLabel(agent)
  const models = chosen.map((c) => (c.model ? c.label.replace(`${name} · `, '') : tr('Domyślny'))).join(', ')
  return (
    <details className="several-agent" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-no-i18n>
        <AgentAvatar id={agent} size={16} /> <strong>{name}</strong>
        <span className="small muted ellipsis">
          {tr('Model')}: {models}
        </span>
        {branches.length > 0 && (
          <span className="tiny muted ellipsis">
            <GitBranch size={10} aria-hidden="true" /> {branches.join(', ')}
          </span>
        )}
      </summary>
      {open && <ModelList {...props} />}
    </details>
  )
}

export function SeveralModels({
  cwd,
  chosen,
  branches,
  onChange
}: {
  cwd?: string
  chosen: ModelChoice[]
  branches: string[]
  onChange: (chosen: ModelChoice[]) => void
}) {
  const agents = [...new Set(chosen.map((c) => c.agent))]
  const ofAgent = (agent: AgentId) => chosen.filter((c) => c.agent === agent)
  return (
    <div className="card flat col several-models">
      <span className="small muted">
        Zaznacz karty agentów powyżej. Każdy dostanie tę samą wiadomość, osobną sesję i osobną kopię projektu.
      </span>
      {agents.map((agent) => (
        <AgentModels
          key={agent}
          agent={agent}
          cwd={cwd}
          chosen={ofAgent(agent)}
          branches={branches.filter((_, i) => chosen[i]?.agent === agent)}
          onChange={(own) => onChange(agents.flatMap((a) => (a === agent ? own : ofAgent(a))))}
        />
      ))}
    </div>
  )
}
