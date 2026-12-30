/*
 * Exports one agent conversation into clean, secret-redacted Markdown suitable for handoff or
 * project documentation. Strips bearer tokens, GitHub tokens, and inline API keys before writing.
 */

export interface ExportConversationTurn {
  role: 'user' | 'assistant' | 'tool'
  text: string
  at?: string
  toolName?: string
}

export interface ExportConversationInput {
  title: string
  project?: string
  agent?: string
  model?: string
  exportedAt: string
  turns: readonly ExportConversationTurn[]
}

const BEARER_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}\b/giu
const GH_TOKEN_RE = /\bgh[pousr]_[A-Za-z0-9_]{12,}\b/gu
const OPENAI_KEY_RE = /\bsk-[A-Za-z0-9_-]{16,}\b/gu
const KV_SECRET_RE = /\b(api[_-]?key|token|password|secret)\s*[:=]\s*["']?[^\s"',;]{6,}["']?/giu

export function redactExportText(raw: string): string {
  return raw
    .replaceAll(BEARER_RE, '$1 [redacted]')
    .replaceAll(GH_TOKEN_RE, '[redacted]')
    .replaceAll(OPENAI_KEY_RE, '[redacted]')
    .replaceAll(KV_SECRET_RE, '$1=[redacted]')
}

export function exportConversationMarkdown(input: ExportConversationInput): string {
  const lines: string[] = [`# ${redactExportText(input.title)}`, '']
  if (input.project !== undefined && input.project.length > 0) lines.push(`- Project: ${input.project}`)
  if (input.agent !== undefined && input.agent.length > 0) lines.push(`- Agent: ${input.agent}`)
  if (input.model !== undefined && input.model.length > 0) lines.push(`- Model: ${input.model}`)
  lines.push(`- Exported: ${input.exportedAt}`)

  for (const turn of input.turns) {
    const roleHeader =
      turn.role === 'user'
        ? '## User'
        : turn.role === 'assistant'
          ? '## Assistant'
          : `## Tool${turn.toolName ? `: ${turn.toolName}` : ''}`
    const stamp = turn.at ? ` (${turn.at})` : ''
    lines.push('', `${roleHeader}${stamp}`, '', redactExportText(turn.text).trim())
  }

  return `${lines.join('\n')}\n`
}
