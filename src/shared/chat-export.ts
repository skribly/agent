/*
 * One chat as a Markdown file: the messages of the person and the answers of the agent, under a short list of the
 * project, the agent and the date. Tool steps, shell commands with their output and errors are left out, so the file is
 * the conversation and not a log. Attached files are named without their folder. The whole text goes through hideKeys,
 * the title and the suggested file name too, so a key that stayed in a message is masked in the file. A code block that
 * an answer left open is closed, so it does not take in the messages after it.
 */
import { withoutFileLines } from './attachment-preview'
import { hideKeys } from './secret-text'
import { safeFileName } from './task-attachments'

export interface ChatExportMessage {
  role: string
  text: string
  files?: string[]
  shell?: boolean
  fresh?: boolean
}

export interface ChatExport {
  title: string
  agent: string
  project?: string
  messages: ChatExportMessage[]
}

export interface ChatExportLabels {
  user: string
  agent: string
  project: string
  exported: string
  files: string
  fresh: string
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/

function closeFence(text: string): string {
  let open = ''
  for (const line of text.split('\n')) {
    const m = FENCE.exec(line)
    if (!m) continue
    if (!open) open = m[1][0] === '`' && m[2].includes('`') ? '' : m[1]
    else if (m[1][0] === open[0] && m[1].length >= open.length && !m[2].trim()) open = ''
  }
  return open ? `${text}\n${open}` : text
}

const spoken = (m: ChatExportMessage): boolean => (m.role === 'user' || m.role === 'agent') && m.text.trim() !== ''

export const hasConversation = (messages: readonly ChatExportMessage[]): boolean => messages.some(spoken)

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

export function chatMarkdown(chat: ChatExport, labels: ChatExportLabels, day: string): string {
  const parts = [
    `# ${oneLine(chat.title)}`,
    [
      ...(chat.project ? [`- ${labels.project}: ${oneLine(chat.project)}`] : []),
      `- ${labels.agent}: ${oneLine(chat.agent)}`,
      `- ${labels.exported}: ${day}`
    ].join('\n')
  ]
  for (const m of chat.messages) {
    if (m.fresh) parts.push('---', `*${labels.fresh}*`)
    if (!spoken(m)) continue
    const files = m.files ?? []
    const text = withoutFileLines(m.text, files).trim()
    parts.push(`## ${m.role === 'user' ? labels.user : labels.agent}`)
    if (text) parts.push(closeFence(text))
    if (files.length)
      parts.push(`${labels.files}: ${files.map((f) => `\`${f.split(/[\\/]/).pop() ?? ''}\``).join(', ')}`)
  }
  return `${hideKeys(parts.join('\n\n'))}\n`
}

export function chatFileName(title: string): string {
  const name = oneLine(hideKeys(title))
  return `${name ? safeFileName(name).slice(0, 80).trim() : 'chat'}.md`
}

export function parseChatExport(raw: unknown): ChatExport | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { title, agent, project, messages } = raw as Record<string, unknown>
  if (typeof title !== 'string' || typeof agent !== 'string' || !Array.isArray(messages)) return undefined
  const list: ChatExportMessage[] = []
  for (const item of messages as unknown[]) {
    if (!item || typeof item !== 'object') return undefined
    const m = item as Record<string, unknown>
    if (typeof m.role !== 'string' || typeof m.text !== 'string') return undefined
    const files = Array.isArray(m.files) ? m.files.filter((f): f is string => typeof f === 'string') : []
    list.push({
      role: m.role,
      text: m.text,
      ...(files.length ? { files } : {}),
      ...(m.shell === true ? { shell: true } : {}),
      ...(m.fresh === true ? { fresh: true } : {})
    })
  }
  return { title, agent, ...(typeof project === 'string' && project ? { project } : {}), messages: list }
}
