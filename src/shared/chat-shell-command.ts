/*
 * Parses shell commands entered directly in the chat composer (`!cmd` or `/sh cmd`),
 * builds folder-bound execution specs, and formats output blocks for the chat log.
 */

export interface ChatShellRequest {
  command: string
  cwd: string
}

export interface ChatShellResult {
  command: string
  cwd: string
  exitCode: number
  stdout: string
  stderr: string
  durationMs: number
}

const DEFAULT_MAX_OUTPUT = 8_000

export function parseChatShellCommand(input: string): string | undefined {
  const trimmed = input.trim()
  if (trimmed.startsWith('!')) {
    const cmd = trimmed.slice(1).trim()
    return cmd || undefined
  }
  if (trimmed.startsWith('/sh ')) {
    const cmd = trimmed.slice(4).trim()
    return cmd || undefined
  }
  return undefined
}

export function buildChatShellRequest(input: string, cwd: string): ChatShellRequest | undefined {
  const command = parseChatShellCommand(input)
  const folder = cwd.trim()
  if (!command || !folder) return undefined
  return { command, cwd: folder }
}

function clipOutput(text: string, maxChars: number): string {
  const clean = text.trimEnd()
  if (clean.length <= maxChars) return clean
  const kept = clean.slice(0, maxChars).trimEnd()
  return `${kept}\n… [truncated ${clean.length - kept.length} chars]`
}

export function formatChatShellBlock(result: ChatShellResult, maxChars = DEFAULT_MAX_OUTPUT): string {
  const limit = Math.max(120, maxChars)
  const status = result.exitCode === 0 ? 'ok (exit 0)' : `failed (exit ${result.exitCode})`
  const lines = [
    `$ ${result.command}`,
    `cwd: ${result.cwd} · ${status} · ${Math.max(0, Math.round(result.durationMs))} ms`
  ]

  const stdout = clipOutput(result.stdout, limit)
  const stderr = clipOutput(result.stderr, limit)
  if (stdout) {
    lines.push('', '```text', stdout, '```')
  }
  if (stderr) {
    lines.push('', 'stderr:', '```text', stderr, '```')
  }
  if (!stdout && !stderr) {
    lines.push('', '(no output)')
  }
  return lines.join('\n')
}
