/*
 * The bar under a pane whose agent waits for a decision: the question, the subagent name when the screen names one, the command or file it is about, and a button for
 * each choice the screen offers (yes, yes and do not ask again, no), labelled with the agent's own words.
 *
 * The bar is drawn only from the approval the main process read off the screen of that session. A button sends no key by
 * itself: it asks the main process to answer that exact question, and the main process reads the screen again and writes
 * the keys only if the same question is still there; otherwise the bar says it was already answered. The bar never takes
 * focus and has no shortcut of its own, so a key meant for the terminal can never press a button.
 */

import { useState } from 'react'
import type { ApprovalKind } from '@shared/approval'
import type { TerminalInfo } from '@shared/types'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n'

export function ApprovalBar({ t }: { t: TerminalInfo }) {
  const [busy, setBusy] = useState<ApprovalKind>()
  const approval = t.approval
  if (t.status !== 'blocked' || !approval) return null
  const first = approval.command?.split('\n')[0]
  const more = (approval.command?.includes('\n') ?? false) || (first?.length ?? 0) > 160

  const answer = (kind: ApprovalKind) =>
    attempt(async () => {
      setBusy(kind)
      try {
        const result = await api.termApprove(t.id, approval.fingerprint, kind)
        if (result.ok) return
        const toast = useApp.getState().toast
        if (result.reason === 'already-answered') toast('info', 'Już odpowiedziano. Nic nie wysłano.')
        else toast('error', 'Nie udało się wysłać odpowiedzi. Odpowiedz w terminalu.')
      } finally {
        setBusy(undefined)
      }
    })

  return (
    <section className="approval-bar" aria-label="Decyzja agenta">
      <div className="approval-text">
        {approval.subagent && (
          <span className="approval-subagent ellipsis" title={approval.subagent}>
            {tr('Subagent')}: {approval.subagent}
          </span>
        )}
        <span className="approval-question ellipsis" title={approval.question}>
          {approval.question}
        </span>
        {first && (
          <code className="approval-command ellipsis" title={approval.command}>
            {first.slice(0, 160)}
            {more ? '…' : ''}
          </code>
        )}
      </div>
      <div className="row approval-actions">
        {approval.options.map((o) => (
          <Button
            key={o.kind}
            size="sm"
            {...(o.kind === 'no'
              ? { variant: 'danger' as const }
              : o.kind === 'always'
                ? { variant: 'outline' as const }
                : {})}
            isDisabled={!!busy}
            aria-label={o.label}
            onPress={() => void answer(o.kind)}
          >
            <span className="ellipsis approval-option" title={o.label}>
              {o.label}
            </span>
          </Button>
        ))}
      </div>
    </section>
  )
}
