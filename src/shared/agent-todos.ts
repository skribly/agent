/*
 * Reads the task list an agent keeps while it works (Claude Code's TodoWrite tool).
 * The last well-formed list is the current one. A truncated or foreign payload is ignored, so a short tool line in
 * the chat does not wipe a good list.
 */

export const TODO_TOOL_NAMES = new Set(['TodoWrite'])

export type AgentTodoStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled'

export interface AgentTodo {
  content: string
  status: AgentTodoStatus
  id?: string
  activeForm?: string
}

const STATUSES = new Set<AgentTodoStatus>(['pending', 'in_progress', 'completed', 'cancelled'])

const statusOf = (value: unknown): AgentTodoStatus =>
  typeof value === 'string' && STATUSES.has(value as AgentTodoStatus) ? (value as AgentTodoStatus) : 'pending'

export function parseTodos(input: unknown): AgentTodo[] | undefined {
  const raw = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray((input as { todos?: unknown }).todos)
      ? (input as { todos: unknown[] }).todos
      : undefined
  if (!raw) return undefined
  const todos: AgentTodo[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as { content?: unknown; activeForm?: unknown; status?: unknown; id?: unknown }
    const content = typeof row.content === 'string' ? row.content.trim() : ''
    if (!content) continue
    const todo: AgentTodo = { content, status: statusOf(row.status) }
    if (typeof row.id === 'string' && row.id.trim()) todo.id = row.id.trim()
    if (typeof row.activeForm === 'string' && row.activeForm.trim()) todo.activeForm = row.activeForm.trim()
    todos.push(todo)
  }
  return todos
}

export function todosFromTool(name: string, detail: unknown): AgentTodo[] | undefined {
  if (!TODO_TOOL_NAMES.has(name)) return undefined
  if (typeof detail === 'string') {
    try {
      return parseTodos(JSON.parse(detail) as unknown)
    } catch {
      return undefined
    }
  }
  return parseTodos(detail)
}

export function todosFromMessages(messages: ReadonlyArray<{ role: string; text: string }>): AgentTodo[] | undefined {
  let latest: AgentTodo[] | undefined
  for (const message of messages) {
    if (message.role !== 'tool') continue
    const split = message.text.indexOf(':')
    if (split <= 0) continue
    const parsed = todosFromTool(message.text.slice(0, split).trim(), message.text.slice(split + 1).trim())
    if (parsed) latest = parsed
  }
  return latest
}

export const todoProgress = (todos: readonly AgentTodo[]): { done: number; total: number; running: number } => ({
  total: todos.length,
  done: todos.filter((t) => t.status === 'completed').length,
  running: todos.filter((t) => t.status === 'in_progress').length
})
