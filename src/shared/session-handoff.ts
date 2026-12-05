/*
 * Builds the prompt that hands a chat from one agent to another without starting a new thread.
 * The next send includes a trimmed transcript of the same conversation, because a native session id belongs to the
 * previous agent and cannot be resumed by another. A cap keeps the prompt from filling the new agent's context.
 */

export const HANDOFF_CHAR_LIMIT = 16_000

export type HandoffMessage = { role: string; text: string }

const AGENT_LABEL: Record<string, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor Agent',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
  copilot: 'Copilot CLI',
  aider: 'Aider',
  amp: 'Amp',
  droid: 'Factory Droid',
  qwen: 'Qwen Code',
  goose: 'Goose',
  crush: 'Crush',
  kimi: 'Kimi CLI',
  shell: 'Terminal'
}

export const agentLabel = (id: string): string => AGENT_LABEL[id] ?? id

const ROLE_LABEL: Record<string, string> = {
  user: 'Osoba',
  agent: 'Agent',
  tool: 'Narzędzie',
  error: 'Błąd'
}

export const hasTranscript = (messages: readonly HandoffMessage[]): boolean =>
  messages.some((m) => m.text.trim().length > 0)

export function formatTranscript(messages: readonly HandoffMessage[], limit = HANDOFF_CHAR_LIMIT): string {
  const lines: string[] = []
  for (const message of messages) {
    const text = message.text.trim()
    if (!text) continue
    const label = ROLE_LABEL[message.role] ?? message.role
    lines.push(`${label}:\n${text}`)
  }
  const full = lines.join('\n\n')
  if (full.length <= limit) return full
  const prefix = '…\n\n'
  return `${prefix}${full.slice(full.length - (limit - prefix.length))}`
}

export function handoffPrompt(input: {
  from: string
  to: string
  messages: readonly HandoffMessage[]
  next?: string
}): string {
  const transcript = formatTranscript(input.messages)
  const header = `Ta rozmowa zaczęła się z ${input.from} i jest teraz kontynuowana z ${input.to}. Wątek zostaje ten sam. Oto, co dotychczas powiedziano:\n\n${transcript}`
  const next = input.next?.trim()
  return next ? `${header}\n\n---\n\n${next}` : header
}
