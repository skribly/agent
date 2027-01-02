/*
 * Reads one line of `agy -p … --output-format stream-json` as chat events. Lines are told apart by their `event` field:
 * init names the conversation, step_update carries a part of the answer or a tool call, result closes the run. A tool is
 * shown once, when its step ends, because the parameters of a running step can still grow. Without a window the agent
 * cannot ask, so a step that needs a consent is refused and the run still ends well; such a refusal becomes an error
 * in the chat, or else the answer would only look unfinished. The usage in the result counts the whole conversation, so
 * it is not taken for the size of the context. answerIn gives the full text of the result for a run that streamed none.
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
const REFUSED = /denied|permission|approv|not allowed/i

export const REFUSAL_HINT =
  'Antigravity pominął krok, który wymaga zgody, bo w czacie nie może o nią zapytać. Wybierz tryb uprawnień „Auto” albo uruchom sesję w trybie Terminal.'

const cut = (text: string, max = LIMIT): string => (text.length > max ? `${text.slice(0, max)}…` : text)

const messageOf = (error: { type?: string; message?: string } | string | undefined): string =>
  typeof error === 'string' ? error : [error?.type, error?.message].filter(Boolean).join(': ')

function detailOf(parameters: Record<string, unknown> | undefined): string {
  const known = DETAILS.map((key) => parameters?.[key]).find((value) => typeof value === 'string' && value)
  return typeof known === 'string' ? known : JSON.stringify(parameters ?? {})
}

export const isRefusal = (text: string): boolean => REFUSED.test(text)

export function answerIn(line: string): string {
  try {
    return (JSON.parse(line) as AntigravityLine | null)?.result?.response ?? ''
  } catch {
    return ''
  }
}

export function antigravityEvents(line: AntigravityLine, hide: (text: string) => string): ChatEvent[] {
  if (line.event === 'init') return [{ t: 'init', model: line.init?.model, sessionId: line.conversation_id }]
  if (line.event === 'result') {
    const { status, error, conversation_id: id } = line.result ?? {}
    const failed = Boolean(status) && status !== 'SUCCESS'
    return [
      ...(failed ? [{ t: 'error' as const, message: cut(hide(messageOf(error) || String(status)), 400) }] : []),
      { t: 'done', sessionId: id ?? line.conversation_id }
    ]
  }
  const step = line.step_update
  if (!step) return []
  if (step.step_type === 'agent_response') return step.text_delta ? [{ t: 'text', text: hide(step.text_delta) }] : []
  if (step.step_type !== 'tool' || step.state === 'ACTIVE') return []
  const refused = isRefusal(messageOf(step.tool_info?.error))
  return [
    {
      t: 'tool',
      name: step.tool_name || step.tool_info?.name || 'narzędzie',
      detail: cut(hide(detailOf(step.tool_info?.parameters)))
    },
    ...(refused ? [{ t: 'error' as const, message: REFUSAL_HINT }] : [])
  ]
}
