/*
 * Reads one line of `agy -p … --output-format stream-json` as chat events. Lines are told apart by their `event` field:
 * init names the conversation, step_update carries a part of the answer or a tool call, result closes the run. A tool is
 * shown once, when its step ends, because the parameters of a running step can still grow. Without a window the agent
 * cannot ask, so a step that needs a consent is refused and the run still ends well; such a refusal becomes an error
 * in the chat, or else the answer would only look unfinished. The usage in the result counts the whole conversation, so
 * it is not taken for the size of the context. outcomeOf gives the clean answer of the result, without the remarks the
 * agent streams between its steps, and says whether the run failed, since the exit code alone is not documented to tell.
 */
import type { ChatEvent } from '@shared/types'

interface Step {
  conversation_id?: string
  state?: string
  step_type?: string
  text_delta?: string
  tool_name?: string
  tool_info?: {
    name?: string
    parameters?: Record<string, unknown>
    error?: { type?: string; message?: string } | string
  }
}

export interface AntigravityLine {
  event?: string
  conversation_id?: string
  init?: { model?: string }
  step_update?: Step
  result?: { conversation_id?: string; status?: string; response?: string; error?: { message?: string } | string }
}

const LIMIT = 160
const DETAILS = ['CommandLine', 'TargetFile', 'AbsolutePath', 'Query', 'Url']
const REFUSED = /auto-denied|soft-den|headless mode cannot prompt|permissions\.allow/i

export const REFUSAL_HINT =
  'Antigravity pominął krok, który wymaga zgody, bo w czacie nie może o nią zapytać. Wybierz tryb uprawnień „Auto” albo uruchom sesję w trybie Terminal.'

const cut = (text: string, max = LIMIT): string => (text.length > max ? `${text.slice(0, max)}…` : text)

const messageOf = (error: { type?: string; message?: string } | string | undefined): string =>
  typeof error === 'string' ? error : [error?.type, error?.message].filter(Boolean).join(': ')

function detailOf(parameters: Record<string, unknown> | undefined): string {
  const known = DETAILS.map((key) => parameters?.[key]).find((value) => typeof value === 'string' && value)
  return typeof known === 'string' ? known : JSON.stringify(parameters ?? {})
}

const isFailed = (status?: string): boolean => Boolean(status) && status !== 'SUCCESS'

export const isRefusal = (text: string): boolean => REFUSED.test(text)

export function outcomeOf(line: string): { answer: string; failed: boolean } | undefined {
  try {
    const result = (JSON.parse(line) as AntigravityLine | null)?.result
    return result && { answer: result.response ?? '', failed: isFailed(result.status) }
  } catch {
    return undefined
  }
}

export function antigravityEvents(line: AntigravityLine, hide: (text: string) => string): ChatEvent[] {
  if (line.event === 'init') return [{ t: 'init', model: line.init?.model, sessionId: line.conversation_id }]
  if (line.event === 'result') {
    const { status, error, conversation_id: id } = line.result ?? {}
    return [
      ...(isFailed(status)
        ? [{ t: 'error' as const, message: cut(hide(messageOf(error) || String(status)), 400) }]
        : []),
      { t: 'done', sessionId: id ?? line.conversation_id }
    ]
  }
  const step = line.step_update
  if (!step) return []
  if (step.step_type === 'agent_response') return step.text_delta ? [{ t: 'text', text: hide(step.text_delta) }] : []
  if (step.step_type !== 'tool' || step.state === 'ACTIVE') return []
  const error = step.tool_info?.error
  const refused = isRefusal(messageOf(error)) || (typeof error === 'object' && error.type === 'PERMISSION_DENIED')
  return [
    {
      t: 'tool',
      name: step.tool_name || step.tool_info?.name || 'narzędzie',
      detail: cut(hide(detailOf(step.tool_info?.parameters)))
    },
    ...(refused ? [{ t: 'error' as const, message: REFUSAL_HINT }] : [])
  ]
}
