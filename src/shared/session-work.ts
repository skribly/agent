/*
 * What an agent does in a session, read from the records it leaves: the shell commands it runs, the files it changes and
 * whether each of them went through. Pure functions, used by the watch over sessions in the main process.
 *
 * workOfLine reads one line of JSON. It knows the session file and the stream of Claude Code (tool_use and tool_result
 * blocks), the session file of Codex (function calls, apply_patch and their outputs), the events of `codex exec` and
 * the tool calls of Cursor. workOfAcp reads a session/update of the Agent Client Protocol. A line that is something
 * else, or damaged, gives nothing. The text of a conversation is never returned.
 *
 * A call and its result are joined by id. A result is ok, failed or refused (the person said no, which is no error of
 * the agent); an output without an exit code says nothing about a command.
 */
export type WorkOutcome = 'ok' | 'failed' | 'refused'

export type WorkEvent =
  | { t: 'command'; id: string; command: string; at?: number }
  | { t: 'edit'; id: string; files: string[]; at?: number }
  | { t: 'result'; id: string; outcome: WorkOutcome; at?: number }

type Json = Record<string, unknown>

const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const obj = (value: unknown): Json => (isJson(value) ? value : {})
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isJson) : [])
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

function parsed(text: string): Json {
  try {
    return obj(JSON.parse(text))
  } catch {
    return {}
  }
}

const SHELL_WRAP = /^\S*sh -l?c (['"])([\s\S]*)\1$/

function commandText(value: unknown): string {
  if (typeof value === 'string') return SHELL_WRAP.exec(value.trim())?.[2] ?? value
  if (!Array.isArray(value) || !value.every((part) => typeof part === 'string')) return ''
  return /^-l?c$/.test(value[1] ?? '') && value.length === 3 ? value[2] : value.join(' ')
}

const PATCH_FILE = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm

const patchFiles = (patch: string): string[] =>
  patch.includes('*** Begin Patch') ? [...patch.matchAll(PATCH_FILE)].map((match) => match[1].trim()) : []

const callOf = (id: string, command: string, files: string[]): WorkEvent[] => {
  if (!id) return []
  if (files.length) return [{ t: 'edit', id, files }]
  return command.trim() ? [{ t: 'command', id, command }] : []
}

const REFUSED = /^(?:The user doesn't want to|\[Request interrupted)|rejected by user|aborted by user/i

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : list(content)
        .map((part) => str(part.text))
        .join('\n')

function claudeWork(line: Json): WorkEvent[] {
  return list(obj(line.message).content).flatMap((block): WorkEvent[] => {
    if (line.type === 'assistant' && block.type === 'tool_use') {
      const input = obj(block.input)
      const file = str(input.file_path) || str(input.notebook_path)
      if (block.name === 'Bash' || block.name === 'PowerShell') return callOf(str(block.id), str(input.command), [])
      return /^(?:Edit|MultiEdit|Write|NotebookEdit)$/.test(str(block.name)) && file
        ? callOf(str(block.id), '', [file])
        : []
    }
    if (line.type !== 'user' || block.type !== 'tool_result' || !block.tool_use_id) return []
    const failed = block.is_error === true
    const outcome = failed ? (REFUSED.test(textOf(block.content)) ? 'refused' : 'failed') : 'ok'
    return [{ t: 'result', id: str(block.tool_use_id), outcome }]
  })
}

const EXIT = /(?:Process exited with code|Exit code:?) (-?\d+)/

function outputCode(output: unknown): number | undefined {
  const text = typeof output === 'string' ? output : str(obj(output).content) || textOf(output)
  const code = obj(parsed(text).metadata).exit_code
  if (typeof code === 'number') return code
  const found = EXIT.exec(text.slice(0, 2000))
  return found ? Number(found[1]) : undefined
}

const codeResult = (id: string, code: unknown): WorkEvent[] =>
  id && typeof code === 'number' ? [{ t: 'result', id, outcome: code === 0 ? 'ok' : 'failed' }] : []

const CODEX_SHELLS = new Set(['shell', 'shell_command', 'exec_command', 'container.exec', 'local_shell'])

function codexWork(item: Json): WorkEvent[] {
  const id = str(item.call_id)
  if (item.type === 'local_shell_call') return callOf(id, commandText(obj(item.action).command), [])
  if (item.type === 'function_call' || item.type === 'custom_tool_call') {
    const args = parsed(str(item.arguments))
    const command = commandText(args.command ?? args.cmd)
    if (item.name === 'apply_patch') return callOf(id, '', patchFiles(str(item.input) || str(args.input)))
    return CODEX_SHELLS.has(str(item.name)) ? callOf(id, command, patchFiles(command)) : []
  }
  if (item.type !== 'function_call_output' && item.type !== 'custom_tool_call_output') return []
  const text = typeof item.output === 'string' ? item.output : ''
  return REFUSED.test(text.slice(0, 200))
    ? [{ t: 'result', id, outcome: 'refused' }]
    : codeResult(id, outputCode(item.output))
}

function codexExecWork(item: Json): WorkEvent[] {
  const id = str(item.id)
  if (item.type === 'command_execution')
    return [...callOf(id, commandText(item.command), []), ...codeResult(id, item.exit_code)]
  if (item.type !== 'file_change') return []
  const files = list(item.changes).flatMap((change) => (str(change.path) ? [str(change.path)] : []))
  return [...callOf(id, '', files), { t: 'result', id, outcome: item.status === 'failed' ? 'failed' : 'ok' }]
}

function cursorWork(line: Json): WorkEvent[] {
  const [name, value] = Object.entries(obj(line.tool_call))[0] ?? ['', undefined]
  const id = str(line.call_id)
  const args = obj(obj(value).args)
  const result = obj(obj(value).result)
  const files = /^(?:write|edit|delete)ToolCall$/.test(name) && str(args.path) ? [str(args.path)] : []
  const call = callOf(id, name === 'shellToolCall' ? str(args.command) : '', files)
  if (!call.length || line.subtype !== 'completed') return []
  const refused = 'rejected' in result
  const failed = !('success' in result) || Number(obj(result.success).exitCode ?? 0) !== 0
  return [...call, { t: 'result', id, outcome: refused ? 'refused' : failed ? 'failed' : 'ok' }]
}

const INTERESTING = /tool_use|tool_result|_call|command_execution|file_change/

export function workOfLine(text: string): WorkEvent[] {
  if (!INTERESTING.test(text)) return []
  const line = parsed(text)
  const at = Date.parse(str(line.timestamp))
  const found =
    line.type === 'response_item'
      ? codexWork(obj(line.payload))
      : line.type === 'item.completed'
        ? codexExecWork(obj(line.item))
        : line.type === 'tool_call'
          ? cursorWork(line)
          : claudeWork(line)
  return Number.isFinite(at) ? found.map((event) => ({ ...event, at })) : found
}

export function workOfAcp(update: unknown): WorkEvent[] {
  const call = obj(update)
  const id = str(call.toolCallId)
  if (!id || (call.sessionUpdate !== 'tool_call' && call.sessionUpdate !== 'tool_call_update')) return []
  const files = [...list(call.locations), ...list(call.content).filter((part) => part.type === 'diff')]
  const paths = [...new Set(files.flatMap((file) => (str(file.path) ? [str(file.path)] : [])))]
  const command = commandText(obj(call.rawInput).command) || str(call.title).replaceAll('`', '')
  const events =
    call.kind === 'execute'
      ? callOf(id, command, [])
      : /^(?:edit|delete|move)$/.test(str(call.kind))
        ? callOf(id, '', paths)
        : []
  const raw = obj(call.rawOutput)
  const code = Number(raw.exitCode ?? raw.exit_code ?? 0)
  if (call.status === 'failed' || (call.status === 'completed' && code !== 0))
    return [...events, { t: 'result', id, outcome: 'failed' }]
  return call.status === 'completed' ? [...events, { t: 'result', id, outcome: 'ok' }] : events
}
