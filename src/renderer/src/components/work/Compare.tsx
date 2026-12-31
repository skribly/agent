/*
 * Two sessions side by side in the Agent work view, so the person can judge two agents, two models or two tries at the
 * same task: the numbers of each whole session, the files both changed and the files only one did, and the last answer
 * of each. A narrow window puts the two columns under each other.
 */
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { compareFiles, type WorkDetail, type WorkEvent, type WorkSession } from '@shared/session-work'
import { count, dateTime, plural } from '../../lib/format'
import { AgentAvatar, AGENT_NAMES, Markdown, Spinner } from '../ui'
import { stateLabel, workTime, type LiveState } from './day'
import { useWorkDetail, WorkCost, WorkTokens } from './parts'
import { IconButton } from '@skribly/ui/actions'

const Nothing = () => <span className="muted">brak danych</span>

const permissions = (events: readonly WorkEvent[]): ReactNode => {
  const asked = events.flatMap((e) => (e.kind === 'approval' && !e.rule ? [e.given] : []))
  if (!asked.length) return count(0)
  const refused = asked.filter((given) => !given).length
  return `${plural(asked.length - refused, 'zgoda', 'zgody', 'zgód')}, ${plural(refused, 'odmowa', 'odmowy', 'odmów')}`
}

const models = (session: WorkSession): string => [...new Set(session.usage.map((row) => row.model))].join(', ')

function Files({ title, files }: { title: string; files: string[] }) {
  return (
    <section aria-label={title}>
      <h4>
        {title} <span className="muted">{count(files.length)}</span>
      </h4>
      {files.length ? (
        <ul className="work-files" translate="no">
          {files.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
      ) : (
        <p className="small muted">Brak.</p>
      )}
    </section>
  )
}

function Head({ session, letter }: { session: WorkSession; letter: string }) {
  return (
    <span className="work-compare-name">
      <span className="badge" translate="no">
        {letter}
      </span>
      <AgentAvatar id={session.agent} size={18} />
      <span>{session.title || 'Bez pierwszej linii w pliku agenta'}</span>
    </span>
  )
}

export function WorkCompare({
  pair,
  live,
  onClose
}: {
  pair: readonly [WorkSession, WorkSession]
  live: LiveState
  onClose: () => void
}) {
  const a = useWorkDetail(pair[0])
  const b = useWorkDetail(pair[1])
  const error = a.error ?? b.error
  const both: readonly [WorkDetail, WorkDetail] | undefined = a.detail && b.detail ? [a.detail, b.detail] : undefined
  const sessions = [both?.[0].session ?? pair[0], both?.[1].session ?? pair[1]] as const
  const files = both && compareFiles(sessions[0].files, sessions[1].files)
  const rows: Array<[label: string, value: (d: WorkDetail) => ReactNode]> = [
    ['Agent', ({ session }) => AGENT_NAMES[session.agent] ?? session.agent],
    ['Model', ({ session }) => (models(session) ? <span translate="no">{models(session)}</span> : <Nothing />)],
    ['Stan', ({ session }) => stateLabel(live(session))],
    ['Początek', ({ session }) => dateTime(new Date(session.startedAt))],
    ['Czas pracy', ({ session }) => workTime(session.activeMs)],
    ['Wiadomości', ({ session }) => count(session.prompts)],
    ['Zmienione pliki', ({ session }) => count(session.files.length)],
    ['Commity', ({ session }) => count(session.commits)],
    ['Zgody', ({ events }) => permissions(events)],
    ['Tokeny', ({ session }) => (session.usage.length ? <WorkTokens rows={session.usage} /> : <Nothing />)],
    ['Koszt', ({ session }) => (session.usage.length ? <WorkCost rows={session.usage} /> : <Nothing />)]
  ]
  return (
    <>
      <div className="work-detail-head">
        <h2>Porównanie dwóch sesji</h2>
        <IconButton label="Zamknij porównanie" variant="ghost" size="sm" onPress={onClose}>
          <X />
        </IconButton>
      </div>
      {error && <p role="alert">{error}</p>}
      {!both && !error && (
        <p className="row muted" style={{ gap: 8 }}>
          <Spinner /> Czytam pliki obu sesji…
        </p>
      )}
      {both && files && (
        <>
          <div className="work-compare-scroll">
            <table className="work-compare">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Cecha</span>
                  </th>
                  <th scope="col">
                    <Head session={sessions[0]} letter="A" />
                  </th>
                  <th scope="col">
                    <Head session={sessions[1]} letter="B" />
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, value]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{value(both[0])}</td>
                    <td>{value(both[1])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Zmienione pliki</h3>
          <div className="work-pair three">
            <Files title="W obu sesjach" files={files.shared} />
            <Files title="Tylko w A" files={files.onlyA} />
            <Files title="Tylko w B" files={files.onlyB} />
          </div>
          <h3>Ostatnie odpowiedzi</h3>
          <div className="work-pair">
            {both.map((d, i) => (
              <section key={d.session.key} className="work-answer" aria-label={i ? 'Odpowiedź B' : 'Odpowiedź A'}>
                <h4>
                  <Head session={d.session} letter={i ? 'B' : 'A'} />
                </h4>
                {d.answer ? <Markdown text={d.answer} /> : <p className="small muted">Ta sesja nie ma odpowiedzi.</p>}
              </section>
            ))}
          </div>
        </>
      )}
    </>
  )
}
