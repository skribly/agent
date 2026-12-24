/*
 * Provides account, repository, folder, and author identity settings for Git services.
 * It is used by the settings view to connect providers, browse repositories, and manage projects.
 *
 * Settings, Git accounts: sign-in to GitHub, GitLab, Bitbucket, Gitea/Forgejo and Azure DevOps without a
 * terminal, repositories of the account (clone and add as a project), folders with repositories and the
 * user's author emails for Activity.
 */

import {
  AtSign,
  CircleX,
  Download,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Globe,
  KeyRound,
  LogIn,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { ActivityConfig, ActivityConfigState, VcsAccount, VcsCliStatus, VcsKind, VcsRepo } from '@shared/types'
import { normalizeInstanceUrl, tokenPageUrl, VCS_LABELS } from '@shared/vcs'
import { api, isMac, on } from '../lib/api'
import { ago, plural } from '../lib/format'
import { reloadNames } from '../lib/mask'
import { attempt, useApp } from '../store/app'
import { runInstall } from './Install'
import { Empty, focusOnMount, Modal, RefInput, Spinner, Switch } from './ui'
import { Segmented } from '@skribly/ui/navigation'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Checkbox, Input } from '@skribly/ui/forms'

const KIND_META: Record<
  VcsKind,
  { letter: string; color: string; urlLabel?: string; urlPlaceholder?: string; urlRequired: boolean; token: string }
> = {
  github: {
    letter: 'GH',
    color: '#24292F',
    urlLabel: 'GitHub Enterprise (opcjonalnie)',
    urlPlaceholder: 'https://github.com',
    urlRequired: false,
    token:
      'Token klasyczny z zakresami repo, read:user i user:email — strona otworzy się z zaznaczonymi uprawnieniami. Działa też token fine-grained (Contents: Read, Metadata: Read).'
  },
  gitlab: {
    letter: 'GL',
    color: '#FC6D26',
    urlLabel: 'Adres GitLaba',
    urlPlaceholder: 'https://gitlab.com',
    urlRequired: false,
    token:
      'Personal access token z zakresami read_api, read_user i read_repository — strona otworzy się z uzupełnioną nazwą i zakresami.'
  },
  bitbucket: {
    letter: 'BB',
    color: '#0052CC',
    urlRequired: false,
    token:
      'Bitbucket Cloud: Personal settings → App passwords → Create, z uprawnieniami Account: Read, Repositories: Read. Podaj też nazwę użytkownika (nie e-mail).'
  },
  gitea: {
    letter: 'Gt',
    color: '#609926',
    urlLabel: 'Adres serwera Gitea / Forgejo',
    urlPlaceholder: 'https://codeberg.org',
    urlRequired: true,
    token: 'Settings → Applications → Generate New Token z uprawnieniami read:user i read:repository.'
  },
  azure: {
    letter: 'Az',
    color: '#0078D4',
    urlLabel: 'Adres organizacji',
    urlPlaceholder: 'https://dev.azure.com/firma',
    urlRequired: true,
    token: 'User settings → Personal access tokens → New Token z zakresem Code (Read).'
  }
}

export const VcsBadge = ({ kind, size = 28, avatar }: { kind: VcsKind; size?: number; avatar?: string }) =>
  avatar ? (
    <img
      src={avatar}
      alt=""
      width={size}
      height={size}
      style={{ borderRadius: '50%', flex: 'none', background: 'var(--hover)' }}
    />
  ) : (
    <span
      className="agent-avatar"
      style={{ background: KIND_META[kind].color, width: size, height: size, fontSize: size * 0.4, flex: 'none' }}
    >
      {KIND_META[kind].letter}
    </span>
  )

const Section = ({
  title,
  text,
  children,
  action
}: {
  title: string
  text: ReactNode
  children: ReactNode
  action?: ReactNode
}) => (
  <div className="col" style={{ gap: 10, marginTop: 22 }}>
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <div className="grow">
        <h3>{title}</h3>
        <p className="small muted" style={{ marginTop: 2 }}>
          {text}
        </p>
      </div>
      {action}
    </div>
    {children}
  </div>
)

function ConnectModal({ onClose, onDone }: { onClose: () => void; onDone: (a: VcsAccount) => void }) {
  const [kind, setKind] = useState<VcsKind>('github')
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [username, setUsername] = useState('')
  const [tracker, setTracker] = useState(false)
  const [cli, setCli] = useState<VcsCliStatus>()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const meta = KIND_META[kind]
  const loadCli = useCallback(
    () =>
      api
        .vcsCliStatus()
        .then(setCli)
        .catch(() => undefined),
    []
  )
  useEffect(() => void loadCli(), [loadCli])
  const [seenKind, setSeenKind] = useState(kind)
  if (seenKind !== kind) {
    setSeenKind(kind)
    setError(undefined)
  }

  const instance = normalizeInstanceUrl(kind, url)
  const defaultHost =
    kind === 'github'
      ? !url.trim() || /\/\/(api\.)?github\.com\/?$/.test(instance)
      : kind === 'gitlab'
        ? !url.trim() || /\/\/gitlab\.com\/?$/.test(instance)
        : false
  const pageUrl = tokenPageUrl(kind, url)
  const urlOk = !meta.urlRequired || /^https?:\/\/[^/]+\.[^/]+/.test(instance)
  const canToken = urlOk && token.trim().length > 6 && (kind !== 'bitbucket' || username.trim())

  const connect = async (source: 'token' | 'gh' | 'glab') => {
    setBusy(source)
    setError(undefined)
    try {
      const account = await api.vcsConnect({
        kind,
        url: url.trim() || undefined,
        token: source === 'token' ? token.trim() : undefined,
        username: username.trim() || undefined,
        source,
        alsoTracker: tracker
      })
      onDone(account)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(undefined)
    }
  }
  const browserLogin = (tool: 'gh' | 'glab') => {
    setError(undefined)
    void runInstall(`login:${tool}`, (ok) => {
      void loadCli()
      if (ok) void connect(tool)
    })
  }

  return (
    <Modal
      wide
      title="Połącz konto Git"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!canToken || Boolean(busy)} onPress={() => void connect('token')}>
            {busy === 'token' ? <Spinner /> : <KeyRound />} Połącz tokenem
          </Button>
        </>
      }
    >
      <Segmented<VcsKind>
        label="Rodzaj konta"
        size="sm"
        value={kind}
        onChange={setKind}
        options={(Object.keys(KIND_META) as VcsKind[]).map((k) => ({
          value: k,
          label: (
            <>
              <VcsBadge kind={k} size={16} /> {VCS_LABELS[k]}
            </>
          )
        }))}
      />

      {meta.urlLabel && (
        <label className="field">
          <span>{meta.urlLabel}</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={meta.urlPlaceholder}
            spellCheck={false}
          />
        </label>
      )}

      {kind === 'github' && defaultHost && (
        <div className="card flat col" style={{ gap: 8 }}>
          <div className="row small" style={{ gap: 6 }}>
            <Globe size={14} color="var(--accent)" /> <strong className="grow">Najprościej: przez GitHub CLI</strong>
          </div>
          {!cli ? (
            <Spinner />
          ) : cli.gh.authenticated ? (
            <div className="row wrap">
              <Button isDisabled={Boolean(busy)} onPress={() => void connect('gh')}>
                {busy === 'gh' ? <Spinner /> : <LogIn />} Użyj konta z gh{cli.gh.user ? ` (${cli.gh.user})` : ''}
              </Button>
              <span className="tiny muted">Skribly pobierze token z zalogowanego GitHub CLI.</span>
            </div>
          ) : (
            <div className="row wrap">
              <Button isDisabled={Boolean(busy)} onPress={() => browserLogin('gh')}>
                {busy === 'gh' ? <Spinner /> : <Globe />} Zaloguj przez przeglądarkę
              </Button>
              <span className="tiny muted">
                {cli.gh.installed
                  ? 'Otworzy się strona GitHuba z kodem do wpisania — potem konto połączy się samo.'
                  : 'Najpierw zainstaluję GitHub CLI (jedno kliknięcie), potem otworzy się logowanie w przeglądarce.'}
              </span>
            </div>
          )}
        </div>
      )}

      {kind === 'gitlab' && defaultHost && cli?.glab.installed && (
        <div className="card flat col" style={{ gap: 8 }}>
          <div className="row small" style={{ gap: 6 }}>
            <Terminal size={14} color="var(--accent)" /> <strong className="grow">Przez GitLab CLI (glab)</strong>
          </div>
          <div className="row wrap">
            {cli.glab.authenticated ? (
              <Button isDisabled={Boolean(busy)} onPress={() => void connect('glab')}>
                {busy === 'glab' ? <Spinner /> : <LogIn />} Użyj konta z glab
                {cli.glab.user ? ` (${cli.glab.user})` : ''}
              </Button>
            ) : (
              <Button isDisabled={Boolean(busy)} onPress={() => browserLogin('glab')}>
                <LogIn /> Zaloguj przez glab
              </Button>
            )}
          </div>
        </div>
      )}

      {(kind === 'github' || kind === 'gitlab') && defaultHost && <div className="divider-label">albo wklej token</div>}

      {kind === 'bitbucket' && (
        <label className="field">
          <span>Nazwa użytkownika Bitbucket</span>
          <Input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="np. jkowalski"
            spellCheck={false}
          />
        </label>
      )}
      <label className="field">
        <span>{kind === 'bitbucket' ? 'Hasło aplikacji (App password)' : 'Token dostępu'}</span>
        <Input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="wklej token"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <div className="card flat col" style={{ gap: 6 }}>
        <div className="row small" style={{ gap: 6, alignItems: 'flex-start' }}>
          <KeyRound size={14} style={{ flex: 'none', marginTop: 2 }} color="var(--accent)" />
          <span className="grow" style={{ lineHeight: 1.55 }}>
            {meta.token}
          </span>
        </div>
        {pageUrl && (
          <div>
            <Button variant="outline" size="sm" onPress={() => void api.openExternal(pageUrl)}>
              <ExternalLink /> Utwórz token na {VCS_LABELS[kind]}
            </Button>
          </div>
        )}
      </div>

      {(kind === 'github' || kind === 'gitlab') && (
        <Checkbox className="small" isSelected={tracker} onChange={setTracker}>
          Użyj też jako tracker zadań{' '}
          <span className="muted">
            — {kind === 'github' ? 'GitHub Issues' : 'GitLab Issues'} przypisane do Ciebie trafią do widoku Zadania (ten
            sam token).
          </span>
        </Checkbox>
      )}

      {error && (
        <div className="row small" style={{ gap: 6, color: 'var(--danger)', alignItems: 'flex-start' }}>
          <CircleX size={14} style={{ flex: 'none', marginTop: 2 }} />
          <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{error}</span>
        </div>
      )}
      <div className="row tiny muted" style={{ gap: 6, alignItems: 'flex-start' }}>
        <Lock size={13} style={{ flex: 'none', marginTop: 1 }} />
        <span>
          Token jest szyfrowany systemowym magazynem haseł (
          {isMac ? 'pęk kluczy macOS' : 'DPAPI w Windows, libsecret w Linuksie'}). Przy klonowaniu trafia tylko do
          procesu git na czas pobierania — nigdy do .git/config.
        </span>
      </div>
    </Modal>
  )
}

function ReposModal({ account, onClose }: { account: VcsAccount; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [repos, setRepos] = useState<VcsRepo[]>()
  const [error, setError] = useState<string>()
  const [cloning, setCloning] = useState<string>()
  const [progress, setProgress] = useState('')
  const [done, setDone] = useState<Record<string, string>>({})
  const { refreshProjects, setProject, setView, toast } = useApp()
  const seq = useRef(0)

  useEffect(() => {
    const id = ++seq.current
    const timer = setTimeout(
      () => {
        setError(undefined)
        api
          .vcsRepos(account.id, query)
          .then((list) => id === seq.current && setRepos(list))
          .catch((e) => id === seq.current && setError((e as Error).message))
      },
      query ? 300 : 0
    )
    return () => clearTimeout(timer)
  }, [account.id, query])
  useEffect(() => on('vcs:clone', ({ repo, line }) => repo === cloning && setProgress(line)), [cloning])

  const clone = async (repo: VcsRepo) => {
    setCloning(repo.fullName)
    setProgress('')
    try {
      const project = await api.vcsClone({ accountId: account.id, repo })
      if (!project) return
      await refreshProjects()
      setDone((d) => ({ ...d, [repo.id]: project.id }))
      toast('ok', `Sklonowano ${repo.fullName} i dodano projekt.`)
    } catch (e) {
      toast('error', (e as Error).message)
    } finally {
      setCloning(undefined)
    }
  }

  return (
    <Modal wide title={`Repozytoria — ${VCS_LABELS[account.kind]} (${account.login})`} onClose={onClose}>
      <div className="row" style={{ gap: 8 }}>
        <div className="input-icon grow">
          <Search size={14} />
          <RefInput
            style={{ width: '100%' }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Szukaj repozytorium…"
            ref={focusOnMount}
            spellCheck={false}
          />
        </div>
        {repos && <span className="badge">{repos.length}</span>}
      </div>
      {error ? (
        <div className="small" style={{ color: 'var(--danger)' }}>
          {error}
        </div>
      ) : !repos ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : !repos.length ? (
        <Empty
          icon={<FolderGit2 />}
          title="Brak repozytoriów"
          text={
            query
              ? 'Nic nie pasuje do wyszukiwania.'
              : 'Token nie ma dostępu do żadnego repozytorium albo brakuje mu uprawnienia do odczytu.'
          }
        />
      ) : (
        <div className="list" style={{ maxHeight: 420, overflow: 'auto' }}>
          {repos.map((r) => (
            <div key={r.id} className="list-item" style={{ cursor: 'default' }}>
              {r.private ? (
                <Lock size={14} style={{ flex: 'none' }} color="var(--warn)" />
              ) : (
                <Globe size={14} style={{ flex: 'none' }} color="var(--muted)" />
              )}
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="ellipsis" style={{ fontWeight: 600 }}>
                  {r.fullName}
                </div>
                <div className="meta ellipsis">
                  {cloning === r.fullName
                    ? progress || 'Klonuję…'
                    : [r.description, r.updatedAt ? ago(r.updatedAt) : ''].filter(Boolean).join(' · ')}
                </div>
              </div>
              {r.webUrl && (
                <IconButton
                  label="Otwórz w przeglądarce"
                  size="sm"

                  onPress={() => void api.openExternal(r.webUrl)}
                >
                  <ExternalLink />
                </IconButton>
              )}
              {done[r.id] ? (
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => (setProject(done[r.id]), setView('code'), onClose())}
                >
                  <FolderOpen /> Otwórz projekt
                </Button>
              ) : (
                <Button size="sm" isDisabled={Boolean(cloning)} onPress={() => void clone(r)}>
                  {cloning === r.fullName ? <Spinner /> : <Download />} Klonuj i dodaj projekt
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

function Chips({ items, onRemove, mono }: { items: string[]; onRemove?: (item: string) => void; mono?: boolean }) {
  return (
    <div className="row wrap" style={{ gap: 6 }}>
      {items.map((x) => (
        <span key={x} className="badge" style={mono ? { fontFamily: 'var(--mono)', fontWeight: 500 } : undefined}>
          {x}
          {onRemove && (
            <button className="chip-x" onClick={() => onRemove(x)} aria-label={`Usuń ${x}`} title="Usuń">
              <X size={11} />
            </button>
          )}
        </span>
      ))}
    </div>
  )
}

function ActivitySources() {
  const [state, setState] = useState<ActivityConfigState>()
  const [email, setEmail] = useState('')
  const load = useCallback(() => api.activityConfig().then(setState), [])
  useEffect(() => void attempt(load), [load])
  if (!state)
    return (
      <div className="empty">
        <Spinner />
      </div>
    )
  const save = (patch: Partial<ActivityConfig>) =>
    void attempt(async () => setState(await api.activityConfigSet(patch)))
  const { config } = state
  const missing = state.suggested.filter((s) => !config.folders.includes(s))
  const addEmail = () => {
    const e = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+$/.test(e)) return useApp.getState().toast('error', 'To nie wygląda na adres e-mail.')
    save({ extraEmails: [...config.extraEmails, e] })
    setEmail('')
  }
  return (
    <>
      <Section
        title="Foldery z repozytoriami"
        text="Aktywność liczy commity także z repozytoriów, których nie dodano jako projekty — Skribly przeszukuje te foldery (do 3 poziomów w głąb) w tle."
        action={
          <Switch
            on={config.discover}
            onChange={(discover) => save({ discover })}
            label="Szukaj repozytoriów w folderach"
          />
        }
      >
        <div className="card col" style={{ gap: 8, opacity: config.discover ? 1 : 0.6 }}>
          {config.folders.length ? (
            config.folders.map((f) => (
              <div key={f} className="row" style={{ gap: 8 }}>
                <FolderOpen size={14} color="var(--muted)" />
                <code className="grow ellipsis">{f}</code>
                <IconButton
                  label="Usuń folder"
                  variant="danger"
                  size="sm"

                  onPress={() => save({ folders: config.folders.filter((x) => x !== f) })}
                >
                  <Trash2 />
                </IconButton>
              </div>
            ))
          ) : (
            <span className="small muted">Brak folderów — liczę tylko projekty Skribly.</span>
          )}
          <div className="row wrap" style={{ gap: 6 }}>
            <Button
              variant="outline"
              size="sm"
              onPress={() =>
                void attempt(async () => {
                  const dir = await api.pickFolder('Folder z repozytoriami')
                  if (dir) save({ folders: [...config.folders, dir] })
                })
              }
            >
              <FolderPlus /> Dodaj folder
            </Button>
            {missing.map((s) => (
              <Tooltip key={s} content="Sugerowany folder">
                <Button variant="ghost" size="sm" onPress={() => save({ folders: [...config.folders, s] })}>
                  <Plus /> {s.replace(/^\/(Users|home)\/[^/]+/, '~')}
                </Button>
              </Tooltip>
            ))}
            <span className="grow" />
            <span className="tiny muted">
              {plural(
                state.discovered,
                'repozytorium znalezione',
                'repozytoria znalezione',
                'repozytoriów znalezionych'
              )}
            </span>
          </div>
        </div>
      </Section>
      <Section
        title="Twoje tożsamości w commitach"
        text="Commit liczy się jako Twój, gdy jego autor ma jeden z tych adresów — także adres noreply GitHuba połączonego konta."
      >
        <div className="card col" style={{ gap: 10 }}>
          <div className="col" style={{ gap: 4 }}>
            <span className="tiny muted">Z git config --global</span>
            {state.gitEmails.length ? (
              <Chips items={state.gitEmails} mono />
            ) : (
              <span className="small muted">Brak user.email w globalnej konfiguracji gita.</span>
            )}
          </div>
          {state.accountEmails.length > 0 && (
            <div className="col" style={{ gap: 4 }}>
              <span className="tiny muted">Z połączonych kont</span>
              <Chips items={state.accountEmails} mono />
            </div>
          )}
          <div className="col" style={{ gap: 4 }}>
            <span className="tiny muted">Dodatkowe (np. służbowy, stary adres)</span>
            {config.extraEmails.length > 0 && (
              <Chips
                items={config.extraEmails}
                mono
                onRemove={(x) => save({ extraEmails: config.extraEmails.filter((e) => e !== x) })}
              />
            )}
            <div className="row" style={{ gap: 6 }}>
              <div className="input-icon grow">
                <AtSign size={14} />
                <Input
                  style={{ width: '100%' }}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addEmail()}
                  placeholder="ty@firma.pl"
                  spellCheck={false}
                />
              </div>
              <Button variant="outline" size="sm" isDisabled={!email.trim()} onPress={addEmail}>
                <Plus /> Dodaj
              </Button>
            </div>
          </div>
        </div>
      </Section>
    </>
  )
}

export function VcsSettings() {
  const [list, setList] = useState<VcsAccount[]>()
  const [connecting, setConnecting] = useState(false)
  const [browsing, setBrowsing] = useState<VcsAccount>()
  const [removing, setRemoving] = useState<VcsAccount>()
  const load = useCallback(() => api.vcsAccounts().then(setList), [])
  useEffect(() => void attempt(load), [load])

  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Konta Git</h1>
          <p>
            GitHub, GitLab, Bitbucket, Gitea / Forgejo i Azure DevOps: Twoja aktywność z platformy na Pulpicie,
            repozytoria do sklonowania jednym kliknięciem i adresy e-mail, po których Skribly rozpoznaje Twoje commity.
          </p>
        </div>
        <div className="toolbar">
          <Button onPress={() => setConnecting(true)}>
            <Plus /> Połącz konto
          </Button>
        </div>
      </div>
      {!list ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : list.length ? (
        <div className="col" style={{ gap: 10 }}>
          {list.map((a) => (
            <div key={a.id} className="card row" style={{ gap: 12 }}>
              <VcsBadge kind={a.kind} size={36} avatar={a.avatarUrl} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <strong className="ellipsis">{a.name || a.login}</strong>
                  <span className="muted small">@{a.login}</span>
                  <span className="badge">{VCS_LABELS[a.kind]}</span>
                  {a.source !== 'token' && <span className="badge accent">z {a.source}</span>}
                  {a.trackerId && <span className="badge info">też tracker</span>}
                  {!a.hasSecret && <span className="badge warn">brak tokenu</span>}
                </div>
                <div
                  className="tiny muted ellipsis"
                  style={{ fontFamily: 'var(--mono)', marginTop: 2 }}
                  title={a.emails.join('\n')}
                >
                  {a.url} · {plural(a.emails.length, 'adres e-mail', 'adresy e-mail', 'adresów e-mail')}
                </div>
              </div>
              <Button variant="outline" size="sm" isDisabled={!a.hasSecret} onPress={() => setBrowsing(a)}>
                <FolderGit2 /> Repozytoria
              </Button>
              <IconButton label="Odłącz konto" variant="danger" size="sm" onPress={() => setRemoving(a)}>
                <Trash2 />
              </IconButton>
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <Empty
            icon={<GitBranch />}
            title="Brak połączonych kont"
            text="Połącz GitHuba jednym kliknięciem (przez GitHub CLI albo przeglądarkę) albo wklej token GitLaba, Bitbucketa, Gitei lub Azure DevOps."
          >
            <Button onPress={() => setConnecting(true)}>
              <Plus /> Połącz konto
            </Button>
          </Empty>
        </div>
      )}

      <ActivitySources />

      {connecting && (
        <ConnectModal
          onClose={() => setConnecting(false)}
          onDone={(a) => {
            setConnecting(false)
            useApp.getState().toast('ok', `Połączono: ${VCS_LABELS[a.kind]} (${a.login}).`)
            void load()
            void reloadNames()
            void api.activity(true).catch(() => undefined)
          }}
        />
      )}
      {browsing && <ReposModal account={browsing} onClose={() => setBrowsing(undefined)} />}
      {removing && (
        <Modal
          title={`Odłączyć ${VCS_LABELS[removing.kind]} (${removing.login})?`}
          onClose={() => setRemoving(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setRemoving(undefined)}>
                Anuluj
              </Button>
              <Button
                variant="danger"
                onPress={() =>
                  void attempt(async () => {
                    await api.vcsRemove(removing.id)
                    setRemoving(undefined)
                    await load()
                  }, 'Odłączono konto.')
                }
              >
                <Trash2 /> Odłącz
              </Button>
            </>
          }
        >
          <p className="small">
            Zaszyfrowany token zostanie usunięty ze Skribly. Sklonowane repozytoria i projekty zostają.
            {removing.trackerId
              ? ' Konto trackera zadań utworzone z tym tokenem usuniesz w Ustawieniach → Trackery zadań.'
              : ''}
          </p>
        </Modal>
      )}
      <div className="row small muted" style={{ gap: 8, marginTop: 16, alignItems: 'flex-start' }}>
        <RefreshCw size={14} style={{ flex: 'none', marginTop: 2 }} />
        <span>Aktywność odświeża się w tle co kilka minut; przycisk odświeżania na Pulpicie przelicza ją od razu.</span>
      </div>
    </>
  )
}
