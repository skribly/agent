/*
 * Tells when an agent keeps running a command that keeps failing, so the app can offer to stop it before it burns the
 * context and the limits. A pure function over the steps of one turn.
 *
 * Failing, changing a file and trying again is how an agent repairs something, so a change of a file between two tries
 * starts a new row. It is a loop when the same command failed IN_ROW times with nothing changed between, or IN_ALL
 * times in spite of the changes. A pass of the command ends its row, and so does an agent that went on to other
 * commands: the failed command must be among the last RECENT ones.
 */
export type WorkStep = { t: 'edit' } | { t: 'run'; command: string; failed: boolean }

export interface RetryLoop {
  command: string
  times: number
}

export const IN_ROW = 3
export const IN_ALL = 6
export const RECENT = 3

export const sameCommand = (command: string): string =>
  command
    .replaceAll(/\s+/g, ' ')
    .replaceAll(/--port[= ]\d+/g, '--port')
    .trim()

export function retryLoop(steps: readonly WorkStep[]): RetryLoop | undefined {
  const failures = new Map<string, { row: number; all: number; command: string }>()
  for (const step of steps) {
    if (step.t === 'edit') {
      for (const had of failures.values()) had.row = 0
      continue
    }
    const key = sameCommand(step.command)
    if (!step.failed) {
      failures.delete(key)
      continue
    }
    const had = failures.get(key) ?? { row: 0, all: 0, command: step.command }
    failures.set(key, { row: had.row + 1, all: had.all + 1, command: step.command })
  }
  const recent = steps.flatMap((step) => (step.t === 'run' ? [sameCommand(step.command)] : [])).slice(-RECENT)
  for (const key of recent.toReversed()) {
    const had = failures.get(key)
    if (had && (had.row >= IN_ROW || had.all >= IN_ALL)) return { command: had.command.trim(), times: had.all }
  }
  return undefined
}
