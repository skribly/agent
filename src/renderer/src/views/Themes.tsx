/*
 * This component displays built-in and imported themes with preview and selection controls.
 * The renderer uses it to browse, install, apply, and manage application themes.
 *
 * The editor sketch is a sidebar and a few code lines in the theme colors. Saves are delayed, so dragging a
 * slider does not save the settings on every pixel. The built-in themes are the @skribly/ui themes; an imported theme
 * is an optional layer above them, off until the person turns it on or picks one. Below 48rem (the kit's breakpoint)
 * the overview cards and each section of theme cards are a kit SwipeRow, one card at a time with a swipe or the
 * previous and next buttons; from 48rem up they keep their grids.
 */

import {
  Check,
  Contrast,
  Download,
  ExternalLink,
  Monitor,
  Moon,
  Package,
  Palette,
  Puzzle,
  RefreshCw,
  Search,
  Store,
  Sun,
  Type
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BUILTIN_THEME_IDS, isBuiltinThemeId, resolveTheme } from '@shared/themes'
import type { InstalledExtension, MarketExtension, Settings, ThemeChoice, ThemeInfo, ThemeSource } from '@shared/types'
import { Choice, Empty, Spinner } from '../components/ui'
import { Segmented } from '@skribly/ui/navigation'
import { api } from '../lib/api'
import { plural, tokens } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Checkbox, Input, Switch } from '@skribly/ui/forms'
import { SwipeRow } from '@skribly/ui/surfaces'
import { tr } from '../i18n'
import { cardPosition } from '../components/CardGrid'
import { useNarrow } from '../lib/narrow'

type Tab = 'themes' | 'market' | 'editors'
type Editor = 'vscode' | 'cursor' | 'windsurf'

const SOURCE: Record<ThemeSource, string> = {
  builtin: 'Wbudowany',
  vscode: 'VS Code',
  cursor: 'Cursor',
  windsurf: 'Windsurf',
  vscodium: 'VSCodium',
  downloaded: 'Pobrany'
}
const EDITOR: Record<InstalledExtension['editor'], string> = {
  vscode: 'VS Code',
  cursor: 'Cursor',
  windsurf: 'Windsurf',
  vscodium: 'VSCodium'
}
const FALLBACK = {
  light: { bg: '#ffffff', side: '#f3f3f3', fg: '#1f1f1f', accent: '#005fb8' },
  dark: { bg: '#1f1f1f', side: '#181818', fg: '#cccccc', accent: '#0078d4' }
}
const SUGGESTED = [
  { id: 'dracula-theme.theme-dracula', label: 'Dracula' },
  { id: 'zhuangtongfa.material-theme', label: 'One Dark Pro' },
  { id: 'GitHub.github-vscode-theme', label: 'GitHub Theme' },
  { id: 'Catppuccin.catppuccin-vsc', label: 'Catppuccin' },
  { id: 'enkia.tokyo-night', label: 'Tokyo Night' }
]
const LIMIT = 12

const LINES: Array<Array<[number, 'a' | 'f' | 'm']>> = [
  [
    [24, 'a'],
    [40, 'f']
  ],
  [
    [10, 'm'],
    [30, 'f'],
    [20, 'a']
  ],
  [
    [10, 'm'],
    [52, 'f']
  ],
  [
    [30, 'a'],
    [22, 'f']
  ]
]

function Swatch({ theme, height = 86 }: { theme?: ThemeInfo; height?: number }) {
  const p = theme?.preview || FALLBACK[theme?.type === 'light' ? 'light' : 'dark']
  const color = (k: 'a' | 'f' | 'm') => (k === 'a' ? p.accent : p.fg)
  return (
    <div className="theme-swatch" style={{ background: p.bg, height }}>
      <div
        className="s1"
        style={{ background: p.side, display: 'flex', flexDirection: 'column', gap: 5, padding: '10px 6px' }}
      >
        <div style={{ height: 8, borderRadius: 3, background: p.accent }} />
        <div style={{ height: 8, borderRadius: 3, background: p.fg, opacity: 0.25 }} />
        <div style={{ height: 8, borderRadius: 3, background: p.fg, opacity: 0.25 }} />
      </div>
      <div className="s2" style={{ overflow: 'hidden' }}>
        {LINES.map((line) => (
          <div key={line.map(([w, k]) => `${w}${k}`).join('|')} style={{ display: 'flex', gap: 4 }}>
            {line.map(([w, k]) => (
              <span
                key={`${w}${k}`}
                className="line"
                style={{ width: `${w}%`, background: color(k), opacity: k === 'm' ? 0.18 : k === 'f' ? 0.7 : 1 }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function ThemeCard({ theme, on, onPick }: { theme: ThemeInfo; on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      className={`theme-card ${on ? 'on' : ''}`}
      style={{ display: 'block', width: '100%', padding: 0, textAlign: 'start' }}
      aria-pressed={on}
      title={theme.extension || theme.label}
      onClick={onPick}
    >
      <Swatch theme={theme} />
      <div className="theme-meta">
        <span className="grow ellipsis" style={{ fontWeight: 550 }}>
          {theme.label}
        </span>
        {theme.type === 'hc' && <span className="badge">kontrast</span>}
        {on ? (
          <span className="badge accent">
            <Check /> wybrany
          </span>
        ) : (
          <span className="badge">{SOURCE[theme.source]}</span>
        )}
      </div>
    </button>
  )
}

function Section({
  title,
  icon,
  themes,
  active,
  now,
  onPick,
  tour
}: {
  title: string
  icon: ReactNode
  themes: ThemeInfo[]
  active?: string
  now: boolean
  onPick: (t: ThemeInfo) => void
  tour?: string
}) {
  const [all, setAll] = useState(false)
  let shown = all ? themes : themes.slice(0, LIMIT)
  const current = themes.find((t) => t.id === active)
  if (current && !shown.includes(current)) shown = [current, ...shown.slice(0, LIMIT - 1)]
  const narrow = useNarrow()
  const cards = shown.map((t) => <ThemeCard key={t.id} theme={t} on={t.id === active} onPick={() => onPick(t)} />)
  return (
    <section style={{ marginBottom: 22 }}>
      <div className="row" style={{ marginBottom: 10 }}>
        {icon}
        <h3>{title}</h3>
        <span className="muted small">{plural(themes.length, 'motyw', 'motywy', 'motywów')}</span>
        {now && <span className="badge accent">używany teraz</span>}
        <span className="grow" />
        {themes.length > LIMIT && (
          <Button variant="ghost" size="sm" onPress={() => setAll(!all)}>
            {all ? 'Pokaż mniej' : `Pokaż wszystkie (${themes.length})`}
          </Button>
        )}
      </div>
      {themes.length && narrow ? (
        <div data-tour={tour}>
          <SwipeRow
            className="theme-swipe"
            label={`${tr('Motywy')}: ${tr(title)}`}
            previousLabel={tr('Poprzedni motyw')}
            nextLabel={tr('Następny motyw')}
            hint={tr('Przesuń w bok, aby zobaczyć więcej')}
            positionLabel={cardPosition}
          >
            {cards}
          </SwipeRow>
        </div>
      ) : themes.length ? (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }} data-tour={tour}>
          {cards}
        </div>
      ) : (
        <p className="muted small" data-tour={tour}>
          Żaden motyw nie pasuje do filtra.
        </p>
      )}
    </section>
  )
}

function Current({ label, icon, theme, now }: { label: string; icon: ReactNode; theme?: ThemeInfo; now: boolean }) {
  return (
    <div className="card row" style={{ gap: 12, padding: 12 }}>
      <div style={{ width: 96, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border)', flex: 'none' }}>
        <Swatch theme={theme} height={58} />
      </div>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row small muted" style={{ gap: 5 }}>
          {icon} {label} {now && <span className="badge accent">teraz</span>}
        </div>
        <strong className="ellipsis" style={{ display: 'block', marginTop: 2 }}>
          {theme?.label || '—'}
        </strong>
        <span className="tiny muted">{theme ? SOURCE[theme.source] : ''}</span>
      </div>
    </div>
  )
}

const sameId = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

function Market({
  themes,
  onInstalled,
  onPick
}: {
  themes: ThemeInfo[]
  onInstalled: () => Promise<void>
  onPick: (t: ThemeInfo) => void
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<MarketExtension[]>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string>()
  const [fresh, setFresh] = useState<Record<string, ThemeInfo[]>>({})

  const search = useCallback(async (q: string) => {
    setLoading(true)
    setError('')
    try {
      setResults(await api.marketSearch(q.trim() || 'theme'))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void search('')
  }, [search])

  const install = (ext: MarketExtension) =>
    attempt(async () => {
      setBusy(ext.id)
      try {
        const got = await api.marketInstallTheme(ext)
        setFresh((f) => ({ ...f, [ext.id]: got }))
        await onInstalled()
        useApp
          .getState()
          .toast(
            got.length ? 'ok' : 'info',
            got.length
              ? `Pobrano ${plural(got.length, 'motyw', 'motywy', 'motywów')} z „${ext.displayName}”. Kliknij nazwę na karcie, żeby go użyć.`
              : `„${ext.displayName}” nie zawiera motywów kolorów.`
          )
      } finally {
        setBusy(undefined)
      }
    })

  return (
    <>
      <div className="toolbar" style={{ marginBottom: 14 }}>
        <div className="row" style={{ width: 380 }}>
          <Search size={14} color="var(--muted)" />
          <Input
            className="grow"
            placeholder="Szukaj w Open VSX, np. dracula, nord, github"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void search(query)}
          />
        </div>
        <Button variant="outline" onPress={() => void search(query)} isDisabled={loading}>
          {loading ? <Spinner /> : <Search />} Szukaj
        </Button>
        <span className="small muted grow">
          Open VSX to otwarty rejestr rozszerzeń, z którego korzystają Cursor, Windsurf i VSCodium. Skribly pobiera z
          paczki tylko pliki motywów.
        </span>
      </div>
      {error && (
        <div className="card flat small" style={{ color: 'var(--danger)', marginBottom: 12 }}>
          {error}
        </div>
      )}
      {!results && loading ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : results && !results.length ? (
        <Empty
          icon={<Store />}
          title="Brak wyników"
          text={`Open VSX nie zwrócił motywów dla „${query}”. Spróbuj krótszej nazwy.`}
        />
      ) : (
        <div className="grid cols-3">
          {(results || []).map((ext) => {
            const downloaded =
              fresh[ext.id] || themes.filter((t) => t.source === 'downloaded' && sameId(t.extension, ext.id))
            const local = themes.find((t) => t.source !== 'downloaded' && sameId(t.extension, ext.id))
            return (
              <div key={ext.id} className="card col" style={{ gap: 10 }}>
                <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                  {ext.icon ? (
                    <img
                      src={ext.icon}
                      alt=""
                      width={40}
                      height={40}
                      style={{ borderRadius: 8, flex: 'none', objectFit: 'contain' }}
                    />
                  ) : (
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 8,
                        flex: 'none',
                        display: 'grid',
                        placeItems: 'center',
                        background: 'var(--accent-soft)',
                        color: 'var(--accent)'
                      }}
                    >
                      <Package size={18} />
                    </div>
                  )}
                  <div className="grow" style={{ minWidth: 0 }}>
                    <strong className="ellipsis" style={{ display: 'block' }}>
                      {ext.displayName}
                    </strong>
                    <div className="tiny muted ellipsis">
                      {ext.namespace} · v{ext.version}
                    </div>
                  </div>
                  <span className="badge" title={`${ext.downloads} pobrań`}>
                    <Download /> {tokens(ext.downloads)}
                  </span>
                </div>
                <div className="small muted clamp-2" style={{ lineHeight: 1.5, minHeight: 36 }}>
                  {ext.description || 'Brak opisu.'}
                </div>
                {downloaded.length > 0 && (
                  <div className="row wrap" style={{ gap: 4 }}>
                    {downloaded.map((t) => (
                      <Tooltip key={t.id} content="Użyj tego motywu">
                        <Button variant="outline" size="sm" onPress={() => onPick(t)}>
                          {t.type === 'light' ? <Sun /> : <Moon />} {t.label}
                        </Button>
                      </Tooltip>
                    ))}
                  </div>
                )}
                <div className="row" style={{ marginTop: 'auto' }}>
                  {downloaded.length ? (
                    <span className="badge ok">
                      <Check /> pobrany
                    </span>
                  ) : local ? (
                    <span className="badge info">jest w {SOURCE[local.source]}</span>
                  ) : null}
                  <span className="grow" />
                  <IconButton
                    label="Strona w Open VSX"
                    size="sm"

                    onPress={() => void api.openExternal(`https://open-vsx.org/extension/${ext.namespace}/${ext.name}`)}
                  >
                    <ExternalLink />
                  </IconButton>
                  <Button
                    variant={downloaded.length ? 'outline' : 'primary'}
                    size="sm"
                    isDisabled={!!busy || !ext.download}
                    onPress={() => void install(ext)}
                  >
                    {busy === ext.id ? <Spinner /> : <Download />}{' '}
                    {downloaded.length ? 'Pobierz ponownie' : 'Pobierz motyw'}
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

function Editors({ onChanged }: { onChanged: () => Promise<void> }) {
  const preferred = useApp((s) => s.settings?.editor)
  const [list, setList] = useState<InstalledExtension[]>()
  const [query, setQuery] = useState('')
  const [onlyThemes, setOnlyThemes] = useState(true)
  const [id, setId] = useState('')
  const [editor, setEditor] = useState<Editor>(preferred && preferred !== 'none' ? preferred : 'vscode')
  const [busy, setBusy] = useState(false)
  const [output, setOutput] = useState('')

  const load = useCallback(() => api.extensionsInstalled().then(setList), [])
  useEffect(() => {
    void load().catch(() => setList([]))
  }, [load])

  const valid = /^[\w-]+\.[\w.-]+$/.test(id.trim())
  const install = () => {
    const ext = id.trim()
    return attempt(async () => {
      setBusy(true)
      setOutput('')
      try {
        setOutput(await api.extensionInstallInEditor(ext, editor))
        await Promise.all([load(), onChanged()])
      } finally {
        setBusy(false)
      }
    }, `Zainstalowano ${ext} w ${EDITOR[editor]}. Jego motywy są już na liście.`)
  }

  const shown = (list || []).filter(
    (e) => (!onlyThemes || e.themes > 0) && (!query || `${e.name} ${e.id}`.toLowerCase().includes(query.toLowerCase()))
  )

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="card flat row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <Puzzle size={18} color="var(--accent)" style={{ flex: 'none', marginTop: 2 }} />
        <p className="small" style={{ lineHeight: 1.6 }}>
          Skribly czyta motywy prosto z Twoich edytorów — rozszerzeń w <code>~/.vscode/extensions</code>,{' '}
          <code>~/.cursor/extensions</code>, <code>~/.windsurf/extensions</code> i <code>~/.vscode-oss/extensions</code>{' '}
          oraz motywów wbudowanych w same aplikacje. Dzięki temu wygląda jak Twój edytor: te same kolory interfejsu,
          składni w podglądzie kodu i terminala. Rozszerzenie zainstalowane poniżej trafia do wybranego edytora, a jego
          motywy od razu pojawiają się w zakładce Motywy.
        </p>
      </div>

      <div className="card col" style={{ gap: 10 }}>
        <div className="card-title" style={{ marginBottom: 0 }}>
          <Download size={16} /> Zainstaluj rozszerzenie w edytorze
        </div>
        <div className="row wrap">
          <Input
            className="grow"
            style={{ fontFamily: 'var(--mono)', minWidth: 260 }}
            placeholder="wydawca.nazwa, np. dracula-theme.theme-dracula"
            value={id}
            onChange={(e) => setId(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && valid && !busy && void install()}
            aria-label="Identyfikator rozszerzenia"
            spellCheck={false}
          />
          <Choice
            label="Edytor"
            value={editor}
            onChange={(value: Editor) => setEditor(value)}
            options={[
              { value: 'vscode', label: 'VS Code' },
              { value: 'cursor', label: 'Cursor' },
              { value: 'windsurf', label: 'Windsurf' }
            ]}
          />
          <Button isDisabled={!valid || busy} onPress={() => void install()}>
            {busy ? <Spinner /> : <Download />} Zainstaluj
          </Button>
        </div>
        <div className="row wrap small muted" style={{ gap: 4 }}>
          Popularne:
          {SUGGESTED.map((s) => (
            <Tooltip key={s.id} content={s.id}>
              <Button variant="ghost" size="sm" onPress={() => setId(s.id)}>
                {s.label}
              </Button>
            </Tooltip>
          ))}
        </div>
        <span className="tiny muted">
          Identyfikator znajdziesz na stronie rozszerzenia (Marketplace albo Open VSX). Instalacja używa polecenia
          edytora (<code>code</code>, <code>cursor</code>, <code>windsurf</code>) — w PATH albo w standardowym katalogu
          aplikacji.
        </span>
        {output && <div className="output-box">{output}</div>}
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="toolbar" style={{ padding: '10px 12px', borderBottom: '1px solid var(--border)' }}>
          <strong className="grow">
            Rozszerzenia w edytorach {list && <span className="muted small">({shown.length})</span>}
          </strong>
          <div className="row" style={{ width: 240 }}>
            <Search size={14} color="var(--muted)" />
            <Input className="grow" placeholder="Filtruj" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <Checkbox className="small" isSelected={onlyThemes} onChange={setOnlyThemes}>
            Tylko z motywami
          </Checkbox>
          <IconButton label="Odśwież" size="sm" onPress={() => void attempt(load)}>
            <RefreshCw />
          </IconButton>
        </div>
        {!list ? (
          <div className="empty">
            <Spinner />
          </div>
        ) : shown.length ? (
          <div style={{ maxHeight: 460, overflow: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Rozszerzenie</th>
                  <th style={{ width: 110 }}>Wersja</th>
                  <th style={{ width: 120 }}>Edytor</th>
                  <th style={{ width: 90 }}>Motywy</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={`${e.editor}:${e.id}`}>
                    <td>
                      <div className="ellipsis">{e.name}</div>
                      <code className="tiny muted">{e.id}</code>
                    </td>
                    <td className="small muted">{e.version}</td>
                    <td>
                      <span className="badge">{EDITOR[e.editor]}</span>
                    </td>
                    <td>
                      {e.themes > 0 ? (
                        <span className="badge accent">
                          <Palette /> {e.themes}
                        </span>
                      ) : (
                        <span className="muted small">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            icon={<Puzzle />}
            title={list.length ? 'Nic nie pasuje do filtra' : 'Nie znaleziono edytorów'}
            text={
              list.length
                ? 'Wyłącz „Tylko z motywami” albo zmień wyszukiwanie.'
                : 'Skribly nie znalazło rozszerzeń VS Code, Cursora, Windsurfa ani VSCodium. Motywy wbudowane i pobrane z Open VSX działają bez edytora.'
            }
          />
        )}
      </div>
    </div>
  )
}

export default function Themes() {
  const { settings, systemDark, systemContrast, saveSettings, toast } = useApp()
  const [themes, setThemes] = useState<ThemeInfo[]>()
  const [tab, setTab] = useState<Tab>('themes')
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<ThemeSource | 'all'>('all')
  const [loading, setLoading] = useState(false)
  const [size, setSize] = useState(settings?.fontSize ?? 13)
  const narrow = useNarrow()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setThemes(await api.themesList())
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void attempt(load)
  }, [load])

  const fontSize = settings?.fontSize
  useEffect(() => {
    if (fontSize !== undefined) setSize(fontSize)
  }, [fontSize])
  useEffect(() => {
    if (fontSize === undefined || size === fontSize) return
    const t = setTimeout(() => void attempt(() => saveSettings({ fontSize: size })), 150)
    return () => clearTimeout(t)
  }, [size, fontSize, saveSettings])

  const all = useMemo(() => themes || [], [themes])
  const sources = useMemo(
    () => (Object.keys(SOURCE) as ThemeSource[]).filter((s) => all.some((t) => t.source === s)),
    [all]
  )
  const filtered = all.filter(
    (t) =>
      (source === 'all' || t.source === source) &&
      (!query || `${t.label} ${t.extension || ''}`.toLowerCase().includes(query.toLowerCase()))
  )

  if (!settings)
    return (
      <div className="view">
        <div className="empty">
          <Spinner />
        </div>
      </div>
    )

  const resolved = resolveTheme(settings.theme, systemDark, systemContrast)
  const darkNow = resolved !== 'light'
  const activeLight = settings.customThemes ? settings.lightTheme : BUILTIN_THEME_IDS.light
  const activeDark =
    resolved === 'contrast' && !(settings.customThemes && !isBuiltinThemeId(settings.darkTheme))
      ? BUILTIN_THEME_IDS.contrast
      : settings.customThemes
        ? settings.darkTheme
        : BUILTIN_THEME_IDS.dark
  const pick = (t: ThemeInfo) => {
    if (t.id === BUILTIN_THEME_IDS.contrast) return void attempt(() => saveSettings({ theme: 'contrast' }))
    const dark = t.type !== 'light'
    const patch: Partial<Settings> = dark ? { darkTheme: t.id } : { lightTheme: t.id }
    if (!isBuiltinThemeId(t.id)) patch.customThemes = true
    if (settings.theme !== 'system') patch.theme = dark ? 'dark' : 'light'
    else if (dark !== systemDark)
      toast(
        'info',
        `„${t.label}” będzie motywem ${dark ? 'nocnym' : 'dziennym'} — pojawi się, gdy system przełączy się na tryb ${dark ? 'ciemny' : 'jasny'}.`
      )
    void attempt(() => saveSettings(patch))
  }

  const overview = [
    <Current
      key="day"
      label="Motyw dzienny"
      icon={<Sun size={13} />}
      theme={all.find((t) => t.id === activeLight)}
      now={!darkNow}
    />,
    <Current
      key="night"
      label="Motyw nocny"
      icon={<Moon size={13} />}
      theme={all.find((t) => t.id === activeDark)}
      now={darkNow}
    />,
    <div key="size" className="card col" style={{ padding: 12, gap: 6, justifyContent: 'center' }}>
      <div className="row small muted" style={{ gap: 5 }}>
        <Type size={13} /> Rozmiar tekstu
        <span className="grow" />
        <strong style={{ color: 'var(--fg)' }}>{size} px</strong>
      </div>
      <input
        type="range"
        className="range"
        min={12}
        max={16}
        step={1}
        value={size}
        onChange={(e) => setSize(Number(e.target.value))}
        aria-label="Rozmiar tekstu"
      />
      <div className="row tiny muted">
        <span>12 · zwarty</span>
        <span className="grow" />
        <span>16 · duży</span>
      </div>
    </div>
  ]
  return (
    <div className="view">
      <div className="view-head">
        <div className="titles">
          <h1>Wygląd</h1>
          <p>
            Motywy z Twojego VS Code, Cursora, Windsurfa i VSCodium, wbudowane motywy Skribly i tysiące kolejnych z Open
            VSX. Osobno wybierasz motyw dzienny i nocny — w trybie systemowym zmieniają się razem z systemem.
          </p>
        </div>
        <div className="toolbar">
          <Segmented<ThemeChoice>
            label="Tryb motywu"
            size="sm"
            value={settings.theme}
            onChange={(theme) => void attempt(() => saveSettings({ theme }))}
            options={[
              {
                value: 'system',
                label: (
                  <>
                    <Monitor /> System
                  </>
                )
              },
              {
                value: 'light',
                label: (
                  <>
                    <Sun /> Dzień
                  </>
                )
              },
              {
                value: 'dark',
                label: (
                  <>
                    <Moon /> Noc
                  </>
                )
              },
              {
                value: 'contrast',
                label: (
                  <>
                    <Contrast /> Kontrast
                  </>
                )
              }
            ]}
          />
        </div>
      </div>

      <Switch
        id="setting-customThemes"
        className="card setting setting-toggle"
        style={{ padding: '10px 16px', marginBottom: 14 }}
        labelPosition="start"
        isSelected={settings.customThemes}
        aria-labelledby="custom-themes-title"
        aria-describedby="custom-themes-text"
        onChange={(on) => void attempt(() => saveSettings({ customThemes: on }))}
      >
        <span className="text">
          <strong id="custom-themes-title">Motywy z edytorów i Open VSX</strong>
          <span id="custom-themes-text">
            Wybrany motyw dzienny i nocny zastępuje kolory Skribly. Wyłączone: wbudowane motywy Skribly.
          </span>
        </span>
      </Switch>

      {narrow ? (
        <SwipeRow
          className="theme-swipe theme-overview"
          label={tr('Bieżące motywy i rozmiar tekstu')}
          previousLabel={tr('Poprzednia karta')}
          nextLabel={tr('Następna karta')}
          hint={tr('Przesuń w bok, aby zobaczyć więcej')}
          positionLabel={cardPosition}
        >
          {overview}
        </SwipeRow>
      ) : (
        <div className="grid cols-3" style={{ marginBottom: 18 }}>
          {overview}
        </div>
      )}

      <div className="toolbar" style={{ marginBottom: 16 }}>
        <Segmented<Tab>
          label="Widok"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'themes',
              label: (
                <>
                  <Palette /> Motywy{themes ? ` ${themes.length}` : ''}
                </>
              )
            },
            {
              value: 'market',
              label: (
                <>
                  <Store /> Open VSX
                </>
              )
            },
            {
              value: 'editors',
              label: (
                <>
                  <Puzzle /> Rozszerzenia w edytorach
                </>
              )
            }
          ]}
        />
      </div>

      {tab === 'themes' && (
        <>
          <div className="toolbar" style={{ marginBottom: 16 }}>
            <div className="row" style={{ width: 280 }}>
              <Search size={14} color="var(--muted)" />
              <Input
                className="grow"
                placeholder="Szukaj motywu"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="row wrap" style={{ gap: 4 }}>
              <Button variant={source === 'all' ? 'primary' : 'outline'} size="sm" onPress={() => setSource('all')}>
                Wszystkie
              </Button>
              {sources.map((s) => (
                <Button key={s} variant={source === s ? 'primary' : 'outline'} size="sm" onPress={() => setSource(s)}>
                  {SOURCE[s]} <span style={{ opacity: 0.7 }}>{all.filter((t) => t.source === s).length}</span>
                </Button>
              ))}
            </div>
            <span className="grow" />
            <Tooltip content="Wczytaj ponownie motywy z edytorów">
              <Button
                variant="ghost"
                size="sm"
                onPress={() => void attempt(load, 'Wczytano motywy z edytorów.')}
                isDisabled={loading}
              >
                {loading ? <Spinner /> : <RefreshCw />} Wczytaj ponownie
              </Button>
            </Tooltip>
          </div>
          {!themes ? (
            <div className="empty">
              <Spinner />
            </div>
          ) : (
            <>
              <Section
                title="Dzień"
                icon={<Sun size={16} />}
                themes={filtered.filter((t) => t.type === 'light')}
                active={activeLight}
                now={!darkNow}
                onPick={pick}
                tour="themes-grid"
              />
              <Section
                title="Noc"
                icon={<Moon size={16} />}
                themes={filtered.filter((t) => t.type !== 'light')}
                active={activeDark}
                now={darkNow}
                onPick={pick}
              />
            </>
          )}
        </>
      )}
      {tab === 'market' && <Market themes={all} onInstalled={load} onPick={pick} />}
      {tab === 'editors' && <Editors onChanged={load} />}
    </div>
  )
}
