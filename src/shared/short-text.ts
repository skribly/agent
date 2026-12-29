/*
 * An optional OpenAI-compatible endpoint for short text, such as a chat title, so a frontier agent is not spent on
 * naming. It is used by the settings (to keep only a valid endpoint), by the main process (to build the request and
 * read the answer) and by the chat store (to know when a chat may get a title).
 *
 * Nothing is sent unless the person fills in the address and the model. The address must be on this machine
 * (isLocalHost: localhost, *.localhost, 127.0.0.0/8 or ::1), such as Ollama or LM Studio, so no key is needed and none
 * is stored: the app has no safe place for one yet, and a remote endpoint would send chat text off the machine.
 * Only the first question and the first answer of a chat, each cut short, are sent for a title.
 */

import { clipUnits } from './clip'

export interface ShortTextModel {
  url: string
  model: string
}

export const TITLE_MAX = 60
export const TITLE_INPUT_CHARS = 600
export const TITLE_INSTRUCTION_MAX = 500

export function normalizeTitleInstruction(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, TITLE_INSTRUCTION_MAX)
  return text || undefined
}

export function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1') return true
  return /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(h)
}

function withoutFinalSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

export function normalizeShortText(raw: unknown): ShortTextModel | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  const model = typeof o.model === 'string' ? o.model.trim().slice(0, 120) : ''
  const url = typeof o.url === 'string' ? withoutFinalSlashes(o.url.trim()) : ''
  if (!model || !url) return undefined
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    if (parsed.username || parsed.password) return undefined
    if (!isLocalHost(parsed.hostname)) return undefined
  } catch {
    return undefined
  }
  return { url, model }
}

export function completionsUrl(m: ShortTextModel): string {
  return m.url.endsWith('/chat/completions') ? m.url : `${m.url}/chat/completions`
}

const cut = (text: string): string =>
  text.length > TITLE_INPUT_CHARS ? `${clipUnits(text, TITLE_INPUT_CHARS)}…` : text

export function titleRequest(
  m: ShortTextModel,
  question: string,
  answer: string,
  instruction?: string
): Record<string, unknown> {
  return {
    model: m.model,
    max_tokens: 24,
    temperature: 0.2,
    stream: false,
    messages: [
      {
        role: 'system',
        content:
          'Write a title of at most six words for this conversation, in the language of the question. Reply with the title only.' +
          (normalizeTitleInstruction(instruction) ? ` ${normalizeTitleInstruction(instruction)}` : '')
      },
      { role: 'user', content: `Question: ${cut(question)}\n\nAnswer: ${cut(answer)}` }
    ]
  }
}

export function parseCompletion(body: unknown): string {
  const choices = (body as { choices?: unknown })?.choices
  if (!Array.isArray(choices)) return ''
  const first = choices[0] as { message?: { content?: unknown }; text?: unknown } | undefined
  const content = first?.message?.content ?? first?.text
  return typeof content === 'string' ? content : ''
}

function dropThink(text: string): string {
  let out = ''
  let pos = 0
  for (;;) {
    const start = text.indexOf('<think>', pos)
    if (start < 0) break
    const close = text.indexOf('</think>', start + 7)
    if (close < 0) break
    out += text.slice(pos, start)
    pos = close + '</think>'.length
  }
  return out + text.slice(pos)
}

const EDGE_START = '"\'„“”`*#'
const EDGE_END = '"\'„“”`*.'

const withoutEdgeMarks = (value: string): string => {
  let start = 0
  while (start < value.length && EDGE_START.includes(value.charAt(start))) start += 1
  let end = value.length
  while (end > start && EDGE_END.includes(value.charAt(end - 1))) end -= 1
  return value.slice(start, end)
}

export function cleanTitle(text: string): string {
  const line =
    dropThink(text)
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || ''
  const plain = withoutEdgeMarks(line.replace(/^(?:title|tytuł)\s*:\s*/i, '')).trim()
  return plain.length > TITLE_MAX ? `${plain.slice(0, TITLE_MAX - 1)}…` : plain
}

export function wantsTitle(messages: { role: string; text: string }[], titled?: boolean): boolean {
  if (titled) return false
  const users = messages.filter((m) => m.role === 'user')
  return users.length === 1 && messages.some((m) => m.role === 'agent' && m.text.trim())
}
