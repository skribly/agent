/*
 * This component presents application guidance, shortcuts, workflows, and support links.
 * The renderer uses it as the help and onboarding view for users. The shortcut list shows the keys set in Settings.
 */

import {
  ArrowRight,
  BookOpen,
  Bug,
  Command,
  ExternalLink,
  FolderPlus,
  GitCommitHorizontal,
  GraduationCap,
  Info,
  Keyboard,
  LifeBuoy,
  ListTodo,
  PlayCircle,
  Rocket,
  Settings2,
  Sparkles,
  Workflow
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Logo } from '../components/Logo'
import { TOUR } from '../components/Tour'
import { api, isDemo } from '../lib/api'
import { helpCentreUrl } from '../lib/help-centre'
import { formatShortcut, shortcutKeys } from '../lib/shortcuts'
import { plural } from '../lib/format'
import { openSettingsSection } from '../lib/settings-section'
import { NAV, NAV_BOTTOM } from '../nav'
import { attempt, useApp, type ViewId } from '../store/app'
import { useI18n } from '../i18n'
import { DEFAULT_PREFERENCES } from '@shared/preferences'
import { Button } from '@skribly/ui/actions'

const REPO = 'https://github.com/skribly/agent'
const WEBSITE = 'https://skribly.pl'
const SKILLS_REPO = 'https://github.com/skribly/agent-skills'

const FEATURES: Partial<Record<ViewId, string>> = {
  agents:
    'Claude Code, Codex, Cursor, Gemini i inni obok siebie — w terminalu albo w czacie. Jedno polecenie do wielu okien i przekazanie pracy innemu agentowi.',
  tasks:
    'Zadania z Jiry, Redmine, GitHuba, GitLaba i Lineara. „Zacznij” zakłada gałąź, zapisuje TASK.md i uruchamia agenta z gotowym poleceniem.',
  code: 'Pliki, zmiany, historia z grafem gałęzi i commit we wzorze projektu — bez stopek Co-Authored-By.',
  pipelines: 'Kilku agentów nad jednym celem: jeden planuje, drugi wdraża, trzeci sprawdza. Postęp widać na grafie.',
  skills: 'Skille z agent-skills instalowane jednym kliknięciem w formacie każdego agenta, dopasowane do projektu.',
  audits: 'Sekrety i podatne zależności, dostępność WCAG (axe-core) i SEO. Znaleziska trafiają do agenta jako zadanie.',
  browser:
    'Podgląd aplikacji w rozdzielczościach telefonu, tabletu i komputera, zrzuty dla agenta i DevTools Protocol dla MCP.',
  claude: 'Wtyczki Claude Code i serwery MCP Claude, Codexa, Cursora i Gemini włączane jednym przełącznikiem.',
  themes: 'Motywy z VS Code, Cursora i Windsurfa albo z Open VSX — osobno na dzień i na noc.',
  worktrees:
    'Wszystkie git worktree projektów: gałąź, ostatni commit, zmiany, scalenie i panel, który w nich pracuje. Bezpieczne usuwanie.',
  work: 'Co zrobili agenci danego dnia: co czeka na Ciebie, co się zatrzymało, co się skończyło. Oś czasu jednej sesji i porównanie dwóch.',
  resources:
    'Pamięć, procesor i porty całego drzewa procesów każdego panelu obok wolnej pamięci komputera, z ostrzeżeniem, gdy jej brakuje.'
}

const Keys = ({ keys }: { keys: string[][] }) => (
  <span className="row" style={{ gap: 4, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
    {keys.map((combo, i) => (
      <span key={combo.join('+')} className="row" style={{ gap: 3 }}>
        {i > 0 && (
          <span className="tiny muted" style={{ marginInlineEnd: 2 }}>
            lub
          </span>
        )}
        {combo.map((k) => (
          <kbd key={k}>{k}</kbd>
        ))}
      </span>
    ))}
  </span>
)

function Shortcuts({ title, icon, rows }: { title: string; icon: ReactNode; rows: Array<[string, string[][]]> }) {
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div className="card-title" style={{ padding: '12px 14px 0', marginBottom: 4 }}>
        {icon} {title}
      </div>
      <table className="table">
        <tbody>
          {rows.map(([label, keys]) => (
            <tr key={label}>
              <td style={{ paddingInlineStart: 14 }}>{label}</td>
              <td style={{ paddingInlineEnd: 14, width: '42%' }}>
                <Keys keys={keys} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Help() {
  const { info, agents, set, setView, refreshProjects, setProject, settings } = useApp()
  const keys = settings?.shortcuts ?? DEFAULT_PREFERENCES.shortcuts
  const views = [...NAV, ...NAV_BOTTOM]
  const minutes = Math.max(1, Math.round((TOUR.length * 6.2) / 60))

  const openSettings = (section: string) => {
    localStorage.setItem('skribly.settings', section)
    setView('settings')
  }
  const addProject = () =>
    attempt(async () => {
      const p = await api.projectAdd()
      if (!p) return
      await refreshProjects()
      setProject(p.id)
    }, 'Projekt dodany.')

  const steps: Array<{ icon: ReactNode; title: string; text: string; action: ReactNode }> = [
    {
      icon: <FolderPlus size={18} />,
      title: 'Dodaj projekt',
      text: 'Wskaż katalog z repozytorium. Skribly wykryje gałąź bazową, wzór commitów z historii, polecenia sprawdzeń i adres aplikacji.',
      action: (
        <Button variant="outline" size="sm" onPress={() => void addProject()}>
          Dodaj projekt
        </Button>
      )
    },
    {
      icon: <ListTodo size={18} />,
      title: 'Połącz tracker',
      text: 'Jira, Redmine, GitHub, GitLab albo Linear — wystarczy adres i token API, zaszyfrowany w systemowym magazynie haseł.',
      action: (
        <Button variant="outline" size="sm" onPress={() => openSettings('trackers')}>
          Ustawienia trackerów
        </Button>
      )
    },
    {
      icon: <PlayCircle size={18} />,
      title: 'Uruchom agentów',
      text: 'Kilku agentów naraz, każdy w swoim oknie. Zadanie z trackera startuje jednym kliknięciem: gałąź, plik TASK.md i agent z gotowym poleceniem.',
      action: (
        <Button
          variant="outline"
          size="sm"
          onPress={() => set({ view: 'agents', pendingAgent: agents.find((a) => a.installed)?.id || 'shell' })}
        >
          Nowa sesja
        </Button>
      )
    },
    {
      icon: <Workflow size={18} />,
      title: 'Złóż potok',
      text: 'Claude planuje, Codex wdraża, Claude sprawdza — albo trzy audyty równolegle. Agenci przekazują sobie wyniki przez plik, a nie przez Ciebie.',
      action: (
        <Button variant="outline" size="sm" onPress={() => setView('pipelines')}>
          Potoki
        </Button>
      )
    },
    {
      icon: <GitCommitHorizontal size={18} />,
      title: 'Commit bez stopek AI',
      text: 'Wiadomość we wzorze projektu, bez Co-Authored-By. Hak commit-msg usuwa takie stopki także z commitów, które agenci robią w terminalu.',
      action: (
        <Button variant="outline" size="sm" onPress={() => setView('code')}>
          Kod i git
        </Button>
      )
    }
  ]

  return (
    <div className="view">
      <div className="hero" style={{ marginBottom: 18 }}>
        <h1>Pomoc i przewodnik</h1>
        <p>
          Przewodnik sam przejdzie po aplikacji: kursor przesuwa się do kolejnych miejsc, „klika” je i wyjaśnia, do
          czego służą. Możesz go zatrzymać, cofnąć albo przewijać strzałkami.
        </p>
        <div className="row wrap" style={{ marginTop: 14 }}>
          <Button onPress={() => set({ tourOpen: true })}>
            <GraduationCap /> Uruchom przewodnik
          </Button>
          <Button variant="outline" onPress={() => set({ paletteOpen: true })}>
            <Command /> Paleta poleceń <kbd>{formatShortcut('mod+k')}</kbd>
          </Button>
          <Button
            variant="outline"
            data-open="help-centre"
            onPress={() => void api.openExternal(helpCentreUrl(useI18n.getState().lang))}
          >
            <LifeBuoy /> Centrum pomocy
          </Button>
          <span className="small muted">
            {plural(TOUR.length, 'krok', 'kroki', 'kroków')} · około {minutes} min
          </span>
        </div>
      </div>

      <h2 className="row" style={{ marginBottom: 12 }}>
        <Rocket size={18} /> Jak zacząć
      </h2>
      <div className="col" style={{ gap: 8, marginBottom: 24 }}>
        {steps.map((s, i) => (
          <div key={s.title} className="card row" style={{ gap: 14, padding: '12px 16px' }}>
            <span
              className="badge accent"
              style={{ width: 26, height: 26, padding: 0, justifyContent: 'center', fontSize: 12, flex: 'none' }}
            >
              {i + 1}
            </span>
            <span style={{ color: 'var(--accent)', display: 'grid', flex: 'none' }}>{s.icon}</span>
            <div className="grow">
              <strong>{s.title}</strong>
              <div className="small muted" style={{ lineHeight: 1.5 }}>
                {s.text}
              </div>
            </div>
            {s.action}
          </div>
        ))}
      </div>

      <h2 id="shortcuts" className="row" style={{ marginBottom: 12 }}>
        <Keyboard size={18} /> Skróty klawiszowe
      </h2>
      <div className="grid cols-2" style={{ marginBottom: 24, alignItems: 'start' }}>
        <div className="col" style={{ gap: 14 }}>
          <Shortcuts
            title="Wszędzie"
            icon={<Command size={16} />}
            rows={[
              ['Paleta poleceń', [shortcutKeys(keys.palette), shortcutKeys('mod+shift+p')]],
              ['Panel agenta po prawej', [shortcutKeys(keys.dock)]],
              ['Skrzynka uwagi', [shortcutKeys(keys.inbox)]],
              ['Zwiń lub rozwiń pasek boczny', [shortcutKeys(keys.sidebar)]],
              ['Zamknij okno dialogowe albo paletę', [['Esc']]],
              ['Poprzedni widok', [shortcutKeys('alt+shift+left')]],
              ['Następny widok', [shortcutKeys('alt+shift+right')]],
              ...(keys.viewDigits ? NAV.slice(0, 9) : []).map((n, i): [string, string[][]] => [
                n.label,
                [shortcutKeys(`mod+${i + 1}`)]
              ])
            ]}
          />
        </div>
        <div className="col" style={{ gap: 14 }}>
          <Shortcuts
            title="Paleta i przewodnik"
            icon={<GraduationCap size={16} />}
            rows={[
              ['Poprzednia / następna pozycja w palecie', [['↑'], ['↓']]],
              ['Uruchom wybraną pozycję', [['Enter']]],
              ['Poprzedni / następny krok przewodnika', [['←'], ['→']]],
              ['Zakończ przewodnik', [['Esc']]]
            ]}
          />
          <Shortcuts
            title="Agenci i kod"
            icon={<Sparkles size={16} />}
            rows={[
              ['Wyślij polecenie do zaznaczonych okien', [['Enter']]],
              ['Czat: wyślij wiadomość', [['Enter']]],
              ['Czat: nowa linia', [shortcutKeys('shift+enter')]],
              [
                'Czat: poprzednia / następna Twoja wiadomość',
                [shortcutKeys('alt+pageup'), shortcutKeys('alt+pagedown')]
              ],
              ['Zapisz commit (w polu wiadomości)', [shortcutKeys('mod+enter')]],
              ['Czat: szukaj w tej rozmowie', [shortcutKeys('mod+f')]],
              ['Przeglądarka: szukaj na tej stronie', [shortcutKeys('mod+f')]],
              ['Zapisz plik w edytorze', [shortcutKeys('mod+s')]],
              ['Kod: szybkie otwieranie pliku', [shortcutKeys('mod+p')]],
              ['Kod: szukaj w plikach', [shortcutKeys('mod+shift+f')]],
              ['Kod: idź do linii', [shortcutKeys('ctrl+g')]],
              ['Kod: terminal', [shortcutKeys('ctrl+`')]],
              ['Kod: zapytaj agenta o zaznaczenie', [shortcutKeys('mod+shift+i')]],
              ['Agenci: następny panel, który czeka na decyzję', [shortcutKeys('ctrl+b'), ['D']]],
              ['Przegląd zmian: następny niesprawdzony plik', [['N']]],
              ['Przegląd zmian: notatka do zaznaczonego tekstu', [shortcutKeys('mod+alt+m')]],
              ['Agenci: prefiks paneli (jak tmux), potem klawisz', [shortcutKeys('ctrl+b')]],
              ['Utwórz gałąź (w polu nazwy)', [['Enter']]]
            ]}
          />
          <Shortcuts
            title="Pola z akcją"
            icon={<ArrowRight size={16} />}
            rows={[
              ['Zadania: otwórz zadanie po numerze', [['Enter']]],
              ['Potoki: uruchom potok z celem', [['Enter']]],
              ['Audyty: audytuj adres', [['Enter']]],
              ['Przeglądarka: otwórz adres', [['Enter']]]
            ]}
          />
        </div>
      </div>

      <h2 className="row" style={{ marginBottom: 12 }}>
        <BookOpen size={18} /> Co znajdziesz w Skribly
      </h2>
      <div className="grid cols-3" style={{ marginBottom: 24 }}>
        {views
          .filter((n) => FEATURES[n.id])
          .map((n) => {
            const index = NAV.findIndex((x) => x.id === n.id)
            return (
              <button
                type="button"
                key={n.id}
                className="card hover col"
                style={{ gap: 8, textAlign: 'start' }}
                onClick={() => setView(n.id)}
              >
                <div className="row">
                  <span className="stat">
                    <span className="icon" style={{ marginBottom: 0, width: 30, height: 30 }}>
                      <n.icon size={16} />
                    </span>
                  </span>
                  <strong className="grow">{n.label}</strong>
                  {index >= 0 && index < 9 && <kbd>{formatShortcut(`mod+${index + 1}`)}</kbd>}
                </div>
                <div className="small muted" style={{ lineHeight: 1.55 }}>
                  {FEATURES[n.id]}
                </div>
              </button>
            )
          })}
      </div>

      <h2 className="row" style={{ marginBottom: 12 }}>
        <Settings2 size={18} /> O aplikacji
      </h2>
      <div className="card row wrap" style={{ gap: 16 }}>
        <Logo size={46} />
        <div className="grow" style={{ minWidth: 240 }}>
          <div className="row" style={{ gap: 6 }}>
            <strong style={{ fontSize: 15 }}>Skribly Agent</strong>
            {info && <span className="badge accent">{info.version}</span>}
            {isDemo && <span className="badge warn">demo</span>}
          </div>
          <div className="small muted" style={{ marginTop: 2 }}>
            Pięciu współautorów · licencja MIT{info ? ` · ${info.platform} ${info.arch}` : ''}
          </div>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          <Button data-open="about" onPress={() => openSettingsSection('about', setView)}>
            <Info /> O aplikacji i autorzy
          </Button>
          <Button variant="outline" size="sm" onPress={() => void api.openExternal(WEBSITE)}>
            <ExternalLink /> Strona Skribly
          </Button>
          <Button variant="outline" size="sm" onPress={() => void api.openExternal(REPO)}>
            <ExternalLink /> Skribly na GitHubie
          </Button>
          <Button variant="outline" size="sm" onPress={() => void api.openExternal(SKILLS_REPO)}>
            <Sparkles /> agent-skills
          </Button>
          <Button variant="outline" size="sm" onPress={() => void api.openExternal(`${REPO}/releases`)}>
            <Rocket /> Lista zmian
          </Button>
          <Button variant="outline" size="sm" onPress={() => void api.openExternal(`${REPO}/issues/new`)}>
            <Bug /> Zgłoś problem
          </Button>
        </div>
      </div>
    </div>
  )
}
