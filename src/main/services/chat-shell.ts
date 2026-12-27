/*
 * Runs a shell command typed in the chat composer in a terminal of the chat's folder and returns its output.
 * The terminal is a shell pane of the app, so it uses the same shell and environment as the other panes; it ends after
 * the command, and it is closed when the command ends or after the time limit.
 */
import { cleanShellOutput, type ShellResult } from '@shared/chat-shell'
import { createTerminal, getTerminal, killTerminal, readTerminal, terminalEvents } from './pty'

export const SHELL_TIMEOUT_MS = 120_000

export async function runChatShell(cwd: string, command: string, projectId?: string): Promise<ShellResult> {
  const term = await createTerminal(
    { kind: 'shell', cwd, projectId, command, title: command.slice(0, 60) },
    { exitAfter: true }
  )
  let timedOut = false
  await new Promise<void>((resolve) => {
    if (getTerminal(term.id)?.status === 'exited') return resolve()
    const timer = setTimeout(() => {
      timedOut = true
      done()
    }, SHELL_TIMEOUT_MS)
    const onExit = (event: { id: string }) => {
      if (event.id === term.id) done()
    }
    const done = () => {
      clearTimeout(timer)
      terminalEvents.off('exit', onExit)
      resolve()
    }
    terminalEvents.on('exit', onExit)
  })
  let raw = ''
  try {
    raw = readTerminal(term.id, 2000)
  } catch {
    raw = ''
  }
  const exitCode = getTerminal(term.id)?.exitCode
  killTerminal(term.id)
  return { output: cleanShellOutput(raw, command), exitCode, ...(timedOut ? { timedOut } : {}) }
}
