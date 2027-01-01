/*
 * Watching a pull request from a chat: the composer's More menu asks for its number or link in a dialog, and the
 * watches of this chat are listed under the message field, each with a button that stops it. The dialog is the app's
 * own, because window.prompt does nothing in Electron.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { PrWatch } from '@shared/pr-watch'
import { Button } from '@skribly/ui/actions'
import { TextField } from '@skribly/ui/forms'
import { api, on } from '../lib/api'
import { attempt, useApp } from '../store/app'
import type { Chat } from '../store/chats'
import { Modal } from './ui'

export function useChatPrWatch(chat: Chat): { ask: () => void; list: ReactNode; dialog: ReactNode } {
  const [watches, setWatches] = useState<PrWatch[]>([])
  const [ref, setRef] = useState<string>()
  const appProjectId = useApp((s) => s.projectId)
  const projectId = chat.projectId || appProjectId
  useEffect(() => {
    const read = () =>
      void api
        .prWatchList(chat.id)
        .then(setWatches)
        .catch(() => undefined)
    read()
    return on('pr-watch:update', ({ watch }) => {
      if (watch.chatId === chat.id) read()
    })
  }, [chat.id])

  const close = () => setRef(undefined)
  const start = () =>
    attempt(async () => {
      if (!projectId) throw new Error('Wybierz projekt.')
      const wanted = ref?.trim()
      if (!wanted) return
      const watch = await api.prWatchStart({ projectId, ref: wanted, chatId: chat.id })
      setWatches(await api.prWatchList(chat.id))
      close()
      useApp.getState().toast('ok', `Śledzę PR #${watch.number}.`)
    })

  const list = watches.length > 0 && (
    <div className="toolbar-row">
      {watches.map((watch) => (
        <Button
          key={watch.id}
          size="sm"
          variant="outline"
          onPress={() =>
            void attempt(async () => {
              await api.prWatchStop(watch.id)
              setWatches(await api.prWatchList(chat.id))
            })
          }
        >
          {`Śledzenie ${watch.number} (${watch.state}) · Zatrzymaj`}
        </Button>
      ))}
    </div>
  )

  const dialog = ref !== undefined && (
    <Modal
      title="Śledź pull request"
      onClose={close}
      footer={
        <>
          <Button variant="outline" onPress={close}>
            Anuluj
          </Button>
          <Button isDisabled={!ref.trim()} onPress={() => void start()}>
            Śledź PR
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void start()
        }}
      >
        <TextField label="Numer albo odnośnik pull requesta" value={ref} onChange={setRef} autoComplete="off" />
      </form>
    </Modal>
  )

  return { ask: () => setRef(''), list, dialog }
}
