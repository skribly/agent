/*
 * The files of the commit chosen in the git history. A click opens the diff of one file against the commit's first
 * parent in a read-only editor tab. The list is read when the commit is chosen and nothing is written.
 */
import { useEffect, useState } from 'react'
import type { CommitFile, CommitFiles as Files } from '@shared/commit-files'
import { api } from '../../lib/api'
import { DiffView } from '../CodeEditor'
import { Empty, Spinner } from '../ui'
import { FileCode2 } from 'lucide-react'
import { commitTabId, useCode, type Tab } from './store'

const LETTER: Record<CommitFile['kind'], string> = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R' }
const KIND_NAME: Record<CommitFile['kind'], string> = {
  added: 'dodany',
  modified: 'zmieniony',
  deleted: 'usunięty',
  renamed: 'przeniesiony'
}

type Loaded = { key: string; data?: Files; error?: string }

export function CommitFiles({ projectId, hash }: { projectId: string; hash: string }) {
  const key = `${projectId}\n${hash}`
  const [loaded, setLoaded] = useState<Loaded>()
  const active = useCode((s) => s.active)
  const openCommitDiff = useCode((s) => s.openCommitDiff)

  useEffect(() => {
    let alive = true
    api.gitCommitFiles(projectId, hash).then(
      (data) => alive && setLoaded({ key, data }),
      (e: unknown) => alive && setLoaded({ key, error: e instanceof Error ? e.message : String(e) })
    )
    return () => {
      alive = false
    }
  }, [projectId, hash, key])

  if (loaded?.key !== key) return <Spinner />
  if (loaded.error) return <p className="small muted">{loaded.error}</p>
  const { files, more } = loaded.data ?? { files: [], more: 0 }
  return (
    <section aria-label="Pliki commita">
      <h4 style={{ margin: '8px 0 4px' }}>Pliki ({files.length + more})</h4>
      {!files.length && <p className="small muted">Ten commit nie zmienia żadnego pliku.</p>}
      {files.map((f) => {
        const name = f.path.split('/').pop()
        const folder = f.path.split('/').slice(0, -1).join('/')
        const id = commitTabId(hash, f.path)
        return (
          <div key={f.path} className={`git-file ${active === id ? 'active' : ''}`}>
            <button
              type="button"
              className="git-file-open"
              title={f.from ? `${f.from} → ${f.path}` : f.path}
              aria-current={active === id || undefined}
              onClick={() => openCommitDiff(hash, f)}
            >
              <span className={`letter k-${f.kind}`} aria-hidden="true">
                {LETTER[f.kind]}
              </span>
              <span className="sr-only">{KIND_NAME[f.kind]}</span>
              <span className="ellipsis grow">
                {name} <span className="muted tiny">{folder}</span>
              </span>
            </button>
          </div>
        )
      })}
      {more > 0 && <p className="tiny muted">{`i jeszcze ${more} plików`}</p>}
    </section>
  )
}

export function CommitDiffTab({ tab }: { tab: Extract<Tab, { kind: 'commit' }> }) {
  if (!tab.data)
    return (
      <div className="empty">
        <Spinner />
      </div>
    )
  if (tab.data.binary)
    return (
      <Empty icon={<FileCode2 />} title="Plik binarny" text="Zmian w pliku binarnym nie da się pokazać jako tekst." />
    )
  return <DiffView original={tab.data.original} modified={tab.data.modified} language={tab.data.language} />
}
