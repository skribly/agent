/*
 * Builds chat title generation prompts that incorporate a user's custom title
 * instruction setting and cleans model-generated titles to a single concise line.
 */

export interface ChatTitlePromptInput {
  firstMessage: string
  customInstruction?: string
  locale?: 'pl' | 'en'
  maxChars?: number
}

const DEFAULT_MAX_CHARS = 72
const MAX_INSTRUCTION_CHARS = 240

export function normaliseTitleInstruction(raw?: string): string | undefined {
  const clean = raw?.replace(/\s+/g, ' ').trim().slice(0, MAX_INSTRUCTION_CHARS)
  return clean ? clean : undefined
}

export function buildChatTitlePrompt(input: ChatTitlePromptInput): string {
  const maxChars = Math.max(24, input.maxChars ?? DEFAULT_MAX_CHARS)
  const instruction = normaliseTitleInstruction(input.customInstruction)
  const message = input.firstMessage.replace(/\s+/g, ' ').trim().slice(0, 600)
  const langLine =
    input.locale === 'pl'
      ? 'Write the title in Polish unless the custom instruction says otherwise.'
      : 'Write the title in English unless the custom instruction says otherwise.'

  const lines = [`Write a concise chat title (at most ${maxChars} characters, single line, no quotes).`, langLine]
  if (instruction) {
    lines.push(`User instruction: ${instruction}`)
  }
  lines.push('', `First message: ${message}`)
  return lines.join('\n')
}

export function cleanGeneratedChatTitle(raw: string, maxChars = DEFAULT_MAX_CHARS): string {
  const firstLine = raw.split(/\r?\n/)[0] ?? ''
  const stripped = firstLine
    .trim()
    .replace(/^["'`#*-]+\s*/, '')
    .replace(/["'`]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()

  const limit = Math.max(12, maxChars)
  if (stripped.length <= limit) return stripped
  return `${stripped.slice(0, limit - 1).trimEnd()}…`
}
