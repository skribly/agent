/*
 * This component provides a dialog for cloning a repository from a link.
 * It validates the repository, chooses a destination, shows progress, and opens the project.
 *
 * The cloned repository becomes a project and opens right away.
 */
import { Download, FolderOpen, GitBranch } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { parseRepoLink } from '@shared/vcs'
import { api, on } from '../lib/api'
import { useApp } from '../store/app'
import { focusOnMount, Modal, RefInput, Spinner } from './ui'
import { Button } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'

export function CloneRepo({ onClose }: { onClose: () => void }) {
  const { refreshProjects, setProject, toast } = useApp()
  const [url, setUrl] = useState('')
  const [dir, setDir] = useState('')
  const [branch, setBranch] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')

  useEffect(() => void api.cloneFolder().then((saved) => saved && setDir((d) => d || saved)), [])
  useEffect(() => on('vcs:clone', ({ repo, line }) => repo === url.trim() && setProgress(line)), [url])

  const link = useMemo(() => {
    if (!url.trim()) return { value: undefined, problem: '' }
    try {
      return { value: parseRepoLink(url), problem: '' }
    } catch (e) {
      return { value: undefined, problem: (e as Error).message }
    }
  }, [url])

  const clone = async () => {
    setBusy(true)
    setError('')
    setProgress('Łączenie…')
    try {
      const project = await api.vcsCloneUrl({ url: url.trim(), parentDir: dir, branch: branch.trim() || undefined })
      await refreshProjects()
      setProject(project.id)
      toast('ok', `Dodano projekt ${project.name}.`)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const chooseFolder = async () => {
    const picked = await api.pickFolder('Gdzie sklonować repozytorium?')
    if (picked) setDir(picked)
  }

  return (
    <Modal
      title="Sklonuj repozytorium z linku"
      onClose={onClose}
      footer={
        <>
          {busy ? (
            <Button variant="outline" onPress={() => void api.vcsCloneCancel()}>
              Przerwij
            </Button>
          ) : (
            <Button variant="outline" onPress={onClose}>
              Anuluj
            </Button>
          )}
          <Button isDisabled={busy || !link.value || !dir} onPress={() => void clone()}>
            {busy ? <Spinner /> : <Download />} Sklonuj i dodaj projekt
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        <label className="field">
          <span>Link do repozytorium</span>
          <RefInput
            ref={focusOnMount}
            value={url}
            spellCheck={false}
            placeholder="https://github.com/właściciel/nazwa albo git@host:właściciel/nazwa.git"
            onChange={(e) => (setUrl(e.target.value), setError(''))}
            onKeyDown={(e) => e.key === 'Enter' && link.value && dir && !busy && void clone()}
          />
        </label>
        {link.problem && (
          <div className="small" style={{ color: 'var(--danger)' }}>
            {link.problem}
          </div>
        )}
        {link.value && (
          <div className="small muted">
            <GitBranch size={12} /> {link.value.host} · {link.value.fullName}
          </div>
        )}
        <label className="field">
          <span>Folder docelowy</span>
          <div className="row" style={{ gap: 8 }}>
            <Input className="grow" value={dir} readOnly placeholder="Wybierz folder" aria-label="Folder docelowy" />
            <Button variant="outline" onPress={() => void chooseFolder()}>
              <FolderOpen /> Wybierz
            </Button>
          </div>
        </label>
        {link.value && dir && (
          <div className="small muted">
            Powstanie folder:{' '}
            <code>
              {dir}/{link.value.name}
            </code>
          </div>
        )}
        <label className="field">
          <span>Gałąź (opcjonalnie)</span>
          <Input
            value={branch}
            spellCheck={false}
            placeholder={link.value?.branch || 'domyślna gałąź repozytorium'}
            onChange={(e) => setBranch(e.target.value)}
          />
        </label>
        {busy && (
          <output style={{ display: 'block' }} className="small muted">
            {progress}
          </output>
        )}
        {error && (
          <div className="small" role="alert" style={{ color: 'var(--danger)' }}>
            {error}
          </div>
        )}
        <p className="small muted">
          Prywatne repozytoria działają z kontem z Ustawienia → Konta Git, logowaniem <code>gh</code> albo kluczem SSH.
          Do linku nie wpisuj hasła ani tokenu.
        </p>
      </div>
    </Modal>
  )
}
