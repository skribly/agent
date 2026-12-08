/*
 * The "Extend the Agent" view (.docs/adr/0005-extension-runtime-and-review.md): the plugins found in the extensions
 * folder of the data folder and the review page of each. The review shows what the plugin contributes, the problems
 * that keep it from loading, every declared permission in plain words with its own switch, the change since the last
 * enabled state, the plugin's history with a roll back to any commit, the run of its own tests on request (after a
 * warning that names the OS sandbox the run gets, or that there is none on this system, and with that protection named
 * above the result) and its last log lines with every refusal. Nothing runs until the person enables the plugin with
 * the permissions ticked, and the enable sends back the tree id of the reviewed state, so a plugin that changed after
 * the review is refused; disabling is one click, removing asks first and moves the
 * folder to the system trash. An enabled plugin's commands and status items run from here. Its view and settings pages
 * are not frames of this page: the main process lays the plugin's own locked page view over the page area, whose
 * visible rectangle this view reports on every resize and scroll, and hides it while a dialog, menu or list covers
 * the page; a button moves the keyboard focus into the page and Escape brings it back. The profiles button opens the
 * extension profiles of components/ExtensionProfiles.tsx; a rebuild from a profile opens the wish form with the kept
 * prompt (a new build for a missing plugin, a change with the repair brief for one built for another API). The
 * deeper changes button opens the fork path of components/ExtensionFork.tsx, for changes a plugin cannot make.
 */

import {
  FlaskConical,
  GitFork,
  History,
  Layers,
  Pencil,
  Play,
  Power,
  PowerOff,
  Puzzle,
  RefreshCw,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { BuildState } from '@shared/extension-build'
import { repairWish } from '@shared/plugin-compat'
import { rebuildWish, type RebuildStep } from '@shared/plugin-profiles'
import type {
  ExtPluginInfo,
  ExtPluginReview,
  ExtPluginTestRun,
  PluginPageKind,
  PluginPageRect,
  SandboxInfo
} from '@shared/types'
import type { PluginContributions, PluginPermission } from '@shared/plugin-api'
import { Empty, Modal, Spinner } from '../components/ui'
import { api, on as onEvent } from '../lib/api'
import { attempt } from '../store/app'
import { BuildPane, SandboxNote, WishForm, phaseText } from '../components/ExtensionBuild'
import { ExtensionProfiles } from '../components/ExtensionProfiles'
import { ExtensionFork } from '../components/ExtensionFork'
import { Button } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'

const KIND_LABEL: Record<keyof PluginContributions, string> = {
  views: 'Widok',
  commands: 'Polecenie',
  settingsSections: 'Sekcja ustawień',
  taskHooks: 'Reakcja na zadanie',
  trackerHooks: 'Reakcja na tracker',
  pipelineSteps: 'Krok potoku',
  auditRules: 'Reguła audytu',
  statusItems: 'Element stanu',
  languages: 'Język'
}

const EVENT_LABEL: Record<string, string> = {
  started: 'rozpoczęte',
  stageChanged: 'zmiana etapu',
  done: 'ukończone',
  taskChanged: 'zmiana zadania',
  commentAdded: 'nowy komentarz'
}

const same = (a: PluginPermission, b: PluginPermission): boolean => JSON.stringify(a) === JSON.stringify(b)

function PermissionWords({ permission }: { permission: PluginPermission }) {
  if (permission.kind === 'files')
    return (
      <span>
        <span>{permission.write ? 'Czytać i zapisywać pliki w:' : 'Czytać pliki w:'}</span>{' '}
        <code>{permission.paths.join(', ')}</code>
      </span>
    )
  if (permission.kind === 'network')
    return (
      <span>
        <span>Łączyć się przez https z:</span> <code>{permission.hosts.join(', ')}</code>
      </span>
    )
  return (
    <span>
      <span>Uruchamiać programy bez powłoki:</span> <code>{permission.programs.join(', ')}</code>
    </span>
  )
}

function stateOf(plugin: ExtPluginInfo): { text: string; tone: string } {
  if (plugin.incompatible) return { text: 'Wymaga aktualizacji', tone: 'sev-medium' }
  if (!plugin.ok) return { text: 'Ma błędy', tone: 'sev-high' }
  if (plugin.changed) return { text: 'Zmieniona od włączenia', tone: 'sev-medium' }
  if (plugin.enabled) return { text: plugin.running ? 'Włączona, działa' : 'Włączona', tone: 'sev-low' }
  return { text: 'Wyłączona', tone: 'sev-info' }
}

type Item = { id?: string; title?: string; event?: string; code?: string }

const KINDS = Object.keys(KIND_LABEL) as Array<keyof PluginContributions>

const itemsOf = (contributes: PluginContributions, kind: keyof PluginContributions): Item[] => contributes[kind]

const nameOf = (item: Item): string =>
  item.title ?? (item.event ? EVENT_LABEL[item.event] : undefined) ?? item.code ?? item.id ?? ''

function Contributions({ plugin }: { plugin: ExtPluginInfo }) {
  const contributes = plugin.manifest?.contributes
  if (!contributes) return null
  return (
    <ul className="ext-list">
      {KINDS.flatMap((kind) =>
        itemsOf(contributes, kind).map((item) => (
          <li key={`${kind}-${item.id ?? item.event ?? item.code}`}>
            <span>{KIND_LABEL[kind]}:</span> <b>{nameOf(item)}</b>
          </li>
        ))
      )}
    </ul>
  )
}

const OVERLAYS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

function scrollerOf(element: HTMLElement): HTMLElement | undefined {
  for (let at = element.parentElement; at; at = at.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(at).overflowY)) return at
  }
  return undefined
}

function visibleRect(element: HTMLElement, scroller: HTMLElement | undefined): PluginPageRect | null {
  const box = element.getBoundingClientRect()
  const clip = scroller?.getBoundingClientRect()
  const left = Math.max(box.left, clip?.left ?? 0, 0)
  const top = Math.max(box.top, clip?.top ?? 0, 0)
  const right = Math.min(box.right, clip?.right ?? Infinity, window.innerWidth)
  const bottom = Math.min(box.bottom, clip?.bottom ?? Infinity, window.innerHeight)
  return right - left >= 1 && bottom - top >= 1 ? { x: left, y: top, width: right - left, height: bottom - top } : null
}

function PluginPage({
  name,
  kind,
  id,
  title,
  covered
}: {
  name: string
  kind: PluginPageKind
  id: string
  title: string
  covered: boolean
}) {
  const area = useRef<HTMLElement>(null)
  const hidden = useRef(covered)
  const place = useRef<() => void>(() => undefined)

  useEffect(() => {
    const element = area.current
    if (!element) return
    const scroller = scrollerOf(element)
    let frame = 0
    const rect = () => (hidden.current || document.querySelector(OVERLAYS) ? null : visibleRect(element, scroller))
    const send = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => void api.extPluginPageMove(rect()).catch(() => undefined))
    }
    let gone = false
    place.current = send
    void attempt(() => api.extPluginPageShow(name, kind, id, rect())).then(() =>
      gone ? api.extPluginPageClose().catch(() => undefined) : send()
    )
    const resized = new ResizeObserver(send)
    resized.observe(element)
    const overlays = new MutationObserver(send)
    overlays.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', send)
    document.addEventListener('scroll', send, true)
    return () => {
      gone = true
      cancelAnimationFrame(frame)
      resized.disconnect()
      overlays.disconnect()
      window.removeEventListener('resize', send)
      document.removeEventListener('scroll', send, true)
      place.current = () => undefined
      void api.extPluginPageClose().catch(() => undefined)
    }
  }, [name, kind, id])

  useEffect(() => {
    hidden.current = covered
    place.current()
  }, [covered])

  return (
    <div className="ext-page">
      <div className="toolbar wrap">
        <Button
          variant="outline"
          size="sm"
          aria-describedby={`page-hint-${name}`}
          onPress={() => void api.extPluginPageFocus()}
        >
          Przejdź do strony wtyczki
        </Button>
        <span id={`page-hint-${name}`} className="muted">
          Esc wraca do aplikacji.
        </span>
      </div>
      <section ref={area} className="ext-frame" aria-label={title} />
    </div>
  )
}

function Runner({ plugin, covered }: { plugin: ExtPluginInfo; covered: boolean }) {
  const [output, setOutput] = useState<string>()
  const [page, setPage] = useState<{ kind: PluginPageKind; id: string; title: string }>()
  const contributes = plugin.manifest?.contributes
  if (!contributes || !plugin.enabled) return null
  const invoke = async (kind: 'commands' | 'statusItems', id: string) => {
    const value = await attempt(() => api.extPluginInvoke(plugin.name, kind, id))
    if (value !== undefined) setOutput(typeof value === 'string' ? value : JSON.stringify(value, null, 2))
  }
  const open = (kind: PluginPageKind, id: string, title: string) => setPage({ kind, id, title })
  return (
    <section className="ext-section" aria-labelledby={`run-${plugin.name}`}>
      <h3 id={`run-${plugin.name}`}>Użyj wtyczki</h3>
      <div className="toolbar wrap">
        {contributes.commands.map((c) => (
          <Button key={c.id} variant="outline" onPress={() => void invoke('commands', c.id)}>
            <Play /> {c.title}
          </Button>
        ))}
        {contributes.statusItems.map((s) => (
          <Button key={s.id} variant="outline" onPress={() => void invoke('statusItems', s.id)}>
            <RefreshCw /> {s.title}
          </Button>
        ))}
        {contributes.views.map((v) => (
          <Button key={v.id} variant="outline" onPress={() => open('views', v.id, v.title)}>
            {v.title}
          </Button>
        ))}
        {contributes.settingsSections.map((s) => (
          <Button key={s.id} variant="outline" onPress={() => open('settings', s.id, s.title)}>
            {s.title}
          </Button>
        ))}
      </div>
      {output !== undefined && <output className="output-box">{output}</output>}
      {page && (
        <PluginPage
          key={`${page.kind}-${page.id}`}
          name={plugin.name}
          kind={page.kind}
          id={page.id}
          title={page.title}
          covered={covered}
        />
      )}
    </section>
  )
}

function Review({
  plugin,
  onChange,
  onChangeWish
}: {
  plugin: ExtPluginInfo
  onChange: (list: ExtPluginInfo[]) => void
  onChangeWish: (wish?: string) => void
}) {
  const declared = plugin.manifest?.permissions ?? []
  const [ticked, setTicked] = useState<PluginPermission[]>(() =>
    declared.filter((p) => plugin.granted.some((g) => same(g, p)))
  )
  const [review, setReview] = useState<ExtPluginReview>()
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<'remove' | 'test' | { sha: string; subject: string }>()
  const [test, setTest] = useState<ExtPluginTestRun>()
  const [sandbox, setSandbox] = useState<SandboxInfo>()

  const load = useCallback(async () => {
    setReview(await attempt(() => api.extPluginReview(plugin.name)))
  }, [plugin.name])

  useEffect(() => {
    void attempt(() => api.extPluginReview(plugin.name)).then(setReview)
  }, [plugin.name])

  useEffect(() => {
    if (confirm === 'test' && !sandbox) void attempt(() => api.extPluginSandbox()).then(setSandbox)
  }, [confirm, sandbox])

  const act = async (fn: () => Promise<ExtPluginInfo[]>, success: string) => {
    setBusy(true)
    const list = (await attempt(fn, success)) ?? (await attempt(() => api.extPlugins()))
    setBusy(false)
    if (list) onChange(list)
    void load()
  }

  const runTests = async () => {
    setConfirm(undefined)
    setBusy(true)
    setTest(await attempt(() => api.extPluginTest(plugin.name, sandbox)))
    setBusy(false)
  }

  return (
    <article className="card ext-review" aria-labelledby={`review-${plugin.name}`}>
      <header className="ext-review-head">
        <h2 id={`review-${plugin.name}`}>{plugin.manifest?.displayName ?? plugin.name}</h2>
        <span className={`badge ${stateOf(plugin).tone}`}>{stateOf(plugin).text}</span>
      </header>
      {plugin.manifest && (
        <p className="muted">
          <code>
            {plugin.name}@{plugin.manifest.version}
          </code>{' '}
          {plugin.manifest.description}
        </p>
      )}
      {plugin.changed && (
        <p className="ext-note" role="note">
          Pliki wtyczki zmieniły się od włączenia, więc jest wyłączona. Przejrzyj zmiany i włącz ją ponownie.
        </p>
      )}
      {plugin.error && (
        <p className="ext-note" role="note">
          <span>Ostatni błąd:</span> <code>{plugin.error}</code>
        </p>
      )}

      {plugin.incompatible && (
        <div className="ext-note ext-repair" role="note">
          <p>
            <b>Wtyczka jest wyłączona, bo powstała dla innej wersji agenta.</b> <code>{plugin.incompatible}</code>
          </p>
          <p>
            Twój agent może ją zaktualizować pod tym samym strażnikiem. Zmiana trafi do przeglądu, zanim cokolwiek się
            włączy.
          </p>
          <Button onPress={() => onChangeWish(repairWish(plugin.incompatible ?? ''))}>
            <RefreshCw /> Zaktualizuj dla tej wersji
          </Button>
        </div>
      )}
      {plugin.hidden && plugin.hidden.length > 0 && (
        <p className="ext-note" role="note">
          <span>Ukryte, bo aplikacja ma wbudowany element o tym identyfikatorze:</span>{' '}
          <code>{plugin.hidden.join(', ')}</code>
        </p>
      )}

      {plugin.problems.length > 0 && (
        <section className="ext-section" aria-labelledby={`problems-${plugin.name}`}>
          <h3 id={`problems-${plugin.name}`}>Co trzeba poprawić</h3>
          <ul className="ext-list">
            {plugin.problems.map((p) => (
              <li key={p}>
                <code>{p}</code>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="ext-section" aria-labelledby={`adds-${plugin.name}`}>
        <h3 id={`adds-${plugin.name}`}>Co dodaje</h3>
        <Contributions plugin={plugin} />
      </section>

      <section className="ext-section" aria-labelledby={`perm-${plugin.name}`}>
        <h3 id={`perm-${plugin.name}`}>Uprawnienia</h3>
        {declared.length === 0 ? (
          <p className="muted">Wtyczka nie prosi o żadne uprawnienie: nie czyta plików, nie łączy się z siecią.</p>
        ) : (
          <>
            <p className="muted">
              Zaznacz, na co pozwalasz. Wtyczka dostanie tylko to, a każdą inną próbę aplikacja odrzuci i zapisze w
              dzienniku.
            </p>
            <div className="ext-permissions">
              {declared.map((p) => (
                <Checkbox
                  key={JSON.stringify(p)}
                  className="card flat"
                  isSelected={ticked.some((t) => same(t, p))}
                  onChange={(on) => setTicked((list) => (on ? [...list, p] : list.filter((t) => !same(t, p))))}
                >
                  <PermissionWords permission={p} />
                </Checkbox>
              ))}
            </div>
          </>
        )}
      </section>

      <div className="toolbar wrap">
        <Button
          isDisabled={!plugin.ok || busy || !review}
          onPress={() => {
            if (review) void act(() => api.extPluginEnable(plugin.name, ticked, review.tree), 'Wtyczka włączona.')
          }}
        >
          {busy ? <Spinner /> : <Power />} {plugin.enabled ? 'Zapisz uprawnienia' : 'Włącz z zaznaczonymi'}
        </Button>
        {plugin.enabled && (
          <Button
            variant="outline"
            isDisabled={busy}
            onPress={() => void act(() => api.extPluginDisable(plugin.name), 'Wtyczka wyłączona.')}
          >
            <PowerOff /> Wyłącz
          </Button>
        )}
        <Button variant="outline" isDisabled={busy} onPress={() => setConfirm('test')}>
          <FlaskConical /> Uruchom testy wtyczki
        </Button>
        <Button variant="outline" isDisabled={busy} onPress={() => onChangeWish()}>
          <Pencil /> Zmień to rozszerzenie
        </Button>
        <Button variant="outline" isDisabled={busy} onPress={() => setConfirm('remove')}>
          <Trash2 /> Usuń
        </Button>
      </div>

      {test && (
        <section className="ext-section" aria-labelledby={`test-${plugin.name}`}>
          <h3 id={`test-${plugin.name}`}>
            {test.code === 0 ? 'Testy przeszły' : 'Testy nie przeszły'} <code>{test.command}</code>
          </h3>
          <SandboxNote sandbox={test.sandbox} />
          {test.timedOut && <p className="ext-note">Testy przerwano po 2 minutach.</p>}
          <div className="output-box">{test.output || '—'}</div>
        </section>
      )}

      <Runner plugin={plugin} covered={confirm !== undefined} />

      <section className="ext-section" aria-labelledby={`diff-${plugin.name}`}>
        <h3 id={`diff-${plugin.name}`}>
          {review?.base ? 'Zmiany od ostatniego włączenia' : 'Pliki wtyczki (jeszcze nie była włączona)'}
        </h3>
        {!review ? (
          <Spinner />
        ) : review.diff ? (
          <pre className="output-box ext-diff" tabIndex={0} aria-label="Zmiany">
            {review.diff}
          </pre>
        ) : (
          <p className="muted">Bez zmian.</p>
        )}
        {review?.cut && <p className="muted">Pokazano początek zmian, bo są bardzo duże.</p>}
      </section>

      {review && review.history.length > 0 && (
        <section className="ext-section" aria-labelledby={`hist-${plugin.name}`}>
          <h3 id={`hist-${plugin.name}`}>Historia</h3>
          <ul className="ext-history">
            {review.history.map((c) => (
              <li key={c.sha}>
                <code id={`sha-${c.sha}`}>{c.sha.slice(0, 8)}</code> <span>{c.subject}</span>{' '}
                {c.enabled && <span className="badge sev-low">włączona</span>}
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={busy}
                  aria-describedby={`sha-${c.sha}`}
                  onPress={() => setConfirm({ sha: c.sha, subject: c.subject })}
                >
                  <History /> Przywróć
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {plugin.log.length > 0 && (
        <section className="ext-section" aria-labelledby={`log-${plugin.name}`}>
          <h3 id={`log-${plugin.name}`}>Dziennik</h3>
          <div className="output-box">
            {plugin.log.map((l) => `${l.at.slice(11, 19)} ${l.level} ${l.message}`).join('\n')}
          </div>
        </section>
      )}

      {confirm === 'remove' && (
        <Modal
          title="Usunąć wtyczkę?"
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setConfirm(undefined)}>
                Anuluj
              </Button>
              <Button
                onPress={() => {
                  setConfirm(undefined)
                  void act(() => api.extPluginRemove(plugin.name), 'Wtyczka przeniesiona do kosza.')
                }}
              >
                <Trash2 /> Usuń do kosza
              </Button>
            </>
          }
        >
          <p>Wtyczka zostanie wyłączona, a jej folder trafi do kosza systemu, skąd można go przywrócić.</p>
        </Modal>
      )}
      {confirm === 'test' && (
        <Modal
          title="Uruchomić testy wtyczki?"
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setConfirm(undefined)}>
                Anuluj
              </Button>
              <Button onPress={() => void runTests()}>
                <FlaskConical /> Uruchom testy
              </Button>
            </>
          }
        >
          <p>
            Testy to kod wtyczki uruchomiony poza jej oknem. Uruchom je tylko wtedy, gdy przejrzałeś zmiany i im ufasz.
          </p>
          {sandbox ? <SandboxNote sandbox={sandbox} /> : <Spinner />}
        </Modal>
      )}
      {confirm && typeof confirm === 'object' && (
        <Modal
          title="Przywrócić tę wersję?"
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setConfirm(undefined)}>
                Anuluj
              </Button>
              <Button
                onPress={() => {
                  const sha = confirm.sha
                  setConfirm(undefined)
                  void act(() => api.extPluginRollback(plugin.name, sha), 'Przywrócono wersję wtyczki.')
                }}
              >
                <History /> Przywróć
              </Button>
            </>
          }
        >
          <p>Obecny stan zostanie najpierw zapisany w historii, a potem wróci ta wersja:</p>
          <p>
            <code>{confirm.subject}</code>
          </p>
          <p>Wtyczka będzie wyłączona, dopóki jej nie przejrzysz i nie włączysz.</p>
        </Modal>
      )}
    </article>
  )
}

export default function Extend() {
  const [plugins, setPlugins] = useState<ExtPluginInfo[]>()
  const [selected, setSelected] = useState<string>()
  const [build, setBuild] = useState<BuildState>()
  const [wish, setWish] = useState<{ change?: string; text?: string; name?: string }>()
  const [profilesOpen, setProfilesOpen] = useState(false)
  const [forkOpen, setForkOpen] = useState(false)

  const [round, setRound] = useState(0)

  const load = useCallback(async () => {
    const list = await attempt(() => api.extPlugins())
    setPlugins(list ?? [])
    setRound((n) => n + 1)
  }, [])

  useEffect(() => {
    void attempt(() => api.extPlugins()).then((list) => setPlugins(list ?? []))
    void attempt(() => api.extBuildState()).then(setBuild)
    return onEvent('ext:build', (next) => {
      setBuild(next)
      if (next.phase !== 'running') {
        setSelected(next.name)
        void load()
      }
    })
  }, [load])

  const current = plugins?.find((p) => p.name === selected) ?? plugins?.[0]
  const running = build?.phase === 'running'
  const ended = build && !running ? build : undefined

  const rebuild = (step: RebuildStep, plugin?: ExtPluginInfo) => {
    if (step.reason === 'api' && plugin)
      setWish({ change: step.name, text: rebuildWish(step, plugin.incompatible ?? plugin.problems[0]) })
    else setWish({ name: step.name, text: rebuildWish(step) })
    window.scrollTo({ top: 0 })
  }

  const dismiss = () => {
    setBuild(undefined)
    void attempt(() => api.extBuildDismiss())
  }

  return (
    <div className="view">
      <div className="view-head">
        <div className="titles">
          <h1>Rozbuduj agenta</h1>
          <p>
            Wtyczki w folderze rozszerzeń: każda działa w osobnym, ukrytym oknie bez dostępu do Node i sieci, tylko z
            uprawnieniami, na które pozwolisz. Nic nie działa, dopóki jej nie przejrzysz i nie włączysz.
          </p>
        </div>
        <div className="toolbar">
          <Button isDisabled={running || wish !== undefined} onPress={() => setWish({})}>
            <Sparkles /> Opisz nowe rozszerzenie
          </Button>
          <Button variant="outline" aria-expanded={profilesOpen} onPress={() => setProfilesOpen((open) => !open)}>
            <Layers /> Profile
          </Button>
          <Button variant="outline" aria-expanded={forkOpen} onPress={() => setForkOpen((open) => !open)}>
            <GitFork /> Głębsze zmiany
          </Button>
          <Button variant="outline" onPress={() => void load()}>
            <RefreshCw /> Odśwież
          </Button>
        </div>
      </div>
      {running && build ? (
        <BuildPane build={build} />
      ) : (
        <>
          {wish && (
            <WishForm
              key={`${wish.change ?? wish.name ?? 'new'}-${wish.text ?? ''}`}
              taken={plugins?.map((p) => p.name) ?? []}
              change={wish.change}
              initialWish={wish.text}
              initialName={wish.name}
              onStarted={(next) => {
                setWish(undefined)
                setBuild(next)
              }}
              onCancel={() => setWish(undefined)}
            />
          )}
          {ended && (
            <output className="ext-note ext-ended">
              <span>
                <b>{phaseText(ended.phase)}</b>{' '}
                <span>
                  Wtyczka trafiła do przeglądu. Sprawdź uprawnienia i zmiany, uruchom testy i dopiero wtedy ją włącz.
                </span>
              </span>
              {ended.error && <code>{ended.error}</code>}
              <Button size="sm" variant="ghost" aria-label="Zamknij komunikat" onPress={dismiss}>
                <X />
              </Button>
            </output>
          )}
          {profilesOpen && plugins && <ExtensionProfiles plugins={plugins} onRebuild={rebuild} />}
          {forkOpen && <ExtensionFork />}
          {!plugins ? (
            <Spinner />
          ) : plugins.length === 0 ? (
            !wish && (
              <Empty
                icon={<Puzzle />}
                title="Nie ma jeszcze wtyczek"
                text="Opisz, czego potrzebujesz, a Twój agent zbuduje wtyczkę. Możesz też samodzielnie dodać folder z plikiem skribly-plugin.json w folderze extensions katalogu danych aplikacji."
              />
            )
          ) : (
            <div className="ext-layout">
              <nav aria-label="Wtyczki" className="ext-plugins">
                <ul>
                  {plugins.map((p) => (
                    <li key={p.name}>
                      <button
                        type="button"
                        className="card hover ext-plugin"
                        aria-current={current?.name === p.name ? 'true' : undefined}
                        onClick={() => setSelected(p.name)}
                      >
                        <b>{p.manifest?.displayName ?? p.name}</b>
                        <span className={`badge ${stateOf(p).tone}`}>{stateOf(p).text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
              {current && (
                <Review
                  key={`${current.name}-${round}`}
                  plugin={current}
                  onChange={setPlugins}
                  onChangeWish={(text) => setWish({ change: current.name, text })}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
