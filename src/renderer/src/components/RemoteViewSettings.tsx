/*
 * The Settings card of the remote view in the "Sesje i sterowanie" section.
 *
 * A switch starts and stops the local-network server of the main process; while it runs, the card lists the links with
 * the secret token that a phone or a browser on the same network opens, and a second switch for control from the phone
 * (sending to a chat), which is off every time the view starts. The switch is not saved: the view is off at every start
 * of the app. The link is copied with the browser clipboard of the window.
 */
import { useEffect, useState } from 'react'
import type { RemoteInfo } from '@shared/remote-view'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Switch } from './ui'
import { Button } from '@skribly/ui/actions'

const copy = (text: string) =>
  void navigator.clipboard.writeText(text).then(
    () => useApp.getState().toast('ok', 'Skopiowano link.'),
    () => useApp.getState().toast('error', 'Nie udało się skopiować do schowka.')
  )

export function RemoteViewSettings() {
  const [info, setInfo] = useState<RemoteInfo>({ running: false, control: false, urls: [] })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void api
      .remoteViewInfo()
      .then(setInfo)
      .catch(() => undefined)
  }, [])
  const toggle = async (on: boolean) => {
    setBusy(true)
    try {
      const next = await attempt(() => (on ? api.remoteViewStart() : api.remoteViewStop()))
      if (next) setInfo(next)
    } finally {
      setBusy(false)
    }
  }
  const toggleControl = async (on: boolean) => {
    const next = await attempt(() => api.remoteViewControl(on))
    if (next) setInfo(next)
  }
  return (
    <>
      <h3 style={{ margin: '22px 0 8px' }}>Podgląd zdalny w sieci lokalnej</h3>
      <div className="card" style={{ padding: '4px 16px' }}>
        <div className="setting">
          <div className="text">
            <strong>Podgląd zdalny</strong>
            <span>
              Otwórz link na telefonie albo w przeglądarce w tej samej sieci lokalnej, żeby śledzić wątki czatu i panele
              terminala, wysłać wiadomość do wątku czatu i odpowiedzieć na pytanie agenta o zgodę w panelu terminala.
              Link zawiera tajny token: udostępniaj go tylko osobom, którym ufasz. Działa, dopóki aplikacja jest
              otwarta, i jest wyłączony po każdym starcie.
            </span>
          </div>
          <div className="row">
            <span className={`badge ${info.running ? 'ok' : ''}`}>
              {info.running ? `działa · port ${info.port}` : 'wyłączone'}
            </span>
            <Switch on={info.running} onChange={(on) => !busy && toggle(on)} label="Podgląd zdalny" />
          </div>
        </div>
        {info.running && (
          <div className="setting">
            <div className="text">
              <strong>Sterowanie z telefonu</strong>
              <span>
                Pozwala wysyłać z linku polecenia agentom, które działają na tym komputerze. Jest wyłączone po każdym
                włączeniu podglądu. Strony idą zwykłym HTTP, więc włączaj je tylko w sieci, której ufasz.
              </span>
            </div>
            <Switch
              on={info.control === true}
              onChange={(on) => void toggleControl(on)}
              label="Sterowanie z telefonu"
            />
          </div>
        )}
        {info.running &&
          info.urls.map((url) => (
            <div key={url} className="setting">
              <div className="text">
                <code className="small" data-private style={{ wordBreak: 'break-all' }}>
                  {url}
                </code>
              </div>
              <Button variant="outline" size="sm" onPress={() => copy(url)}>
                Kopiuj link
              </Button>
            </div>
          ))}
      </div>
    </>
  )
}
