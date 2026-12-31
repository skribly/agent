/*
 * Aggregates a single day's agent work across finished, waiting, running, and failed sessions along
 * with token and cost totals, and formats a bilingual Polish/English Markdown digest.
 */

export type DailySessionOutcome = 'finished' | 'waiting' | 'running' | 'failed'

export interface DailySessionInput {
  id: string
  title: string
  project: string
  agent: string
  outcome: DailySessionOutcome
  updatedAt: string
  inputTokens: number
  outputTokens: number
  cachedTokens?: number
  costUsd?: number
}

export interface DailyWorkSummary {
  date: string
  finished: DailySessionInput[]
  waiting: DailySessionInput[]
  running: DailySessionInput[]
  failed: DailySessionInput[]
  totals: {
    sessions: number
    inputTokens: number
    outputTokens: number
    cachedTokens: number
    totalTokens: number
    costUsd: number
  }
}

export function buildDailyWorkSummary(sessions: readonly DailySessionInput[], dateIso: string): DailyWorkSummary {
  const dayPrefix = dateIso.slice(0, 10)
  const finished: DailySessionInput[] = []
  const waiting: DailySessionInput[] = []
  const running: DailySessionInput[] = []
  const failed: DailySessionInput[] = []

  let inputTokens = 0
  let outputTokens = 0
  let cachedTokens = 0
  let costUsd = 0

  for (const s of sessions) {
    if (!s.updatedAt.startsWith(dayPrefix)) continue
    if (s.outcome === 'finished') finished.push(s)
    else if (s.outcome === 'waiting') waiting.push(s)
    else if (s.outcome === 'running') running.push(s)
    else failed.push(s)

    inputTokens += Math.max(0, s.inputTokens)
    outputTokens += Math.max(0, s.outputTokens)
    cachedTokens += Math.max(0, s.cachedTokens ?? 0)
    costUsd += Math.max(0, s.costUsd ?? 0)
  }

  return {
    date: dayPrefix,
    finished,
    waiting,
    running,
    failed,
    totals: {
      sessions: finished.length + waiting.length + running.length + failed.length,
      inputTokens,
      outputTokens,
      cachedTokens,
      totalTokens: inputTokens + outputTokens + cachedTokens,
      costUsd: Number(costUsd.toFixed(4))
    }
  }
}

export function formatDailySummaryMarkdown(summary: DailyWorkSummary, locale: 'pl' | 'en' = 'en'): string {
  const heading =
    locale === 'pl' ? `# Podsumowanie dnia agentów (${summary.date})` : `# Daily agent summary (${summary.date})`
  const labels =
    locale === 'pl'
      ? { finished: 'Ukończone', waiting: 'Oczekujące', running: 'W trakcie', failed: 'Błędy', tokens: 'Tokeny' }
      : { finished: 'Finished', waiting: 'Waiting', running: 'Running', failed: 'Failed', tokens: 'Tokens' }

  const lines: string[] = [
    heading,
    '',
    `- ${labels.finished}: ${summary.finished.length}`,
    `- ${labels.waiting}: ${summary.waiting.length}`,
    `- ${labels.running}: ${summary.running.length}`,
    `- ${labels.failed}: ${summary.failed.length}`,
    `- ${labels.tokens}: ${summary.totals.totalTokens} ($${summary.totals.costUsd.toFixed(2)})`
  ]

  const appendGroup = (title: string, items: readonly DailySessionInput[]) => {
    if (items.length === 0) return
    lines.push('', `## ${title}`)
    for (const item of items) {
      lines.push(`- [${item.project}] ${item.title} (${item.agent})`)
    }
  }

  appendGroup(labels.finished, summary.finished)
  appendGroup(labels.waiting, summary.waiting)
  appendGroup(labels.failed, summary.failed)

  return `${lines.join('\n')}\n`
}
