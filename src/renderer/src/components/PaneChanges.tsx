/*
 * The change preview beside an agent pane: the files that the pane's working folder changed, with added and removed
 * lines, opened from the pane header. It reads once when it opens and again when the pane's agent changes state (it
 * finishes, asks or starts working), never on a timer, and only while the pane is visible. A terminal pane is read by its
 * id, a chat by its folder. With onOpen every file is a button.
 */

import { useEffect, useState } from 'react'
import type { PaneChanges as Changes } from '@shared/pane-changes'
import type { TerminalStatus } from '@shared/types'
import { api } from '../lib/api'

const KIND: Record<string, string> = {
  added: 'nowy',
  modified: 'zmieniony',
  deleted: 'usunięty',
  renamed: 'przeniesiony',
  untracked: 'nieśledzony',
  conflict: 'konflikt'
}

export function PaneChanges({
  id,
  folder,
  status,
  visible,
  onOpen
}: {
  id?: string
  folder?: string
  status: TerminalStatus
  visible: boolean
  onOpen?: (file: string) => void
}) {
  const [data, setData] = useState<Changes>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!visible || status === 'starting') return
    let live = true
    void (id ? api.termChanges(id) : api.folderChanges(folder ?? '')).then(
      (r) => {
        if (live) {
          setData(r)
          setFailed(false)
        }
        return undefined
      },
      () => {
        if (live) setFailed(true)
        return undefined
      }
    )
    return () => {
      live = false
    }
  }, [id, folder, status, visible])
  return (
    <aside className="pane-changes" aria-label="Zmiany w tym panelu">
      <div className="pane-changes-head">
        <strong>Zmiany</strong>
        {data?.branch && <code className="tiny muted ellipsis">{data.branch}</code>}
      </div>
      {failed && <div className="tiny muted">Nie udało się odczytać zmian.</div>}
      {data && !data.files.length && !failed && <div className="tiny muted">Brak zmian w folderze panelu.</div>}
      <ul className="pane-changes-list">
        {data?.files.map((f) => (
          <li key={f.path} title={`${f.path} · ${KIND[f.kind] || f.kind}`}>
            {onOpen ? (
              <button type="button" className="pc-open ellipsis grow" translate="no" onClick={() => onOpen(f.path)}>
                {f.path}
              </button>
            ) : (
              <span className="ellipsis grow" translate="no">
                {f.path}
              </span>
            )}
            {f.binary ? (
              <span className="tiny muted">bin</span>
            ) : (
              <span className="tiny" translate="no">
                <span className="pc-add">+{f.added}</span> <span className="pc-del">−{f.deleted}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
      {!!data?.more && <div className="tiny muted">…i {data.more} więcej</div>}
    </aside>
  )
}
