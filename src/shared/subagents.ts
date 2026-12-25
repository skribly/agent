/*
 * The list of subagents of one session: what each was asked to do, its kind and its state.
 *
 * A subagent starts with a Task or Agent tool call and ends with the result of that call. A call that runs in the
 * background answers at once, so its end is not known and it keeps its own state. A call without a result when the turn
 * ends or the app closes was stopped. A caller that knows secrets hides them before a title is shortened. Only the newest runs are kept, so a long session does not grow without end. The
 * module is pure: the transcript reader of the main process, the chat store and the tests share it.
 */
export type SubagentState = 'working' | 'background' | 'done' | 'failed' | 'stopped'

export interface SubagentRun {
  id: string
  title: string
  kind?: string
  state: SubagentState
  background?: boolean
  startedAt?: number
  endedAt?: number
}

export interface SubagentCall {
  title: string
  kind?: string
  background?: boolean
}

export const MAX_SUBAGENTS = 50
const TITLE_LIMIT = 120
const SUBAGENT_TOOLS = new Set(['Task', 'Agent'])

export const isSubagentTool = (name: string): boolean => SUBAGENT_TOOLS.has(name)

type Hide = (text: string) => string

const line = (value: unknown, hide: Hide): string =>
  typeof value === 'string' ? Array.from(hide(value).trim().replace(/\s+/g, ' ')).slice(0, TITLE_LIMIT).join('') : ''

export function subagentCall(input: unknown, hide: Hide = (text) => text): SubagentCall {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const kind = line(raw.subagent_type, hide)
  const title = line(raw.description, hide) || line(raw.prompt, hide) || kind || 'Subagent'
  return { title, ...(kind ? { kind } : {}), ...(raw.run_in_background === true ? { background: true } : {}) }
}

export function startSubagent(
  list: readonly SubagentRun[],
  run: SubagentCall & { id: string; at?: number }
): SubagentRun[] {
  if (list.some((s) => s.id === run.id)) return [...list]
  const { at, ...call } = run
  return [...list, { ...call, state: 'working' as const, ...(at ? { startedAt: at } : {}) }].slice(-MAX_SUBAGENTS)
}

export function endSubagent(
  list: readonly SubagentRun[],
  id: string,
  result: { failed?: boolean; at?: number }
): SubagentRun[] {
  return list.map((s) => {
    if (s.id !== id || s.state !== 'working') return s
    if (s.background && !result.failed) return { ...s, state: 'background' }
    return { ...s, state: result.failed ? 'failed' : 'done', ...(result.at ? { endedAt: result.at } : {}) }
  })
}

export const stopSubagents = (list: readonly SubagentRun[]): SubagentRun[] =>
  list.map((s) => (s.state === 'working' ? { ...s, state: 'stopped' } : s))

export const subagentOrder = (list: readonly SubagentRun[]): SubagentRun[] => [
  ...list.filter((s) => s.state === 'working').toReversed(),
  ...list.filter((s) => s.state !== 'working').toReversed()
]
