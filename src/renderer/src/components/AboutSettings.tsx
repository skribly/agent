/*
 * Settings → "O aplikacji i autorzy": the version and the update channel (stable or beta, from the settings, read from
 * the GitHub Releases of skribly/agent) with the same check for updates as the Updates section, the five authors of
 * src/shared/authors.ts with their bundled photos and links (cards that swipe one at a time in a narrow window), the
 * links to the repository, issues, changelog and documentation, the MIT licence text read from the LICENSE file at build time and,
 * in a section that opens on demand, THIRD_PARTY_NOTICES.md (written by scripts/notices.mjs), loaded as its own chunk
 * only when the section is opened.
 * The Help view and the title bar's help menu open it through openSettingsSection. The licence and the names are
 * marked translate="no", so the interface translation leaves them as written.
 */
import { BookOpen, Bug, CircleCheck, CircleX, ExternalLink, FolderGit2, RefreshCw, Rocket } from 'lucide-react'
import { useState } from 'react'
import { AUTHORS } from '@shared/authors'
import { RELEASE_HOME, RELEASES_PAGE } from '@shared/update-feed'
import licence from '../../../../LICENSE?raw'
import { api, isDemo } from '../lib/api'
import { UPDATE_TEXT } from '../lib/update-text'
import { attempt, useApp } from '../store/app'
import { tr } from '../i18n'
import { CardGrid } from './CardGrid'
import { DOCS_URL } from './TitleActions'
import { Logo } from './Logo'
import { Spinner } from './ui'
import { Button } from '@skribly/ui/actions'
import { Avatar } from '@skribly/ui/brand'

export const REPO_URL = 'https://github.com/skribly/agent'

const PHOTOS = import.meta.glob<string>('../assets/authors/*.webp', { eager: true, query: '?url', import: 'default' })
const photoOf = (slug: string): string | undefined => PHOTOS[`../assets/authors/${slug}.webp`]

const LINKS = [
  { label: 'Repozytorium', url: REPO_URL, icon: FolderGit2 },
  { label: 'Zgłoszenia', url: `${REPO_URL}/issues`, icon: Bug },
  { label: 'Lista zmian', url: `${REPO_URL}/blob/main/CHANGELOG.md`, icon: Rocket },
  { label: 'Dokumentacja', url: DOCS_URL, icon: BookOpen }
]

export function AboutSettings() {
  const { info, update, settings, set } = useApp()
  const [busy, setBusy] = useState(false)
  const [notices, setNotices] = useState<string>()
  const openNotices = (open: boolean) => {
    if (!open || notices) return
    void import('../../../../THIRD_PARTY_NOTICES.md?raw').then((m) => setNotices(m.default))
  }
  const check = () =>
    attempt(async () => {
      setBusy(true)
      try {
        set({ update: await api.updateCheck() })
      } finally {
        setBusy(false)
      }
    })
  const beta = settings?.updateChannel === 'beta'
  const color =
    update.status === 'error'
      ? 'var(--danger)'
      : update.status === 'ready' || update.status === 'none'
        ? 'var(--ok)'
        : undefined

  return (
    <div data-section="about">
      <div className="view-head">
        <div className="titles">
          <h1>O aplikacji i autorzy</h1>
          <p>Skribly Agent tworzy pięciu współautorów. Aplikacja jest wydana na licencji MIT.</p>
        </div>
      </div>

      <div className="card col" style={{ gap: 12, marginBottom: 14 }}>
        <div className="row wrap" style={{ gap: 14 }}>
          <Logo size={46} />
          <div className="grow" style={{ minWidth: 220 }}>
            <div className="row" style={{ gap: 6 }}>
              <strong style={{ fontSize: 15 }}>Skribly Agent</strong>
              {info && <span className="badge accent">{info.version}</span>}
              {isDemo && <span className="badge warn">demo</span>}
            </div>
            <div className="small muted" style={{ marginTop: 2 }}>
              Kanał aktualizacji: {beta ? 'beta, z wydaniami testowymi' : 'stabilny'} · GitHub Releases{' '}
              <span translate="no">{RELEASE_HOME}</span>
              {info ? ` · ${info.platform} ${info.arch}` : ''}
            </div>
          </div>
          <Button
            onPress={() => void check()}
            isDisabled={busy || update.status === 'checking' || update.status === 'downloading'}
          >
            {busy || update.status === 'checking' ? <Spinner /> : <RefreshCw />} Sprawdź aktualizacje
          </Button>
        </div>
        <div className="row small" style={{ gap: 6, color }}>
          {update.status === 'none' || update.status === 'ready' ? (
            <CircleCheck size={14} />
          ) : update.status === 'error' ? (
            <CircleX size={14} />
          ) : null}
          <span>{UPDATE_TEXT[update.status]}</span>
          <Button variant="ghost" size="sm" onPress={() => void api.openExternal(RELEASES_PAGE)}>
            Wydania
          </Button>
        </div>
      </div>

      <h2 style={{ marginBottom: 12 }}>Autorzy</h2>
      <CardGrid label={tr('Autorzy')} columns="cols-3" style={{ margin: '0 0 24px' }}>
        {AUTHORS.map((a) => (
          <div key={a.slug} className="card col" style={{ gap: 10, alignItems: 'center', textAlign: 'center' }}>
            <Avatar name={a.name} src={photoOf(a.slug)} size="xl" decorative />
            <div>
              <strong translate="no" data-author={a.slug}>
                {a.name}
              </strong>
              <div className="small muted" translate="no">
                {a.role}
              </div>
            </div>
            <div className="row wrap" style={{ gap: 6, justifyContent: 'center' }}>
              <Button
                variant="outline"
                size="sm"
                aria-label={`GitHub: ${a.name}`}
                onPress={() => void api.openExternal(a.github)}
              >
                <ExternalLink /> GitHub
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-label={`${a.profile.kind}: ${a.name}`}
                onPress={() => void api.openExternal(a.profile.url)}
              >
                <ExternalLink /> {a.profile.kind}
              </Button>
            </div>
          </div>
        ))}
      </CardGrid>

      <h2 style={{ marginBottom: 12 }}>Linki</h2>
      <div className="row wrap" style={{ gap: 6, marginBottom: 24 }}>
        {LINKS.map((l) => (
          <Button key={l.url} variant="outline" size="sm" onPress={() => void api.openExternal(l.url)}>
            <l.icon /> {l.label}
          </Button>
        ))}
      </div>

      <h2 style={{ marginBottom: 12 }}>Licencja</h2>
      <pre className="card small" translate="no" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
        {licence.trim()}
      </pre>

      <h2 style={{ margin: '24px 0 12px' }}>Licencje bibliotek</h2>
      <p className="small muted" style={{ marginBottom: 8 }}>
        Biblioteki zewnętrzne, które aplikacja zawiera, z ich licencjami. Ten sam plik THIRD_PARTY_NOTICES.md leży w
        folderze zasobów zainstalowanej aplikacji.
      </p>
      <details className="card" onToggle={(e) => openNotices((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Pokaż licencje bibliotek</summary>
        {notices ? (
          <pre className="small" translate="no" style={{ whiteSpace: 'pre-wrap', margin: '12px 0 0' }}>
            {notices}
          </pre>
        ) : (
          <Spinner />
        )}
      </details>
    </div>
  )
}
