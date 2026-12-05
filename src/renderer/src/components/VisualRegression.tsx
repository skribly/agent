/*
 * The visual regression tab of the Audits view. The person lists the project's key pages (one address a line) and
 * the widths, saves a baseline before a release and compares after it; each page and width gets a status, the share
 * of changed pixels and a preview with the baseline beside the new shot and the changed areas marked on it. The
 * shots stay in the data folder of the project (src/main/services/audits/visual.ts) until they are deleted here. The
 * page list and widths of a run are saved in the project settings, so the next run starts from them.
 */
import { Camera, GitCompare, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { VisualMode, VisualPageResult } from '@shared/types'
import { Empty, Modal, Spinner } from './ui'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Input, Textarea } from '@skribly/ui/forms'

const STATUS: Record<VisualPageResult['status'], { label: string; tone: string }> = {
  baseline: { label: 'Zapisano wzorzec', tone: 'var(--muted)' },
  passed: { label: 'Bez zmian', tone: 'var(--ok)' },
  changed: { label: 'Zmieniona', tone: 'var(--danger)' },
  'no-baseline': { label: 'Brak wzorca', tone: 'var(--warn)' },
  failed: { label: 'Błąd', tone: 'var(--danger)' }
}

const parseWidths = (text: string): number[] =>
  text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number)

const percent = (ratio: number): string => `${(ratio * 100).toFixed(ratio < 0.01 ? 2 : 1)}%`

function Preview({ projectId, result, onClose }: { projectId: string; result: VisualPageResult; onClose: () => void }) {
  const [shots, setShots] = useState<{ before?: string; after?: string }>({})
  useEffect(() => {
    void attempt(async () => {
      const [before, after] = await Promise.all([
        api.visualShot({ projectId, url: result.url, width: result.width, kind: 'baseline' }),
        api.visualShot({ projectId, url: result.url, width: result.width, kind: 'after' })
      ])
      setShots({ before, after })
    })
  }, [projectId, result])
  const diff = result.diff
  return (
    <Modal title={result.url} onClose={onClose} wide>
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <figure className="col grow" style={{ margin: 0, gap: 6 }}>
          <figcaption className="small muted">Wzorzec</figcaption>
          {shots.before ? <img src={shots.before} alt="Wzorzec strony" style={{ width: '100%' }} /> : <Spinner />}
        </figure>
        <figure className="col grow" style={{ margin: 0, gap: 6 }}>
          <figcaption className="small muted">Po wdrożeniu</figcaption>
          {shots.after ? (
            <div style={{ position: 'relative' }}>
              <img src={shots.after} alt="Strona po wdrożeniu" style={{ width: '100%', display: 'block' }} />
              {diff?.areas.map((area) => (
                <span
                  key={`${area.x}-${area.y}`}
                  style={{
                    position: 'absolute',
                    left: `${(area.x / diff.width) * 100}%`,
                    top: `${(area.y / diff.height) * 100}%`,
                    width: `${(area.width / diff.width) * 100}%`,
                    height: `${(area.height / diff.height) * 100}%`,
                    outline: '2px solid var(--danger)',
                    background: 'color-mix(in srgb, var(--danger) 15%, transparent)'
                  }}
                />
              ))}
            </div>
          ) : (
            <span className="small muted">Brak nowego zrzutu.</span>
          )}
        </figure>
      </div>
    </Modal>
  )
}

export function VisualRegression({ devUrl }: { devUrl: string }) {
  const { projectId, projects, refreshProjects } = useApp()
  const config = projects.find((p) => p.id === projectId)?.config
  const [urls, setUrls] = useState(config?.visualPages?.join('\n') || devUrl)
  const [widths, setWidths] = useState(
    (config?.visualWidths?.length ? config.visualWidths : [390, 900, 1440]).join(', ')
  )
  const [busy, setBusy] = useState<VisualMode>()
  const [results, setResults] = useState<VisualPageResult[]>()
  const [open, setOpen] = useState<VisualPageResult>()

  const run = (mode: VisualMode) =>
    attempt(async () => {
      if (!projectId) throw new Error('Wybierz projekt.')
      setBusy(mode)
      try {
        const pages = urls
          .split('\n')
          .map((url) => url.trim())
          .filter(Boolean)
        const sizes = parseWidths(widths)
        setResults(await api.visualCheck({ projectId, urls: pages, widths: sizes, mode }))
        if (pages.join('\n') !== config?.visualPages?.join('\n') || sizes.join() !== config?.visualWidths?.join()) {
          await api.projectUpdate(projectId, { config: { visualPages: pages, visualWidths: sizes } })
          await refreshProjects()
        }
      } finally {
        setBusy(undefined)
      }
    })

  const clear = () =>
    attempt(async () => {
      if (!projectId) return
      await api.visualClear(projectId)
      setResults(undefined)
    }, 'Usunięto zrzuty projektu.')

  const changed = results?.filter((r) => r.status === 'changed').length ?? 0

  return (
    <>
      <div
        className="toolbar"
        style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', alignItems: 'flex-end' }}
      >
        <div className="grow" style={{ maxWidth: 520 }}>
          <Textarea label="Adresy stron (jeden w wierszu)" rows={3} value={urls} onChange={setUrls} />
        </div>
        <Input
          style={{ width: 160, fontFamily: 'var(--mono)' }}
          value={widths}
          onChange={(e) => setWidths(e.target.value)}
          aria-label="Szerokości w pikselach"
        />
        <Button variant="outline" isDisabled={!!busy || !projectId} onPress={() => void run('baseline')}>
          {busy === 'baseline' ? <Spinner /> : <Camera />} Zapisz wzorzec
        </Button>
        <Button isDisabled={!!busy || !projectId} onPress={() => void run('compare')}>
          {busy === 'compare' ? <Spinner /> : <GitCompare />} Porównaj
        </Button>
        <Button variant="ghost" isDisabled={!!busy || !projectId} onPress={() => void clear()} aria-label="Usuń zrzuty">
          <Trash2 />
        </Button>
      </div>
      {!results ? (
        <Empty
          icon={<GitCompare />}
          title="Regresja wizualna"
          text={
            busy
              ? 'Trwa robienie zrzutów…'
              : 'Przed wydaniem zapisz wzorzec kluczowych stron, a po wdrożeniu porównaj je: zobaczysz tylko obszary, które się zmieniły.'
          }
        />
      ) : (
        <div className="pane" style={{ padding: 16 }}>
          <p className="small muted" style={{ marginTop: 0 }}>
            Zmienionych stron: <strong style={{ color: 'var(--fg)' }}>{changed}</strong>
          </p>
          <table className="table">
            <thead>
              <tr>
                <th>Strona</th>
                <th>Szerokość</th>
                <th>Stan</th>
                <th>Zmienione piksele</th>
                <th aria-label="Podgląd" />
              </tr>
            </thead>
            <tbody>
              {results.map((result) => (
                <tr key={`${result.url}-${result.width}`}>
                  <td style={{ fontFamily: 'var(--mono)' }}>{result.url}</td>
                  <td>{result.width} px</td>
                  <td style={{ color: STATUS[result.status].tone }} title={result.error}>
                    {STATUS[result.status].label}
                  </td>
                  <td>{result.diff ? percent(result.diff.ratio) : '—'}</td>
                  <td>
                    {result.diff && (
                      <Button variant="outline" size="sm" onPress={() => setOpen(result)}>
                        Podgląd
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && projectId && <Preview projectId={projectId} result={open} onClose={() => setOpen(undefined)} />}
    </>
  )
}
