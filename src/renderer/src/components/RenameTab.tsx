/*
 * The dialog that names a tab of the Agents view, opened by a double click on the tab. It is the app's own, because
 * window.prompt does nothing in Electron.
 */
import { useState } from 'react'
import { Button } from '@skribly/ui/actions'
import { TextField } from '@skribly/ui/forms'
import { Modal } from './ui'

interface RenameTabProps {
  title: string
  onSave: (title: string) => void
  onClose: () => void
}

export function RenameTab({ title, onSave, onClose }: RenameTabProps) {
  const [name, setName] = useState(title)
  const save = () => {
    if (!name.trim()) return
    onSave(name.trim())
    onClose()
  }
  return (
    <Modal
      title="Nazwa karty"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!name.trim()} onPress={save}>
            Zapisz
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <TextField label="Nazwa" value={name} onChange={setName} autoComplete="off" />
      </form>
    </Modal>
  )
}
