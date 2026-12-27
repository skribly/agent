/*
 * The child processes that must not outlive the app, and the one flag that says it is quitting. `before-quit` calls
 * endChildren: from then on startChild starts nothing more, and every process it started that still runs is ended (the
 * watch of Docker events, an agent run of a chat or a pipeline, an ACP agent, a clone, a search, a test of an MCP
 * server). Without the flag a start that was already under way, such as the last steps of the app's start or a prompt
 * that waits for its tracker token, came after everything had been stopped and left its process behind. Not started
 * here on purpose: an external editor, Docker Desktop and the macOS update script, which are meant to stay, and the
 * short commands of run() in env.ts, which end by themselves and may be half-way through a write. The panes and the
 * development build have an end of their own and only ask isQuitting. No Electron import, so tests drive it directly.
 */
import type { ChildProcess } from 'node:child_process'

let quitting = false
const live = new Map<ChildProcess, () => void>()

export const isQuitting = (): boolean => quitting

export function refuseWhenQuitting(): void {
  if (quitting) throw new Error('Aplikacja się zamyka.')
}

export function startChild<T extends ChildProcess>(start: () => T, end: (child: T) => void = (c) => void c.kill()): T {
  refuseWhenQuitting()
  const child = start()
  live.set(child, () => end(child))
  const forget = () => live.delete(child)
  child.once('exit', forget)
  child.once('error', () => child.pid === undefined && forget())
  return child
}

export function endChildren(): void {
  quitting = true
  for (const end of live.values()) {
    try {
      end()
    } catch {}
  }
  live.clear()
}
