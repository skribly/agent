/*
 * Defines the navigation items of the application and the sections that group them for the sidebar.
 * NAV and NAV_BOTTOM list every view once, in the order of the shortcuts (mod+1 to mod+9 follow NAV) and of the
 * command palette and the help page. SECTIONS is the shape of the kit's SidebarRail: a section with one view is a plain
 * link on the rail, a section with several views opens its panel to the side of the rail. The sections follow the six
 * standard groups of the Skribly sidebar as far as this app has them (Home, Content, Insights, Settings; it has no
 * Commerce or Marketing) and use the kit's icon registry. "Extend the Agent" is the last item of the
 * last section. Every view of NAV and
 * NAV_BOTTOM sits in exactly one section (test/nav.test.ts), so no view is lost when the sidebar changes.
 */

import {
  Blocks,
  BookOpen,
  ChartGantt,
  Container,
  FolderGit2,
  Gauge,
  Bot,
  Code2,
  Globe,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  ListTodo,
  Palette,
  Puzzle,
  Settings,
  ShieldCheck,
  Sparkles,
  Workflow,
  type LucideIcon
} from 'lucide-react'
import type { IconName } from '@skribly/ui/icons'
import type { ViewId } from './store/app'

export interface NavItem {
  id: ViewId
  label: string
  icon: LucideIcon
  hint: string
}

export const NAV: NavItem[] = [
  { id: 'home', label: 'Pulpit', icon: LayoutDashboard, hint: 'Podsumowanie pracy agentów i projektów' },
  { id: 'agents', label: 'Agenci', icon: Bot, hint: 'Terminale i czaty z agentami' },
  { id: 'tasks', label: 'Zadania', icon: ListTodo, hint: 'Jira, Redmine, GitHub, GitLab, Linear' },
  { id: 'code', label: 'Kod i git', icon: Code2, hint: 'Pliki, zmiany, commit, historia' },
  { id: 'pipelines', label: 'Potoki', icon: Workflow, hint: 'Kilku agentów nad jednym celem' },
  { id: 'skills', label: 'Skille', icon: Sparkles, hint: 'Skille z agent-skills dla każdego agenta' },
  { id: 'audits', label: 'Audyty', icon: ShieldCheck, hint: 'Bezpieczeństwo, WCAG, SEO' },
  { id: 'browser', label: 'Przeglądarka', icon: Globe, hint: 'Podgląd aplikacji dla Ciebie i agentów' },
  { id: 'docker', label: 'Docker', icon: Container, hint: 'Kontenery, compose i alerty o awariach' },
  {
    id: 'claude',
    label: 'Wtyczki i MCP',
    icon: Blocks,
    hint: 'Wtyczki Claude Code, serwery MCP agentów, Claude Design'
  },
  { id: 'worktrees', label: 'Drzewa robocze', icon: FolderGit2, hint: 'Wszystkie git worktree projektów i ich stan' },
  {
    id: 'work',
    label: 'Praca agentów',
    icon: ChartGantt,
    hint: 'Dzień pracy, oś czasu sesji i porównanie dwóch sesji'
  },
  { id: 'resources', label: 'Zasoby', icon: Gauge, hint: 'Pamięć, procesor i porty procesów każdego panelu' },
  { id: 'plan', label: 'Plan', icon: ListChecks, hint: 'Pola wyboru z plików planu projektu: co zrobione, co otwarte' },
  { id: 'documents', label: 'Dokumenty', icon: BookOpen, hint: 'README, changelog, .docs i decyzje projektu' }
]

export const NAV_BOTTOM: NavItem[] = [
  { id: 'themes', label: 'Wygląd', icon: Palette, hint: 'Motywy z VS Code, Cursora i Open VSX' },
  { id: 'help', label: 'Pomoc', icon: GraduationCap, hint: 'Przewodnik i skróty' },
  { id: 'settings', label: 'Ustawienia', icon: Settings, hint: 'Trackery, agenci, aktualizacje' },
  { id: 'extend', label: 'Rozbuduj agenta', icon: Puzzle, hint: 'Wtyczki: przegląd, uprawnienia, włączanie i cofanie' }
]

export interface NavGroup {
  label?: string
  views: ViewId[]
}

export interface NavSection {
  id: string
  label: string
  icon: IconName
  groups: NavGroup[]
}

export const VIEW_ICONS: Record<ViewId, IconName> = {
  home: 'nav.dashboard',
  agents: 'agent.bot',
  tasks: 'nav.tasks',
  code: 'code.source',
  pipelines: 'nav.board',
  skills: 'app.skills',
  audits: 'status.secure',
  browser: 'nav.web',
  docker: 'ops.container',
  claude: 'ops.integration',
  worktrees: 'vcs.branch',
  resources: 'ops.gauge',
  work: 'nav.reports',
  plan: 'status.checked',
  documents: 'file.document',
  extend: 'nav.components',
  themes: 'content.palette',
  help: 'nav.help',
  settings: 'nav.settings'
}

export const sectionViews = (s: NavSection): ViewId[] => s.groups.flatMap((g) => g.views)

export const SECTIONS: NavSection[] = [
  { id: 'home', label: 'Start', icon: 'nav.home', groups: [{ views: ['home'] }] },
  {
    id: 'content',
    label: 'Treść',
    icon: 'nav.pages',
    groups: [
      { label: 'Agenci i zadania', views: ['agents', 'tasks', 'pipelines', 'skills'] },
      { label: 'Kod', views: ['code', 'worktrees', 'browser'] },
      { label: 'Projekt', views: ['plan', 'documents'] }
    ]
  },
  {
    id: 'insights',
    label: 'Wgląd',
    icon: 'nav.analytics',
    groups: [{ views: ['work', 'audits', 'resources', 'docker'] }]
  },
  {
    id: 'settings',
    label: 'Ustawienia',
    icon: 'nav.settings',
    groups: [{ views: ['claude', 'themes', 'help', 'settings', 'extend'] }]
  }
]

export const viewHref = (id: ViewId): string => `/${id}`

export const hrefView = (href: string): ViewId | undefined =>
  [...NAV, ...NAV_BOTTOM].find((n) => viewHref(n.id) === href)?.id
