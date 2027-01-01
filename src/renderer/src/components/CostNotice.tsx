/*
 * What a message or a pipeline will use, said before it starts. It never blocks anything.
 *
 * PromptCostNotice stands above the message field once the text with its attached files is over the limit of Settings →
 * Cost: about how many tokens it is, how many with the conversation, the least it costs, and a warning when the whole
 * does not fit in the context window of the model. Without a known model, a price or a place for cost there are only
 * tokens. A screen reader hears that the prompt is large once, not every new number.
 * PipelineCostNotice stands under the goal of a pipeline: the average of its earlier runs, or of alike steps of other
 * pipelines, or a word that there is nothing to compare with yet. RunUsage is what one finished run used.
 */
import { Gauge, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { addCost, emptyCost } from '@shared/cost'
import { addRows, pipelineEstimate, promptEstimate, rowTokens, textTokens } from '@shared/cost-estimate'
import type { AttachmentTokens, Pipeline, PipelineRun, UsageAgent, UsageRow } from '@shared/types'
import { api } from '../lib/api'
import { tr } from '../i18n/current'
import { useCost, type CostTools } from '../lib/cost'
import { count, tokens } from '../lib/format'
import type { Chat } from '../store/chats'
import { CostAmount } from './Cost'

const PRICED_CHATS = new Set<string>(['claude', 'codex'] satisfies UsageAgent[])

function useAttachmentTokens(files: string[]): AttachmentTokens {
  const key = files.join('\n')
  const [read, setRead] = useState<{ key: string; value: AttachmentTokens }>()
  useEffect(() => {
    if (!key) return
    let alive = true
    api
      .attachmentTokens(key.split('\n'))
      .then((value) => alive && setRead({ key, value }))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [key])
  return key && read?.key === key ? read.value : { tokens: 0, uncounted: 0 }
}

function sizeOf(prompt: number, total: number): string {
  const size = tr('Duży prompt: około {0} tokenów').replace('{0}', tokens(prompt))
  return total > prompt ? `${size} · ${tr('razem z rozmową: {0}').replace('{0}', tokens(total))}` : size
}

export function PromptCostNotice({
  chat,
  text,
  files
}: {
  chat: Pick<Chat, 'agent' | 'model' | 'stats'>
  text: string
  files: string[]
}) {
  const tools = useCost('toolbar')
  const attached = useAttachmentTokens(files)
  const model = chat.stats?.model ?? chat.model ?? ''
  const price = PRICED_CHATS.has(chat.agent) ? tools.find(model) : undefined
  const window = chat.stats?.contextWindow
  const estimate = promptEstimate({
    prompt: textTokens(text) + attached.tokens,
    context: chat.stats?.tokens,
    window,
    above: tools.cost.largePrompt,
    price
  })
  return (
    <div className={estimate ? `cost-notice${estimate.overflow ? ' warn' : ''}` : 'cost-notice-idle'}>
      <output className="sr-only">{estimate ? <span>Duży prompt</span> : null}</output>
      {estimate && (
        <>
          {estimate.overflow ? <TriangleAlert size={14} /> : <Gauge size={14} />}
          <div className="cost-notice-text">
            <p>
              <span className="num">{sizeOf(estimate.prompt, estimate.total)}</span>
              {tools.shown && price && (
                <>
                  {' · '}
                  <span>co najmniej</span>{' '}
                  <CostAmount
                    cost={tools.price(estimate.counts, chat.agent as UsageAgent, model)}
                    tools={tools}
                    agent={chat.agent}
                    models={[model]}
                  />
                </>
              )}
            </p>
            {estimate.overflow && window ? (
              <p>{tr('Nie zmieści się w oknie kontekstu tego modelu ({0}).').replace('{0}', tokens(window))}</p>
            ) : (
              <p className="muted">Potem dochodzi to, co agent przeczyta i napisze.</p>
            )}
            {attached.uncounted > 0 && (
              <p className="muted">
                {tr('Załączniki bez szacunku (foldery, PDF, archiwa): {0}').replace('{0}', count(attached.uncounted))}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function UsedCost({ rows, tools }: { rows: UsageRow[]; tools: CostTools }) {
  if (!tools.shown) return null
  const cost = rows.reduce((sum, row) => addCost(sum, tools.price(row, row.agent, row.model)), emptyCost())
  const agents = new Set(rows.map((r) => r.agent))
  return (
    <>
      {' · '}
      <CostAmount
        cost={cost}
        tools={tools}
        agent={agents.size === 1 ? rows[0].agent : ''}
        models={rows.map((r) => r.model)}
      />
    </>
  )
}

export function PipelineCostNotice({
  pipeline,
  pipelines,
  runs
}: {
  pipeline: Pipeline
  pipelines: Pipeline[]
  runs: PipelineRun[]
}) {
  const tools = useCost('toolbar')
  const estimate = useMemo(() => pipelineEstimate(pipeline, runs, pipelines), [pipeline, runs, pipelines])
  if (!pipeline.steps.some((s) => !s.question)) return null
  if (!estimate.rows.length)
    return (
      <p className="cost-notice-line muted">
        Szacunek zużycia pojawi się po pierwszym uruchomieniu: aplikacja zapisze, ile tokenów zużył każdy krok.
      </p>
    )
  return (
    <p className="cost-notice-line">
      <span className="num">
        {tr('Jedno uruchomienie zużywa około {0} tokenów').replace('{0}', tokens(estimate.tokens))}
      </span>
      <UsedCost rows={estimate.rows} tools={tools} />
      {' · '}
      <span className="muted">
        {estimate.borrowed ? 'szacunek z podobnych kroków innych potoków' : 'średnia z ostatnich uruchomień'}
      </span>
      {estimate.unknown.length > 0 && (
        <span className="muted">
          {' · '}
          {tr('bez pomiaru: {0}').replace('{0}', () => estimate.unknown.map((s) => tr(s.role)).join(', '))}
        </span>
      )}
    </p>
  )
}

export function RunUsage({ run }: { run: PipelineRun }) {
  const tools = useCost('toolbar')
  const rows = run.steps.reduce<UsageRow[]>((all, step) => addRows(all, step.usage ?? []), [])
  if (!rows.length) return null
  return (
    <div className="small muted">
      <span className="num">
        {tr('Zużycie: {0} tokenów').replace('{0}', tokens(rows.reduce((sum, row) => sum + rowTokens(row), 0)))}
      </span>
      <UsedCost rows={rows} tools={tools} />
    </div>
  )
}
