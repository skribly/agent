/*
 * Pure helpers for steering a follow-up into a running turn: inject when the
 * agent process accepts it, otherwise keep the message on the existing chat queue.
 */
export type SteerReason = 'injected' | 'queued-unsupported' | 'queued-off' | 'queued-busy'

export interface SteerTarget {
  busy: boolean
  steer?: boolean
  injectable?: boolean
}

export interface SteerDecision {
  action: 'inject' | 'queue' | 'send'
  reason: SteerReason | 'send'
}

export function steerEnabled(steer?: boolean): boolean {
  return steer !== false
}

export function decideSteer(target: SteerTarget): SteerDecision {
  if (!target.busy) return { action: 'send', reason: 'send' }
  if (!steerEnabled(target.steer)) return { action: 'queue', reason: 'queued-off' }
  if (target.injectable) return { action: 'inject', reason: 'injected' }
  return { action: 'queue', reason: 'queued-unsupported' }
}

export function steerQueueHint(reason: SteerReason): string | undefined {
  if (reason === 'queued-unsupported')
    return 'Wstrzyknięcie w turę nie jest dostępne dla tego agenta — wiadomość czeka w kolejce.'
  if (reason === 'queued-off') return 'Sterowanie w trakcie tury jest wyłączone — wiadomość czeka w kolejce.'
  return undefined
}
