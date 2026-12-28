/*
 * The quiet view and the tool log of a chat, as pure functions shared by the renderer and the tests.
 *
 * quietRows turns the messages of a chat into the rows the thread shows: every message stays a row of its own, except
 * that a run of tool lines next to each other becomes one row that counts them, so only the conversation and the
 * errors stay on screen. toolLog lists every tool line of the chat once, with the number of the person's message it
 * answered (1 for the first prompt; 0 for tool lines before any prompt), for the single log of tool calls.
 */

export interface ActivityMessage {
  role: string
  text: string
  shell?: boolean
  change?: boolean
}

export type ActivityRow = { kind: 'message'; index: number } | { kind: 'tools'; from: number; count: number }

export interface ToolLogEntry {
  index: number
  turn: number
  text: string
}

export function quietRows(messages: readonly ActivityMessage[]): ActivityRow[] {
  const rows: ActivityRow[] = []
  for (const [index, message] of messages.entries()) {
    if (message.role !== 'tool' || message.shell || message.change) {
      rows.push({ kind: 'message', index })
      continue
    }
    const last = rows.at(-1)
    if (last?.kind === 'tools' && last.from + last.count === index) last.count += 1
    else rows.push({ kind: 'tools', from: index, count: 1 })
  }
  return rows
}

export function toolLog(messages: readonly ActivityMessage[]): ToolLogEntry[] {
  const out: ToolLogEntry[] = []
  let turn = 0
  for (const [index, message] of messages.entries()) {
    if (message.role === 'user') turn += 1
    else if (message.role === 'tool') out.push({ index, turn, text: message.text })
  }
  return out
}
