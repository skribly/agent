/*
 * This component presents project audit findings for security, accessibility, and search quality.
 * The renderer uses it to run audits and inspect their reported findings. The visual regression tab lives in
 * components/VisualRegression.tsx. A fourth tab takes a grouped production error, shows a suspected commit range, and
 * can start an agent or a draft pull request; nothing is merged.
 */

import { Accessibility, Bot, Bug, ExternalLink, FileCode2, GitCompare, Play, Search, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import type { AgentId, AuditFinding, AuditKind, AuditReport, Severity } from '@shared/types'
import { AgentAvatar, Empty, Modal, SeverityBadge, Spinner } from '../components/ui'
import { VisualRegression } from '../components/VisualRegression'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { mayHandOver } from '../store/hand-over'
import { Button } from '@skribly/ui/actions'
import { Checkbox, Input } from '@skribly/ui/forms'
import { Segmented } from '@skribly/ui/navigation'
import { ProductionErrorPanel } from '../components/ProductionErrorPanel'

type AuditTab = AuditKind | 'visual' | 'prod-errors'

const TABS: Array<{ id: Exclude<AuditTab, 'prod-errors'>; label: string; icon: React.ReactNode; text: string }> = [
  {
    id: 'security',
    label: 'Bezpieczeństwo',
    icon: <ShieldCheck />,
    text: 'Sekrety w kodzie, ryzykowne wzorce (eval, SQL ze sklejania, wyłączona weryfikacja TLS…) i znane podatności zależności z bazy OSV.dev dla npm, PyPI i Composera.'
  },
  {
    id: 'wcag',
    label: 'Dostępność (WCAG)',
    icon: <Accessibility />,
    text: 'axe-core na żywej stronie: kontrast, etykiety, nagłówki, ARIA, obsługa klawiaturą — według WCAG 2.2 A/AA.'
  },
  {
    id: 'seo',
    label: 'SEO',
    icon: <Search />,
    text: 'Tytuł, opis, nagłówki, canonical, Open Graph, dane strukturalne, obrazy bez alt, robots.txt, sitemap i niedziałające linki.'
  },
  {
    id: 'visual',
    label: 'Regresja wizualna',
    icon: <GitCompare />,
    text: 'Zrzuty kluczowych stron przed wydaniem i po nim, porównane piksel po pikselu.'
  }
]

const SEV_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

function Score({ value }: { value: number }) {
  const color = value >= 90 ? 'var(--ok)' : value >= 60 ? 'var(--warn)' : 'var(--danger)'
  const r = 30
  const c = 2 * Math.PI * r
  return (
    <svg width="80" height="80" viewBox="0 0 80 80" aria-label={`Wynik ${value} na 100`}>
      <circle cx="40" cy="40" r={r} fill="none" stroke="var(--hover)" strokeWidth="7" />
      <circle
        cx="40"
        cy="40"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${(value / 100) * c} ${c}`}
        transform="rotate(-90 40 40)"
        style={{ transition: 'stroke-dasharray .6s' }}
      />
      <text x="40" y="46" textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--fg)">
        {value}
      </text>
    </svg>
  )
}

function SendToAgent({ report, ids, onClose }: { report: AuditReport; ids: string[]; onClose: () => void }) {
  const { agents, terminals, projectId, projects, refreshTerminals, set, settings } = useApp()
  const installed = agents.filter((a) => a.installed)
  const [target, setTarget] = useState<string>(
    `new:${installed.find((a) => a.id === settings?.defaultAgent)?.id || installed[0]?.id || 'claude'}`
  )
  const live = terminals.filter((t) => t.status !== 'exited' && t.kind !== 'shell')
  const go = async () => {
    const prompt = await attempt(() => api.auditToPrompt(report, ids))
    if (!prompt || !(await mayHandOver(prompt))) return
    await attempt(async () => {
      if (target.startsWith('new:')) {
        const project = projects.find((p) => p.id === projectId)
        if (!project) throw new Error('Wybierz projekt.')
        const t = await api.termCreate({
          kind: target.slice(4) as AgentId,
          cwd: project.path,
          projectId: project.id,
          title: `Poprawki: ${report.kind}`,
          prompt
        })
        await refreshTerminals()
        set({ view: 'agents', focusTerminal: t.id })
      } else {
        await api.termBroadcast([target], prompt)
        set({ view: 'agents', focusTerminal: target })
      }
      onClose()
    }, `Wysłano ${ids.length} znalezisk do agenta.`)
  }
  return (
    <Modal
      title={`Popraw ${ids.length} znalezisk`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button onPress={() => void go()}>
            <Bot /> Wyślij
          </Button>
        </>
      }
    >
      <p className="muted">
        Agent dostanie zwięzłą listę: reguła, plik i linia albo selektor, opis i sugerowana poprawka — bez całego
        raportu, żeby nie tracić tokenów.
      </p>
      <div className="list">
        {installed.map((a) => (
          <label key={a.id} className={`list-item ${target === `new:${a.id}` ? 'active' : ''}`}>
            <input
              type="radio"
              name="t"
              checked={target === `new:${a.id}`}
              onChange={() => setTarget(`new:${a.id}`)}
              hidden
            />
            <AgentAvatar id={a.id} /> Nowa sesja: {a.name}
          </label>
        ))}
        {live.map((t) => (
          <label key={t.id} className={`list-item ${target === t.id ? 'active' : ''}`}>
            <input type="radio" name="t" checked={target === t.id} onChange={() => setTarget(t.id)} hidden />
            <AgentAvatar id={t.kind} /> Do działającej: {t.title}
          </label>
        ))}
      </div>
    </Modal>
  )
}

export default function Audits() {
  const { projectId, projects, browserUrl } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const [tab, setTab] = useState<AuditTab>('security')
  const [reports, setReports] = useState<Partial<Record<AuditKind, AuditReport>>>({})
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState(project?.config.devUrl || browserUrl || 'http://localhost:5173')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [focus, setFocus] = useState<AuditFinding>()
  const [sev, setSev] = useState<Severity | 'all'>('all')
  const [sending, setSending] = useState(false)
  const report = tab === 'visual' || tab === 'prod-errors' ? undefined : reports[tab]

  const runAudit = () =>
    attempt(async () => {
      setBusy(true)
      setPicked(new Set())
      setFocus(undefined)
      try {
        if (tab === 'visual' || tab === 'prod-errors') return
        const r = tab === 'security' ? await api.auditSecurity(projectId ?? '') : await api.auditWeb(url, tab)
        setReports((all) => ({ ...all, [tab]: r }))
      } finally {
        setBusy(false)
      }
    })

  const findings = (report?.findings || [])
    .filter((f) => sev === 'all' || f.severity === sev)
    .toSorted((a, b) => SEV_ORDER.indexOf(a.severity) - SEV_ORDER.indexOf(b.severity))
  const info = TABS.find((t) => t.id === tab) ?? TABS[0]

  return (
    <div className="view flush">
      <div className="tabs" data-tour="audit-tabs" style={{ alignItems: 'center', padding: '6px 12px' }}>
        <Segmented
          label="Audyty"
          size="sm"
          value={tab}
          onChange={(id) => (setTab(id), setFocus(undefined), setPicked(new Set()))}
          options={[
            ...TABS.map((t) => ({
              value: t.id as AuditTab,
              icon: t.icon,
              label: (
                <>
                  {t.label}{' '}
                  {t.id !== 'visual' && reports[t.id] && (
                    <span className="badge">{reports[t.id]?.findings.length}</span>
                  )}
                </>
              )
            })),
            { value: 'prod-errors' as const, icon: <Bug />, label: <>Błędy produkcyjne</> }
          ]}
        />
      </div>
      {tab === 'prod-errors' ? (
        <ProductionErrorPanel />
      ) : (
        <>
          {tab === 'visual' && (
            <VisualRegression devUrl={project?.config.devUrl || browserUrl || 'http://localhost:5173'} />
          )}
          {tab !== 'visual' && (
            <div className="toolbar" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              {tab === 'security' ? (
                <span className="grow muted small">
                  {project ? (
                    <>
                      Projekt: <strong style={{ color: 'var(--fg)' }}>{project.name}</strong> — {info.text}
                    </>
                  ) : (
                    'Wybierz projekt.'
                  )}
                </span>
              ) : (
                <>
                  <Input
                    className="grow"
                    style={{ fontFamily: 'var(--mono)', maxWidth: 520 }}
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void runAudit()}
                    aria-label="Adres strony"
                  />
                  <span className="muted small grow">{info.text}</span>
                </>
              )}
              <Button isDisabled={busy || (tab === 'security' && !projectId)} onPress={() => void runAudit()}>
                {busy ? <Spinner /> : <Play />} Uruchom audyt
              </Button>
            </div>
          )}

          {tab === 'visual' ? null : !report ? (
            <Empty icon={info.icon} title={info.label} text={busy ? 'Trwa audyt…' : info.text} />
          ) : (
            <div className="split" style={{ gridTemplateColumns: '1fr 380px' }}>
              <div className="pane" style={{ padding: 16 }}>
                <div className="row wrap" style={{ gap: 18, marginBottom: 14 }}>
                  <Score value={report.score} />
                  <div className="col" style={{ gap: 4 }}>
                    <strong>{report.target}</strong>
                    <span className="small muted">
                      {report.findings.length} znalezisk · {(report.durationMs / 1000).toFixed(1)} s
                    </span>
                    <div className="row wrap small muted" style={{ gap: 10 }}>
                      {Object.entries(report.stats).map(([k, v]) => (
                        <span key={k}>
                          {k}: <strong style={{ color: 'var(--fg)' }}>{v}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="grow" />
                  <Segmented
                    label="Ważność"
                    size="sm"
                    value={sev}
                    onChange={setSev}
                    options={[
                      { value: 'all' as const, label: 'Wszystkie' },
                      ...SEV_ORDER.filter((s) => report.findings.some((f) => f.severity === s)).map((s) => ({
                        value: s,
                        label: (
                          <>
                            {report.findings.filter((f) => f.severity === s).length} <SeverityBadge severity={s} />
                          </>
                        )
                      }))
                    ]}
                  />
                  <Button isDisabled={!picked.size} onPress={() => setSending(true)}>
                    <Bot /> Popraw z agentem ({picked.size})
                  </Button>
                </div>
                {findings.length ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: 28 }}>
                          <Checkbox
                            className="check-bare"
                            aria-label="Zaznacz wszystkie"
                            isSelected={picked.size === findings.length}
                            onChange={(on) => setPicked(on ? new Set(findings.map((f) => f.id)) : new Set())}
                          >
                            {null}
                          </Checkbox>
                        </th>
                        <th style={{ width: 96 }}>Ważność</th>
                        <th>Problem</th>
                        <th>Miejsce</th>
                      </tr>
                    </thead>
                    <tbody>
                      {findings.map((f) => (
                        <tr
                          key={f.id}
                          className={focus?.id === f.id ? 'selected' : ''}
                          onClick={() => setFocus(f)}
                          style={{ cursor: 'pointer' }}
                        >
                          <td onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              className="check-bare"
                              aria-label="Zaznacz"
                              isSelected={picked.has(f.id)}
                              onChange={(on) =>
                                setPicked((p) => {
                                  const n = new Set(p)
                                  if (on) n.add(f.id)
                                  else n.delete(f.id)
                                  return n
                                })
                              }
                            >
                              {null}
                            </Checkbox>
                          </td>
                          <td>
                            <SeverityBadge severity={f.severity} />
                          </td>
                          <td>
                            <div>{f.title}</div>
                            <code className="tiny muted">{f.rule}</code>
                          </td>
                          <td className="small" style={{ fontFamily: 'var(--mono)', wordBreak: 'break-all' }}>
                            {f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : f.target}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <Empty icon={<ShieldCheck />} title="Czysto" text="Brak znalezisk w tym filtrze." />
                )}
              </div>
              <div className="pane" style={{ borderInlineStart: '1px solid var(--border)', padding: 16 }}>
                {focus ? (
                  <div className="col" style={{ gap: 10 }}>
                    <div className="row">
                      <SeverityBadge severity={focus.severity} /> <code className="small muted">{focus.rule}</code>
                    </div>
                    <h3>{focus.title}</h3>
                    <p style={{ lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{focus.detail}</p>
                    {focus.fix && (
                      <div className="card flat">
                        <div className="small muted" style={{ marginBottom: 4 }}>
                          Poprawka
                        </div>
                        <div style={{ whiteSpace: 'pre-wrap' }}>{focus.fix}</div>
                      </div>
                    )}
                    {focus.target && <div className="output-box">{focus.target}</div>}
                    <div className="row wrap">
                      {focus.file && project && (
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() => void api.openInEditor(`${project.path}/${focus.file}`)}
                        >
                          <FileCode2 /> Otwórz plik
                        </Button>
                      )}
                      {focus.help && /^https?:/.test(focus.help) && (
                        <Button variant="outline" size="sm" onPress={() => void api.openExternal(focus.help ?? '')}>
                          <ExternalLink /> Dokumentacja
                        </Button>
                      )}
                      <Button size="sm" onPress={() => (setPicked(new Set([focus.id])), setSending(true))}>
                        <Bot /> Popraw to
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="muted small">
                    Kliknij znalezisko, żeby zobaczyć szczegóły i poprawkę. Zaznacz kilka i wyślij je jednym poleceniem
                    do nowego albo działającego agenta.
                  </p>
                )}
              </div>
            </div>
          )}
          {sending && report && <SendToAgent report={report} ids={[...picked]} onClose={() => setSending(false)} />}
        </>
      )}
    </div>
  )
}
