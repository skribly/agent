/*
 * Defines and renders the guided tour through the application interface.
 * It is used to highlight views and controls while explaining the main workflow.
 *
 * The guide has a cursor that walks the interface by itself: it switches the view, moves to an element,
 * clicks it and shows a description. It can be stopped and scrolled by hand. While the window is hidden the tour
 * waits on its step (whileVisible) and goes on from it, with the full step time, when the window is visible again,
 * so a hidden window switches no views and loads nothing. The card is a dialog inside the kit's FocusTrap: focus moves to
 * its primary button, Tab stays inside it, Escape closes it and focus returns to where it was. With reduced motion (the
 * system's or the accessibility switch) the cursor is not drawn and the tour waits for the person instead of advancing.
 * A step may name a Settings section, which is opened through the `skribly:settings-section` event.
 */

import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { formatShortcut } from '../lib/shortcuts'
import { useApp, type ViewId } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { FocusTrap } from '@skribly/ui/overlays'

interface Step {
  view: ViewId
  section?: string
  target: string
  title: string
  text: string
}

export const TOUR: Step[] = [
  {
    view: 'home',
    target: 'activity',
    title: 'Wszystko z jednego paska',
    text: 'Po lewej są widoki: pulpit, agenci, zadania, kod, potoki, skille, audyty, przeglądarka, wtyczki i wygląd. Skrót do każdego masz też w palecie poleceń.'
  },
  {
    view: 'home',
    target: 'project',
    title: 'Projekt, nad którym pracujesz',
    text: 'Wybierz albo dodaj projekt. Agenci, git, audyty i skille działają w katalogu wybranego projektu.'
  },
  {
    view: 'home',
    target: 'palette',
    title: 'Paleta poleceń',
    text: `${formatShortcut('mod+k')} otwiera wyszukiwarkę wszystkiego: widoków, projektów, akcji i agentów. Jak w VS Code.`
  },
  {
    view: 'home',
    target: 'home-stats',
    title: 'Pulpit',
    text: 'Ilu agentów pracuje, ilu czeka na Ciebie, otwarte zadania, commity i zużycie tokenów Claude i Codexa z ostatnich dwóch tygodni.'
  },
  {
    view: 'agents',
    target: 'new-agent',
    title: 'Kilku agentów naraz',
    text: 'Uruchom Claude Code, Codexa, Cursora, Gemini i innych obok siebie, każdego w swoim terminalu albo w czacie. Gdy agent skończy, dostaniesz powiadomienie.'
  },
  {
    view: 'agents',
    target: 'broadcast',
    title: 'Jedno polecenie do wielu agentów',
    text: 'Zaznacz kilka okien i wyślij im tę samą prośbę. „Przekaż” zapisuje stan pracy i oddaje zadanie innemu agentowi bez tłumaczenia od nowa.'
  },
  {
    view: 'tasks',
    target: 'tasks-list',
    title: 'Zadania z trackerów',
    text: 'Jira, Redmine, GitHub, GitLab i Linear w jednej liście. „Zacznij” zakłada gałąź, zapisuje treść zadania dla agenta i uruchamia go z gotowym poleceniem.'
  },
  {
    view: 'code',
    target: 'commit',
    title: 'Commit zgodny z projektem',
    text: 'Skribly proponuje wiadomość we wzorze z historii repozytorium (albo z ustawień projektu) i nigdy nie dodaje stopek Co-Authored-By.'
  },
  {
    view: 'settings',
    section: 'control',
    target: 'control-mcp',
    title: 'skribly mcp: agent łączy się ze Skribly',
    text: 'Polecenie skribly mcp to serwer MCP. Dodaj go swojemu agentowi, na przykład: claude mcp add skribly -- skribly mcp. Agent zobaczy projekty, zadania i podsumowanie zmian. Domyślnie nic nie zmienia; narzędzia zapisu włączasz opcją --allow-writes, a każde wywołanie i tak pyta Cię w aplikacji.'
  },
  {
    view: 'settings',
    section: 'privacy',
    target: 'privacy-network',
    title: 'Prywatność i przełącznik sieci',
    text: 'Skribly działa lokalnie i nie wymaga konta. Arkusz prywatności wylicza wszystko, z czym aplikacja łączy się sama, a jeden przełącznik wyłącza wszystkie jej połączenia sieciowe.'
  },
  {
    view: 'pipelines',
    target: 'pipeline-run',
    title: 'Potoki agentów',
    text: 'Claude planuje, Codex wdraża, Claude sprawdza — albo trzy audyty równolegle. Agenci przekazują sobie wyniki przez plik, a Ty widzisz postęp na grafie.'
  },
  {
    view: 'skills',
    target: 'skills-sync',
    title: 'Skille dla każdego agenta',
    text: 'Skille z repozytorium agent-skills instalujesz jednym kliknięciem dla Claude, Codexa, Cursora, Gemini i innych, a agent dopasuje je do projektu i wygeneruje .docs.'
  },
  {
    view: 'audits',
    target: 'audit-tabs',
    title: 'Audyty: bezpieczeństwo, WCAG, SEO',
    text: 'Sekrety w kodzie, podatne zależności (baza OSV), niebezpieczne wzorce, dostępność (axe-core) i SEO. Wyniki jednym kliknięciem trafiają do agenta jako zadanie.'
  },
  {
    view: 'browser',
    target: 'browser-bar',
    title: 'Przeglądarka podglądu',
    text: 'Podgląd aplikacji w różnych rozdzielczościach, narzędzia deweloperskie i zrzut ekranu dla agenta. Możesz też udostępnić ją agentom przez DevTools Protocol.'
  },
  {
    view: 'claude',
    target: 'plugins-list',
    title: 'Wtyczki Claude i serwery MCP',
    text: 'Włączaj i wyłączaj wtyczki Claude Code (Figma, frontend-design, Canva…) oraz serwery MCP Claude, Codexa, Cursora i Gemini jednym przełącznikiem. Projekt z Claude Design wdrożysz tu w kodzie przez agenta.'
  },
  {
    view: 'themes',
    target: 'themes-grid',
    title: 'Wygląd jak w Twoim edytorze',
    text: 'Motywy z VS Code, Cursora i Windsurfa wczytywane z Twoich rozszerzeń, a nowe pobierzesz z Open VSX. Osobno motyw dzienny i nocny.'
  },
  {
    view: 'settings',
    section: 'accessibility',
    target: 'a11y-switches',
    title: 'Dostępność',
    text: 'Rozmiar tekstu, skala szarości, wysoki kontrast, odwrócone kolory, czytelna czcionka, podkreślone linki, mocniejszy fokus i mniej ruchu: te same przełączniki co na stronach Skribly.'
  },
  {
    view: 'home',
    target: 'statusbar',
    title: 'Aktualizacje same się instalują',
    text: 'Każda nowa wersja z GitHuba pobiera się w tle. Przewodnik uruchomisz ponownie przyciskiem „?” na górnym pasku albo w Ustawieniach → Wygląd i przewodnik. Miłej pracy!'
  }
]

export function motionReduced(): boolean {
  const root = document.documentElement
  return (
    root.classList.contains('a11y-reduce-motion') ||
    root.classList.contains('sk-a11y-motion') ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  )
}

type VisibilitySource = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>

export function whileVisible(doc: VisibilitySource, ms: number, run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const arm = (): void => {
    clearTimeout(timer)
    timer = doc.visibilityState === 'hidden' ? undefined : setTimeout(run, ms)
  }
  arm()
  doc.addEventListener('visibilitychange', arm)
  return () => {
    clearTimeout(timer)
    doc.removeEventListener('visibilitychange', arm)
  }
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export function Tour() {
  const { tourOpen, set, setView, saveSettings } = useApp()
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<Rect>({ x: window.innerWidth / 2, y: window.innerHeight / 2, w: 0, h: 0 })
  const [cursor, setCursor] = useState({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
  const [ripple, setRipple] = useState(0)
  const reduced = tourOpen && motionReduced()
  const [auto, setAuto] = useState(() => !motionReduced())
  const timers = useRef<number[]>([])

  const close = useCallback(() => {
    set({ tourOpen: false })
    setIndex(0)
    void saveSettings({ tourDone: true })
  }, [set, saveSettings])

  useEffect(() => {
    if (!tourOpen) return
    timers.current.forEach(clearTimeout)
    const step = TOUR[index]
    if (step.section) {
      try {
        localStorage.setItem('skribly.settings', step.section)
      } catch {}
    }
    setView(step.view)
    if (step.section) window.dispatchEvent(new CustomEvent('skribly:settings-section', { detail: step.section }))
    timers.current = [
      window.setTimeout(() => {
        const el = document.querySelector(
          step.target === 'activity' ? '[data-rail="bar"]' : `[data-tour="${step.target}"]`
        )
        const r = el?.getBoundingClientRect()
        const next = r
          ? { x: r.left, y: r.top, w: r.width, h: r.height }
          : { x: window.innerWidth / 2 - 100, y: window.innerHeight / 2 - 40, w: 200, h: 80 }
        setRect(next)
        setCursor({ x: next.x + Math.min(next.w / 2, 60), y: next.y + Math.min(next.h / 2, 24) })
      }, 380),
      window.setTimeout(() => setRipple((n) => n + 1), 1350)
    ]
    return () => timers.current.forEach(clearTimeout)
  }, [index, tourOpen, setView])

  const [wasOpen, setWasOpen] = useState(false)
  if (tourOpen !== wasOpen) {
    setWasOpen(tourOpen)
    if (tourOpen) setAuto(!motionReduced())
  }

  useEffect(() => {
    if (!tourOpen || !auto) return
    return whileVisible(document, 6200, () => (index < TOUR.length - 1 ? setIndex(index + 1) : setAuto(false)))
  }, [index, auto, tourOpen])

  useEffect(() => {
    if (!tourOpen) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Enter') setAuto(false)
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(TOUR.length - 1, i + 1))
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [tourOpen, close])

  if (!tourOpen) return null
  const step = TOUR[index]
  const pad = 6
  const cardW = 340
  const right = rect.x + rect.w + 18
  const cardLeft = right + cardW < window.innerWidth - 12 ? right : Math.max(12, rect.x - cardW - 18)
  const cardTop = Math.min(Math.max(12, rect.y), window.innerHeight - 230)
  const fitsSide = right + cardW < window.innerWidth - 12 || rect.x - cardW - 18 > 12
  const left = fitsSide ? cardLeft : Math.min(Math.max(12, rect.x), window.innerWidth - cardW - 12)
  const top = fitsSide ? cardTop : Math.min(rect.y + rect.h + 16, window.innerHeight - 230)

  return (
    <div className="tour-layer">
      <div
        className="tour-shade"
        style={{ left: rect.x - pad, top: rect.y - pad, width: rect.w + pad * 2, height: rect.h + pad * 2 }}
      />
      {!reduced && (
        <svg
          className="tour-cursor"
          viewBox="0 0 24 24"
          aria-hidden="true"
          style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}
        >
          <path d="M3 2l17 9.2-7.3 1.6L9.4 20z" fill="#fff" stroke="#14171D" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      )}
      {!reduced && ripple > 0 && (
        <div key={ripple} className="tour-ripple" style={{ left: cursor.x + 4, top: cursor.y + 4 }} />
      )}
      <FocusTrap>
        <dialog
          open
          className="tour-card"
          style={{ left, top, right: 'auto', margin: 0, color: 'inherit' }}
          aria-modal="true"
          aria-labelledby="tour-title"
        >
          <div className="row tiny muted" style={{ marginBottom: 6 }}>
            <span className="grow">
              Krok {index + 1} z {TOUR.length}
            </span>
            <IconButton label="Zamknij przewodnik" size="sm" onPress={close}>
              <X />
            </IconButton>
          </div>
          <h3 id="tour-title">{step.title}</h3>
          <p>{step.text}</p>
          <div className="tour-progress">
            <div style={{ width: `${((index + 1) / TOUR.length) * 100}%` }} />
          </div>
          <div className="row">
            <Button variant="outline" size="sm" onPress={() => setAuto(!auto)}>
              {auto ? <Pause /> : <Play />} {auto ? 'Pauza' : 'Auto'}
            </Button>
            <span className="grow" />
            <IconButton
              label="Poprzedni krok"
              variant="outline"
              size="sm"
              isDisabled={index === 0}
              onPress={() => setIndex(index - 1)}
            >
              <ChevronLeft />
            </IconButton>
            {index < TOUR.length - 1 ? (
              <Button size="sm" autoFocus onPress={() => setIndex(index + 1)}>
                Dalej <ChevronRight />
              </Button>
            ) : (
              <Button size="sm" autoFocus onPress={close}>
                Zaczynamy
              </Button>
            )}
          </div>
        </dialog>
      </FocusTrap>
    </div>
  )
}
