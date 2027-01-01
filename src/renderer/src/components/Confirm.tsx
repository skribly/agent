/*
 * A question before something is removed: a title, one sentence and a button that stays busy until the action ends.
 */
import { Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@skribly/ui/actions'
import { Modal, Spinner } from './ui'

export function Confirm({
  title,
  text,
  action,
  onConfirm,
  onClose
}: {
  title: string
  text: ReactNode
  action: string
  onConfirm: () => Promise<unknown>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy} onPress={() => (setBusy(true), void onConfirm().finally(onClose))}>
            {busy ? <Spinner /> : <Trash2 />} {action}
          </Button>
        </>
      }
    >
      <p className="muted">{text}</p>
    </Modal>
  )
}
