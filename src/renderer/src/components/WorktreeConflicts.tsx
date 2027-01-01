/*
 * The pairs of worktrees that will conflict when they are merged, above the list of the Worktrees view: the two
 * branches, the files both changed in the same place, and a button to the session of either tree, so the agents can be
 * told before anybody merges. It also says when git is too old for the comparison, when some pairs were left out and when
 * git could not compare some trees.
 * Without a conflict it says so in one line, and only when there were at least two trees to compare.
 */
import { GitCompareArrows, TriangleAlert } from 'lucide-react'
import type { WorktreeConflicts, WorktreeRow } from '@shared/worktree-board'
import { Button } from '@skribly/ui/actions'
import { useApp } from '../store/app'
import { AgentAvatar } from './ui'
import type { AgentId } from '@shared/types'

const FILES_SHOWN = 6

const nameOf = (row: WorktreeRow): string => row.branch || row.head.slice(0, 12)

const openSession = (id: string): void => useApp.getState().set({ view: 'agents', focusTerminal: id })

function Pair({ sides, files }: { sides: [WorktreeRow, WorktreeRow]; files: string[] }) {
  const panes = sides.flatMap((row) => row.panes)
  return (
    <li>
      <div className="worktree-pair">
        <strong data-no-i18n>{nameOf(sides[0])}</strong>
        <GitCompareArrows size={14} aria-hidden="true" />
        <strong data-no-i18n>{nameOf(sides[1])}</strong>
        <span className="muted small" data-no-i18n>
          {sides[0].projectName}
        </span>
      </div>
      <ul className="worktree-pair-files" data-no-i18n>
        {files.slice(0, FILES_SHOWN).map((file) => (
          <li key={file}>
            <code>{file}</code>
          </li>
        ))}
        {files.length > FILES_SHOWN && <li>+{files.length - FILES_SHOWN}</li>}
      </ul>
      {panes.length > 0 && (
        <div className="row wrap" style={{ gap: 8 }}>
          {panes.map((pane) => (
            <Button key={pane.id} variant="outline" size="sm" onPress={() => openSession(pane.id)}>
              <AgentAvatar id={(pane.agent || pane.kind) as AgentId} size={14} /> <span>Pokaż sesję</span>{' '}
              <span data-no-i18n>{pane.title}</span>
            </Button>
          ))}
        </div>
      )}
    </li>
  )
}

export function ConflictingTrees({ rows, found }: { rows: WorktreeRow[]; found: WorktreeConflicts }) {
  const pairs = found.pairs.flatMap(({ paths, files }) => {
    const [a, b] = paths.map((path) => rows.find((row) => row.path === path))
    return a && b ? [{ sides: [a, b] as [WorktreeRow, WorktreeRow], files }] : []
  })
  const limits = (
    <>
      {found.oldGit && <p>Żeby sprawdzić, które drzewa wejdą w konflikt, potrzebny jest git 2.38 albo nowszy.</p>}
      {found.skipped > 0 && <p>Drzew jest dużo, więc sprawdzono tylko część par.</p>}
      {found.failed && <p>Części drzew git nie zdołał porównać, więc o nich nic tu nie ma.</p>}
    </>
  )
  if (!pairs.length)
    return (
      <div className="worktree-conflicts-none small muted">
        {limits}
        {!found.oldGit && !found.skipped && !found.failed && rows.length > 1 && (
          <p>Żadne dwa drzewa nie wejdą ze sobą w konflikt.</p>
        )}
      </div>
    )
  return (
    <section className="worktree-conflicts" aria-labelledby="worktree-conflicts">
      <h2 id="worktree-conflicts">
        <TriangleAlert size={16} aria-hidden="true" /> Te drzewa wejdą w konflikt przy scalaniu
      </h2>
      <p>Git scalił je na próbę, razem ze zmianami bez commita, i niczego nie zmienił w Twoich folderach.</p>
      <ul>
        {pairs.map(({ sides, files }) => (
          <Pair key={`${sides[0].path}\n${sides[1].path}`} sides={sides} files={files} />
        ))}
      </ul>
      {limits}
    </section>
  )
}
