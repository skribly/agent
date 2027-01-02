/*
 * This component provides controls for application, agent, tracker, accessibility, and project settings.
 * The renderer uses it to view and persist user configuration.
 * The search field above the sections finds any setting by its title, section or key (lib/settings-index.ts), opens
 * its section and moves the focus to its row: the row with the setting's id, or else the row with its title, unless
 * the focus has moved elsewhere in the meantime (a dialog such as the palette keeps it). A status region apart from
 * the results says only how many settings match. The person's choices of
 * src/shared/preferences.ts each have a reset.
 */

import { Confirm } from '../components/Confirm'
import {
  Accessibility,
  ArrowLeftRight,
  Bot,
  CircleDollarSign,
  Check,
  GitBranch,
  Container,
  TerminalSquare,
  CircleCheck,
  CircleX,
  Copy,
  Download,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  FlaskConical,
  Puzzle,
  Globe,
  Info,
  KeyRound,
  Languages,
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
  SunMoon,
  type LucideIcon
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { Settings, TrackerAccount, TrackerKind } from '@shared/types'
import { Empty, Modal, RefInput, Spinner, Switch } from '../components/ui'
import { Segmented } from '@skribly/ui/navigation'
import { AccessibilitySettings } from '../components/AccessibilitySettings'
import { AcpRegistrySettings } from '../components/AcpRegistrySettings'
import { AgentsSettings } from '../components/AgentsSettings'
import { AppearanceSettings } from '../components/AppearanceSettings'
import { ControlSettings } from '../components/ControlSettings'
import { DockerSettings } from '../components/DockerSettings'
import { AgentGuardSettings } from '../components/AgentGuardSettings'
import { OpencodeProvider } from '../components/OpencodeProvider'
import { ProjectsSettings } from '../components/ProjectsSettings'
import { VcsSettings } from '../components/VcsSettings'
import { PrivacySettings } from '../components/PrivacySettings'
import { PolicySettings } from '../components/PolicySettings'
import { CostSettings } from '../components/CostSettings'
import { TransferSettings } from '../components/TransferSettings'
import { api, isMac } from '../lib/api'
import { reloadNames } from '../lib/mask'
import { UPDATE_TEXT } from '../lib/update-text'
import { AboutSettings } from '../components/AboutSettings'
import { NAV, NAV_BOTTOM } from '../nav'
import { attempt, useApp } from '../store/app'
import { LanguageSettings } from '../components/LanguageSettings'
import { LayoutSettings } from '../components/LayoutSettings'
import { GeneralSettings } from '../components/GeneralSettings'
import { copy, focusOnMount, Head, Option, Snippet } from '../components/settings-rows'
import { searchSettings, SETTINGS_INDEX, type SettingEntry } from '../lib/settings-index'
import {
  parseSettingsSectionDetail,
  selectSettingsTab,
  SETTINGS_SECTION_EVENT,
  settingsTabLabel
} from '../lib/settings-section'
import { tr } from '../i18n/current'
import { plural } from '../lib/format'
import { withoutFinalSlashes } from '@shared/slash-edges'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Input, SearchField } from '@skribly/ui/forms'
import { RELEASES_PAGE } from '@shared/update-feed'
import { EXPERIMENTAL_FEATURES, normalizeExperimental } from '@shared/settings-experimental'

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
    url: 'https://tracker.skribly.pl',
    urlHint: 'Zostaw puste, aby połączyć tracker.skribly.pl. Własną instalację Skribly Tracker wpisz pełnym adresem.',
    token: 'Skribly Tracker → Profil → Tokeny API → Utwórz token (odczyt i zapis). Token pokazuje się raz.',
    tokenUrl: (url) => `${withoutFinalSlashes(url || 'https://tracker.skribly.pl')}/profile#tokens`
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
  const hintOf = (entry: SettingEntry) => {
    if (entry.view) return tr([...NAV, ...NAV_BOTTOM].find((n) => n.id === entry.view)?.label ?? '')
    const sectionName = sectionLabel(entry.section)
    const tabName = entry.tab ? settingsTabLabel(entry.section, entry.tab) : undefined
    const tabLabel = tabName ? tr(tabName) : undefined
    return tabLabel && tabLabel !== sectionName ? [sectionName, tabLabel].join(', ') : sectionName
  }
  const open = (key: string, id: string) => {
    const entry = SETTINGS_INDEX.find((e) => e.key === key)
    const target = SECTIONS.find((s) => s.id === id)
    if (!target) return
    setQuery('')
    if (entry?.view) useApp.getState().setView(entry.view)
    else {
      if (entry?.tab) selectSettingsTab(target.id, entry.tab)
      go(target.id)
    }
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
    reveal(entry?.view || entry?.tab ? 15 : 0)
  }
  useEffect(() => {
    const onSection = (e: Event) => {
      const parsed = parseSettingsSectionDetail((e as CustomEvent<unknown>).detail)
      const found = parsed ? SECTIONS.find((s) => s.id === parsed.section) : undefined
      if (found) setSection(found.id)
    }
    window.addEventListener(SETTINGS_SECTION_EVENT, onSection)
    return () => window.removeEventListener(SETTINGS_SECTION_EVENT, onSection)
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
              <AgentsSettings />
            ) : section === 'acp' ? (
              <AcpRegistrySettings />
            ) : section === 'cost' ? (
              <CostSettings settings={settings} />
            ) : section === 'projects' ? (
              <ProjectsSettings />
            ) : section === 'control' ? (
              <ControlSettings settings={settings} />
            ) : section === 'general' ? (
              <GeneralSettings settings={settings} />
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
