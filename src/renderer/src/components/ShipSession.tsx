/*
 * Finishes a session in one confirmed step: commit what changed, push the branch and open a pull or merge request.
 * useShipSession gives the chat composer the action for its More menu and the dialog to render.
 *
 * The dialog first reads the git status, the forge login and a proposed commit message, lists the steps that will
 * run and anything that stops them, and runs nothing until the person confirms. Base branches are refused.
 */
import { useState, type ReactNode } from 'react'
import type { ForgePrInfo, GitStatus } from '@shared/types'
import { shipBlockers, shipSteps, type ShipStep } from '@shared/ship-flow'
import { mrNumber } from '@shared/merge-request'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { tr } from '../i18n'
import { Modal, Spinner } from './ui'
import { Button } from '@skribly/ui/actions'

interface Plan {
  status: GitStatus
  info: ForgePrInfo
  base?: string
}

const LABEL: Record<ShipStep, string> = {
  commit: 'Commit wszystkich zmian',
  push: 'Wypchnięcie gałęzi',
  pr: 'Pull request albo merge request'
}

export interface ShipSessionTools {
  open: () => void
  ready: boolean
  loading: boolean
  dialog: ReactNode
}

export function useShipSession(own?: string): ShipSessionTools {
  const appProjectId = useApp((s) => s.projectId)
  const projectId = own || appProjectId
  const project = useApp((s) => s.projects.find((p) => p.id === projectId))
  const [plan, setPlan] = useState<Plan>()
  const [message, setMessage] = useState('')
  const [running, setRunning] = useState<ShipStep | ''>('')
  const [loading, setLoading] = useState(false)

  const open = () =>
    attempt(async () => {
      if (!projectId) throw new Error('Wybierz projekt.')
      setLoading(true)
      try {
        const [status, info] = await Promise.all([api.gitStatus(projectId), api.forgePrInfo(projectId)])
        const proposal = status.files.length ? await api.commitPropose(projectId).catch(() => undefined) : undefined
        setMessage(proposal?.message || '')
        setPlan({ status, info, base: project?.config.baseBranch })
      } finally {
        setLoading(false)
      }
    })

  const close = () => !running && setPlan(undefined)

  const run = (p: Plan, steps: ShipStep[]) =>
    attempt(async () => {
      if (!projectId) return
      try {
        if (steps.includes('commit')) {
          setRunning('commit')
          if (!message.trim()) throw new Error('Wpisz wiadomość commita.')
          const unstaged = p.status.files.filter((f) => !f.staged).map((f) => f.path)
          if (unstaged.length) await api.gitStage(projectId, unstaged, true)
          await api.gitCommit(projectId, message.trim())
        }
        if (steps.includes('push')) {
          setRunning('push')
          await api.gitPush(projectId)
        }
        setRunning('pr')
        const r = p.info.forge === 'gitlab' ? await api.forgePrCreate(projectId) : await api.ghPrCreate(projectId)
        const n = mrNumber(r.url) || r.url.split('/').pop()
        setPlan(undefined)
        useApp
          .getState()
          .toast(
            'ok',
            r.created
              ? tr('Gotowe — otwarto #{0}.').replace('{0}', String(n))
              : tr('Gotowe — wypchnięto do istniejącego #{0}.').replace('{0}', String(n))
          )
        void api.openExternal(r.url).catch(() => undefined)
      } finally {
        setRunning('')
      }
    })

  const steps = plan ? shipSteps(plan) : []
  const blockers = plan ? shipBlockers({ status: plan.status, base: plan.base, forge: plan.info }) : []
  const noun = plan?.info.forge === 'gitlab' ? 'merge request' : 'pull request'

  const dialog = plan && (
    <Modal
      title="Wyślij do recenzji"
      onClose={close}
      footer={
        <>
          <Button variant="outline" isDisabled={Boolean(running)} onPress={close}>
            Anuluj
          </Button>
          <Button
            variant="primary"
            isDisabled={Boolean(blockers.length) || Boolean(running) || (steps.includes('commit') && !message.trim())}
            onPress={() => void run(plan, steps)}
          >
            {running ? <Spinner /> : 'Zatwierdź i wyślij'}
          </Button>
        </>
      }
    >
      <div className="small col">
        <div>
          {tr('Gałąź')}: <code>{plan.status.branch || '—'}</code>
          {plan.base ? ` → ${plan.base}` : ''} · {noun}
        </div>
        <ol className="ship-steps">
          {steps.map((s) => (
            <li key={s} className={running === s ? 'active' : undefined}>
              {tr(LABEL[s])}
              {s === 'commit' ? ` (${plan.status.files.length})` : ''}
            </li>
          ))}
        </ol>
        {steps.includes('commit') && (
          <textarea
            className="sk-textarea"
            aria-label={tr('Wiadomość commita')}
            placeholder={tr('Wiadomość commita')}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        )}
        {blockers.map((b) => (
          <div key={b} className="ship-blocker">
            {tr(b)}
          </div>
        ))}
      </div>
    </Modal>
  )

  return { open: () => void open(), ready: Boolean(projectId) && !loading, loading, dialog }
}
