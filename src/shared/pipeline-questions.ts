/*
 * Pure helpers for a pipeline step that asks a person a question: described
 * choices, an optional required reason and links, a recorded answer, and a
 * withdrawn question that no longer matters.
 */
export interface PipelineQuestion {
  prompt: string
  choices: string[]
  reasonRequired?: boolean
  links?: string[]
}

export interface PipelineAnswer {
  choice: string
  answeredBy: string
  answeredAt: string
  reason?: string
}

export function parseChoices(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/\n|,/) : []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of list) {
    if (typeof item !== 'string') continue
    const text = item.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

export function parseQuestion(raw: unknown): PipelineQuestion | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as { prompt?: unknown; choices?: unknown; reasonRequired?: unknown; links?: unknown }
  const prompt = typeof row.prompt === 'string' ? row.prompt.trim() : ''
  const choices = parseChoices(row.choices)
  if (!prompt || choices.length < 2) return undefined
  const links = parseChoices(row.links)
  return {
    prompt,
    choices,
    ...(row.reasonRequired === true ? { reasonRequired: true } : {}),
    ...(links.length ? { links } : {})
  }
}

export function parseAnswer(raw: unknown, question: PipelineQuestion): PipelineAnswer | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as { choice?: unknown; answeredBy?: unknown; answeredAt?: unknown; reason?: unknown }
  if (typeof row.choice !== 'string' || !question.choices.includes(row.choice)) return undefined
  if (typeof row.answeredBy !== 'string' || !row.answeredBy.trim()) return undefined
  if (typeof row.answeredAt !== 'string' || !row.answeredAt.trim()) return undefined
  const reason = typeof row.reason === 'string' ? row.reason.trim() : ''
  if (question.reasonRequired && !reason) return undefined
  return {
    choice: row.choice,
    answeredBy: row.answeredBy.trim(),
    answeredAt: row.answeredAt.trim(),
    ...(reason ? { reason } : {})
  }
}

export function answerError(question: PipelineQuestion, choice: string, reason?: string): string | undefined {
  if (!question.choices.includes(choice)) return 'Wybierz jedną z podanych odpowiedzi.'
  if (question.reasonRequired && !reason?.trim()) return 'Ten wybór wymaga uzasadnienia.'
  return undefined
}

export function formatAnswer(answer: PipelineAnswer): string {
  const reason = answer.reason ? `\nUzasadnienie: ${answer.reason}` : ''
  return `Odpowiedź osoby (${answer.answeredBy}, ${answer.answeredAt}): ${answer.choice}${reason}`
}

export interface WaitingPipelineQuestion {
  runId: string
  stepId: string
  goal?: string
  role?: string
  question: PipelineQuestion
}
