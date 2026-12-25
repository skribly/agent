/*
 * Recalls the prompts a person sent earlier in a chat with the up and down arrows in an empty composer.
 *
 * The history comes from the chat's own user messages, oldest first, with a repeated prompt kept once at its newest
 * place, plus the messages still waiting in the chat's queue. A user message also shows the names of its attachments
 * on lines of their own; those lines are left out, so the recalled text is the prompt.
 */

export const PROMPT_HISTORY_MAX = 100

const ATTACHMENT_LINE = /^📎 /

export function promptOfMessage(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const blank = () => !(lines.at(-1) ?? 'x').trim()
  while (lines.length && blank()) lines.pop()
  while (lines.length && ATTACHMENT_LINE.test(lines.at(-1) ?? '')) {
    lines.pop()
    while (lines.length && blank()) lines.pop()
  }
  return lines.join('\n').trim()
}

export function promptHistory(messages: { role: string; text: string }[], queued: { text: string }[] = []): string[] {
  const all = [
    ...messages.filter((m) => m.role === 'user').map((m) => promptOfMessage(m.text)),
    ...queued.map((q) => q.text.trim())
  ].filter(Boolean)
  const seen = new Set<string>()
  const unique: string[] = []
  for (let i = all.length - 1; i >= 0; i--) {
    if (seen.has(all[i])) continue
    seen.add(all[i])
    unique.unshift(all[i])
  }
  return unique.slice(-PROMPT_HISTORY_MAX)
}

export interface HistoryStep {
  at: number | null
  text: string
}

export function stepPromptHistory(
  history: string[],
  at: number | null,
  key: 'up' | 'down',
  draft: string
): HistoryStep | undefined {
  if (!history.length) return undefined
  if (key === 'up') {
    const next = at === null ? history.length - 1 : Math.max(at - 1, 0)
    return { at: next, text: history[next] }
  }
  if (at === null) return undefined
  if (at >= history.length - 1) return { at: null, text: draft }
  return { at: at + 1, text: history[at + 1] }
}
