/*
 * Brings a side-chat result into the main thread either as a formatted context
 * block ("Add to chat") or by expanding a `@side-chat:<id>` mention in the draft.
 */

export interface SideChatResult {
  id: string
  title: string
  summary: string
  answer: string
  referencedFiles?: readonly string[]
}

export function formatSideChatBlock(result: SideChatResult): string {
  const lines = [
    `### Side chat: ${result.title.trim() || result.id}`,
    '',
    result.summary.trim() || result.answer.trim()
  ]
  if (result.summary.trim() && result.answer.trim() && result.answer.trim() !== result.summary.trim()) {
    lines.push('', result.answer.trim())
  }
  const files = (result.referencedFiles ?? []).map((f) => f.trim()).filter(Boolean)
  if (files.length > 0) {
    lines.push('', `Referenced files: ${files.join(', ')}`)
  }
  return lines.join('\n')
}

export function appendSideChatToDraft(draft: string, result: SideChatResult): string {
  const block = formatSideChatBlock(result)
  const trimmed = draft.trim()
  if (!trimmed) return block
  return `${trimmed}\n\n${block}`
}

export function expandSideChatMentions(
  draft: string,
  results: readonly SideChatResult[]
): { text: string; expandedIds: string[] } {
  const byId = new Map<string, SideChatResult>()
  for (const result of results) {
    byId.set(result.id, result)
  }

  const expandedIds: string[] = []
  const text = draft.replace(/@side-chat:([a-zA-Z0-9_-]+)/g, (full, id: string) => {
    const found = byId.get(id)
    if (!found) return full
    if (!expandedIds.includes(id)) expandedIds.push(id)
    return formatSideChatBlock(found)
  })

  return { text, expandedIds }
}
