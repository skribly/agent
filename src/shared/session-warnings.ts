/*
 * What the watch over sessions tells the interface: for each session the files another session changes at the same time
 * and the command that keeps failing. Both parts are left out when there is nothing to say, and a session without either
 * is not in the list. The titles of the other sessions are the renderer's, which knows the panes and the chats; `title` is
 * given only for a session it does not know, a step of a pipeline.
 */
import type { SharedFiles } from './parallel-conflicts'
import type { RetryLoop } from './retry-loop'

export interface SessionWarning {
  title?: string
  conflict?: SharedFiles
  retry?: RetryLoop
}

export type WarningKind = Exclude<keyof SessionWarning, 'title'>

export type SessionWarnings = Record<string, SessionWarning>
