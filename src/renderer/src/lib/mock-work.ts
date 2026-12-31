/*
 * Demo data of the Agent work view: the demo sessions of the history and the demo panes that run now, each with a made-up
 * course (messages, changed files, permissions, commits). The day and the numbers come from the same shared rules as in
 * the app. Flags: `?demo=work-empty` (a day without work), `work-error` (the read fails) and `work-large` (some sessions
 * are left out).
 */
import type { Api, HistorySession, TerminalInfo, TerminalStatus, UsageRow } from '@shared/types'
import {
  dayRange,
  joinSpans,
  onDay,
  sessionOf,
  type WorkEnd,
  type WorkEvent,
  type WorkFacts,
  type WorkSpan
} from '@shared/session-work'

type WorkApi = Pick<Api, 'workDay' | 'workSession'>
type Step = [minute: number, event: Record<string, unknown> & { kind: WorkEvent['kind'] }]

const MINUTE = 60_000
const prompt = (minute: number, text: string): Step => [minute, { kind: 'prompt', text }]
const file = (minute: number, path: string, plus: number, minus: number, change = 'modified'): Step => [
  minute,
  { kind: 'file', path, change, plus, minus }
]
const approval = (minute: number, detail: string, given: boolean, tool = 'Bash'): Step => [
  minute,
  { kind: 'approval', tool, detail, given }
]
const commit = (minute: number, hash: string, subject: string): Step => [minute, { kind: 'commit', hash, subject }]

interface Course {
  steps: Step[]
  answer: string
  end?: WorkEnd
}

const LOGIN: Course = {
  steps: [
    prompt(0, 'Napraw test logowania, który pada na CI po zmianie sesji'),
    file(6, 'src/auth/session.ts', 14, 6),
    file(8, 'src/auth/session.ts', 5, 2),
    file(11, 'test/auth/login.test.ts', 22, 4),
    approval(13, 'npm test -- login', true),
    prompt(19, 'Dodaj jeszcze przypadek z wygasłą sesją'),
    file(23, 'test/auth/login.test.ts', 31, 0),
    file(25, 'src/auth/expired.ts', 18, 0, 'added'),
    approval(29, 'git push origin feature/WEB-136-logowanie', false),
    commit(31, '4c1e9a27d0', 'fix(auth): keep the session after the token refresh')
  ],
  answer:
    'Test padał, bo sesja była zapisywana po odświeżeniu tokenu, a test czytał ją wcześniej.\n\n- `src/auth/session.ts` zapisuje sesję przed odświeżeniem,\n- nowy przypadek sprawdza **wygasłą sesję**.\n\nWszystkie testy logowania przechodzą.'
}

const FEED: Course = {
  steps: [
    prompt(0, 'Dodaj ponawianie do zadania pobierania feedu GTFS'),
    file(4, 'src/jobs/fetch-feed.ts', 27, 9),
    file(6, 'src/jobs/retry.ts', 34, 0, 'added'),
    file(9, 'test/jobs/fetch-feed.test.ts', 41, 3),
    approval(11, 'npm install p-retry', false, 'exec_command'),
    file(14, 'src/jobs/retry.ts', 6, 11)
  ],
  answer: 'Pobieranie ponawia się trzy razy, z przerwą 1, 4 i 16 sekund. Nie dodałem nowej biblioteki.'
}

const OTHER: Course = {
  steps: [
    prompt(0, ''),
    file(5, 'src/components/FavouriteList.tsx', 12, 7),
    file(9, 'src/lib/sort.ts', 8, 3),
    prompt(14, 'Pokaż mi to na przykładzie'),
    commit(18, 'a07b3f51c2', 'fix(favourites): keep the order after a refresh')
  ],
  answer: 'Kolejność gubiła się, bo lista była sortowana po dacie odświeżenia, a nie po polu `position`.'
}

const FAILED: Course = {
  steps: [prompt(0, ''), file(3, 'src/import/gtfs.ts', 60, 88)],
  answer: 'API Error: 529 Overloaded',
  end: 'failed'
}

const LIVE: Course = {
  steps: [prompt(0, ''), file(4, 'src/views/Departures.tsx', 16, 5), file(7, 'src/lib/time.ts', 9, 9)],
  answer: '',
  end: 'open'
}

const LIVE_ANSWER = { answer: 'Minuty liczą się teraz ze znaczników czasu UTC.', end: 'answered' as const }

const courseOf = (session: HistorySession, status?: TerminalStatus): Course => {
  if (status) return status === 'working' || status === 'blocked' ? LIVE : { ...LIVE, ...LIVE_ANSWER }
  if (session.title.startsWith('Napraw test logowania')) return LOGIN
  if (session.title.startsWith('Dodaj ponawianie')) return FEED
  return session.agent === 'copilot' ? FAILED : OTHER
}

function factsOf(session: HistorySession, course: Course): WorkFacts {
  const spans: WorkSpan[] = []
  const events = course.steps.map(([minute, event]): WorkEvent => {
    const at = session.startedAt + minute * MINUTE
    if (event.kind === 'prompt') spans.push([at, at + 4 * MINUTE])
    else spans.push([Math.max(session.startedAt, at - 3 * MINUTE), at + MINUTE])
    const text = event.kind === 'prompt' ? { text: event.text || session.title } : {}
    return { ...event, ...text, at } as WorkEvent
  })
  return { events, spans: joinSpans(spans), end: course.end ?? 'answered', answer: course.answer }
}

function usageOf(session: HistorySession): UsageRow[] {
  const counts = session.tokens
  if (!counts || (session.agent !== 'claude' && session.agent !== 'codex')) return []
  return [{ agent: session.agent, model: session.agent === 'claude' ? 'claude-opus-5-5' : 'gpt-5.6-luna', ...counts }]
}

const paneSession = (pane: TerminalInfo, projects: ReadonlyArray<{ path: string; name: string }>): HistorySession => {
  const project = projects.find((p) => p.path === pane.cwd)
  const agent = pane.agent ?? 'claude'
  const startedAt = Date.now() - 12 * MINUTE
  return {
    key: `${agent}:${pane.agentSession}`,
    agent,
    id: pane.agentSession ?? '',
    cwd: pane.cwd,
    exists: true,
    project: pane.cwd,
    projectName: project?.name ?? '',
    branch: '',
    startedAt,
    endedAt: Date.now(),
    title: pane.title,
    resume: true,
    tokens: { input: 1200, output: 21_000, cacheWrite: 64_000, cacheRead: 410_000 }
  }
}

export function createWorkMockApi(o: {
  history: () => HistorySession[]
  panes: () => TerminalInfo[]
  projects: () => ReadonlyArray<{ path: string; name: string }>
  demo: (flag: string) => boolean
  tick: (from: number, to: number) => Promise<unknown>
}): WorkApi {
  const all = (): Array<{ session: HistorySession; facts: WorkFacts }> => {
    const live = o.panes().filter((pane) => pane.agentSession && !pane.hidden)
    return [
      ...live.map((pane) => ({ session: paneSession(pane, o.projects()), status: pane.status })),
      ...o.history().map((session) => ({ session, status: undefined }))
    ].map(({ session, status }) => ({ session, facts: factsOf(session, courseOf(session, status)) }))
  }
  return {
    async workDay(day) {
      await o.tick(150, 300)
      const range = dayRange(day)
      if (!range || o.demo('work-error')) throw new Error('Nie udało się odczytać plików sesji.')
      const sessions = o.demo('work-empty')
        ? []
        : all().flatMap(({ session, facts }) => {
            const inside = onDay(facts, range)
            return inside ? [sessionOf(session, inside, usageOf(session), range)] : []
          })
      return { day, sessions, unread: o.demo('work-large') ? 3 : 0, withheld: o.demo('work-large') ? ['codex'] : [] }
    },
    async workSession(agent, id) {
      await o.tick(150, 300)
      const found = all().find(({ session }) => session.agent === agent && session.id === id)
      if (!found) throw new Error('Tej sesji nie ma już na liście. Odśwież listę.')
      const { session, facts } = found
      return {
        session: sessionOf(session, facts, usageOf(session)),
        events: facts.events,
        answer: facts.answer,
        cut: o.demo('work-large')
      }
    }
  }
}
