/*
 * This component provides controls for application, agent, tracker, accessibility, and project settings.
 * The renderer uses it to view and persist user configuration.
 * The search field above the sections finds any setting by its title, section or key (lib/settings-index.ts), opens
 * its section and moves the focus to its row: the row with the setting's id, or else the row with its title, unless
 * the focus has moved elsewhere in the meantime (a dialog such as the palette keeps it). A status region apart from
 * the results says only how many settings match. The person's choices of
 * src/shared/preferences.ts each have a reset.
 */

import { ProjectAutomationSettings, ProjectWorktreeSettings, ProjectWslSettings } from '../components/WorktreePool'
import { activeProjects } from '@shared/project-archive'
import { ArchivedProjects, ArchiveProjectButton } from '../components/ProjectArchive'
import {
  BookMarked,
  Accessibility,
  ArrowLeftRight,
  Bot,
  CircleDollarSign,
  Check,
  GitBranch,
  Container,
  Server,
  TerminalSquare,
  CircleCheck,
  CircleX,
  Copy,
  Download,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  FlaskConical,
  Puzzle,
  Globe,
  Info,
  KeyRound,
  Languages,
  Link2,
  ListTodo,
  Lock,
  ShieldCheck,
  Pencil,
  PanelsTopLeft,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
  SunMoon,
  type LucideIcon
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type {
  AgentId,
  ControlInfo,
  Machine,
  Project,
  ProjectConfig,
  Settings,
  TrackerAccount,
  TrackerKind,
  TrackerProject
} from '@shared/types'
import { AgentAvatar, Choice, Empty, Modal, RefInput, Spinner, Switch } from '../components/ui'
import { Segmented } from '@skribly/ui/navigation'
import { AccessibilitySettings } from '../components/AccessibilitySettings'
import { AcpRegistrySettings } from '../components/AcpRegistrySettings'
import { AppearanceSettings } from '../components/AppearanceSettings'
import { DockerSettings } from '../components/DockerSettings'
import { RemoteViewSettings } from '../components/RemoteViewSettings'
import { AgentHooksSettings } from '../components/AgentHooksSettings'
import { AgentGuardSettings } from '../components/AgentGuardSettings'
import { OpencodeProvider } from '../components/OpencodeProvider'
import { StageModelSettings } from '../components/StageModelSettings'
import { PromptLibrary } from '../components/PromptSuggest'
import { PermissionModeSelect } from '../components/PermissionModePicker'
import { VcsSettings } from '../components/VcsSettings'
import { CliUpdateButton, InstallButton, InstallDetails, useCliUpdates } from '../components/Install'
import { LOGIN_AGENTS } from '../lib/first-agent'
import { PrivacySettings } from '../components/PrivacySettings'
import { PolicySettings } from '../components/PolicySettings'
import { CostSettings } from '../components/CostSettings'
import { TransferSettings } from '../components/TransferSettings'
import { api, isMac, platform } from '../lib/api'
import { reloadNames } from '../lib/mask'
import { UPDATE_TEXT } from '../lib/update-text'
import { AboutSettings } from '../components/AboutSettings'
import { NAV, NAV_BOTTOM } from '../nav'
import { attempt, useApp } from '../store/app'
import { repoNameFromPath, type ProjectRepo } from '@shared/project-repos'
import { LanguageSelect } from '../i18n/LanguagePicker'
import { LanguageSettings } from '../components/LanguageSettings'
import { LayoutSettings } from '../components/LayoutSettings'
import { engineName, SEARCH_ENGINES } from '@shared/browser-search'
import { PrefRow, PrefSelect, ResetSetting } from '../components/PrefRow'
import { searchSettings, SETTINGS_INDEX, type SettingEntry } from '../lib/settings-index'
import { tr } from '../i18n/current'
import { plural } from '../lib/format'
import type { WorkRecordMode } from '@shared/work-record'
import { validModelName } from '@shared/preferences'
import { SETTLE_DAYS } from '@shared/session-settle'
import { withoutFinalSlashes } from '@shared/slash-edges'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Checkbox, Input, SearchField, Select } from '@skribly/ui/forms'
import { RELEASES_PAGE } from '@shared/update-feed'
import { EXPERIMENTAL_FEATURES, normalizeExperimental, wslSettingShown } from '@shared/settings-experimental'

type Section =
  | 'appearance'
  | 'layout'
  | 'accessibility'
  | 'trackers'
  | 'vcs'
  | 'agents'
  | 'acp'
  | 'cost'
  | 'projects'
  | 'control'
  | 'general'
  | 'language'
  | 'skills'
  | 'browser'
  | 'docker'
  | 'guard'
  | 'privacy'
  | 'updates'
  | 'experimental'
  | 'transfer'
  | 'extensions'
  | 'about'

const SECTIONS: Array<{ id: Section; label: string; hint: string; icon: LucideIcon }> = [
  { id: 'appearance', label: 'Wygląd i przewodnik', hint: 'Dzień / noc, tekst, przewodnik', icon: SunMoon },
  { id: 'layout', label: 'Układ i skróty', hint: 'Start, pasek boczny, panele, skróty', icon: PanelsTopLeft },
  { id: 'accessibility', label: 'Dostępność', hint: 'Tekst, kontrast, ruch, fokus', icon: Accessibility },
  { id: 'trackers', label: 'Trackery zadań', hint: 'Jira, Redmine, GitHub, GitLab, Linear', icon: ListTodo },
  { id: 'vcs', label: 'Konta Git', hint: 'GitHub, GitLab, Bitbucket, aktywność', icon: GitBranch },
  { id: 'agents', label: 'Agenci', hint: 'Wykrywanie i agent domyślny', icon: Bot },
  { id: 'acp', label: 'Rejestr agentów ACP', hint: 'Agenci ACP i instalacja po potwierdzeniu', icon: Download },
  { id: 'cost', label: 'Koszt', hint: 'Waluta, abonamenty, budżety, ceny', icon: CircleDollarSign },
  { id: 'projects', label: 'Projekty', hint: 'Gałęzie, commity, sprawdzenia', icon: FolderGit2 },
  { id: 'control', label: 'Sesje i sterowanie', hint: 'Wznawianie, worktree, SSH, CLI i MCP', icon: TerminalSquare },
  { id: 'general', label: 'Edytor i powiadomienia', hint: 'Edytor, powiadomienia, język', icon: SlidersHorizontal },
  { id: 'language', label: 'Język i tłumaczenie', hint: 'Język interfejsu, przetłumacz Agenta', icon: Languages },
  { id: 'skills', label: 'Repozytorium skilli', hint: 'agent-skills albo własny fork', icon: Sparkles },
  { id: 'browser', label: 'Przeglądarka dla agentów', hint: 'DevTools Protocol i MCP', icon: Globe },
  { id: 'docker', label: 'Docker', hint: 'Monitorowanie kontenerów, alerty, kontekst', icon: Container },
  { id: 'guard', label: 'Strażnik poleceń', hint: 'Pytaj przed groźnymi poleceniami agentów', icon: ShieldAlert },
  { id: 'privacy', label: 'Prywatność i sieć', hint: 'Co aplikacja robi w sieci i na dysku', icon: ShieldCheck },
  { id: 'updates', label: 'Aktualizacje', hint: 'Wersja i katalog danych', icon: RefreshCw },
  {
    id: 'experimental',
    label: 'Eksperymentalne',
    hint: 'Funkcje niesprawdzone, domyślnie wyłączone',
    icon: FlaskConical
  },
  { id: 'transfer', label: 'Import i eksport', hint: 'Archiwum danych, Herdr, pliki agentów', icon: ArrowLeftRight },
  { id: 'extensions', label: 'Rozszerzenia', hint: 'Wtyczki: przegląd, uprawnienia, cofanie', icon: Puzzle },
  { id: 'about', label: 'O aplikacji i autorzy', hint: 'Wersja, autorzy, licencja, linki', icon: Info }
]

const DEFAULT_SKILLS = 'https://github.com/skribly/agent-skills.git'

const KINDS: Record<
  TrackerKind,
  {
    label: string
    letter: string
    color: string
    url: string
    urlHint: string
    token: string
    tokenUrl: (url: string) => string | undefined
  }
> = {
  skribly: {
    label: 'Skribly Tracker',
    letter: 'ST',
    color: '#0369A1',
    url: 'http://localhost:8100',
    urlHint:
      'Skribly Tracker jest w drodze, a wersja hostowana będzie pod adresem tracker.skribly.pl. Do tego czasu połącz Jira, GitHub, GitLab, Linear albo Redmine.',
    token: 'Skribly Tracker → Profil → Tokeny API → Utwórz token (odczyt i zapis). Token pokazuje się raz.',
    tokenUrl: (url) => `${withoutFinalSlashes(url || 'http://localhost:8100')}/profile#tokens`
  },
  jira: {
    label: 'Jira',
    letter: 'J',
    color: '#2684FF',
    url: 'https://twoja-firma.atlassian.net',
    urlHint: 'Adres Jira Cloud albo Twojej instancji Jira Server / Data Center.',
    token:
      'Jira Cloud: id.atlassian.com → Security → API tokens → Create API token, razem z e-mailem konta. Jira Server / Data Center: Profil → Personal Access Tokens — wtedy zostaw e-mail pusty.',
    tokenUrl: () => 'https://id.atlassian.com/manage-profile/security/api-tokens'
  },
  redmine: {
    label: 'Redmine',
    letter: 'R',
    color: '#B32024',
    url: 'https://redmine.firma.pl',
    urlHint: 'Adres strony głównej Redmine, bez /issues na końcu.',
    token:
      'Redmine → Moje konto → Klucz dostępu do API → Pokaż. Jeśli go nie ma, administrator musi włączyć REST API (Administracja → Ustawienia → API).',
    tokenUrl: (url) => (/^https?:\/\/./.test(url) ? `${withoutFinalSlashes(url)}/my/account` : undefined)
  },
  github: {
    label: 'GitHub',
    letter: 'GH',
    color: '#24292F',
    url: 'https://api.github.com',
    urlHint: 'Puste = github.com. GitHub Enterprise: https://github.firma.pl/api/v3.',
    token:
      'GitHub → Settings → Developer settings → Personal access tokens. Wystarczy token fine-grained z uprawnieniem Issues: Read-only dla repozytoriów, z których bierzesz zadania.',
    tokenUrl: () => 'https://github.com/settings/personal-access-tokens'
  },
  gitlab: {
    label: 'GitLab',
    letter: 'GL',
    color: '#FC6D26',
    url: 'https://gitlab.com',
    urlHint: 'Puste = gitlab.com. Własna instancja: np. https://gitlab.firma.pl.',
    token: 'GitLab → Preferences → Access tokens → Add new token z zakresem read_api.',
    tokenUrl: (url) => `${withoutFinalSlashes(url || 'https://gitlab.com')}/-/user_settings/personal_access_tokens`
  },
  linear: {
    label: 'Linear',
    letter: 'L',
    color: '#5E6AD2',
    url: 'https://api.linear.app',
    urlHint: 'Linear ma jeden adres API — pole może zostać puste.',
    token: 'Linear → Settings → Security & access → Personal API keys → New API key.',
    tokenUrl: () => 'https://linear.app/settings/account/security'
  }
}

const focusOnMount = (el: HTMLElement | null) => {
  el?.focus()
}

const splitArgs = (s: string) => (s.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((a) => a.replace(/^["']|["']$/g, ''))

const copy = (text: string, what = 'Skopiowano do schowka.') =>
  void navigator.clipboard.writeText(text).then(
    () => useApp.getState().toast('ok', what),
    () => useApp.getState().toast('error', 'Nie udało się skopiować do schowka.')
  )

const Head = ({ title, text, children }: { title: string; text: ReactNode; children?: ReactNode }) => (
  <div className="view-head">
    <div className="titles">
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
    {children && <div className="toolbar">{children}</div>}
  </div>
)

const Option = ({
  title,
  text,
  stacked,
  children
}: {
  title: string
  text?: ReactNode
  stacked?: boolean
  children: ReactNode
}) => (
  <div className={stacked ? 'setting stacked' : 'setting'}>
    <div className="text">
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
    {children}
  </div>
)

function MuteList({
  label,
  items,
  muted,
  onChange
}: {
  label: string
  items: Array<{ id: string; name: string }>
  muted: string[]
  onChange: (next: string[]) => void
}) {
  if (!items.length) return <span className="muted">—</span>
  return (
    <fieldset
      className="row"
      aria-label={label}
      style={{ flexWrap: 'wrap', gap: '8px 16px', border: 0, padding: 0, margin: 0, minWidth: 0 }}
    >
      {items.map((item) => (
        <Checkbox
          key={item.id}
          isSelected={muted.includes(item.id)}
          onChange={(on) => onChange(on ? [...muted, item.id] : muted.filter((m) => m !== item.id))}
        >
          {item.name}
        </Checkbox>
      ))}
    </fieldset>
  )
}

const Snippet = ({ label, text }: { label?: ReactNode; text: string }) => (
  <div className="col" style={{ gap: 4 }}>
    <div className="row">
      <span className="grow small muted">{label}</span>
      <Button variant="ghost" size="sm" onPress={() => copy(text)}>
        <Copy /> Kopiuj
      </Button>
    </div>
    <div className="output-box">{text}</div>
  </div>
)

function Confirm({
  title,
  text,
  action,
  onConfirm,
  onClose
}: {
  title: string
  text: ReactNode
  action: string
  onConfirm: () => Promise<unknown>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy} onPress={() => (setBusy(true), void onConfirm().finally(onClose))}>
            {busy ? <Spinner /> : <Trash2 />} {action}
          </Button>
        </>
      }
    >
      <p className="muted">{text}</p>
    </Modal>
  )
}

const TrackerBadge = ({ kind, size = 30 }: { kind: TrackerKind; size?: number }) => (
  <span
    className="agent-avatar"
    style={{ background: KINDS[kind].color, width: size, height: size, fontSize: size * 0.38 }}
  >
    {KINDS[kind].letter}
  </span>
)

function TrackerForm({
  initial,
  onClose,
  onSaved
}: {
  initial?: TrackerAccount
  onClose: () => void
  onSaved: (a: TrackerAccount) => void
}) {
  const [kind, setKind] = useState<TrackerKind>(initial?.kind || 'skribly')
  const [name, setName] = useState(initial?.name || '')
  const [url, setUrl] = useState(initial?.url || '')
  const [user, setUser] = useState(initial?.user || '')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [jiraCloud, setJiraCloud] = useState(initial ? Boolean(initial.user) : true)
  const [scope, setScope] = useState((initial?.scope || []).join('\n'))
  const spec = KINDS[kind]
  const urlRequired = kind === 'jira' || kind === 'redmine'
  const urlOk = urlRequired ? /^https?:\/\/.+/.test(url.trim()) : !url.trim() || /^https?:\/\/.+/.test(url.trim())
  const valid = urlOk && (initial?.hasSecret || !!secret.trim()) && !(kind === 'jira' && jiraCloud && !user.trim())
  const changeUrl = (value: string) => {
    setUrl(value)
    if (kind === 'jira' && /^https?:\/\/[^/]+\.[^/]+/.test(value.trim()))
      setJiraCloud(/\.atlassian\.net(\/|$)/i.test(value.trim()))
  }
  const tokenUrl = spec.tokenUrl(url.trim())

  const save = () =>
    attempt(async () => {
      setBusy(true)
      try {
        onSaved(
          await api.trackerSave({
            id: initial?.id,
            kind,
            name: name.trim() || spec.label,
            url: url.trim(),
            user: kind === 'jira' && jiraCloud && user.trim() ? user.trim() : undefined,
            scope:
              kind === 'github' || kind === 'gitlab'
                ? scope
                    .split(/[\s,]+/)
                    .map((x) => x.trim())
                    .filter(Boolean)
                : undefined,
            secret: secret.trim() || undefined
          })
        )
      } finally {
        setBusy(false)
      }
    })

  return (
    <Modal
      title={initial ? `Edytuj: ${initial.name}` : 'Połącz tracker'}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!valid || busy} onPress={() => void save()}>
            {busy ? <Spinner /> : <Save />} Zapisz i sprawdź
          </Button>
        </>
      }
    >
      {initial ? (
        <div className="row">
          <TrackerBadge kind={kind} size={22} /> <strong>{spec.label}</strong>
        </div>
      ) : (
        <Segmented<TrackerKind>
          label="Rodzaj trackera"
          size="sm"
          value={kind}
          onChange={setKind}
          options={(Object.keys(KINDS) as TrackerKind[]).map((k) => ({
            value: k,
            label: (
              <>
                <TrackerBadge kind={k} size={16} /> {KINDS[k].label}
              </>
            )
          }))}
        />
      )}
      <div className="grid cols-2" style={{ gap: 10 }}>
        <label className="field">
          <span>Nazwa</span>
          <RefInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`np. ${spec.label} firmowa`}
            ref={focusOnMount}
          />
        </label>
        <label className="field">
          <span>Adres{urlRequired ? '' : ' (opcjonalnie)'}</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            value={url}
            onChange={(e) => changeUrl(e.target.value)}
            placeholder={spec.url}
            spellCheck={false}
          />
        </label>
      </div>
      <span className="tiny muted" style={{ marginTop: -6 }}>
        {spec.urlHint}
      </span>
      {kind === 'jira' && (
        <div className="field">
          <span>Rodzaj instalacji</span>
          <Segmented<'cloud' | 'server'>
            label="Rodzaj instalacji"
            size="sm"
            value={jiraCloud ? 'cloud' : 'server'}
            onChange={(v) => setJiraCloud(v === 'cloud')}
            options={[
              { value: 'cloud', label: 'Jira Cloud (atlassian.net)' },
              { value: 'server', label: 'Jira Server / Data Center' }
            ]}
          />
        </div>
      )}
      {kind === 'jira' && jiraCloud && (
        <label className="field">
          <span>E-mail konta Atlassian</span>
          <Input
            type="email"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            placeholder="ty@firma.pl — ten sam, do którego wygenerowano token"
          />
        </label>
      )}
      {(kind === 'github' || kind === 'gitlab') && (
        <label className="field">
          <span>
            Ogranicz do {kind === 'github' ? 'repozytoriów lub organizacji' : 'projektów lub grup'} (opcjonalnie)
          </span>
          <textarea
            className="sk-textarea"
            rows={2}
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            placeholder={
              kind === 'github' ? 'org/web, org/api albo sama organizacja: org' : 'grupa/projekt albo cała grupa: grupa'
            }
            spellCheck={false}
          />
          <span className="tiny muted">
            Puste = wszystkie, do których token ma dostęp. Ograniczenie zawęża „moje zadania”, wyszukiwanie i listę
            miejsc dla nowych zadań.
          </span>
        </label>
      )}
      <label className="field">
        <span>
          {kind === 'redmine'
            ? 'Klucz API'
            : kind === 'jira'
              ? jiraCloud
                ? 'Token API (id.atlassian.com)'
                : 'Personal Access Token'
              : 'Token API'}
        </span>
        <Input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder={initial?.hasSecret ? '•••••••• zapisany — wpisz nowy, żeby zmienić' : 'wklej token'}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <div className="card flat col" style={{ gap: 6 }}>
        <div className="row small" style={{ gap: 6, alignItems: 'flex-start' }}>
          <KeyRound size={14} style={{ flex: 'none', marginTop: 2 }} color="var(--accent)" />
          <span className="grow" style={{ lineHeight: 1.55 }}>
            {spec.token}
          </span>
        </div>
        {tokenUrl && (
          <div>
            <Button variant="outline" size="sm" onPress={() => void api.openExternal(tokenUrl)}>
              <ExternalLink /> Otwórz stronę tokenów
            </Button>
          </div>
        )}
      </div>
      <div className="row tiny muted" style={{ gap: 6, alignItems: 'flex-start' }}>
        <Lock size={13} style={{ flex: 'none', marginTop: 1 }} />
        <span>
          Klucz jest szyfrowany systemowym magazynem haseł (
          {isMac ? 'pęk kluczy macOS' : 'DPAPI w Windows, libsecret w Linuksie'}) przez Electron safeStorage. Nie trafia
          do plików projektu, a agent dostaje go tylko jako zmienną środowiskową swojej sesji.
        </span>
      </div>
    </Modal>
  )
}

function Trackers() {
  const { settings, saveSettings } = useApp()
  const [list, setList] = useState<TrackerAccount[]>()
  const [editing, setEditing] = useState<TrackerAccount | 'new'>()
  const [removing, setRemoving] = useState<TrackerAccount>()
  const [testing, setTesting] = useState<string>()
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({})

  const load = useCallback(() => api.trackersList().then(setList), [])
  useEffect(() => {
    void attempt(load)
  }, [load])

  const test = async (id: string) => {
    setTesting(id)
    try {
      const r = await api.trackerTest(id)
      setResults((all) => ({ ...all, [id]: r }))
    } catch (e) {
      setResults((all) => ({ ...all, [id]: { ok: false, message: (e as Error).message } }))
    } finally {
      setTesting(undefined)
    }
  }

  return (
    <>
      <Head
        title="Trackery zadań"
        text="Zadania przypisane do Ciebie z Jiry, Redmine, GitHuba, GitLaba i Lineara trafiają do widoku Zadania. Skribly pobiera treść sama i zapisuje ją dla agenta — agent nie zużywa na to tokenów."
      >
        <Button onPress={() => setEditing('new')}>
          <Plus /> Dodaj tracker
        </Button>
      </Head>
      {settings && (
        <div className="card" style={{ padding: '4px 16px', marginBottom: 10 }}>
          <Option
            title="Śledź zmiany w trackerze"
            text="Przy włączonym oknie Skribly co kilkadziesiąt sekund pyta tracker tylko o zadania zmienione od ostatniego sprawdzenia (rzadziej, gdy okno nie ma fokusu, wcale, gdy jest ukryte). Zmienione zadanie dostaje znacznik i powiadomienie, a agent przy starcie dostaje tylko nowe komentarze."
          >
            <Switch
              on={settings.trackerWatch !== false}
              onChange={(trackerWatch) => saveSettings({ trackerWatch })}
              label="Śledź zmiany w trackerze"
            />
          </Option>
        </div>
      )}
      {!list ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : list.length ? (
        <div className="col" style={{ gap: 10 }}>
          {list.map((a) => {
            const r = results[a.id]
            return (
              <div key={a.id} className="card row" style={{ gap: 12, alignItems: 'flex-start' }}>
                <TrackerBadge kind={a.kind} size={32} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <strong className="ellipsis">{a.name}</strong>
                    <span className="badge">{KINDS[a.kind].label}</span>
                    {a.hasSecret ? (
                      <span className="badge ok">
                        <Lock /> klucz zapisany
                      </span>
                    ) : (
                      <span className="badge warn">brak klucza</span>
                    )}
                  </div>
                  <div className="tiny muted ellipsis" style={{ fontFamily: 'var(--mono)', marginTop: 2 }}>
                    {a.url}
                    {a.user ? ` · ${a.user}` : ''}
                  </div>
                  {r && (
                    <div
                      className="row small"
                      style={{
                        gap: 5,
                        marginTop: 6,
                        color: r.ok ? 'var(--ok)' : 'var(--danger)',
                        alignItems: 'flex-start'
                      }}
                    >
                      {r.ok ? (
                        <CircleCheck size={14} style={{ flex: 'none', marginTop: 2 }} />
                      ) : (
                        <CircleX size={14} style={{ flex: 'none', marginTop: 2 }} />
                      )}
                      <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{r.message}</span>
                    </div>
                  )}
                </div>
                <Tooltip content={a.hasSecret ? 'Sprawdź połączenie i klucz' : 'Najpierw dodaj klucz API'}>
                  <Button
                    variant="outline"
                    size="sm"
                    isDisabled={!a.hasSecret || testing === a.id}
                    onPress={() => void test(a.id)}
                  >
                    {testing === a.id ? <Spinner /> : <PlugZap />} Testuj
                  </Button>
                </Tooltip>
                <IconButton label="Edytuj" size="sm" onPress={() => setEditing(a)}>
                  <Pencil />
                </IconButton>
                <IconButton label="Usuń" variant="danger" size="sm" onPress={() => setRemoving(a)}>
                  <Trash2 />
                </IconButton>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="card">
          <Empty
            icon={<ListTodo />}
            title="Brak połączonych trackerów"
            text="Dodaj Jirę, Redmine, GitHuba, GitLaba albo Lineara. Potrzebny jest tylko adres i token API."
          >
            <Button onPress={() => setEditing('new')}>
              <Plus /> Dodaj tracker
            </Button>
          </Empty>
        </div>
      )}
      <div className="row small muted" style={{ gap: 8, marginTop: 16, alignItems: 'flex-start' }}>
        <Lock size={14} style={{ flex: 'none', marginTop: 2 }} />
        <span>
          Tokeny są szyfrowane systemowym magazynem haseł przez Electron safeStorage (
          {isMac ? 'pęk kluczy macOS' : 'DPAPI / libsecret'}) i nie trafiają do plików projektu. Agent dostaje je tylko
          jako zmienne środowiskowe swojej sesji.
        </span>
      </div>
      {editing && (
        <TrackerForm
          initial={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={(saved) => {
            setEditing(undefined)
            void reloadNames()
            useApp.getState().toast('ok', `Zapisano tracker „${saved.name}”.`)
            void load().then(() => (saved.hasSecret ? test(saved.id) : undefined))
          }}
        />
      )}
      {removing && (
        <Confirm
          title={`Usunąć „${removing.name}”?`}
          text="Konto i zaszyfrowany klucz zostaną usunięte ze Skribly. Zadania rozpoczęte z tego trackera (pliki w .skribly/tasks) zostają w projektach."
          action="Usuń tracker"
          onClose={() => setRemoving(undefined)}
          onConfirm={() =>
            attempt(async () => (await api.trackerRemove(removing.id), await load()), 'Usunięto tracker.')
          }
        />
      )}
    </>
  )
}

function Agents() {
  const { agents, settings, saveSettings, refreshAgents } = useApp()
  const updates = useCliUpdates()
  const [busy, setBusy] = useState(false)
  const [library, setLibrary] = useState(false)
  const detect = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await refreshAgents(true)
        const all = useApp.getState().agents
        useApp.getState().toast('ok', `Wykryto ${all.filter((a) => a.installed).length} z ${all.length} agentów.`)
      } finally {
        setBusy(false)
      }
    })

  return (
    <>
      <Head
        title="Agenci"
        text="Skribly szuka agentów w PATH i w typowych katalogach instalacji. Po zainstalowaniu nowego kliknij „Wykryj ponownie”."
      >
        <Button variant="outline" onPress={() => void detect()} isDisabled={busy}>
          {busy ? <Spinner /> : <RefreshCw />} Wykryj ponownie
        </Button>
      </Head>
      {settings && (
        <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
          <Option title="Agent domyślny" text="Podpowiadany przy zadaniach, audytach, skillach i poprawianiu commitów.">
            <Choice
              label="Agent domyślny"
              value={settings.defaultAgent}
              onChange={(defaultAgent: AgentId) => void attempt(() => saveSettings({ defaultAgent }))}
              options={agents.map((a) => ({
                value: a.id,
                label: a.name,
                description: a.installed ? undefined : 'nie zainstalowano',
                disabled: !a.installed && a.id !== settings.defaultAgent
              }))}
            />
          </Option>
          <DefaultModels settings={settings} />
          <Option
            title="Aktualizuj CLI agentów automatycznie"
            text="Gdy pojawi się nowsza wersja, aplikacja sama uruchomi w tle polecenie aktualizacji, to samo co pod przyciskiem Aktualizuj. Czeka, aż zamkniesz wszystkie sesje tego agenta. Dotyczy agentów zainstalowanych przez npm."
          >
            <Switch
              on={settings.autoUpdateAgents}
              onChange={(autoUpdateAgents) => void attempt(() => saveSettings({ autoUpdateAgents }))}
              label="Aktualizuj CLI agentów automatycznie"
            />
          </Option>
          <Option
            title="Podpowiedzi promptów"
            text="Podczas pisania do agenta pole wiadomości podpowiada skille projektu po znaku /, zapisane prompty i propozycje na start: wznowienie zadania, przegląd zmian, commit, naprawę nieudanego sprawdzenia, otwarty plik."
          >
            <div className="row" style={{ gap: 8 }}>
              <Button variant="outline" size="sm" onPress={() => setLibrary(true)}>
                <BookMarked /> Zapisane prompty
              </Button>
              <Switch
                on={settings.prompts.suggestions}
                onChange={(suggestions) =>
                  void attempt(() => saveSettings({ prompts: { ...settings.prompts, suggestions } }))
                }
                label="Podpowiedzi promptów"
              />
            </div>
          </Option>
          <ShortTextSettings settings={settings} />
          <TitleInstructionSettings settings={settings} />
        </div>
      )}
      {library && <PromptLibrary onClose={() => setLibrary(false)} />}
      <StageModelSettings />
      <div className="grid cols-2">
        {agents.map((a) => {
          const offer = updates[a.id]
          return (
            <div key={a.id} className="card col" style={{ gap: 10 }}>
              <div className="row" style={{ gap: 10 }}>
                <AgentAvatar id={a.id} size={32} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <strong className="ellipsis">{a.name}</strong>
                    {settings?.defaultAgent === a.id && <span className="badge accent">domyślny</span>}
                  </div>
                  <div className="tiny muted ellipsis">
                    {a.vendor} · <code>{a.command}</code>
                  </div>
                </div>
                {a.installed ? (
                  <span className="badge ok">
                    <Check /> {a.version || 'zainstalowany'}
                  </span>
                ) : (
                  <span className="badge warn">nie zainstalowano</span>
                )}
                {offer && <CliUpdateButton id={a.id} name={a.name} update={offer} />}
              </div>
              {a.installed ? (
                <div className="row" style={{ gap: 6 }}>
                  <div className="tiny muted ellipsis grow" style={{ fontFamily: 'var(--mono)' }} title={a.path}>
                    {a.path || a.command}
                  </div>
                  {LOGIN_AGENTS.includes(a.id) && <InstallButton tool={`login:${a.id}`} primary={false} small />}
                </div>
              ) : (
                <div className="col" style={{ gap: 6 }}>
                  <InstallButton tool={a.id} small label={`Zainstaluj ${a.name}`} />
                  <InstallDetails tool={a.id} command={a.install} />
                </div>
              )}
              <div className="row" style={{ gap: 6, marginTop: 'auto' }}>
                <span className="badge" title={a.headless ? 'Ma tryb bez interfejsu' : 'Tylko interaktywny terminal'}>
                  {a.headless ? 'terminal · czat · potoki' : 'terminal'}
                </span>
                <span className="grow" />
                <Button variant="ghost" size="sm" onPress={() => void api.openExternal(a.docs)}>
                  <ExternalLink /> Dokumentacja
                </Button>
              </div>
            </div>
          )
        })}
      </div>
      <CustomAgents />
    </>
  )
}

function ShortTextSettings({ settings }: { settings: Settings }) {
  const saveSettings = useApp((s) => s.saveSettings)
  const [url, setUrl] = useState(settings.shortText?.url || '')
  const [model, setModel] = useState(settings.shortText?.model || '')
  const save = () =>
    void attempt(async () => {
      const next = url.trim() && model.trim() ? { url: url.trim(), model: model.trim() } : undefined
      await saveSettings({ shortText: next })
      if (next && !useApp.getState().settings?.shortText)
        throw new Error(
          'Adres musi wskazywać ten komputer (localhost, 127.0.0.1 albo [::1]), zaczynać się od http:// albo https:// i nie może zawierać hasła.'
        )
    })
  return (
    <Option
      title="Model do krótkich tekstów"
      text="Opcjonalny punkt zgodny z OpenAI na tym komputerze (na przykład lokalna Ollama: http://localhost:11434/v1). Nadaje czatom tytuł po pierwszej odpowiedzi, zamiast używać do tego agenta. Puste pola wyłączają tę funkcję. Adres spoza tego komputera jest odrzucany i żaden klucz nie jest wysyłany."
    >
      <div className="row" style={{ gap: 8 }}>
        <Input
          aria-label="Adres modelu do krótkich tekstów"
          placeholder="http://localhost:11434/v1"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={save}
          style={{ fontFamily: 'var(--mono)', fontSize: 12, minWidth: 220 }}
        />
        <Input
          aria-label="Nazwa modelu do krótkich tekstów"
          placeholder="llama3.2"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          onBlur={save}
          style={{ fontFamily: 'var(--mono)', fontSize: 12, width: 140 }}
        />
      </div>
    </Option>
  )
}

function TitleInstructionSettings({ settings }: { settings: Settings }) {
  const saveSettings = useApp((s) => s.saveSettings)
  const [instruction, setInstruction] = useState(settings.titleInstruction || '')
  const save = () =>
    void attempt(async () => {
      const next = instruction.trim() || undefined
      if ((next || '') === (useApp.getState().settings?.titleInstruction || '')) return
      await saveSettings({ titleInstruction: next })
    })
  return (
    <Option
      title="Instrukcja do tytułów czatów"
      text="Własna wskazówka dodawana do polecenia, które pisze tytuł czatu, na przykład „zacznij od nazwy projektu” albo „po angielsku”. Działa, gdy ustawiony jest model do krótkich tekstów. Puste pole nic nie dodaje."
    >
      <Input
        aria-label="Instrukcja do tytułów czatów"
        placeholder="na przykład: zacznij od nazwy projektu"
        value={instruction}
        maxLength={500}
        onChange={(e) => setInstruction(e.target.value)}
        onBlur={save}
        style={{ fontSize: 12, minWidth: 320 }}
      />
    </Option>
  )
}

function DefaultModels({ settings }: { settings: Settings }) {
  const { agents, saveSettings } = useApp()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const installed = agents.filter((a) => a.installed)
  const commit = (agent: string) => {
    if (drafts[agent] === undefined) return
    const text = drafts[agent].trim()
    const rest = { ...drafts }
    delete rest[agent]
    setDrafts(rest)
    if (text && !validModelName(text)) {
      useApp.getState().toast('error', 'Nieprawidłowa nazwa modelu.')
      return
    }
    if (text === (settings.defaultModels[agent] ?? '')) return
    const next = { ...settings.defaultModels }
    if (text) next[agent] = text
    else delete next[agent]
    void attempt(() => saveSettings({ defaultModels: next }))
  }
  if (!installed.length) return null
  return (
    <div className="setting stacked" id="setting-defaultModels">
      <div className="text">
        <strong>Domyślny model</strong>
        <span>Model nowej sesji agenta, gdy nie wybierzesz innego. Puste pole: domyślny model samego agenta.</span>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {installed.map((a) => (
          <label key={a.id} className="row" style={{ gap: 6 }}>
            <span className="small">{a.name}</span>
            <Input
              aria-label={`${tr('Domyślny model')}: ${a.name}`}
              value={drafts[a.id] ?? settings.defaultModels[a.id] ?? ''}
              spellCheck={false}
              style={{ width: 160 }}
              onChange={(e) => setDrafts({ ...drafts, [a.id]: e.target.value })}
              onBlur={() => commit(a.id)}
            />
          </label>
        ))}
        <ResetSetting setting="defaultModels" />
      </div>
    </div>
  )
}

function CustomAgents() {
  const { settings, saveSettings } = useApp()
  const [draft, setDraft] = useState({ name: '', command: '', args: '', resume: '', color: '#64748B' })
  const list = settings?.customAgents || []
  const add = () => {
    const id =
      draft.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `agent-${Date.now().toString(36)}`
    if (list.some((c) => c.id === id)) return useApp.getState().toast('error', 'Agent o tej nazwie już istnieje.')
    void attempt(
      () =>
        saveSettings({
          customAgents: [
            ...list,
            {
              id,
              name: draft.name.trim(),
              command: draft.command.trim(),
              args: splitArgs(draft.args),
              resumeArgs: draft.resume.trim() ? splitArgs(draft.resume) : undefined,
              color: draft.color
            }
          ]
        }),
      `Dodano ${draft.name}. Znajdziesz go w oknie „Nowa sesja”.`
    )
    setDraft({ name: '', command: '', args: '', resume: '', color: '#64748B' })
  }
  return (
    <>
      <h3 style={{ margin: '22px 0 8px' }}>Własni agenci</h3>
      <p className="muted small" style={{ marginBottom: 10 }}>
        Dowolne narzędzie wiersza poleceń jako agent — z panelem, stanem, powiadomieniami i sterowaniem przez{' '}
        <code>skribly</code>. Pierwsza wiadomość trafia jako ostatni argument. W poleceniu wznowienia{' '}
        <code>{'{id}'}</code> zastępuje identyfikator sesji.
      </p>
      <div className="card" style={{ padding: 0 }}>
        {list.map((c) => (
          <div key={c.id} className="plugin-row">
            <AgentAvatar id={`custom:${c.id}`} color={c.color} />
            <div className="grow">
              <strong>{c.name}</strong> <code className="small muted">{[c.command, ...(c.args || [])].join(' ')}</code>
            </div>
            <IconButton
              label="Usuń"
              variant="danger"
              size="sm"

              onPress={() => void attempt(() => saveSettings({ customAgents: list.filter((x) => x.id !== c.id) }))}
            >
              <Trash2 />
            </IconButton>
          </div>
        ))}
        <div className="plugin-row" style={{ flexWrap: 'wrap' }}>
          <Input
            style={{ width: 150 }}
            placeholder="Nazwa"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <Input
            style={{ width: 150 }}
            placeholder="Polecenie, np. llm"
            value={draft.command}
            onChange={(e) => setDraft({ ...draft, command: e.target.value })}
          />
          <Input
            className="grow"
            placeholder="Argumenty (opcjonalnie)"
            value={draft.args}
            onChange={(e) => setDraft({ ...draft, args: e.target.value })}
          />
          <Input
            style={{ width: 170 }}
            placeholder="Wznowienie, np. --resume {id}"
            value={draft.resume}
            onChange={(e) => setDraft({ ...draft, resume: e.target.value })}
          />
          <input
            type="color"
            aria-label="Kolor"
            value={draft.color}
            onChange={(e) => setDraft({ ...draft, color: e.target.value })}
            style={{ width: 34, height: 30, border: 0, background: 'none' }}
          />
          <Button size="sm" isDisabled={!draft.name.trim() || !draft.command.trim()} onPress={add}>
            <Plus /> Dodaj
          </Button>
        </div>
      </div>
    </>
  )
}

function withRepoField(repos: ProjectRepo[], index: number, field: 'name' | 'path', value: string): ProjectRepo[] {
  return repos.map((repo, at) => (at === index ? Object.assign({}, repo, { [field]: value }) : repo))
}

function withoutRepo(repos: ProjectRepo[], index: number): ProjectRepo[] {
  return repos.filter((repo, at) => at !== index)
}

function ProjectEditor({ project, onRemove }: { project: Project; onRemove: () => void }) {
  const refreshProjects = useApp((s) => s.refreshProjects)
  const experimental = normalizeExperimental(useApp((s) => s.settings)?.experimental)
  const [name, setName] = useState(project.name)
  const [color, setColor] = useState(project.color)
  const [config, setConfig] = useState<ProjectConfig>(project.config)
  const [checks, setChecks] = useState((project.config.checks || []).join(', '))
  const [busy, setBusy] = useState<'detect' | 'save'>()
  const patch = (p: Partial<ProjectConfig>) => setConfig((c) => ({ ...c, ...p }))
  const [trackers, setTrackers] = useState<TrackerAccount[]>([])
  const [places, setPlaces] = useState<TrackerProject[]>([])
  useEffect(() => {
    void api.trackersList().then(setTrackers, () => undefined)
  }, [])
  useEffect(() => {
    setPlaces([])
    if (config.trackerId) void api.trackerProjects(config.trackerId, project.id).then(setPlaces, () => undefined)
  }, [config.trackerId, project.id])
  const text = (key: 'baseBranch' | 'branchTemplate' | 'commitTemplate' | 'devUrl') => ({
    value: config[key] || '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => patch({ [key]: e.target.value })
  })

  const detect = () =>
    attempt(async () => {
      setBusy('detect')
      try {
        const found = await api.projectDetectConfig(project.id)
        setConfig((c) => ({ ...c, ...found }))
        if (found.checks) setChecks(found.checks.join(', '))
      } finally {
        setBusy(undefined)
      }
    }, 'Wykryto konwencje repozytorium — sprawdź je i zapisz.')

  const save = () =>
    attempt(async () => {
      setBusy('save')
      try {
        await api.projectUpdate(project.id, {
          name: name.trim() || project.name,
          color,
          config: {
            ...config,
            checks: checks
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean)
          }
        })
        await refreshProjects()
      } finally {
        setBusy(undefined)
      }
    }, 'Zapisano ustawienia projektu.')

  return (
    <div className="col" style={{ gap: 12, paddingTop: 12, borderTop: '1px solid var(--border)', marginTop: 12 }}>
      <div className="grid cols-2" style={{ gap: 10 }}>
        <div className="field">
          <span>Nazwa i kolor</span>
          <div className="row" style={{ gap: 6 }}>
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              aria-label="Kolor projektu"
              title="Kolor projektu"
              style={{
                width: 34,
                height: 30,
                padding: 2,
                border: '1px solid var(--border)',
                borderRadius: 7,
                background: 'var(--input)',
                cursor: 'pointer',
                flex: 'none'
              }}
            />
            <Input
              className="grow"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="Nazwa projektu"
            />
          </div>
        </div>
        <label className="field">
          <span>Gałąź bazowa</span>
          <Input placeholder="main" {...text('baseBranch')} />
        </label>
        <label className="field" htmlFor="project-permission-mode">
          <span>Domyślny tryb uprawnień</span>
          <PermissionModeSelect
            id="project-permission-mode"
            value={config.defaultPermissionMode}
            onChange={(defaultPermissionMode) => patch({ defaultPermissionMode })}
          />
        </label>
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <span>Repozytoria projektu</span>
          <p className="muted small">
            Projekt może obejmować kilka repozytoriów. Zmiany w widoku kodu są pogrupowane i wybierane z listy.
          </p>
          {(config.repos || []).map((repo) => (
            <div key={repo.path} className="row" style={{ gap: 6, marginTop: 6 }}>
              <Input
                className="grow"
                value={repo.name}
                aria-label="Nazwa repozytorium"
                onChange={(e) =>
                  patch({
                    repos: withRepoField(config.repos || [], (config.repos || []).indexOf(repo), 'name', e.target.value)
                  })
                }
              />
              <Input
                className="grow"
                value={repo.path}
                aria-label="Ścieżka repozytorium"
                onChange={(e) =>
                  patch({
                    repos: withRepoField(config.repos || [], (config.repos || []).indexOf(repo), 'path', e.target.value)
                  })
                }
              />
              <Button
                size="sm"
                variant="outline"
                onPress={() => patch({ repos: withoutRepo(config.repos || [], (config.repos || []).indexOf(repo)) })}
              >
                Usuń
              </Button>
            </div>
          ))}
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            <Button
              size="sm"
              variant="outline"
              onPress={() =>
                void attempt(async () => {
                  const folder = await api.pickFolder('Dodaj repozytorium do projektu')
                  if (!folder) return
                  const folderName = repoNameFromPath(folder)
                  patch({ repos: [...(config.repos || []), { name: folderName, path: folder }] })
                })
              }
            >
              Dodaj repozytorium
            </Button>
          </div>
        </div>
        <label className="field">
          <span>Wzór gałęzi</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            placeholder="feature/{key}-{slug}"
            {...text('branchTemplate')}
          />
        </label>
        <label className="field">
          <span>Wzór commita</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            placeholder="puste = wzór z historii repozytorium"
            {...text('commitTemplate')}
          />
        </label>
        <Select
          label="Język commitów"
          items={[
            { id: 'auto', label: 'Automatycznie — jak w historii' },
            { id: 'pl', label: 'Polski' },
            { id: 'en', label: 'Angielski' }
          ]}
          selectedKey={config.commitLanguage || 'auto'}
          onSelectionChange={(k) => patch({ commitLanguage: String(k) as ProjectConfig['commitLanguage'] })}
        />
        <label className="field">
          <span>Adres aplikacji w trybie dev</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            placeholder="http://localhost:5173"
            {...text('devUrl')}
          />
        </label>
      </div>
      <div className="grid cols-2" style={{ gap: 10 }}>
        <Select
          label="Tracker projektu"
          items={[
            { id: '', label: 'Brak — wszystkie trackery' },
            ...trackers.map((t) => ({ id: t.id, label: t.name }))
          ]}
          selectedKey={config.trackerId || ''}
          onSelectionChange={(k) => patch({ trackerId: String(k), trackerProject: '' })}
        />
        <label className="field">
          <span>Projekt / repozytorium / zespół w trackerze</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            list={`tracker-places-${project.id}`}
            disabled={!config.trackerId}
            placeholder={config.trackerId ? 'np. WEB, org/web, api-odjazdow' : 'najpierw wybierz tracker'}
            value={config.trackerProject || ''}
            onChange={(e) => patch({ trackerProject: e.target.value })}
          />
          <datalist id={`tracker-places-${project.id}`}>
            {places.map((p) => (
              <option key={p.id} value={p.key || p.id}>
                {p.name}
              </option>
            ))}
          </datalist>
        </label>
      </div>
      <label className="field">
        <span>Sprawdzenia (po przecinku)</span>
        <Input
          style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
          placeholder="npm run lint, npm run typecheck, npm test"
          value={checks}
          onChange={(e) => setChecks(e.target.value)}
        />
      </label>
      <ProjectWorktreeSettings projectId={project.id} config={config} patch={patch} />
      {trackers.some((t) => t.id === config.trackerId && t.kind === 'skribly') && (
        <TrackerSessionReporting projectId={project.id} />
      )}
      <ProjectAutomationSettings config={config} patch={patch} />
      {platform === 'win32' && wslSettingShown(experimental, config.wsl) && (
        <ProjectWslSettings config={config} patch={patch} />
      )}
      <div className="tiny muted" style={{ lineHeight: 1.6 }}>
        Wzór gałęzi: <code>{'{key}'}</code> — numer zadania, <code>{'{slug}'}</code> — tytuł małymi literami z
        myślnikami. Wzór commita: <code>{'{type}'}</code>, <code>{'{scope}'}</code>, <code>{'{subject}'}</code>,{' '}
        <code>{'{key}'}</code>, np. <code>{'{type}({scope}): {subject}'}</code> albo <code>{'[{key}] {subject}'}</code>.
        Skribly nigdy nie dodaje stopek Co-Authored-By. Adres dev otwiera przeglądarka podglądu i audyty WCAG/SEO.
      </div>
      <div className="row wrap">
        <Tooltip content="Gałąź bazowa, polecenia sprawdzeń i adres dev z repozytorium">
          <Button variant="outline" onPress={() => void detect()} isDisabled={!!busy}>
            {busy === 'detect' ? <Spinner /> : <Wand2 />} Wykryj
          </Button>
        </Tooltip>
        <Button variant="outline" onPress={() => void api.revealPath(project.path)}>
          <FolderOpen /> Pokaż katalog
        </Button>
        <span className="grow" />
        <ArchiveProjectButton project={project} />
        <Button variant="danger" onPress={onRemove}>
          <Trash2 /> Usuń z listy
        </Button>
        <Button onPress={() => void save()} isDisabled={!!busy}>
          {busy === 'save' ? <Spinner /> : <Save />} Zapisz
        </Button>
      </div>
    </div>
  )
}

function Projects() {
  const { projects: all, projectId, refreshProjects, setProject } = useApp()
  const projects = activeProjects(all)
  const [open, setOpen] = useState<string | undefined>(projectId)
  const [removing, setRemoving] = useState<Project>()

  const add = () =>
    attempt(async () => {
      const p = await api.projectAdd()
      if (!p) return
      await refreshProjects()
      setProject(p.id)
      setOpen(p.id)
    })

  return (
    <>
      <Head
        title="Projekty"
        text="Konwencje każdego repozytorium: gałąź bazowa, wzór nazw gałęzi i commitów, język commitów, adres aplikacji i polecenia sprawdzeń, które agenci uruchamiają przed oddaniem pracy."
      >
        <Button variant="outline" onPress={() => useApp.getState().set({ cloneOpen: true })}>
          <Link2 /> Sklonuj z linku
        </Button>
        <Button onPress={() => void add()}>
          <FolderPlus /> Dodaj projekt
        </Button>
      </Head>
      {projects.length ? (
        <div className="col" style={{ gap: 10 }}>
          {projects.map((p) => (
            <div key={p.id} className="card" data-project={p.id}>
              <div
                className="row"
                role="presentation"
                style={{ gap: 10, cursor: 'pointer' }}
                onClick={() => setOpen(open === p.id ? undefined : p.id)}
              >
                <span className="status-dot" style={{ background: p.color, width: 12, height: 12 }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <strong className="ellipsis">{p.name}</strong>
                    {p.id === projectId && <span className="badge accent">bieżący</span>}
                    {p.config.baseBranch && <span className="badge">{p.config.baseBranch}</span>}
                  </div>
                  <div className="tiny muted ellipsis" style={{ fontFamily: 'var(--mono)' }}>
                    {p.path}
                  </div>
                </div>
                <Button variant="ghost" size="sm" onPress={() => setOpen(open === p.id ? undefined : p.id)}>
                  <Pencil /> {open === p.id ? 'Zwiń' : 'Konfiguruj'}
                </Button>
              </div>
              {open === p.id && (
                <ProjectEditor key={p.id + JSON.stringify(p.config)} project={p} onRemove={() => setRemoving(p)} />
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <Empty
            icon={<FolderGit2 />}
            title="Brak projektów"
            text="Dodaj katalog z repozytorium — Skribly wykryje gałąź bazową, wzór commitów i polecenia sprawdzeń."
          >
            <Button onPress={() => void add()}>
              <FolderPlus /> Dodaj projekt
            </Button>
          </Empty>
        </div>
      )}
      <ArchivedProjects onRemove={setRemoving} />
      {removing && (
        <Confirm
          title={`Usunąć „${removing.name}” z listy?`}
          text="Projekt zniknie ze Skribly, ale pliki na dysku i repozytorium zostają nietknięte. Możesz go dodać ponownie w każdej chwili."
          action="Usuń z listy"
          onClose={() => setRemoving(undefined)}
          onConfirm={() =>
            attempt(
              async () => (await api.projectRemove(removing.id), await refreshProjects()),
              'Usunięto projekt z listy.'
            )
          }
        />
      )}
    </>
  )
}

const dayChoices = () =>
  SETTLE_DAYS.map((n) => ({
    value: String(n),
    label: n ? `${n} ${tr(n === 1 ? 'dzień' : 'dni')}` : tr('Nigdy')
  }))

function Control({ settings }: { settings: Settings }) {
  const { saveSettings, projects, projectId } = useApp()
  const save = (patch: Partial<Settings>) => void attempt(() => saveSettings(patch))
  const [info, setInfo] = useState<ControlInfo>()
  const [dir, setDir] = useState(settings.worktreesDir)
  const [machine, setMachine] = useState<Machine>({ id: '', label: '', host: '' })
  const [target, setTarget] = useState(projectId || activeProjects(projects)[0]?.id || '')
  useEffect(() => {
    void api
      .controlInfo()
      .then(setInfo)
      .catch(() => undefined)
  }, [settings.controlApi])
  const cli = info?.cliInstalled ? 'skribly' : info?.cliPath || 'skribly'
  const [mcpAccess, setMcpAccess] = useState<'read' | 'write'>('read')
  const mcpArgs = mcpAccess === 'write' ? ['mcp', '--allow-writes'] : ['mcp']
  return (
    <>
      <Head
        title="Sesje i sterowanie"
        text="Jak multiplekser agentów: sesje przetrwają restart, każdy agent może dostać własny worktree albo pracować na serwerze przez SSH, a inni agenci i skrypty sterują nimi poleceniem skribly albo przez MCP."
      />
      <div className="card" style={{ padding: '4px 16px' }}>
        <Option
          title="Odtwarzaj sesje po restarcie"
          text="Karty, podziały i panele wracają na swoje miejsca. Claude Code i Codex wznawiają rozmowę z natywnej sesji (claude --resume, codex resume); pozostałe panele startują jako świeża powłoka w tym samym katalogu."
        >
          <Switch
            on={settings.restoreSessions}
            onChange={(restoreSessions) => save({ restoreSessions })}
            label="Odtwarzaj sesje"
          />
        </Option>
        <Option
          title="Agenci działają dalej po restarcie"
          text="Lokalne panele działają w sesjach tmux na osobnym serwerze (gniazdo „skribly”). Zamknięcie albo aktualizacja aplikacji tylko odłącza panele, a po starcie wracają do tych samych procesów. Wymaga zainstalowanego tmux (macOS, Linux); bez niego panele działają jak zwykle. Zamknięcie panelu kończy jego sesję."
        >
          <Switch
            on={settings.keepSessions}
            onChange={(keepSessions) => save({ keepSessions })}
            label="Agenci działają dalej po restarcie"
          />
        </Option>
        <Option
          title="Załatwiaj sesje bez aktywności"
          text="Bezczynna sesja agenta bez żadnej tury i bez wpisywania przez tyle dni dostaje znak „Załatwiona”. Otworzysz ją ponownie tym samym przyciskiem. Przypięte i odłożone sesje zostają."
        >
          <Choice
            label="Załatwiaj sesje bez aktywności"
            className="choice-narrow"
            value={String(settings.settleAfterDays)}
            onChange={(value) => save({ settleAfterDays: Number(value) })}
            options={dayChoices()}
          />
        </Option>
        <Option
          title="Przypominaj o zostawionych sesjach"
          text="Sesja agenta bez żadnej tury i bez wpisywania przez tyle dni trafia na listę w Skrzynce widoku Agenci, a aplikacja mówi o niej jeden raz. Przypięte, odłożone i załatwione sesje pomija."
        >
          <Choice
            label="Przypominaj o zostawionych sesjach"
            className="choice-narrow"
            value={String(settings.remindAfterDays)}
            onChange={(value) => save({ remindAfterDays: Number(value) })}
            options={dayChoices()}
          />
        </Option>
        <Option
          title="Załatwiaj sesje po scaleniu pull requesta"
          text="Gdy pull request gałęzi z katalogu sesji zostanie scalony, bezczynna sesja dostaje znak „Załatwiona”. Aplikacja pyta gh co 10 minut, tylko przy widocznym oknie."
        >
          <Switch
            on={settings.settleMerged}
            onChange={(settleMerged) => save({ settleMerged })}
            label="Załatwiaj sesje po scaleniu pull requesta"
          />
        </Option>
        <Option
          title="Katalog worktree"
          text="Gdzie powstają osobne kopie robocze dla agentów (pusty = ~/.skribly/worktrees/<repo>/<gałąź>). Usunięcie worktree nigdy nie kasuje gałęzi."
        >
          <div className="row">
            <Input
              style={{ width: 280 }}
              value={dir}
              placeholder="~/.skribly/worktrees"
              onChange={(e) => setDir(e.target.value)}
              onBlur={() => dir !== settings.worktreesDir && save({ worktreesDir: dir.trim() })}
            />
          </div>
        </Option>
      </div>

      <h3 style={{ margin: '22px 0 8px' }}>Maszyny SSH</h3>
      <p className="muted small" style={{ marginBottom: 10 }}>
        Agent może pracować na serwerze: Skribly otwiera <code>ssh -t</code>, przechodzi do katalogu i uruchamia agenta
        tam. Logowanie obsługuje OpenSSH (klucze w ssh-agent albo ~/.ssh/config) — Skribly nie przechowuje haseł.
      </p>
      <div className="card" style={{ padding: 0 }}>
        {settings.machines.map((m) => (
          <div key={m.id} className="plugin-row">
            <Server size={16} color="var(--muted)" />
            <div className="grow">
              <strong>{m.label}</strong> <code className="small muted">{m.host}</code>
            </div>
            <IconButton
              label="Usuń"
              variant="danger"
              size="sm"

              onPress={() => save({ machines: settings.machines.filter((x) => x.id !== m.id) })}
            >
              <Trash2 />
            </IconButton>
          </div>
        ))}
        <div className="plugin-row">
          <Input
            placeholder="Nazwa, np. serwer-ci"
            value={machine.label}
            onChange={(e) => setMachine({ ...machine, label: e.target.value })}
            style={{ width: 180 }}
          />
          <Input
            className="grow"
            placeholder="user@host albo alias z ~/.ssh/config"
            value={machine.host}
            onChange={(e) => setMachine({ ...machine, host: e.target.value })}
          />
          <Button
            size="sm"
            isDisabled={!machine.label.trim() || !/^[\w.@:-]+$/.test(machine.host.trim())}
            onPress={() => (
              save({
                machines: [
                  ...settings.machines,
                  { id: `m${Date.now().toString(36)}`, label: machine.label.trim(), host: machine.host.trim() }
                ]
              }),
              setMachine({ id: '', label: '', host: '' })
            )}
          >
            <Plus /> Dodaj
          </Button>
        </div>
      </div>

      <h3 style={{ margin: '22px 0 8px' }}>Sterowanie agentami z CLI i MCP</h3>
      <div className="card" style={{ padding: '4px 16px' }} data-tour="control-mcp">
        <Option
          title="Lokalne API sterowania"
          text={
            <>
              Nasłuchuje tylko na 127.0.0.1 z losowym tokenem zapisanym w{' '}
              <code>{info?.file || '~/.skribly/control.json'}</code> (prawa 600). Dzięki niemu agent może uruchomić
              drugiego agenta, wysłać mu polecenie, poczekać na wynik i go przeczytać.
            </>
          }
        >
          <div className="row">
            {info && (
              <span className={`badge ${info.running ? 'ok' : ''}`}>
                {info.running ? `działa · port ${info.port}` : 'wyłączone'}
              </span>
            )}
            <Switch
              on={settings.controlApi}
              onChange={(controlApi) => save({ controlApi })}
              label="Lokalne API sterowania"
            />
          </div>
        </Option>
        <Option
          title="Polecenie skribly"
          text={
            info?.cliInstalled ? (
              <>
                Zainstalowane: <code>{info.cliPath}</code>
              </>
            ) : (
              'Dodaje polecenie skribly do PATH (~/.local/bin na macOS i Linuksie, %LOCALAPPDATA%\\Skribly\\bin na Windows).'
            )
          }
        >
          <Button
            variant="outline"
            onPress={() =>
              void attempt(
                async () => (
                  useApp.getState().toast('ok', await api.controlInstallCli()),
                  setInfo(await api.controlInfo())
                )
              )
            }
          >
            <Download /> {info?.cliInstalled ? 'Zainstaluj ponownie' : 'Zainstaluj'}
          </Button>
        </Option>
        <Option
          title="Skill „skribly” dla agentów"
          text="Uczy Claude Code i Codexa, kiedy i jak delegować pracę innym agentom: recenzent obok, wykonawca w osobnym worktree, czekanie na wynik i jego odczyt."
        >
          <div className="row">
            <Choice
              label="Projekt"
              value={target || undefined}
              onChange={setTarget}
              options={activeProjects(projects, target).map((p) => ({ value: p.id, label: p.name }))}
            />
            <Button
              variant="outline"
              isDisabled={!target}
              onPress={() =>
                void attempt(
                  async () => (await api.skillInstallSkribly(target)).join('\n'),
                  'Skill skribly zainstalowany w projekcie.'
                )
              }
            >
              <Wand2 /> Zainstaluj
            </Button>
          </div>
        </Option>
      </div>
      <div className="col" style={{ gap: 10, marginTop: 14 }}>
        <Snippet
          label="Przykład z terminala albo od agenta"
          text={`${cli} agent start reviewer --kind claude --project . --prompt "Przejrzyj zmiany z git diff"\n${cli} agent wait reviewer --until done --timeout 600\n${cli} agent read reviewer --lines 60`}
        />
        <div className="row wrap" style={{ gap: 8 }}>
          <Segmented
            label="Narzędzia serwera MCP"
            size="sm"
            value={mcpAccess}
            onChange={setMcpAccess}
            options={[
              { value: 'read', label: 'Tylko odczyt (domyślnie)' },
              { value: 'write', label: 'Z zapisem (--allow-writes)' }
            ]}
          />
          <span className="small muted">
            Z --allow-writes każde narzędzie, które coś zmienia, najpierw pyta Cię w oknie Skribly i działa dopiero po
            Twojej zgodzie.
          </span>
        </div>
        <Snippet
          label="Claude Code — serwer MCP"
          text={
            mcpAccess === 'write'
              ? `claude mcp add skribly -- ${cli} mcp --allow-writes`
              : `claude mcp add skribly -- ${cli} mcp`
          }
        />
        <Snippet
          label="Codex — ~/.codex/config.toml"
          text={`[mcp_servers.skribly]\ncommand = "${cli}"\nargs = ${JSON.stringify(mcpArgs).replace(/,/g, ', ')}`}
        />
        <Snippet
          label="Cursor / Gemini — mcp.json / settings.json"
          text={JSON.stringify({ mcpServers: { skribly: { command: cli, args: mcpArgs } } }, null, 2)}
        />
      </div>

      <RemoteViewSettings />
      <AgentHooksSettings />
    </>
  )
}

function General({ settings }: { settings: Settings }) {
  const { saveSettings, setView, set, agents, projects } = useApp()
  const save = (patch: Partial<Settings>) => void attempt(() => saveSettings(patch))
  return (
    <>
      <Head
        title="Edytor i powiadomienia"
        text="Gdzie otwierać pliki, kiedy Cię powiadamiać i w jakim języku mówi aplikacja."
      />
      <div className="card" style={{ padding: '4px 16px' }}>
        <Option
          title="Edytor kodu"
          text="Pliki z widoków Kod, Audyty i Skille otwierają się w nim. Polecenie edytora musi być w PATH albo w standardowym katalogu aplikacji."
        >
          <Choice
            label="Edytor kodu"
            value={settings.editor}
            onChange={(editor: Settings['editor']) => save({ editor })}
            options={[
              { value: 'vscode', label: 'VS Code' },
              { value: 'cursor', label: 'Cursor' },
              { value: 'windsurf', label: 'Windsurf' },
              { value: 'none', label: 'Domyślna aplikacja systemu' }
            ]}
          />
        </Option>
        <Option
          title="Powiadomienia"
          text="Powiadomienie systemowe, gdy agent skończy pracę albo czeka na Twoją odpowiedź. Kliknięcie przenosi do jego okna."
        >
          <Switch
            on={settings.notifications}
            onChange={(notifications) => save({ notifications })}
            label="Powiadomienia"
          />
        </Option>
        <Option
          title="Dźwięk powiadomień"
          text="Domyślnie powiadomienie jest ciche. Powiadomienie pojawia się tylko wtedy, gdy nie patrzysz na sesję: okno jest w tle albo jej panelu nie widać."
        >
          <Switch
            on={settings.quiet.sound}
            onChange={(sound) => save({ quiet: { ...settings.quiet, sound } })}
            label="Dźwięk powiadomień"
          />
        </Option>
        <PrefRow title="Gdy agent czeka na decyzję" setting="notifyEvents" field="blocked">
          <Switch
            on={settings.notifyEvents.blocked}
            onChange={(blocked) => save({ notifyEvents: { ...settings.notifyEvents, blocked } })}
            label="Gdy agent czeka na decyzję"
          />
        </PrefRow>
        <PrefRow title="Gdy agent skończy turę" setting="notifyEvents" field="done">
          <Switch
            on={settings.notifyEvents.done}
            onChange={(done) => save({ notifyEvents: { ...settings.notifyEvents, done } })}
            label="Gdy agent skończy turę"
          />
        </PrefRow>
        <PrefRow
          title="Komunikaty w oknie"
          text="Krótki komunikat w rogu okna, gdy sesja poza ekranem czeka albo skończy."
          setting="notifyEvents"
          field="toasts"
        >
          <Switch
            on={settings.notifyEvents.toasts}
            onChange={(toasts) => save({ notifyEvents: { ...settings.notifyEvents, toasts } })}
            label="Komunikaty w oknie"
          />
        </PrefRow>
        <Option
          stacked
          title="Wyciszeni agenci"
          text="Sesje zaznaczonych agentów nie wysyłają powiadomień systemowych. Nadal trafiają do skrzynki uwagi."
        >
          <MuteList
            label="Wyciszeni agenci"
            items={[
              ...agents.map((a) => ({ id: a.id as string, name: a.name })),
              ...settings.customAgents.map((c) => ({ id: `custom:${c.id}`, name: c.name }))
            ]}
            muted={settings.quiet.mutedAgents}
            onChange={(mutedAgents) => save({ quiet: { ...settings.quiet, mutedAgents } })}
          />
        </Option>
        <Option
          stacked
          title="Wyciszone projekty"
          text="Sesje z zaznaczonych projektów nie wysyłają powiadomień systemowych. Kilka powiadomień w ciągu paru sekund łączy się w jedno, które otwiera skrzynkę uwagi."
        >
          <MuteList
            label="Wyciszone projekty"
            items={activeProjects(projects).map((p) => ({ id: p.id, name: p.name }))}
            muted={settings.quiet.mutedProjects}
            onChange={(mutedProjects) => save({ quiet: { ...settings.quiet, mutedProjects } })}
          />
        </Option>
        <Option
          stacked
          title="Język interfejsu"
          text="Wbudowane języki działają bez internetu, „Jak system” wybiera język systemu. Zmiana działa od razu w całej aplikacji, także w menu i powiadomieniach. Własne tłumaczenia: Język i tłumaczenie."
        >
          <LanguageSelect value={settings.language || 'pl'} onChange={(language) => save({ language })} />
        </Option>
        <PrefRow
          title="Ikona w zasobniku"
          text="Ikona w pasku menu albo w zasobniku systemu, z licznikiem i menu."
          setting="tray"
          field="show"
        >
          <Switch
            on={settings.tray.show}
            onChange={(show) => save({ tray: { ...settings.tray, show } })}
            label="Ikona w zasobniku"
          />
        </PrefRow>
        <PrefRow
          title="Zamknięte okno zostawia aplikację w zasobniku"
          text="Windows i Linux: agenci pracują dalej po zamknięciu okna. Na macOS aplikacja zostaje zawsze."
          setting="tray"
          field="closeToTray"
        >
          <Switch
            on={settings.tray.closeToTray}
            disabled={!settings.tray.show}
            onChange={(closeToTray) => save({ tray: { ...settings.tray, closeToTray } })}
            label="Zamknięte okno zostawia aplikację w zasobniku"
          />
        </PrefRow>
        <PrefSelect
          label="Wyszukiwarka w przeglądarce aplikacji"
          setting="searchEngine"
          value={settings.searchEngine}
          items={SEARCH_ENGINES.map((id) => ({ id, label: engineName(id) }))}
          onChange={(searchEngine) => save({ searchEngine })}
        />
        <PrefSelect
          label="Format daty"
          setting="formats"
          field="date"
          value={settings.formats.date}
          items={[
            { id: 'auto', label: tr('Jak język interfejsu') },
            { id: 'dmy', label: '31.12.2026' },
            { id: 'mdy', label: '12/31/2026' },
            { id: 'iso', label: '2026-12-31 (ISO)' }
          ]}
          onChange={(date) => save({ formats: { ...settings.formats, date } })}
        />
        <PrefSelect
          label="Format godziny"
          setting="formats"
          field="time"
          value={settings.formats.time}
          items={[
            { id: 'auto', label: tr('Jak język interfejsu') },
            { id: 'h23', label: tr('24-godzinny') },
            { id: 'h12', label: tr('12-godzinny') }
          ]}
          onChange={(time) => save({ formats: { ...settings.formats, time } })}
        />
        <PrefSelect
          label="Format liczb"
          text="Pełne liczby, na przykład tokeny i zasoby. Skrócone wartości zostają w języku interfejsu."
          setting="formats"
          field="number"
          value={settings.formats.number}
          items={[
            { id: 'auto', label: tr('Jak język interfejsu') },
            { id: 'space', label: '1 234,5' },
            { id: 'comma', label: '1,234.5' },
            { id: 'dot', label: '1.234,5' },
            { id: 'apostrophe', label: "1'234.5" }
          ]}
          onChange={(number) => save({ formats: { ...settings.formats, number } })}
        />
        <Option
          title="Motyw i rozmiar tekstu"
          text="Motywy z VS Code, Cursora i Open VSX, tryb dzień / noc i rozmiar tekstu."
        >
          <Button variant="outline" onPress={() => setView('themes')}>
            Otwórz Wygląd
          </Button>
        </Option>
        <Option
          title="Przewodnik po aplikacji"
          text="Animowany przewodnik, w którym kursor sam pokazuje najważniejsze miejsca."
        >
          <Button variant="outline" onPress={() => set({ tourOpen: true })}>
            Uruchom
          </Button>
        </Option>
      </div>
    </>
  )
}

function Skills({ settings }: { settings: Settings }) {
  const { saveSettings, setView } = useApp()
  const [url, setUrl] = useState(settings.skillsRepoUrl)
  useEffect(() => setUrl(settings.skillsRepoUrl), [settings.skillsRepoUrl])
  const web = /^https?:\/\//.test(url.trim()) ? url.trim().replace(/\.git$/, '') : undefined
  return (
    <>
      <Head
        title="Repozytorium skilli"
        text="Skąd Skribly pobiera skille dla agentów. Domyślnie to publiczne repozytorium agent-skills, ale możesz wskazać własny fork albo firmowe repozytorium."
      />
      <div className="card col" style={{ gap: 12 }}>
        <label className="field">
          <span>Adres repozytorium git</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={DEFAULT_SKILLS}
            spellCheck={false}
          />
        </label>
        <span className="tiny muted">
          Domyślnie <code>https://github.com/skribly/agent-skills</code>. Działa każdy adres, który obsługuje{' '}
          <code>git clone</code> (HTTPS albo SSH). Po zmianie zsynchronizuj repozytorium w widoku Skille.
        </span>
        <div className="row wrap">
          <Button
            isDisabled={!url.trim() || url.trim() === settings.skillsRepoUrl}
            onPress={() =>
              void attempt(() => saveSettings({ skillsRepoUrl: url.trim() }), 'Zapisano adres repozytorium skilli.')
            }
          >
            <Save /> Zapisz
          </Button>
          <Button
            variant="outline"
            isDisabled={settings.skillsRepoUrl === DEFAULT_SKILLS && url === DEFAULT_SKILLS}
            onPress={() => (
              setUrl(DEFAULT_SKILLS),
              void attempt(() => saveSettings({ skillsRepoUrl: DEFAULT_SKILLS }), 'Przywrócono domyślne repozytorium.')
            )}
          >
            <RotateCcw /> Przywróć domyślne
          </Button>
          <span className="grow" />
          {web && (
            <Button variant="ghost" onPress={() => void api.openExternal(web)}>
              <ExternalLink /> Otwórz repozytorium
            </Button>
          )}
          <Button variant="outline" onPress={() => setView('skills')}>
            <Sparkles /> Przejdź do Skilli
          </Button>
        </div>
      </div>
    </>
  )
}

type Snip = 'claude' | 'codex' | 'cursor' | 'gemini' | 'playwright'

function BrowserShare({ settings }: { settings: Settings }) {
  const { info, saveSettings, setView } = useApp()
  const [port, setPort] = useState(String(settings.cdpPort))
  const [snip, setSnip] = useState<Snip>('claude')
  useEffect(() => setPort(String(settings.cdpPort)), [settings.cdpPort])
  const portNum = Number(port)
  const portOk = Number.isInteger(portNum) && portNum >= 1024 && portNum <= 65535
  const endpoint = `http://127.0.0.1:${settings.cdpPort}`
  const wanted = settings.shareBrowserWithAgents ? endpoint : undefined
  const restart = (info?.cdpEndpoint || undefined) !== wanted
  const savePort = () =>
    portOk &&
    portNum !== settings.cdpPort &&
    void attempt(() => saveSettings({ cdpPort: portNum }), `Port ${portNum} zapisany — uruchom Skribly ponownie.`)
  const json = JSON.stringify(
    {
      mcpServers: {
        'chrome-devtools': { command: 'npx', args: ['chrome-devtools-mcp@latest', '--browserUrl', endpoint] }
      }
    },
    null,
    2
  )

  const SNIPPETS: Record<Snip, { label: string; where: ReactNode; text: string }> = {
    claude: {
      label: 'Claude Code',
      where: (
        <>
          W terminalu, w katalogu projektu. Z <code>--scope user</code> (przed nazwą serwera) zadziała we wszystkich
          projektach.
        </>
      ),
      text: `claude mcp add chrome-devtools -- npx chrome-devtools-mcp@latest --browserUrl ${endpoint}`
    },
    codex: {
      label: 'Codex',
      where: (
        <>
          Dopisz do <code>~/.codex/config.toml</code>.
        </>
      ),
      text: `[mcp_servers.chrome-devtools]\ncommand = "npx"\nargs = ["chrome-devtools-mcp@latest", "--browserUrl", "${endpoint}"]`
    },
    cursor: {
      label: 'Cursor',
      where: (
        <>
          Zapisz w <code>.cursor/mcp.json</code> projektu albo w <code>~/.cursor/mcp.json</code>.
        </>
      ),
      text: json
    },
    gemini: {
      label: 'Gemini CLI',
      where: (
        <>
          Dopisz <code>mcpServers</code> do <code>~/.gemini/settings.json</code>.
        </>
      ),
      text: json
    },
    playwright: {
      label: 'Playwright MCP',
      where: <>Zamiast chrome-devtools-mcp — np. w Claude Code. Ten sam argument działa w configu Codexa i Cursora.</>,
      text: `claude mcp add playwright -- npx @playwright/mcp@latest --cdp-endpoint ${endpoint}`
    }
  }

  return (
    <>
      <Head
        title="Przeglądarka dla agentów"
        text="Skribly może otworzyć Chrome DevTools Protocol, żeby agenci widzieli podgląd aplikacji z widoku Przeglądarka i mogli nim sterować — klikać, czytać konsolę i sieć, robić zrzuty — a Ty patrzysz na to samo."
      />
      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
        <Option
          title="Udostępnij przeglądarkę agentom"
          text={
            <>
              Otwiera DevTools Protocol na <code>127.0.0.1:{settings.cdpPort}</code> — tylko lokalnie. Korzystają z
              niego chrome-devtools-mcp i Playwright MCP w Claude Code, Codexie, Cursorze i Gemini.
            </>
          }
        >
          <Switch
            on={settings.shareBrowserWithAgents}
            onChange={(shareBrowserWithAgents) => void attempt(() => saveSettings({ shareBrowserWithAgents }))}
            label="Udostępnij przeglądarkę agentom"
          />
        </Option>
        <Option title="Port" text="Zmień, jeśli 9333 jest zajęty. Dozwolone 1024–65535.">
          <Input
            style={{ width: 100, fontFamily: 'var(--mono)', borderColor: portOk ? undefined : 'var(--danger)' }}
            inputMode="numeric"
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
            onBlur={savePort}
            onKeyDown={(e) => e.key === 'Enter' && savePort()}
            aria-label="Port DevTools Protocol"
            aria-invalid={!portOk}
          />
        </Option>
        <Option
          title="Stan"
          text={
            restart
              ? 'Zmiana zadziała po ponownym uruchomieniu Skribly — port otwiera się przy starcie aplikacji.'
              : info?.cdpEndpoint
                ? 'Agenci z serwerem MCP przeglądarki mogą się teraz połączyć.'
                : 'Port jest zamknięty.'
          }
        >
          {restart ? (
            <span className="badge warn">
              <RotateCcw /> wymaga restartu
            </span>
          ) : info?.cdpEndpoint ? (
            <span className="badge ok">
              <Check /> {info.cdpEndpoint.replace('http://', '')}
            </span>
          ) : (
            <span className="badge">wyłączone</span>
          )}
        </Option>
      </div>
      {settings.shareBrowserWithAgents && (
        <div className="row small" style={{ gap: 8, marginBottom: 14, color: 'var(--warn)', alignItems: 'flex-start' }}>
          <ShieldAlert size={15} style={{ flex: 'none', marginTop: 2 }} />
          <span>
            Port przyjmuje połączenia od każdego programu na tym komputerze. Karty z zalogowanymi kontami (np. profile
            Claude czy Cursora w Przeglądarce) też są wtedy widoczne — włączaj, gdy pracujesz z agentami.
          </span>
        </div>
      )}
      <div className="card col" style={{ gap: 12 }}>
        <div className="row wrap">
          <strong className="grow">Konfiguracja MCP</strong>
          <Segmented<Snip>
            label="Konfiguracja MCP"
            size="sm"
            value={snip}
            onChange={setSnip}
            options={(Object.keys(SNIPPETS) as Snip[]).map((k) => ({ value: k, label: SNIPPETS[k].label }))}
          />
        </div>
        <Snippet label={SNIPPETS[snip].where} text={SNIPPETS[snip].text} />
        <div className="row wrap small muted">
          <span className="grow">
            Serwery MCP agentów włączysz i wyłączysz jednym przełącznikiem w widoku Wtyczki i MCP.
          </span>
          <Button variant="outline" size="sm" onPress={() => setView('claude')}>
            Wtyczki i MCP
          </Button>
          <Button variant="outline" size="sm" onPress={() => setView('browser')}>
            <Globe /> Przeglądarka
          </Button>
        </div>
      </div>
    </>
  )
}

function Updates({ settings }: { settings: Settings }) {
  const denyAutoUpdate = useApp((s) => s.policy?.effective.denyAutoUpdate === true)
  const { info, update, saveSettings, set } = useApp()
  const [busy, setBusy] = useState(false)
  const check = () =>
    attempt(async () => {
      setBusy(true)
      try {
        set({ update: await api.updateCheck() })
      } finally {
        setBusy(false)
      }
    })
  const color =
    update.status === 'error'
      ? 'var(--danger)'
      : update.status === 'ready' || update.status === 'none'
        ? 'var(--ok)'
        : undefined

  return (
    <>
      <Head
        title="Aktualizacje"
        text={
          info?.portable
            ? 'Wersja przenośna nie podmienia się sama. Aplikacja mówi, gdy na GitHub Releases jest nowa.'
            : 'Każda nowa wersja z GitHub Releases pobiera się w tle i instaluje przy następnym uruchomieniu.'
        }
      >
        <Button variant="outline" onPress={() => void api.openExternal(RELEASES_PAGE)}>
          <ExternalLink /> Lista zmian
        </Button>
      </Head>
      <div className="card col" style={{ gap: 12, marginBottom: 14 }}>
        <div className="row wrap" style={{ gap: 12 }}>
          <div className="stat">
            <div className="icon" style={{ marginBottom: 0 }}>
              <Download size={18} />
            </div>
          </div>
          <div className="grow">
            <div className="row wrap" style={{ gap: 6 }}>
              <strong>Skribly {info?.version}</strong>
              {info?.demo && <span className="badge warn">demo</span>}
              {update.version && update.version !== info?.version && (
                <span className="badge accent">nowa: {update.version}</span>
              )}
            </div>
            <div className="small muted">{info ? `${info.platform} · ${info.arch}` : ''}</div>
          </div>
          <Button
            onPress={() => void check()}
            isDisabled={busy || update.status === 'checking' || update.status === 'downloading'}
          >
            {busy || update.status === 'checking' ? <Spinner /> : <RefreshCw />} Sprawdź aktualizacje
          </Button>
        </div>
        <div className="col" style={{ gap: 6 }}>
          <div className="row small" style={{ gap: 6, color }}>
            {update.status === 'none' || update.status === 'ready' ? (
              <CircleCheck size={14} />
            ) : update.status === 'error' ? (
              <CircleX size={14} />
            ) : null}
            <span>
              {UPDATE_TEXT[update.status]}
              {update.status === 'downloading' && update.version
                ? ` Wersja ${update.version}: ${update.progress ?? 0}%`
                : ''}
            </span>
          </div>
          {update.status === 'downloading' && (
            <div className="meter">
              <div style={{ width: `${update.progress ?? 0}%` }} />
            </div>
          )}
          {update.message && (
            <div className="small muted" style={{ whiteSpace: 'pre-wrap' }}>
              {update.message}
            </div>
          )}
          {update.status === 'ready' && (
            <div>
              <Button onPress={() => void attempt(() => api.updateInstall())}>
                <RotateCcw /> Uruchom ponownie i zainstaluj {update.version}
              </Button>
            </div>
          )}
          {update.status === 'manual' && update.command && (
            <div className="row wrap" style={{ gap: 12, marginTop: 6 }}>
              <code className="output-box" translate="no" style={{ padding: '10px 16px' }}>
                {update.command}
              </code>
              <Button variant="outline" onPress={() => copy(update.command ?? '')}>
                <Copy /> Kopiuj
              </Button>
            </div>
          )}
          {update.status === 'manual' && !update.command && update.releaseUrl && (
            <div>
              <Button onPress={() => void api.openExternal(update.releaseUrl ?? '')}>
                <Download /> Pobierz z GitHuba
              </Button>
            </div>
          )}
        </div>
      </div>
      <div className="card" style={{ padding: '4px 16px' }}>
        <Option
          title="Aktualizuj automatycznie"
          text={
            info?.portable
              ? 'Sprawdza przy starcie i co 4 godziny i mówi, gdy jest nowa wersja. Niczego nie pobiera ani nie instaluje.'
              : 'Sprawdza przy starcie i co 4 godziny, pobiera w tle i instaluje przy zamknięciu aplikacji — także na macOS.'
          }
        >
          <Switch
            on={denyAutoUpdate ? false : settings.autoUpdate}
            onChange={(autoUpdate) => !denyAutoUpdate && void attempt(() => saveSettings({ autoUpdate }))}
            disabled={denyAutoUpdate}
            label="Aktualizuj automatycznie"
          />
        </Option>
        <Option
          title="Wersje testowe (beta)"
          text="Pobiera także wydania testowe z GitHub Releases repozytorium skribly/agent, zanim trafią do wszystkich. Mogą mieć błędy. Po wyłączeniu aplikacja czeka na następne stabilne wydanie."
        >
          <Switch
            on={settings.updateChannel === 'beta'}
            onChange={(beta) => void attempt(() => saveSettings({ updateChannel: beta ? 'beta' : 'stable' }))}
            label="Wersje testowe (beta)"
          />
        </Option>
        {info && (
          <Option
            title="Katalog danych"
            text={
              <>
                Ustawienia, projekty, konta trackerów (klucze zaszyfrowane), repozytorium skilli, pobrane motywy i
                historia potoków. <code style={{ wordBreak: 'break-all' }}>{info.dataDir}</code>
              </>
            }
          >
            <div className="row" style={{ gap: 6 }}>
              <IconButton label="Kopiuj ścieżkę" variant="outline" size="sm" onPress={() => copy(info.dataDir)}>
                <Copy />
              </IconButton>
              <Button variant="outline" size="sm" onPress={() => void api.revealPath(info.dataDir)}>
                <FolderOpen /> {isMac ? 'Pokaż w Finderze' : 'Pokaż w menedżerze plików'}
              </Button>
            </div>
          </Option>
        )}
      </div>
    </>
  )
}

function ExtensionsSettings() {
  const setView = useApp((s) => s.setView)
  return (
    <>
      <Head
        title="Rozszerzenia"
        text="Wtyczki z folderu extensions katalogu danych. Każda działa w osobnym, ukrytym oknie bez Node i bez sieci, tylko z uprawnieniami, które przyznasz, i dopiero po włączeniu."
      />
      <div className="card" style={{ padding: '12px 16px' }}>
        <Button onPress={() => setView('extend')}>
          <Puzzle /> Otwórz „Rozbuduj agenta”
        </Button>
      </div>
    </>
  )
}

function Experimental({ settings }: { settings: Settings }) {
  const saveSettings = useApp((s) => s.saveSettings)
  const on = normalizeExperimental(settings.experimental)
  return (
    <>
      <Head
        title="Eksperymentalne"
        text="Funkcje, które przechodzą testy, ale nie zostały sprawdzone z prawdziwym narzędziem, od którego zależą. Każda jest domyślnie wyłączona i działa dopiero po włączeniu tutaj."
      />
      <div className="card" style={{ padding: '4px 16px' }}>
        {EXPERIMENTAL_FEATURES.map((f) => (
          <Option key={f.id} title={f.title} text={f.text}>
            <Switch
              on={on[f.id]}
              onChange={(value) => void attempt(() => saveSettings({ experimental: { ...on, [f.id]: value } }))}
              label={f.title}
            />
          </Option>
        ))}
      </div>
    </>
  )
}

export default function SettingsView() {
  const settings = useApp((s) => s.settings)
  const [section, setSection] = useState<Section>(() => {
    const saved = localStorage.getItem('skribly.settings') as Section | null
    return SECTIONS.find((s) => s.id === saved)?.id ?? 'appearance'
  })
  const [query, setQuery] = useState('')
  const go = (id: Section) => {
    setSection(id)
    localStorage.setItem('skribly.settings', id)
  }
  const sectionLabel = (id: string) => tr(SECTIONS.find((s) => s.id === id)?.label ?? '')
  const matches = searchSettings(query, sectionLabel)
  const hintOf = (entry: SettingEntry) =>
    entry.view ? tr([...NAV, ...NAV_BOTTOM].find((n) => n.id === entry.view)?.label ?? '') : sectionLabel(entry.section)
  const open = (key: string, id: string) => {
    const entry = SETTINGS_INDEX.find((e) => e.key === key)
    const target = SECTIONS.find((s) => s.id === id)
    if (!target) return
    setQuery('')
    if (entry?.view) useApp.getState().setView(entry.view)
    else go(target.id)
    const titles = entry ? [entry.label, tr(entry.label)] : []
    const before = document.activeElement
    const reveal = (left: number) =>
      setTimeout(() => {
        if (document.activeElement !== before && document.activeElement !== document.body) return
        const row =
          document.getElementById(`setting-${key}`) ??
          [...document.querySelectorAll<HTMLElement>('.settings-body .setting')].find((el) =>
            titles.includes(el.querySelector('strong')?.textContent?.trim() ?? '')
          )
        if (!row) {
          if (left > 0) reveal(left - 1)
          return
        }
        const focusable = 'input, button, [role="switch"], [tabindex="0"]'
        row.scrollIntoView({ block: 'center' })
        const control = row.matches(focusable) ? row : row.querySelector<HTMLElement>(focusable)
        control?.focus()
      }, 120)
    reveal(entry?.view ? 15 : 0)
  }
  useEffect(() => {
    const onSection = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      const found = SECTIONS.find((s) => s.id === id)
      if (found) setSection(found.id)
    }
    window.addEventListener('skribly:settings-section', onSection)
    return () => window.removeEventListener('skribly:settings-section', onSection)
  }, [])

  return (
    <div className="view flush">
      <div className="split settings-split">
        <nav className="pane side" aria-label="Sekcje ustawień">
          <div className="pane-head">
            <SettingsIcon size={14} /> Ustawienia
          </div>
          <div style={{ padding: '6px 6px 0' }}>
            <SearchField
              aria-label="Szukaj w ustawieniach"
              placeholder="Szukaj w ustawieniach…"
              value={query}
              onChange={setQuery}
              className="settings-search"
            />
          </div>
          <output className="sr-only">
            {query.trim()
              ? matches.length
                ? plural(matches.length, 'ustawienie', 'ustawienia', 'ustawień')
                : tr('Nie ma takiego ustawienia')
              : ''}
          </output>
          {query.trim() ? (
            <div className="list" style={{ padding: 6, gap: 2 }}>
              {matches.length ? (
                matches.map((f) => (
                  <button
                    type="button"
                    key={f.key}
                    className="list-item as-button"
                    data-setting={f.key}
                    aria-labelledby={`find-${f.key}-label find-${f.key}-hint`}
                    onClick={() => open(f.key, f.section)}
                  >
                    <div className="grow">
                      <div id={`find-${f.key}-label`} className="ellipsis">
                        {tr(f.label)}
                      </div>
                      <div id={`find-${f.key}-hint`} className="meta ellipsis">
                        {hintOf(f)}
                      </div>
                    </div>
                  </button>
                ))
              ) : (
                <p className="small muted" style={{ padding: 8 }}>
                  Nie ma takiego ustawienia
                </p>
              )}
            </div>
          ) : (
            <div className="list" style={{ padding: 6, gap: 2 }}>
              {SECTIONS.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  aria-labelledby={`sec-${s.id}-label sec-${s.id}-hint`}
                  className={`list-item as-button ${section === s.id ? 'active' : ''}`}
                  aria-current={section === s.id}
                  onClick={() => go(s.id)}
                >
                  <s.icon
                    size={16}
                    style={{ flex: 'none', color: section === s.id ? 'var(--accent)' : 'var(--muted)' }}
                  />
                  <div className="grow">
                    <div id={`sec-${s.id}-label`} className="ellipsis">
                      {s.label}
                    </div>{' '}
                    <div id={`sec-${s.id}-hint`} className="meta ellipsis">
                      {s.hint}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </nav>
        <div className="pane settings-body">
          <div style={{ maxWidth: 920 }}>
            {!settings ? (
              <div className="empty">
                <Spinner />
              </div>
            ) : section === 'appearance' ? (
              <AppearanceSettings settings={settings} />
            ) : section === 'layout' ? (
              <LayoutSettings settings={settings} />
            ) : section === 'accessibility' ? (
              <AccessibilitySettings settings={settings} />
            ) : section === 'trackers' ? (
              <Trackers />
            ) : section === 'vcs' ? (
              <VcsSettings />
            ) : section === 'agents' ? (
              <Agents />
            ) : section === 'acp' ? (
              <AcpRegistrySettings />
            ) : section === 'cost' ? (
              <CostSettings settings={settings} />
            ) : section === 'projects' ? (
              <Projects />
            ) : section === 'control' ? (
              <Control settings={settings} />
            ) : section === 'general' ? (
              <General settings={settings} />
            ) : section === 'language' ? (
              <LanguageSettings settings={settings} />
            ) : section === 'skills' ? (
              <Skills settings={settings} />
            ) : section === 'docker' ? (
              <DockerSettings settings={settings} />
            ) : section === 'guard' ? (
              <>
                <PolicySettings />
                <AgentGuardSettings settings={settings} />
                <OpencodeProvider />
              </>
            ) : section === 'browser' ? (
              <BrowserShare settings={settings} />
            ) : section === 'privacy' ? (
              <PrivacySettings settings={settings} />
            ) : section === 'transfer' ? (
              <TransferSettings />
            ) : section === 'experimental' ? (
              <Experimental settings={settings} />
            ) : section === 'extensions' ? (
              <ExtensionsSettings />
            ) : section === 'about' ? (
              <AboutSettings />
            ) : (
              <Updates settings={settings} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function TrackerSessionReporting({ projectId }: { projectId: string }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    void api.trackerSessionReportingGet(projectId).then((value) => {
      if (live) setOn(value)
      return value
    })
    return () => {
      live = false
    }
  }, [projectId])
  return (
    <div className="setting" id="setting-trackerSessionReporting">
      <div className="grow">
        <div>Raportuj sesje agenta do Skribly Trackera</div>
        <div className="meta">
          Wyłączone domyślnie. Gdy włączone, zmiany stanu paneli agenta uruchomionych dla zadania i przekazanie z
          STATE.md trafiają do sesji agenta w zadaniu Skribly Trackera.
        </div>
        <div className="meta">Do zadania trafią też linki do wypchniętej gałęzi, jej commitów i pull requesta.</div>
      </div>
      <Switch
        on={on}
        label="Raportuj sesje agenta do Skribly Trackera"
        onChange={(value) => {
          setOn(value)
          void attempt(() => api.trackerSessionReportingSet(projectId, value))
        }}
      />
      {on ? <TrackerMessages projectId={projectId} /> : null}
      {on ? <TrackerWorkRecord projectId={projectId} /> : null}
    </div>
  )
}

function TrackerMessages({ projectId }: { projectId: string }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    void api.trackerMessagesGet(projectId).then((value) => {
      if (live) setOn(value)
      return value
    })
    return () => {
      live = false
    }
  }, [projectId])
  return (
    <div className="setting-extra" id="setting-trackerMessages">
      <div className="row">
        <div className="grow">Przyjmuj wiadomości ze strony zadania</div>
        <Switch
          on={on}
          label="Przyjmuj wiadomości ze strony zadania"
          onChange={(value) => {
            setOn(value)
            void attempt(async () => setOn(await api.trackerMessagesSet(projectId, value)))
          }}
        />
      </div>
      <div className="meta">
        Osobny wybór, wyłączony domyślnie. Gdy ktoś odpisze agentowi w Trackerze na stronie zadania, wiadomość pojawi
        się pod panelem z podpisem autora. Aplikacja pyta Trackera o nowe wiadomości co 20 s, a co 60 s, gdy jej okno
        jest ukryte.
      </div>
      <div className="meta">
        Każda wiadomość czeka na Twoje „Przekaż teraz”, przy każdym agencie i w każdym trybie. Dopiero po kliknięciu
        agent dostaje ją w pliku MESSAGES.md. Nic nie trafia do niego samo.
      </div>
    </div>
  )
}

function TrackerWorkRecord({ projectId }: { projectId: string }) {
  const [mode, setMode] = useState<WorkRecordMode>('off')
  useEffect(() => {
    let live = true
    void api.trackerWorkRecordGet(projectId).then((value) => {
      if (live) setMode(value)
      return value
    })
    return () => {
      live = false
    }
  }, [projectId])
  return (
    <div className="setting-extra">
      <Select
        label="Zapis pracy agenta w Trackerze"
        items={[
          { id: 'off', label: 'Nie wysyłaj' },
          { id: 'api', label: 'Wysyłaj, płacę za API' },
          { id: 'subscription', label: 'Wysyłaj, mam abonament' }
        ]}
        selectedKey={mode}
        onSelectionChange={(k) => {
          const next = String(k) as WorkRecordMode
          setMode(next)
          void attempt(() => api.trackerWorkRecordSet(projectId, next))
        }}
      />
      <div className="meta">
        Osobny wybór, wyłączony domyślnie. Po każdej skończonej turze Tracker dostaje liczbę tokenów z plików agenta, a
        do tego skrót AGENTS.md i pytania agenta, na które odpowiadasz przyciskami aplikacji. Z pytania i jego polecenia
        trafiają tam tylko zwykłe słowa oraz nazwy znanych programów, podpoleceń i opcji, a wartości, ścieżki i adresy
        są ukryte. Koszt trafia tam tylko przy płatnym API, według cennika aplikacji.
      </div>
    </div>
  )
}
