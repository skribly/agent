/*
 * Shell commands from the chat composer: a message that starts with `!` is a command, not a prompt for the agent. It
 * runs in a terminal of the chat's folder, and the chat shows the command and its output. This file reads the command
 * from the typed text and formats the block shown in the chat. typedText follows what the person typed: a command runs
 * at once only when every sign of it came from the keyboard, and a text that was pasted, recalled, suggested or put
 * into the composer by something else is confirmed first. withoutShell leaves the commands and their output out of
 * everything that goes to an agent or to a shared view of the chat.
 */

export const SHELL_OUTPUT_CHARS = 20_000

export function shellCommand(text: string): string | undefined {
  const trimmed = text.trim()
  if (!trimmed.startsWith('!') || trimmed.startsWith('!=')) return undefined
  const command = trimmed.slice(1).trim()
  return command || undefined
}

const TYPING = /^(?:insertText|insertLineBreak|insertParagraph|insertCompositionText|insertFromComposition|delete\w+)$/

export const typedText = (
  typed: string,
  before: string,
  after: string,
  inputType: string | undefined
): string | undefined => (typed === before && TYPING.test(inputType ?? '') ? after : after ? undefined : '')

export function hasControlCharacters(text: string): boolean {
  for (const sign of text) {
    const code = sign.charCodeAt(0)
    if ((code < 32 && sign !== '\n' && sign !== '\t') || (code >= 127 && code < 160)) return true
  }
  return false
}

export const withoutShell = <T extends { shell?: boolean }>(messages: readonly T[]): T[] =>
  messages.filter((m) => !m.shell)

export interface ShellResult {
  output: string
  exitCode?: number
  timedOut?: boolean
}

export const trimBlankLines = (text: string): string => text.replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd()

export function cleanShellOutput(raw: string, command: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  while (lines.length && !lines[0].trim()) lines.shift()
  const last = command.split('\n').at(-1) ?? command
  const typed = lines.findLastIndex((line) => line.trimEnd().endsWith(`${last}; exit`))
  const echo = typed >= 0 ? typed : lines[0]?.trimEnd().endsWith(last) ? 0 : -1
  const prompt = echo < 0 ? '' : lines[echo].slice(0, lines[echo].lastIndexOf(last)).trim()
  if (echo >= 0) lines.splice(0, echo + 1)
  const trim = () => {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  }
  trim()
  const atPrompt = () => prompt !== '' && lines.at(-1)?.trim() === prompt
  while (atPrompt()) {
    lines.pop()
    trim()
  }
  if (/^(?:exit|logout)$/.test(lines.at(-1) ?? '')) lines.pop()
  return lines.join('\n')
}

export const clipShellOutput = (text: string): string =>
  text.length > SHELL_OUTPUT_CHARS ? `${text.slice(0, SHELL_OUTPUT_CHARS)}\n…` : text

export interface ShellNotes {
  timedOut: string
  exitCode: (code: number) => string
}

export function shellBlock(command: string, result: ShellResult, notes: ShellNotes): string {
  const output = result.output.trimEnd()
  const note = result.timedOut ? notes.timedOut : result.exitCode ? notes.exitCode(result.exitCode) : ''
  return [`$ ${command}`, output, note ? `(${note})` : ''].filter(Boolean).join('\n')
}
