/*
 * This component displays repository activity as recent charts and contribution heatmaps.
 * It loads local and connected Git account activity and supports selectable date ranges.
 *
 * Activity on the dashboard: 14 days as bars, 3 months and a year as a GitHub style heatmap. Sources are
 * local commits (all of the user's emails, all branches) and calendars of connected Git accounts. Weekday
 * labels come from Intl in the interface language. A month label sits over the week where the month of its
 * Monday changes, and a truncated first month column must not overlap the next label. Works without
 * localStorage.
 */
import {
  Activity,
  AlertTriangle,
  Flame,
  FolderGit2,
  GitBranch,
  RefreshCw,
  Trophy,
  CalendarDays,
  CalendarRange
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ActivityData, ActivityDay, ActivitySource } from '@shared/types'
import { heatLevel, heatmapWeeks } from '@shared/vcs'
import { api, on } from '../lib/api'
import { plural, shortDay } from '../lib/format'
import { currentLocale, tr } from '../i18n'
import { useApp } from '../store/app'
import { Empty, onActivate, Spinner } from './ui'
import { Segmented } from '@skribly/ui/navigation'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip as Hint } from '@skribly/ui/overlays'

export type ActivityRange = '14d' | '3m' | '1y'
const RANGE_DAYS: Record<ActivityRange, number> = { '14d': 14, '3m': 91, '1y': 371 }
const RANGE_KEY = 'skribly.activity.range'

export function openVcsSettings(): void {
  try {
    localStorage.setItem('skribly.settings', 'vcs')
  } catch {}
  useApp.getState().setView('settings')
}

const fmt = (iso: string, opts: Intl.DateTimeFormatOptions): string => {
  const d = new Date(`${iso}T12:00:00`)
  try {
    return d.toLocaleDateString(currentLocale(), opts)
  } catch {
    return d.toLocaleDateString('pl-PL', opts)
  }
}

export function useActivity() {
  const [data, setData] = useState<ActivityData>()
  const [error, setError] = useState<string>()
  const [range, setRangeState] = useState<ActivityRange>(() => {
    try {
      const saved = localStorage.getItem(RANGE_KEY) as ActivityRange | null
      return saved && saved in RANGE_DAYS ? saved : '1y'
    } catch {
      return '1y'
    }
  })
  const setRange = (r: ActivityRange) => {
    setRangeState(r)
    try {
      localStorage.setItem(RANGE_KEY, r)
    } catch {}
  }
  const load = useCallback(
    (force = false) =>
      api
        .activity(force)
        .then((d) => (setData(d), setError(undefined)))
        .catch((e) => setError((e as Error).message)),
    []
  )
  useEffect(() => {
    void load()
    return on('activity:update', (d) => setData(d))
  }, [load])
  const refresh = () => {
    setData((d) => (d ? { ...d, refreshing: true } : d))
    void load(true)
  }
  return { data, error, range, setRange, refresh }
}

function sourceLabel(sources: ActivitySource[], id: string): string {
  return sources.find((s) => s.id === id)?.label || id
}

function DayTip({ day, sources }: { day: ActivityDay; sources: ActivitySource[] }) {
  const entries = Object.entries(day.counts)
  return (
    <>
      <strong>{fmt(day.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</strong>
      <div>{day.total ? plural(day.total, 'wkład', 'wkłady', 'wkładów') : tr('Brak aktywności')}</div>
      {entries.length > 0 && (
        <div className="heat-tip-sources">
          {entries.map(([id, n]) => (
            <div key={id} className="row" style={{ gap: 6 }}>
              <span className={`heat-dot src-${id === 'local' ? 'local' : 'remote'}`} />
              <span className="grow">{sourceLabel(sources, id)}</span>
              <b>{n}</b>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

const weekday = (i: number) => fmt(`2024-01-0${i + 1}`, { weekday: 'short' })

const CELL = 11
const TIP_ROOM = 160
const GAP = 3
const STEP = CELL + GAP
const LEFT = 30
const TOP = 16

export function Heatmap({ days, sources }: { days: ActivityDay[]; sources: ActivitySource[] }) {
  const weeks = useMemo(() => heatmapWeeks(days), [days])
  const max = useMemo(() => Math.max(1, ...days.map((d) => d.total)), [days])
  const [hover, setHover] = useState<{
    day: ActivityDay
    left: number
    top: number
    align: 'left' | 'center' | 'right'
    below: boolean
  }>()
  const months = useMemo(() => {
    const out: Array<{ i: number; label: string }> = []
    let prev = ''
    weeks.forEach((w, i) => {
      const first = w.find(Boolean)
      const month = first?.date.slice(0, 7) || ''
      if (first && month && month !== prev) out.push({ i, label: fmt(first.date, { month: 'short' }) })
      prev = month
    })
    return out.filter((m, k) => !(k === 0 && out[1] && out[1].i - m.i < 3))
  }, [weeks])
  const width = LEFT + weeks.length * STEP
  const height = TOP + 7 * STEP
  return (
    <div
      className="heatmap-wrap"
      style={{ maxWidth: Math.max(width * 1.35, 360) }}
      onMouseLeave={() => setHover(undefined)}
    >
      <svg
        className="heatmap"
        data-no-i18n
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="img"
        aria-label={tr('Kalendarz aktywności')}
      >
        {months.map((m) => (
          <text key={m.i} x={LEFT + m.i * STEP} y={10} className="heatmap-label">
            {m.label}
          </text>
        ))}
        {[0, 2, 4].map((i) => (
          <text key={i} x={0} y={TOP + i * STEP + CELL - 2} className="heatmap-label">
            {weekday(i)}
          </text>
        ))}
        {weeks.map((w, wi) =>
          w.map((d, di) =>
            d ? (
              <rect
                key={d.date}
                x={LEFT + wi * STEP}
                y={TOP + di * STEP}
                width={CELL}
                height={CELL}
                rx={2.5}
                className={`hc l${heatLevel(d.total, max)} ${hover?.day.date === d.date ? 'on' : ''}`}
                onMouseEnter={(e) => {
                  const cell = e.currentTarget.getBoundingClientRect()
                  const wrapEl = e.currentTarget.closest('.heatmap-wrap')
                  if (!wrapEl) return
                  const wrap = wrapEl.getBoundingClientRect()
                  const x = cell.left - wrap.left + cell.width / 2
                  const below = cell.top < TIP_ROOM
                  setHover({
                    day: d,
                    left: x,
                    top: (below ? cell.bottom : cell.top) - wrap.top,
                    align: x < 120 ? 'left' : x > wrap.width - 120 ? 'right' : 'center',
                    below
                  })
                }}
                role="img"
                aria-label={`${d.date}: ${d.total}`}
              />
            ) : null
          )
        )}
      </svg>
      <div className="heatmap-legend">
        <span>{tr('Mniej')}</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className={`heat-cell l${l}`} />
        ))}
        <span>{tr('Więcej')}</span>
      </div>
      {hover && (
        <div
          className={`heat-tip ${hover.align}${hover.below ? ' below' : ''}`}
          style={{ left: hover.left, top: hover.top }}
        >
          <DayTip day={hover.day} sources={sources} />
        </div>
      )}
    </div>
  )
}

const tooltipStyle = {
  background: 'var(--elev)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  color: 'var(--fg)',
  fontSize: 12,
  padding: '8px 10px',
  boxShadow: 'var(--shadow)'
}

function BarTip({
  active,
  payload,
  sources
}: {
  active?: boolean
  payload?: Array<{ payload?: unknown }>
  sources: ActivitySource[]
}) {
  const day = active && (payload?.[0]?.payload as ActivityDay | undefined)
  return day ? (
    <div style={tooltipStyle} className="heat-tip-inline">
      <DayTip day={day} sources={sources} />
    </div>
  ) : null
}

function Bars({ days, sources }: { days: ActivityDay[]; sources: ActivitySource[] }) {
  return (
    <div style={{ height: 190 }}>
      <ResponsiveContainer>
        <BarChart data={days} margin={{ left: -24, right: 6, top: 6 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={shortDay}
            tick={{ fill: 'var(--muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: 'var(--muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip cursor={{ fill: 'var(--hover)' }} content={<BarTip sources={sources} />} />
          <Bar dataKey="total" fill="var(--accent)" radius={[5, 5, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function Stat({ icon, value, label }: { icon: ReactNode; value: number | string; label: string }) {
  return (
    <div className="activity-stat">
      <span className="activity-stat-icon">{icon}</span>
      <div>
        <div className="activity-stat-value">{value}</div>
        <div className="activity-stat-label">{label}</div>
      </div>
    </div>
  )
}

export function ActivityCard({ activity, accounts }: { activity: ReturnType<typeof useActivity>; accounts?: number }) {
  const { data, error, range, setRange, refresh } = activity
  const days = useMemo(() => (data?.days || []).slice(-RANGE_DAYS[range]), [data, range])
  const inRange = days.reduce((s, d) => s + d.total, 0)
  const failed = (data?.sources || []).filter((s) => s.error)
  const empty = data && !data.days.some((d) => d.total > 0)
  return (
    <div className="card" data-tour="home-activity" style={{ marginBottom: 14 }}>
      <div className="card-title" style={{ flexWrap: 'wrap' }}>
        <Activity size={16} /> <span className="grow">Aktywność w repozytoriach</span>
        {failed.length > 0 && (
          <span className="badge warn" title={failed.map((s) => `${s.label}: ${s.error}`).join('\n')}>
            <AlertTriangle />{' '}
            {plural(failed.length, 'źródło niedostępne', 'źródła niedostępne', 'źródeł niedostępnych')}
          </span>
        )}
        {data && <span className="badge">{plural(inRange, 'wkład', 'wkłady', 'wkładów')}</span>}
        <Segmented<ActivityRange>
          label="Zakres czasu"
          size="sm"
          value={range}
          onChange={setRange}
          options={[
            { value: '14d', label: '14 dni' },
            { value: '3m', label: '3 mies.' },
            { value: '1y', label: 'rok' }
          ]}
        />
        <Hint content="Odśwież — przejrzyj repozytoria i konta ponownie">
          <IconButton
            label="Odśwież aktywność"
            tooltip={false}
            size="sm"
            onPress={refresh}
            isDisabled={data?.refreshing}
          >
            {data?.refreshing ? <Spinner /> : <RefreshCw />}
          </IconButton>
        </Hint>
      </div>
      {!data ? (
        error ? (
          <div className="small" style={{ color: 'var(--danger)' }}>
            {error}
          </div>
        ) : (
          <div className="empty" style={{ minHeight: 190 }}>
            <Spinner />
          </div>
        )
      ) : empty ? (
        <Empty
          icon={<GitBranch />}
          title="Nie widzę jeszcze Twoich commitów"
          text={`Przejrzałem ${data.repos} repozytoriów, szukając commitów autorstwa: ${data.identities.join(', ') || 'brak e-maila w git config'}. Połącz konto GitHub lub GitLab albo wskaż foldery z repozytoriami i swoje adresy e-mail.`}
        >
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            <Button onPress={openVcsSettings}>
              <GitBranch /> Połącz konto Git
            </Button>
            <Button variant="outline" onPress={openVcsSettings}>
              <FolderGit2 /> Foldery i e-maile
            </Button>
          </div>
        </Empty>
      ) : (
        <div className="activity-layout">
          <div style={{ minWidth: 0 }}>
            {range === '14d' ? (
              <Bars days={days} sources={data.sources} />
            ) : (
              <Heatmap days={days} sources={data.sources} />
            )}
            <div className="row wrap tiny muted" style={{ gap: 8, marginTop: 8 }}>
              {data.sources.map((s) => (
                <span key={s.id} className="row" style={{ gap: 4 }} title={s.error || undefined}>
                  <span className={`heat-dot src-${s.kind === 'local' ? 'local' : 'remote'}`} />
                  {s.label}
                  {s.error ? <AlertTriangle size={12} color="var(--warn)" /> : <b>{s.total}</b>}
                </span>
              ))}
              <span className="grow" />
              <span title={data.identities.join('\n')}>
                {plural(data.repos, 'repozytorium', 'repozytoria', 'repozytoriów')} ·{' '}
                {plural(data.identities.length, 'adres e-mail', 'adresy e-mail', 'adresów e-mail')}
              </span>
              {!accounts && (
                <Hint content="GitHub, GitLab, Bitbucket, Gitea, Azure DevOps">
                  <Button variant="ghost" size="sm" onPress={openVcsSettings}>
                    <GitBranch /> Połącz konto Git
                  </Button>
                </Hint>
              )}
            </div>
          </div>
          <div className="activity-stats">
            <Stat icon={<Flame size={15} />} value={data.streak} label={tr('dni z rzędu')} />
            <Stat icon={<Trophy size={15} />} value={data.longestStreak} label={tr('najdłuższa seria')} />
            <Stat icon={<CalendarRange size={15} />} value={data.totalYear} label={tr('w tym roku')} />
            <Stat icon={<CalendarDays size={15} />} value={data.week} label={tr('w tym tygodniu')} />
          </div>
        </div>
      )}
    </div>
  )
}

export function TopReposCard({ activity }: { activity: ReturnType<typeof useActivity> }) {
  const { data, range } = activity
  const { setProject, setView } = useApp()
  const key = range === '14d' ? 'd14' : range === '3m' ? 'm3' : 'y1'
  const repos = (data?.topRepos || [])
    .filter((r) => r[key] > 0)
    .toSorted((a, b) => b[key] - a[key])
    .slice(0, 7)
  const max = Math.max(1, ...repos.map((r) => r[key]))
  return (
    <div className="card">
      <div className="card-title">
        <Trophy size={16} /> <span className="grow">Najaktywniejsze repozytoria</span>
        <span className="badge">{range === '14d' ? '14 dni' : range === '3m' ? '3 mies.' : 'rok'}</span>
      </div>
      {!data ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : repos.length ? (
        <div className="list" role="tree">
          {repos.map((r) => {
            const { projectId } = r
            const open = projectId
              ? () => {
                  setProject(projectId)
                  setView('code')
                }
              : () => void api.revealPath(r.path)
            return (
              <div
                key={r.path}
                className="list-item"
                title={r.path}
                role="treeitem"
                aria-selected={false}
                tabIndex={0}
                onClick={open}
                onKeyDown={onActivate(open)}
              >
                <FolderGit2 size={15} style={{ flex: 'none', color: r.projectId ? 'var(--accent)' : 'var(--muted)' }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="ellipsis">{r.name}</span>
                    {!r.projectId && (
                      <span
                        className="badge"
                        title="Znalezione w folderach z repozytoriami — nie jest projektem Skribly"
                      >
                        folder
                      </span>
                    )}
                  </div>
                  <div className="top-repo-bar">
                    <span style={{ width: `${(r[key] / max) * 100}%` }} />
                  </div>
                </div>
                <span className="meta">{plural(r[key], 'commit', 'commity', 'commitów')}</span>
              </div>
            )
          })}
        </div>
      ) : (
        <Empty
          icon={<FolderGit2 />}
          title="Brak commitów w tym okresie"
          text="Liczę Twoje commity ze wszystkich gałęzi projektów i repozytoriów z wybranych folderów."
        />
      )}
    </div>
  )
}
