/*
 * The build artifacts of a pull request, shown beside its changes: a button reads the list through the GitHub CLI, and
 * each row has the file name, the workflow, the size and the day it expires. An artifact opens in the browser; an
 * expired one is only named. Nothing is read before the button is pressed.
 */
import { Download, Package } from 'lucide-react'
import { useState } from 'react'
import type { PrArtifact } from '@shared/pr-artifacts'
import { formatSize } from '@shared/task-attachments'
import { Button, IconButton } from '@skribly/ui/actions'
import { tr } from '../../i18n'
import { api } from '../../lib/api'
import { shortDay } from '../../lib/format'
import { useApp } from '../../store/app'
import { Spinner } from '../ui'

export function PrArtifacts({ projectId, number }: { projectId: string; number: number }) {
  const [state, setState] = useState<{ key: string; rows?: PrArtifact[]; busy?: boolean }>({ key: '' })
  const key = `${projectId}:${number}`
  const { rows, busy } = state.key === key ? state : { rows: undefined, busy: false }

  const load = () => {
    setState({ key, rows, busy: true })
    void api
      .prArtifacts(projectId, number)
      .then((next) => setState((s) => (s.key === key ? { key, rows: next } : s)))
      .catch((err: unknown) => {
        setState((s) => (s.key === key ? { key, rows } : s))
        useApp.getState().toast('error', err instanceof Error ? err.message : tr('Nie udało się wczytać artefaktów.'))
      })
  }

  return (
    <div className="card col" style={{ gap: 8, padding: 10 }}>
      <div className="row" style={{ gap: 8 }}>
        <Package size={14} />
        <strong className="small grow">{tr('Artefakty kompilacji')}</strong>
        <Button size="sm" variant="outline" isDisabled={busy} onPress={load}>
          {busy ? <Spinner /> : null} {rows ? tr('Odśwież artefakty') : tr('Pokaż artefakty')}
        </Button>
      </div>
      {rows && !rows.length && (
        <p className="small muted" aria-live="polite">
          {tr('Ostatni commit tego pull requesta nie ma artefaktów.')}
        </p>
      )}
      {rows && rows.length > 0 && (
        <ul className="col" style={{ gap: 6, padding: 0, margin: 0, listStyle: 'none' }}>
          {rows.map((a) => (
            <li key={a.id} className="row" style={{ gap: 8, minWidth: 0 }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="small ellipsis" title={a.name}>
                  {a.name}
                </div>
                <div className="tiny muted ellipsis">
                  {[
                    a.workflow,
                    formatSize(a.size),
                    a.expired ? tr('wygasł') : a.expiresAt ? tr(`wygasa ${shortDay(a.expiresAt)}`) : ''
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              {!a.expired && (
                <IconButton
                  size="sm"
                  label={tr(`Pobierz ${a.name} w przeglądarce`)}
                  onPress={() => void api.openExternal(a.url)}
                >
                  <Download />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
