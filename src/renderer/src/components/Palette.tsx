/*
 * This component provides the command palette for navigating and performing actions.
 * It searches views, projects, agents, settings, and application commands by keyboard, in the text as it is shown in
 * the interface language (shownText reads the loaded dictionary and never asks the translation service).
 * Shortcuts are shown in the notation of the system.
 */
import {
  Archive,
  Bot,
  CircleStop,
  FolderOpen,
  Inbox,
  Languages,
  Eye,
  EyeOff,
  FolderPlus,
  GraduationCap,
  History,
  Link2,
  Moon,
  PanelRight,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Tag,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toggleItemLabel } from '@shared/labels'
import { matchesQuery } from '@shared/palette-search'
import { activeProjects } from '@shared/project-archive'
import { paletteSession } from '@shared/palette-session'
import { hourFromNow, isPinned, isSettled, isSnoozed } from '@shared/session-park'
import { useLayout } from '../store/layout'
import { parkSessions, settleSessions, useNow } from './SessionParkControls'
import { archiveSession, useArchive } from '../store/archive'
import { useChats } from '../store/chats'
import { shownText } from '../i18n'
import { resolveTheme } from '@shared/themes'
import { api } from '../lib/api'
import { formatShortcut } from '../lib/shortcuts'
import { NAV, NAV_BOTTOM } from '../nav'
import { attempt, currentProject, useApp } from '../store/app'
import { AgentAvatar, AGENT_NAMES, onActivate } from './ui'

interface Command {
  id: string
  group: string
  label: string
  hint?: string
  keys?: string
  icon?: LucideIcon
  render?: React.ReactNode
  run: () => void
}

export function Palette() {
  const state = useApp()
  const layout = useLayout()
  const chats = useChats((s) => s.chats)
  const [query, setQuery] = useState('')
  const paletteNow = useNow()
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const close = () => state.set({ paletteOpen: false })

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = []
    for (const [i, n] of [...NAV, ...NAV_BOTTOM].entries())
      list.push({
        id: `view:${n.id}`,
        group: 'Widoki',
        label: n.label,
        hint: n.hint,
        keys: i < 9 ? formatShortcut(`mod+${i + 1}`) : undefined,
        icon: n.icon,
        run: () => state.setView(n.id)
      })
    for (const p of activeProjects(state.projects))
      list.push({
        id: `project:${p.id}`,
        group: 'Projekty',
        label: p.name,
        hint: p.path,
        icon: FolderOpen,
        run: () => state.setProject(p.id)
      })
    for (const a of state.agents.filter((x) => x.installed)) {
      list.push({
        id: `agent:${a.id}`,
        group: 'Agenci',
        label: `Nowa sesja: ${a.name}`,
        hint: currentProject()?.name,
        render: <AgentAvatar id={a.id} size={18} />,
        run: () => state.set({ view: 'agents', pendingAgent: a.id })
      })
    }
    const project = currentProject()
    const labels = project?.config.labels
    list.push({
      id: 'act:labels',
      group: 'Etykiety',
      label: 'Etykiety projektu: dodaj, zmień kolor, usuń…',
      hint: project?.name,
      icon: Tag,
      run: () => state.set({ labelsOpen: true })
    })
    if (project && labels && state.labelTarget) {
      const target = state.labelTarget
      for (const d of labels.defs) {
        const on = (labels.items[target.itemKey] || []).includes(d.id)
        list.push({
          id: `label:${d.id}`,
          group: 'Etykiety',
          label: on ? `Zdejmij etykietę ${d.name}` : `Nałóż etykietę ${d.name}`,
          hint: target.title,
          icon: Tag,
          run: () =>
            void attempt(async () => {
              await api.projectUpdate(project.id, { config: { labels: toggleItemLabel(labels, target.itemKey, d.id) } })
              await state.refreshProjects()
            })
        })
      }
    }
    list.push(
      {
        id: 'act:add',
        group: 'Akcje',
        label: 'Dodaj projekt…',
        icon: FolderPlus,
        run: () => void attempt(async () => (await api.projectAdd()) && state.refreshProjects())
      },
      {
        id: 'act:clone',
        group: 'Akcje',
        label: 'Sklonuj repozytorium z linku…',
        icon: Link2,
        run: () => state.set({ cloneOpen: true })
      },
      {
        id: 'act:inbox',
        group: 'Akcje',
        label: 'Skrzynka: sesje, które czekają na Ciebie',
        keys: formatShortcut(state.settings?.shortcuts.inbox ?? 'mod+shift+u'),
        icon: Inbox,
        run: () => state.set({ view: 'agents', inboxOpen: true })
      },
      {
        id: 'act:history',
        group: 'Akcje',
        label: 'Historia sesji agentów i wznowienie',
        icon: History,
        run: () => state.set({ view: 'agents', historyOpen: true })
      },
      {
        id: 'act:archive',
        group: 'Akcje',
        label: 'Archiwum sesji',
        icon: Archive,
        run: () => useArchive.getState().show()
      },
      {
        id: 'act:recent',
        group: 'Akcje',
        label: 'Pokaż kartę „Ostatnia praca” na stronie głównej',
        icon: History,
        run: () => void attempt(async () => (await api.recentWorkRestore(), state.setView('home')))
      },
      {
        id: 'act:dock',
        group: 'Akcje',
        label: 'Panel agenta',
        icon: PanelRight,
        run: () => (
          localStorage.setItem('skribly.dock.open', state.dockOpen ? '0' : '1'),
          state.set({ dockOpen: !state.dockOpen })
        )
      },
      {
        id: 'act:mask',
        group: 'Akcje',
        label: state.settings?.maskPrivate ? 'Pokaż dane prywatne' : 'Ukryj dane prywatne na czas udostępniania ekranu',
        icon: state.settings?.maskPrivate ? Eye : EyeOff,
        run: () => void attempt(() => state.saveSettings({ maskPrivate: !state.settings?.maskPrivate }))
      },
      {
        id: 'act:shell',
        group: 'Akcje',
        label: 'Nowy terminal',
        icon: Bot,
        run: () => state.set({ view: 'agents', pendingAgent: 'shell' })
      },
      {
        id: 'act:stop-agents',
        group: 'Akcje',
        label: 'Zatrzymaj wszystkich agentów',
        icon: CircleStop,
        run: () => state.set({ stopAgentsOpen: true })
      },
      {
        id: 'act:audit',
        group: 'Akcje',
        label: 'Audyt bezpieczeństwa projektu',
        icon: ShieldCheck,
        run: () => state.setView('audits')
      },
      {
        id: 'act:theme',
        group: 'Akcje',
        label:
          resolveTheme(state.settings?.theme || 'system', state.systemDark, state.systemContrast) === 'light'
            ? 'Przełącz na motyw nocny'
            : 'Przełącz na motyw dzienny',
        icon: state.systemDark ? Sun : Moon,
        run: () =>
          void state.saveSettings({
            theme:
              resolveTheme(state.settings?.theme || 'system', state.systemDark, state.systemContrast) === 'light'
                ? 'dark'
                : 'light'
          })
      },
      {
        id: 'act:update',
        group: 'Akcje',
        label: 'Sprawdź aktualizacje',
        icon: RefreshCw,
        run: () => void attempt(() => api.updateCheck())
      },
      {
        id: 'lang:pl',
        group: 'Akcje',
        label: 'Język interfejsu: polski',
        icon: Languages,
        run: () => void attempt(() => state.saveSettings({ language: 'pl' }))
      },
      {
        id: 'lang:en',
        group: 'Akcje',
        label: 'Język interfejsu: angielski',
        icon: Languages,
        run: () => void attempt(() => state.saveSettings({ language: 'en' }))
      },
      {
        id: 'lang:system',
        group: 'Akcje',
        label: 'Język interfejsu: jak system',
        icon: Languages,
        run: () => void attempt(() => state.saveSettings({ language: 'system' }))
      },
      {
        id: 'act:tour',
        group: 'Akcje',
        label: 'Uruchom przewodnik',
        icon: GraduationCap,
        run: () => state.set({ tourOpen: true })
      }
    )
    const known = new Set([...state.terminals, ...chats.filter((c) => !c.archived)].map((s) => s.id))
    const session = paletteSession(layout, known)
    if (session) {
      const park = state.parks[session]
      const now = paletteNow
      const apply = (patch: Parameters<typeof api.sessionPark>[1]) => void attempt(() => parkSessions([session], patch))
      const pinned = isPinned(park)
      const snoozed = isSnoozed(park, now)
      const settled = isSettled(park)
      list.push(
        {
          id: 'session:pin',
          group: 'Sesja',
          label: pinned ? 'Odepnij bieżącą sesję' : 'Przypnij bieżącą sesję',
          run: () => apply({ pinned: !pinned })
        },
        {
          id: 'session:snooze',
          group: 'Sesja',
          label: snoozed ? 'Obudź bieżącą sesję' : 'Odłóż bieżącą sesję na godzinę',
          run: () => apply({ snoozeUntil: snoozed ? null : hourFromNow(now) })
        },
        {
          id: 'session:settle',
          group: 'Sesja',
          label: settled ? 'Otwórz bieżącą sesję ponownie' : 'Oznacz bieżącą sesję jako załatwioną',
          run: () => {
            if (settled) return apply({ settledAt: null })
            void attempt(() => settleSessions([session]))
          }
        },
        {
          id: 'session:archive',
          group: 'Sesja',
          label: 'Przenieś bieżącą sesję do archiwum',
          run: () => void attempt(() => archiveSession(session))
        }
      )
    }
    return list
  }, [state, layout, chats, paletteNow])

  const searching = query !== ''
  const found = useMemo(
    () =>
      searching ? commands.map((c) => ({ c, text: `${shownText(c.label)} ${c.hint ? shownText(c.hint) : ''}` })) : [],
    [commands, searching]
  )
  const filtered = (searching ? found.filter((f) => matchesQuery(f.text, query)).map((f) => f.c) : commands).slice(
    0,
    40
  )

  useEffect(() => {
    input.current?.focus()
  }, [])
  const [seenQuery, setSeenQuery] = useState(query)
  if (seenQuery !== query) {
    setSeenQuery(query)
    setActive(0)
  }

  const runAt = (i: number) => {
    const c = filtered[i]
    if (!c) return
    close()
    c.run()
  }

  let lastGroup = ''
  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-label="Paleta poleceń">
        <div className="row" style={{ paddingInlineStart: 14 }}>
          <Search size={16} color="var(--muted)" />
          <input
            ref={input}
            value={query}
            placeholder={`Szukaj widoku, projektu, agenta albo akcji (${AGENT_NAMES.claude}, „audyt”, „motyw”…)`}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close()
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive(Math.min(filtered.length - 1, active + 1))
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive(Math.max(0, active - 1))
              }
              if (e.key === 'Enter') runAt(active)
            }}
          />
        </div>
        <div className="results" role="menu" aria-label="Polecenia">
          {filtered.map((c, i) => {
            const header = c.group !== lastGroup ? <div className="group">{c.group}</div> : null
            lastGroup = c.group
            const Icon = c.icon
            return (
              <div key={c.id}>
                {header}
                <div
                  className={`item ${i === active ? 'on' : ''}`}
                  role="menuitem"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => runAt(i)}
                  onKeyDown={onActivate(() => runAt(i))}
                >
                  {c.render || (Icon && <Icon />)}
                  <span>{c.label}</span>
                  {c.hint && (
                    <span className="hint ellipsis" style={{ maxWidth: 260 }}>
                      {c.hint}
                    </span>
                  )}
                  {c.keys && <kbd style={{ marginInlineStart: c.hint ? 0 : 'auto', flex: 'none' }}>{c.keys}</kbd>}
                </div>
              </div>
            )
          })}
          {!filtered.length && <div className="empty">Nic nie pasuje do „{query}”.</div>}
        </div>
      </div>
    </div>
  )
}
