/*
 * Builds the prompt that hands a chat from one agent to another without starting a new thread.
 * The next send includes a trimmed transcript of the same conversation, because a native session id belongs to the
 * previous agent and cannot be resumed by another. A cap keeps the prompt from filling the new agent's context.
 * Before the transcript comes a short summary the next agent can act on without reading it all: the goal, the
 * person's last request, the last answer, the files the earlier agent changed (from its edit tool lines), its open
 * tasks and its last shell commands. The summary is built from what the chat already holds; no model writes it.
 */

import { clipUnits } from './clip'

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
  grok: 'Grok Build',
  antigravity: 'Antigravity CLI',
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

const EDIT_TOOLS = new Set([
  'Edit',
  'Write',
  'MultiEdit',
  'NotebookEdit',
  'edycja',
  'write_file',
  'replace',
  'edit_file'
])
const SHELL_TOOLS = new Set(['Bash', 'shell', 'run_shell_command'])
const clip = (text: string, max: number): string => (text.length > max ? `${clipUnits(text, max)}…` : text)

export interface HandoffContext {
  goal?: { text: string; status: string }
  todos?: ReadonlyArray<{ content: string; status: string }>
}

function toolParts(text: string): { name: string; detail: string } | undefined {
  const at = text.indexOf(': ')
  return at > 0 ? { name: text.slice(0, at), detail: text.slice(at + 2).trim() } : undefined
}

export function handoffSummary(messages: readonly HandoffMessage[], context: HandoffContext = {}): string {
  const lines: string[] = []
  const goal = context.goal?.text.trim()
  if (goal && context.goal?.status !== 'cleared') lines.push(`- Cel: ${clip(goal, 300)}`)
  const lastUser = messages.findLast((m) => m.role === 'user' && m.text.trim())
  if (lastUser) lines.push(`- Ostatnia prośba osoby: ${clip(lastUser.text.split(/\n\n📎 /)[0].trim(), 400)}`)
  const lastAgent = messages.findLast((m) => m.role === 'agent' && m.text.trim())
  if (lastAgent) lines.push(`- Ostatnia odpowiedź: ${clip(lastAgent.text.trim(), 600)}`)
  const files = new Set<string>()
  const commands: string[] = []
  for (const message of messages) {
    if (message.role !== 'tool') continue
    const tool = toolParts(message.text)
    if (!tool?.detail) continue
    if (EDIT_TOOLS.has(tool.name)) for (const file of tool.detail.split(', ')) if (file.trim()) files.add(file.trim())
    if (SHELL_TOOLS.has(tool.name)) commands.push(tool.detail)
  }
  if (files.size) lines.push(`- Zmienione pliki: ${[...files].slice(0, 20).join(', ')}`)
  const open = (context.todos || []).filter((t) => t.status !== 'completed' && t.content.trim())
  if (open.length) lines.push(`- Otwarte zadania: ${open.map((t) => clip(t.content.trim(), 120)).join('; ')}`)
  if (commands.length) lines.push(`- Ostatnie polecenia: ${commands.slice(-5).join(' | ')}`)
  return lines.join('\n')
}

export function handoffPrompt(input: {
  from: string
  to: string
  messages: readonly HandoffMessage[]
  next?: string
  context?: HandoffContext
}): string {
  const transcript = formatTranscript(input.messages)
  const summary = handoffSummary(input.messages, input.context)
  const brief = summary ? `Podsumowanie dla Ciebie:\n${summary}\n\nPełny zapis rozmowy:\n\n` : ''
  const header = `Ta rozmowa zaczęła się z ${input.from} i jest teraz kontynuowana z ${input.to}. Wątek zostaje ten sam. ${brief ? '' : 'Oto, co dotychczas powiedziano:\n\n'}${brief}${transcript}`
  const next = input.next?.trim()
  return next ? `${header}\n\n---\n\n${next}` : header
}
