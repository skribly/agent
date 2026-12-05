/*
 * The link between the places that answer an approval (the pane's buttons through IPC and the buttons of a system
 * notification) and the sessions that own the screens.
 *
 * The terminal service registers a source that reads the approval a session shows now and writes an answer after
 * reading the screen again; this module only holds it, so the notification service can use it without importing the
 * terminal service (which already imports the notification service).
 */
import type { Approval, ApprovalKind, ApprovalResult } from '@shared/approval'

export interface ApprovalSource {
  current(id: string): Approval | undefined
  answer(id: string, fingerprint: string, kind: ApprovalKind): Promise<ApprovalResult>
}

let source: ApprovalSource | undefined

export function setApprovalSource(next: ApprovalSource): void {
  source = next
}

export const approvalOf = (id: string): Approval | undefined => source?.current(id)

export const answerApproval = (id: string, fingerprint: string, kind: ApprovalKind): Promise<ApprovalResult> =>
  source ? source.answer(id, fingerprint, kind) : Promise.resolve({ ok: false, reason: 'unavailable' })
