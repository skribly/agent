/*
 * Runs a shell command typed in the chat composer in a terminal of the chat's folder and returns its output.
 * The terminal is a shell pane of the app, so it uses the same shell and environment as the other panes; it ends after
 * the command, and it is closed when the command ends, after the time limit or with its chat. The command is refused
 * when the folder is gone (a pane would start in the home folder instead) or when it holds control characters, which a
 * terminal reads as keys. On macOS and Linux the shell gets the command as an argument, so nothing is echoed, a comment
 * or several lines work and the exit code is the command's own; the screen is cleared first, which drops what the
 * shell's start files print. On Windows the command is typed at the prompt and its echo is cut from the output. Keys and tokens in the output are masked here, before the text reaches the chat, its saved
 * file or an agent.
 */
import { statSync } from 'node:fs'
import {
  cleanShellOutput,
  clipShellOutput,
  hasControlCharacters,
  trimBlankLines,
  type ShellResult
} from '@shared/chat-shell'
import { hideKeys } from '@shared/secret-text'
import { createTerminal, getTerminal, killTerminal, readTerminal, settleTerminal, terminalEvents } from './pty'

export const SHELL_TIMEOUT_MS = 120_000

const typedAtPrompt = process.platform === 'win32'
const CLEAR = "printf '\\033c'"

interface Running {
  id?: string
  stopped: boolean
}

const running = new Map<string, Set<Running>>()

const isFolder = (folder: string): boolean => {
  try {
    return statSync(folder).isDirectory()
  } catch {
    return false
  }
}

export function stopChatShells(chatId: string): void {
  for (const job of running.get(chatId) ?? []) {
    job.stopped = true
    if (job.id) killTerminal(job.id)
  }
}

const ended = (id: string, limit: number): Promise<boolean> =>
  new Promise((resolve) => {
    const finish = (timedOut: boolean) => {
      clearTimeout(timer)
      terminalEvents.off('exit', onExit)
      resolve(timedOut)
    }
    const onExit = (event: { id: string }) => {
      if (event.id === id) finish(false)
    }
    const timer = setTimeout(() => finish(true), limit)
    terminalEvents.on('exit', onExit)
    const status = getTerminal(id)?.status
    if (!status || status === 'exited') finish(false)
  })

export async function runChatShell(
  chatId: string,
  cwd: string,
  text: string,
  projectId?: string,
  limit = SHELL_TIMEOUT_MS
): Promise<ShellResult> {
  if (typeof chatId !== 'string' || typeof cwd !== 'string' || typeof text !== 'string' || !text.trim())
    throw new Error('Niepoprawne polecenie powłoki.')
  const command = text.replace(/\r\n?/g, '\n').trim()
  if (hasControlCharacters(command))
    throw new Error('Polecenie zawiera niewidoczne znaki sterujące, więc nie zostało uruchomione.')
  if (!isFolder(cwd)) throw new Error('Folder tego czatu nie istnieje, więc polecenie nie zostało uruchomione.')
  const job: Running = { stopped: false }
  const jobs = running.get(chatId) ?? new Set()
  running.set(chatId, jobs.add(job))
  try {
    const title = hideKeys(command).replace(/\s+/g, ' ').slice(0, 60)
    const { id } = await (typedAtPrompt
      ? createTerminal({ kind: 'shell', cwd, projectId, command, title }, { exitAfter: true, brief: true })
      : createTerminal({ kind: 'shell', cwd, projectId, title }, { script: `${CLEAR}\n${command}`, brief: true }))
    job.id = id
    if (job.stopped) killTerminal(id)
    const timedOut = await ended(id, limit)
    await settleTerminal(id)
    const raw = getTerminal(id) ? readTerminal(id, 2000) : ''
    const exitCode = getTerminal(id)?.exitCode
    killTerminal(id)
    return {
      output: clipShellOutput(hideKeys(typedAtPrompt ? cleanShellOutput(raw, command) : trimBlankLines(raw))),
      exitCode,
      ...(timedOut ? { timedOut } : {})
    }
  } finally {
    jobs.delete(job)
    if (!jobs.size) running.delete(chatId)
  }
}
