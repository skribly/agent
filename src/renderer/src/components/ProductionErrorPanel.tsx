/*
 * A panel that takes a grouped production error, shows the suspected commit range, starts an agent to propose a
 * fix, and can open a draft pull request. Nothing is merged, and a draft cannot be opened from main or develop.
 */
import { useState } from 'react'
import type { AgentId, CommitRange } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { AgentAvatar, Choice } from './ui'

export function ProductionErrorPanel(): React.JSX.Element {
  const { projectId, agents, settings, refreshTerminals, set } = useApp()
  const installed = agents.filter((agent) => agent.installed)
  const [report, setReport] = useState('')
  const [agent, setAgent] = useState<AgentId>(
    (installed.find((item) => item.id === settings?.defaultAgent)?.id || installed[0]?.id || 'claude') as AgentId
  )
  const [range, setRange] = useState<CommitRange>()
  const [draftUrl, setDraftUrl] = useState('')

  const inspect = () =>
    void attempt(async () => {
      if (!projectId) throw new Error('Wybierz projekt.')
      const next = await api.productionErrorRange(projectId, report)
      setRange(next)
      setDraftUrl('')
    })

  return (
    <div className="pane col" style={{ padding: 16, gap: 12, maxWidth: 820 }}>
      <div>
        <h3 style={{ margin: 0 }}>Błąd produkcyjny → szkic poprawki</h3>
        <p className="muted small" style={{ margin: '6px 0 0' }}>
          Wklej zgrupowany błąd. Skribly wskaże podejrzany zakres commitów, może poprosić agenta o poprawkę i otworzyć
          tylko szkic pull requesta. Nic nie jest mergowane.
        </p>
      </div>
      <textarea
        className="sk-textarea"
        rows={8}
        placeholder="Tytuł, komunikat i stos z produkcji"
        value={report}
        onChange={(event) => setReport(event.target.value)}
        aria-label="Raport błędu produkcyjnego"
      />
      <div className="row wrap" style={{ gap: 8 }}>
        <Button isDisabled={!projectId || !report.trim()} onPress={() => inspect()}>
          Znajdź zakres commitów
        </Button>
        <Choice
          label="Agent do szkicu poprawki"
          value={agent}
          onChange={(value: AgentId) => setAgent(value)}
          options={installed.map((item) => ({ value: item.id, label: item.name }))}
        />
        <Button
          isDisabled={!projectId || !report.trim() || !installed.length}
          onPress={() =>
            void attempt(async () => {
              if (!projectId) throw new Error('Wybierz projekt.')
              const result = await api.productionErrorStart(projectId, report, agent)
              setRange(result.range)
              await refreshTerminals()
              set({ view: 'agents', focusTerminal: result.terminal.id })
            }, 'Agent bada zakres i proponuje poprawkę. Nic nie zostanie zmergowane.')
          }
        >
          <AgentAvatar id={agent} size={16} /> Poproś agenta o szkic
        </Button>
        <Button
          variant="outline"
          isDisabled={!projectId || !report.trim()}
          onPress={() =>
            void attempt(async () => {
              if (!projectId) throw new Error('Wybierz projekt.')
              const result = await api.productionErrorDraft(projectId, report)
              setDraftUrl(result.url)
            }, 'Otwarto szkic pull requesta. Nic nie zostało zmergowane.')
          }
        >
          Utwórz draft PR
        </Button>
      </div>
      {draftUrl ? (
        <a href={draftUrl} target="_blank" rel="noreferrer">
          {draftUrl}
        </a>
      ) : null}
      {range ? (
        <div className="col" style={{ gap: 8 }}>
          <div className="muted small">
            {range.from && range.to
              ? `${tr('Zakres:')} ${range.from.slice(0, 7)}…${range.to.slice(0, 7)}`
              : tr('Nie znaleziono zakresu.')}
          </div>
          {range.commits.map((commit) => (
            <div key={commit.hash} className="card flat">
              <div className="ellipsis">
                <code>{commit.hash.slice(0, 7)}</code> {commit.subject}
              </div>
              <div className="meta">
                {commit.author} · {new Date(commit.date).toLocaleString()} · {commit.reasons.join(' · ')}
              </div>
            </div>
          ))}
          {!range.commits.length ? <div className="muted small">Żaden commit nie wygląda na powiązany.</div> : null}
        </div>
      ) : null}
    </div>
  )
}
