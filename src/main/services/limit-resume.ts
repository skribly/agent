/*
 * Continues a session after its usage limit resets, when the person asked for it on the limit badge of that session.
 *
 * Each wish is one timer, a minute after the reset time read from the agent's screen; nothing polls. When it fires the
 * message is typed only if the session still shows the limit, is not asking anything and nobody typed in the pane since
 * the wish, because a half-written message would be sent with it; otherwise the wish is dropped and the badge offers to
 * continue by hand. The wishes live in memory, so they end with the app.
 */
import { RESUME_MARGIN_MS, RESUME_TEXT } from '@shared/usage-limit'
import { armLimitResume, getTerminal, lastInputAt, sendText } from './pty'

const timers = new Map<string, ReturnType<typeof setTimeout>>()

function fire(id: string, since: number): void {
  timers.delete(id)
  const t = getTerminal(id)
  if (!t?.limit?.armed) return
  armLimitResume(id, false)
  if (t.status !== 'idle' && t.status !== 'done') return
  if (lastInputAt(id) > since) return
  sendText(id, RESUME_TEXT)
}

export function limitResume(id: string, on: boolean): void {
  const until = getTerminal(id)?.limit?.until
  if (on && !until) throw new Error('Nie wiadomo, kiedy odnowi się limit tej sesji.')
  armLimitResume(id, on)
  clearTimeout(timers.get(id))
  timers.delete(id)
  if (!on || !until) return
  const since = Date.now()
  timers.set(
    id,
    setTimeout(() => fire(id, since), Math.max(0, until + RESUME_MARGIN_MS - since))
  )
}
