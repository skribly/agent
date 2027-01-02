/*
 * One agent session in a window of its own: its terminal or ACP conversation, the approval bar and the toolbar, with
 * the files its folder changed beside it. Choosing a file shows its diff in place of the terminal, which stays mounted
 * and keeps its output. main.tsx draws this instead of the app when the address has `#session=<id>`; closing the window
 * sends the session back to the main one.
 */
import { ArrowLeft, FileDiff, GitBranch, PanelTopClose, SquareTerminal } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { PaneDiff } from '@shared/pane-changes'
import { Button, IconButton } from '@skribly/ui/actions'
import { useLanguage } from '../i18n'
import { api, on, platform } from '../lib/api'
import { useAppearance } from '../lib/appearance'
import { useMarkSeen } from '../lib/mark-seen'
import { attempt, useApp } from '../store/app'
import { AcpComposer, AcpPaneBody } from './AcpPane'
import { PaneFolderRepair } from './FolderRepair'
import { HandOverNotice } from './HandOverNotice'
import { ApprovalBar } from './ApprovalBar'
import { SessionWarningBar, SessionWarningHost } from './SessionWarnings'
import { PaneMessages } from './PaneMessages'
import { PaneChanges } from './PaneChanges'
import { StateChip } from './StateChip'
import { TerminalBar } from './TerminalBar'
import { TerminalView } from './TerminalView'
import { Toasts } from './Toasts'
import { AgentAvatar, Empty, Spinner } from './ui'

const DiffView = lazy(async () => ({ default: (await import('./CodeEditor')).DiffView }))

const loading = (
  <div className="empty">
    <Spinner />
  </div>
)

function FileDiffPanel({ id, file, onBack }: { id: string; file: string; onBack: () => void }) {
  const [diff, setDiff] = useState<PaneDiff>()
  useEffect(() => {
    let live = true
    void attempt(() => api.termDiff(id, file)).then((d) => {
      if (live && d) setDiff(d)
      else if (live) onBack()
      return undefined
    })
    return () => {
      live = false
    }
  }, [id, file, onBack])
  return (
    <section className="session-diff" aria-label={file}>
      <div className="pane-changes-head">
        <Button size="sm" variant="ghost" onPress={onBack}>
          <ArrowLeft /> Wróć do sesji
        </Button>
        <code className="tiny ellipsis" translate="no">
          {file}
        </code>
      </div>
      {!diff ? (
        loading
      ) : diff.binary ? (
        <Empty icon={<FileDiff />} title="Pliku binarnego nie da się porównać" />
      ) : (
        <Suspense fallback={loading}>
          <DiffView original={diff.original} modified={diff.modified} language={diff.language} />
        </Suspense>
      )}
    </section>
  )
}

export function SessionWindow({ id }: { id: string }) {
  const { settings, projects, terminals, ready, set } = useApp()
  const [changes, setChanges] = useState(true)
  const [file, setFile] = useState<string>()
  const [back] = useState(() => () => setFile(undefined))
  useAppearance()
  useLanguage(settings?.language)
  const t = terminals.find((x) => x.id === id)
  useMarkSeen(t, true)

  useEffect(() => {
    const offs = [
      on('term:status', (next) => {
        if (next.id === id)
          set({ terminals: [...useApp.getState().terminals.filter((other) => other.id !== id), next] })
      }),
      on('attention:update', (a) => set({ attention: a.entries, attentionCount: a.count }))
    ]
    void attempt(async () => {
      const [info, loaded, list, attention] = await Promise.all([
        api.appInfo(),
        api.settingsGet(),
        api.projectsList(),
        api.attentionList(),
        useApp.getState().refreshTerminals(),
        useApp.getState().refreshAgents()
      ])
      const projectId = useApp.getState().terminals.find((x) => x.id === id)?.projectId
      const policy = await api.agentPolicy(projectId).catch(() => undefined)
      set({ info, settings: loaded, projects: list, attention: attention.entries, projectId, policy, ready: true })
    })
    return () => offs.forEach((off) => off())
  }, [id, set])

  useEffect(() => {
    if (t) document.title = `${t.title} · Skribly Agent`
  }, [t])

  const place = t?.worktree || projects.find((p) => p.id === t?.projectId)?.name
  return (
    <div className={`app session-window platform-${platform}`}>
      <header className="titlebar">
        {t && <AgentAvatar id={t.agent || t.kind} />}
        <h1 className="ellipsis">{t?.title}</h1>
        {place && (
          <span className="badge ellipsis">
            <GitBranch /> {place}
          </span>
        )}
        {t && <StateChip status={t.status} />}
        <span className="spacer" />
        <IconButton
          label={changes ? 'Ukryj zmiany obok panelu' : 'Pokaż zmiany obok panelu'}
          size="sm"
          onPress={() => setChanges(!changes)}
        >
          <FileDiff />
        </IconButton>
        <IconButton
          label="Przenieś z powrotem do głównego okna"
          size="sm"
          onPress={() => void attempt(() => api.sessionWindow(id, false))}
        >
          <PanelTopClose />
        </IconButton>
      </header>
      <main className="agent-pane">
        {t ? (
          <>
            <PaneFolderRepair t={t} />
            <div className="pane-body">
              <div className="session-main" hidden={Boolean(file)}>
                {t.acp ? <AcpPaneBody t={t} /> : <TerminalView key={t.startedAt} id={t.id} />}
              </div>
              {file && <FileDiffPanel key={file} id={t.id} file={file} onBack={back} />}
              {changes && <PaneChanges id={t.id} status={t.status} visible onOpen={setFile} />}
            </div>
            <PaneMessages t={t} />
            <SessionWarningBar id={t.id} alone />
            <ApprovalBar t={t} />
            {t.acp && <AcpComposer t={t} />}
            {t.agent && t.status !== 'exited' && <TerminalBar t={t} />}
          </>
        ) : ready ? (
          <Empty icon={<SquareTerminal />} title="Tej sesji już nie ma" />
        ) : (
          loading
        )}
      </main>
      <Toasts />
      <HandOverNotice />
      <SessionWarningHost only={id} />
    </div>
  )
}
