/*
 * The sidebar of the window, built on the kit's SidebarRail: a compact rail with one button per section, the section's
 * panel opening to the side over the content (the pin docks it), and below 900 px a drawer whose levels slide in as
 * screens. The sections come from nav.ts; a section with one view is a plain link. A click on a link switches the view
 * through React Aria's router (links are /<view> hrefs that the app turns into a view change), so nothing navigates
 * the page. The window has no native title bar, so the top of the rail is the kit's draggable strip (the desktop
 * variant): 52 px on macOS with the traffic lights inside it, as tall as the window buttons elsewhere. The title bar
 * content (brand, project, search) is the topbar of the layout, over the content only. Settings decide whether the panel
 * starts pinned, whether the rail shows labels, the key that folds it and (through lib/theme.ts) the panel width.
 */

import { RouterProvider } from 'react-aria-components'
import { Icon } from '@skribly/ui/icons'
import type { IconName } from '@skribly/ui/icons'
import { SidebarRail } from '@skribly/ui/shell'
import type { SidebarLink, SidebarRailLabels, SidebarSection } from '@skribly/ui/shell'
import { formatShortcut } from '../lib/shortcuts'
import { tr } from '../i18n/current'
import { useI18n } from '../i18n'
import { hrefView, NAV, NAV_BOTTOM, SECTIONS, sectionViews, VIEW_ICONS, viewHref } from '../nav'
import { isDemo, platform } from '../lib/api'
import { useApp, type ViewId } from '../store/app'
import { useChats, waitingChats } from '../store/chats'
import { DEFAULT_PREFERENCES } from '@shared/preferences'

const ALL = [...NAV, ...NAV_BOTTOM]

function labels(): SidebarRailLabels {
  return {
    rail: tr('Widoki'),
    pin: tr('Przypnij panel'),
    filterLabel: (section) => `${tr('Filtruj')}: ${section}`,
    filterPlaceholder: tr('Filtruj'),
    noMatches: tr('Brak wyników'),
    currentSection: tr('bieżący widok'),
    back: tr('Wszystkie widoki'),
    backTo: (label) => `${tr('Wstecz')}: ${label}`,
    collapse: tr('Zwiń do paska'),
    expand: tr('Rozwiń panel'),
    close: tr('Zamknij')
  }
}

interface Badge {
  count: number
  countLabel: string
}

function link(id: ViewId, count?: Badge): SidebarLink | undefined {
  const n = ALL.find((x) => x.id === id)
  if (!n) return undefined
  const index = NAV.findIndex((x) => x.id === id)
  return {
    href: viewHref(id),
    ...count,
    label: tr(n.label),
    icon: <Icon name={VIEW_ICONS[id]} />,
    keywords: [tr(n.hint), ...(index >= 0 && index < 9 ? [formatShortcut(`mod+${index + 1}`)] : [])]
  }
}

export function AppSidebar() {
  useI18n((s) => s.lang)
  const view = useApp((s) => s.view)
  const setView = useApp((s) => s.setView)
  const parks = useApp((s) => s.parks)
  const answers = useChats((s) => waitingChats(s.chats, parks).length)
  const waiting = useApp((s) => s.attentionCount) + answers
  const working = useApp((s) => s.terminals.filter((t) => t.kind !== 'shell' && t.status === 'working').length)
  const prefs = useApp((s) => s.settings?.sidebar) ?? DEFAULT_PREFERENCES.sidebar
  const hidden = new Set(prefs.hidden ?? [])
  const toggleKey = useApp((s) => s.settings?.shortcuts.sidebar) ?? DEFAULT_PREFERENCES.shortcuts.sidebar

  const attention = waiting + working
  const attentionLabel = waiting ? `${tr('Czeka na Ciebie')}: ${waiting}` : `${working} ${tr('pracuje')}`
  const section = (s: (typeof SECTIONS)[number]): SidebarSection => {
    const base = { id: s.id, label: tr(s.label), icon: <Icon name={s.icon satisfies IconName} /> }
    const [only] = sectionViews(s)
    if (sectionViews(s).length === 1 && only) return { ...base, href: viewHref(only) }
    const groups = s.groups
      .map((g) => {
        const views = g.views.filter((id) => !hidden.has(id))
        return g.label ? { label: g.label, views } : { views }
      })
      .filter((g) => g.views.length > 0)
    return {
      ...base,
      ...(s.id === 'content' && attention > 0 ? { count: waiting || working, countLabel: attentionLabel } : {}),
      groups: groups.map((g) => {
        const links = g.views
          .map((id) =>
            link(
              id,
              id === 'agents' && attention > 0 ? { count: waiting || working, countLabel: attentionLabel } : undefined
            )
          )
          .filter((l) => l !== undefined)
        return g.label ? { label: tr(g.label), links } : { links }
      })
    }
  }
  const sections = SECTIONS.map(section).filter(
    (s) => s.href !== undefined || (s.groups ?? []).some((g) => g.links.length > 0)
  )
  const desktop = platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : 'linux'

  return (
    <RouterProvider
      navigate={(href) => {
        const id = hrefView(href)
        if (id) setView(id)
      }}
    >
      <SidebarRail
        sections={sections}
        current={viewHref(view)}
        labels={labels()}
        storageKey="skribly.sidebar"
        defaultDocked={prefs.docked}
        hideLabels={!prefs.labels}
        toggleKey={toggleKey}
        desktop={isDemo ? undefined : desktop}
        titleBarHeight={desktop === 'mac' ? 52 : 38}
      />
    </RouterProvider>
  )
}
