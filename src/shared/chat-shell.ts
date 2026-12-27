/*
 * Shell commands from the chat composer: a message that starts with `!` is a command, not a prompt for the agent. It
 * runs in a terminal of the chat's folder, and the chat shows the command and its output. This file reads the command
 * from the typed text and formats the block shown in the chat.
 */

export const SHELL_OUTPUT_CHARS = 20_000

export function shellCommand(text: string): string | undefined {
  const trimmed = text.trim()
  if (!trimmed.startsWith('!') || trimmed.startsWith('!=')) return undefined
  const command = trimmed.slice(1).trim()
  return command || undefined
}

export interface ShellResult {
  output: string
  exitCode?: number
  timedOut?: boolean
}

export function cleanShellOutput(raw: string, command: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  while (lines.length && !lines[0].trim()) lines.shift()
  if (lines.length && lines[0].includes(command)) lines.shift()
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  while (
    lines.length &&
    /^\s*(?:.*[$#%>])\s*$/.test(lines[lines.length - 1]) &&
    lines[lines.length - 1].trim().length < 80 &&
    !/\S\s{2,}\S/.test(lines[lines.length - 1])
  )
    lines.pop()
  const text = lines.join('\n')
  return text.length > SHELL_OUTPUT_CHARS ? `${text.slice(0, SHELL_OUTPUT_CHARS)}\n…` : text
}

export function shellBlock(command: string, result: ShellResult): string {
  const head = `$ ${command}`
  const output = result.output.trimEnd()
  const notes = [
    result.timedOut ? 'przerwane po limicie czasu' : '',
    !result.timedOut && result.exitCode ? `kod wyjścia ${result.exitCode}` : ''
  ].filter(Boolean)
  return [head, output, notes.length ? `(${notes.join(', ')})` : ''].filter(Boolean).join('\n')
}
