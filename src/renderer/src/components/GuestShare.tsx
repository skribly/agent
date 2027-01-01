/*
 * Sharing one chat thread with a guest on the local network, from the chat composer toolbar.
 *
 * The composer's More menu starts a guest link for this thread (and the remote-view server, if it is off) and shows the links
 * with a copy button and a stop button. Below the conversation, the proposals the guest sent through that link are
 * listed; "Wyślij" sends a proposal through the chat's own send, "Odrzuć" drops it. Shares and proposals live in the
 * main process only while the app is open; this component reads them and follows the guest:proposals event.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { GuestShareInfo } from '@shared/remote-view'
import { api, on } from '../lib/api'
import { useChats } from '../store/chats'
import { attempt, useApp } from '../store/app'
import { mayHandOver } from '../store/hand-over'
import { Button } from '@skribly/ui/actions'

const EMPTY: GuestShareInfo = { shares: [], proposals: [] }

let current: GuestShareInfo = EMPTY
const listeners = new Set<(info: GuestShareInfo) => void>()
let subscribed = false

function publish(info: GuestShareInfo): void {
  current = info
  for (const l of listeners) l(info)
}

function useGuestShares(): GuestShareInfo {
  const [info, setInfo] = useState(current)
  useEffect(() => {
    listeners.add(setInfo)
    if (!subscribed) {
      subscribed = true
      on('guest:proposals', publish)
    }
    void api
      .guestShareInfo()
      .then(publish)
      .catch(() => undefined)
    return () => {
      listeners.delete(setInfo)
    }
  }, [])
  return info
}

const copy = (text: string) =>
  void navigator.clipboard.writeText(text).then(
    () => useApp.getState().toast('ok', 'Skopiowano link.'),
    () => useApp.getState().toast('error', 'Nie udało się skopiować do schowka.')
  )

export function useGuestShare(chatId: string): { shared: boolean; toggle: () => void; panel: ReactNode } {
  const info = useGuestShares()
  const share = info.shares.find((s) => s.chatId === chatId)
  const [open, setOpen] = useState(false)
  const toggle = async () => {
    if (share) return setOpen((o) => !o)
    const next = await attempt(() => api.guestShareStart(chatId))
    if (next) setOpen(true)
  }
  const panel = share && open && (
    <div className="guest-share" style={{ display: 'grid', gap: 6, padding: '6px 2px' }}>
      <span className="small muted">
        Link dla gościa (ta sama sieć lokalna). Gość widzi tylko ten wątek i może zaproponować wiadomość; wyślesz ją
        albo odrzucisz tutaj. Udostępnienie kończy się z zamknięciem aplikacji.
      </span>
      {share.urls.map((url) => (
        <div key={url} className="row" style={{ gap: 8 }}>
          <code className="small grow" data-private style={{ wordBreak: 'break-all' }}>
            {url}
          </code>
          <Button variant="outline" size="sm" onPress={() => copy(url)}>
            Kopiuj link
          </Button>
        </div>
      ))}
      <div className="row" style={{ gap: 8 }}>
        <Button
          variant="outline"
          size="sm"
          onPress={() => void attempt(() => api.guestShareStop(share.id)).then(() => setOpen(false))}
        >
          Zakończ udostępnianie
        </Button>
        <Button variant="ghost" size="sm" onPress={() => setOpen(false)}>
          Ukryj
        </Button>
      </div>
    </div>
  )
  return { shared: Boolean(share), toggle: () => void toggle(), panel }
}

export function GuestProposals({ chatId }: { chatId: string }) {
  const info = useGuestShares()
  const proposals = info.proposals.filter((p) => p.chatId === chatId)
  if (!proposals.length) return null
  const send = async (id: string, text: string) => {
    if (!(await mayHandOver(text))) return
    await useChats.getState().send(chatId, text)
    await attempt(() => api.guestProposalResolve(id))
  }
  return (
    <div className="guest-proposals" style={{ display: 'grid', gap: 6, padding: '0 2px' }}>
      {proposals.map((p) => (
        <div key={p.id} className="toolbar-row">
          <span className="small muted">Propozycja gościa:</span>
          <span className="small grow" style={{ whiteSpace: 'pre-wrap' }}>
            {p.text}
          </span>
          <Button size="sm" variant="outline" onPress={() => void send(p.id, p.text)}>
            Wyślij
          </Button>
          <Button size="sm" variant="ghost" onPress={() => void attempt(() => api.guestProposalResolve(p.id))}>
            Odrzuć
          </Button>
        </div>
      ))}
    </div>
  )
}
