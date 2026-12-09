/*
 * Shows the windows open on the desktop so the person can attach a snapshot of one to the draft.
 *
 * The list comes from the main process (desktopCapturer, ADR 0006 step 1) and shows a small thumbnail with the
 * window title. Picking a window saves a larger snapshot into the attachments folder and hands its path to the
 * caller, which adds it to the draft like a picked file. Step 2 also attaches a text file with the on-screen
 * text read by the system's text recognition; when there is none, the dialog stays open with a short note that
 * says why, and the snapshot is already attached. A refused Screen Recording permission on macOS, a failed
 * list and an empty desktop are each said in the dialog. Nothing is captured until the dialog is opened, and the
 * snapshot stays on this computer until the person sends the draft. The text of step 2 is not shown yet.
 */
import { useCallback, useEffect, useState } from 'react'
import { AppWindow } from 'lucide-react'
import type { WindowCapture, WindowCaptureList } from '@shared/types'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Modal, Spinner } from './ui'

export function WindowCaptureDialog({
  onPick,
  onClose
}: {
  onPick: (paths: string[], note?: string) => void
  onClose: () => void
}) {
  const [list, setList] = useState<WindowCaptureList | undefined>()
  const [saving, setSaving] = useState<string | undefined>()
  const [note, setNote] = useState<string | undefined>()
  const load = useCallback(() => {
    void attempt(() => api.windowCaptureList()).then((next) =>
      setList(next ?? { status: 'failed', message: tr('Nie udało się odczytać listy okien.') })
    )
  }, [])
  useEffect(() => {
    load()
  }, [load])
  const pick = (win: WindowCapture) =>
    void attempt(async () => {
      setSaving(win.id)
      try {
        const saved = await api.windowCaptureSave(win.id)
        const message = saved.text && saved.text !== 'ok' ? saved.message : undefined
        onPick(saved.files, message)
        if (message) setNote(message)
        else onClose()
      } finally {
        setSaving(undefined)
      }
    })
  return (
    <Modal title={tr('Dołącz zrzut okna')} onClose={onClose} wide>
      {!list && (
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <Spinner /> {tr('Odczytywanie okien…')}
        </div>
      )}
      {list && list.status !== 'ok' && (
        <div className="col" style={{ gap: 8 }}>
          <p>{list.message}</p>
          {list.status === 'failed' && (
            <div>
              <Button
                variant="ghost"
                size="sm"
                onPress={() => {
                  setList(undefined)
                  load()
                }}
              >
                {tr('Spróbuj ponownie')}
              </Button>
            </div>
          )}
        </div>
      )}
      {note && <p className="window-capture-note">{note}</p>}
      {list?.status === 'ok' && !list.windows.length && <p>{tr('Nie ma otwartych okien do przechwycenia.')}</p>}
      {list?.status === 'ok' && list.windows.length > 0 && (
        <div
          className="window-capture-grid"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}
        >
          {list.windows.map((win) => (
            <button
              key={win.id}
              type="button"
              className="window-capture-item"
              disabled={!!saving}
              onClick={() => pick(win)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: 6,
                textAlign: 'left',
                background: 'transparent',
                border: '1px solid var(--border, #8884)',
                borderRadius: 8,
                cursor: 'pointer',
                color: 'inherit'
              }}
            >
              {win.thumbnail ? (
                <img
                  src={win.thumbnail}
                  alt=""
                  style={{ width: '100%', aspectRatio: '16 / 10', objectFit: 'contain', borderRadius: 4 }}
                />
              ) : (
                <span
                  className="row"
                  style={{ width: '100%', aspectRatio: '16 / 10', alignItems: 'center', justifyContent: 'center' }}
                >
                  <AppWindow size={28} />
                </span>
              )}
              <span className="ellipsis">{win.name || tr('Okno bez nazwy')}</span>
              {saving === win.id && <Spinner />}
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}
