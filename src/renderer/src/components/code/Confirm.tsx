/*
 * Renders a focused confirmation dialog for an action that needs explicit approval.
 * It is used by code actions to support keyboard confirmation and cancellation.
 *
 * Confirms an irreversible action; Enter confirms and Esc cancels.
 */

import { useEffect, useRef } from 'react'
import { Modal } from '../ui'
import { Button } from '@skribly/ui/actions'

export interface ConfirmSpec {
  title: string
  text: React.ReactNode
  action: string
  danger?: boolean
  run: () => void
}

export function Confirm({ spec, onClose }: { spec: ConfirmSpec; onClose: () => void }) {
  const ok = useRef<HTMLButtonElement>(null)
  useEffect(() => ok.current?.focus(), [])
  return (
    <Modal
      title={spec.title}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button ref={ok} variant={spec.danger ? 'danger' : 'primary'} onPress={() => (onClose(), spec.run())}>
            {spec.action}
          </Button>
        </>
      }
    >
      <div className="small">{spec.text}</div>
    </Modal>
  )
}
