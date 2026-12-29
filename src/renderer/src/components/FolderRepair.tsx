/*
 * The offer shown on a session whose working folder is gone: choose another folder, continue without the project, or
 * check again once the folder is back.
 *
 * A chat asks the main process whether its folder exists when it is shown, when its agent stops answering and when the
 * window gets the focus back; there is no timer. A pane knows it from its start (cwdMissing). The offer goes away once
 * the session has a folder, and the focus moves to the text field of the session.
 */
import { useEffect, useRef, useState } from 'react'
import { FolderX } from 'lucide-react'
import type { FolderFix } from '@shared/session-folder'
import type { TerminalInfo } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { attempt } from '../store/app'
import type { Chat } from '../store/chats'
import { isMissing, repairChat, repairTerminal } from '../store/session-folder'

type Repair = (action: FolderFix['action']) => Promise<boolean>

const focusSession = (id: string, dock: boolean): void =>
  void setTimeout(
    () => document.querySelector<HTMLElement>(`${dock ? '.dock' : `[data-pane="${id}"]`} textarea`)?.focus(),
    120
  )

function Offer({ cwd, text, disabled, repair }: { cwd: string; text: string; disabled?: boolean; repair: Repair }) {
  const [running, setRunning] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])
  const run = (action: FolderFix['action']) => {
    setRunning(true)
    void attempt(() => repair(action)).finally(() => alive.current && setRunning(false))
  }
  const off = disabled || running
  return (
    <section className="folder-repair" aria-label="Brak folderu sesji">
      <FolderX size={16} aria-hidden />
      <p className="grow small">
        <strong>Folder tej sesji już nie istnieje:</strong> <code translate="no">{cwd}</code>
        <br />
        <span className="muted">{text}</span>
      </p>
      <span className="row wrap folder-repair-actions">
        <Button size="sm" isDisabled={off} onPress={() => run('folder')}>
          Wybierz inny folder…
        </Button>
        <Button size="sm" variant="outline" isDisabled={off} onPress={() => run('detach')}>
          Kontynuuj bez projektu
        </Button>
        <Button size="sm" variant="outline" isDisabled={off} onPress={() => run('retry')}>
          Sprawdź ponownie
        </Button>
      </span>
    </section>
  )
}

export function ChatFolderRepair({ chat }: { chat: Chat }) {
  const { id, cwd, busy, dock } = chat
  const [missing, setMissing] = useState<string>()
  useEffect(() => {
    if (busy) return undefined
    let live = true
    const check = () =>
      void isMissing(cwd)
        .then((gone) => live && setMissing(gone ? cwd : undefined))
        .catch(() => undefined)
    check()
    window.addEventListener('focus', check)
    return () => {
      live = false
      window.removeEventListener('focus', check)
    }
  }, [cwd, busy])
  if (missing !== cwd) return null
  return (
    <Offer
      cwd={cwd}
      disabled={busy}
      text="Agent nie może tu odpowiedzieć. W nowym folderze dostanie wcześniejsze wiadomości tej rozmowy."
      repair={async (action) => {
        const done = await repairChat(id, action)
        if (!done) return false
        if (action === 'retry') setMissing(undefined)
        focusSession(id, dock === true)
        return true
      }}
    />
  )
}

export function PaneFolderRepair({ t }: { t: TerminalInfo }) {
  if (!t.cwdMissing) return null
  return (
    <Offer
      cwd={t.cwd}
      text="Panel wystartował w folderze domowym. Naprawa uruchomi go ponownie we wskazanym miejscu."
      repair={async (action) => {
        const done = await repairTerminal(t, action)
        if (done) focusSession(t.id, false)
        return done
      }}
    />
  )
}
