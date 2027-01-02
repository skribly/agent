/*
 * The privacy sheet: every place where the app itself talks to the network, every folder outside its own data
 * folder that it reads or writes, and the local ports it opens. Source language is Polish, as everywhere in the
 * interface; the English text is in src/renderer/src/i18n/en.json, keyed by the Polish sentence.
 *
 * This list is data, not prose: the Settings page and .docs/reference/privacy.md are produced from it, and
 * test/network-calls.test.ts scans src/main and fails when a network call, a folder or a port exists that is not
 * named here. `files` are repository paths. A network entry's id is also the id passed to guard(), netFetch() and
 * networkBlocked() in src/main/services/network.ts, which is how the switch "no network calls by the app" reaches it,
 * and the id each NetworkLedgerEntry of the privacy ledger carries.
 */

export interface NetworkCall {
  id: string
  title: string
  files: readonly string[]
  hosts: string
  what: string
  when: string
  why: string
  token: boolean
}

export interface NetworkLedgerEntry {
  id: string
  host: string
  blocked: boolean
  first: number
  last: number
  bytesOut: number
  bytesIn: number
  taskId?: string
  paneId?: string
}

export const NETWORK_CALLS = [
  {
    id: 'updates',
    title: 'Aktualizacje aplikacji',
    files: ['src/main/services/updater.ts', 'src/main/services/mac-updater.ts'],
    hosts: 'github.com/skribly/agent i serwer plików GitHuba, do którego przekierowuje',
    what: 'Pyta wydania publicznego repozytorium skribly/agent na GitHubie, czy jest nowsza wersja, i pobiera ją; na kanale beta czyta też listę wydań testowych. Nie wysyła żadnego tokenu.',
    when: 'Po 8 sekundach od startu i co 4 godziny, gdy włączone jest „Aktualizuj automatycznie”, oraz po kliknięciu „Sprawdź aktualizacje”.',
    why: 'Żebyś dostawał poprawki bez ręcznego pobierania.',
    token: false
  },
  {
    id: 'translation',
    title: 'Tłumaczenie interfejsu',
    files: ['src/main/services/i18n.ts'],
    hosts: 'translate.googleapis.com, api.mymemory.translated.net',
    what: 'Wysyła do darmowych tłumaczy maszynowych zdania interfejsu aplikacji, nigdy Twoje projekty, zadania ani kod, i sprawdza, czy jest internet.',
    when: 'Tylko gdy wybrany język interfejsu nie jest jednym z dwunastu wbudowanych języków, a tłumaczenia nie ma jeszcze w pamięci podręcznej.',
    why: 'Żeby pokazać interfejs w innym języku. Po pobraniu tłumaczenie działa bez sieci.',
    token: false
  },
  {
    id: 'theme-market',
    title: 'Motywy z Open VSX',
    files: ['src/main/services/themes.ts'],
    hosts: 'open-vsx.org',
    what: 'Szuka motywów w otwartym rejestrze rozszerzeń i pobiera wybrany motyw. Kod rozszerzenia nigdy się nie uruchamia.',
    when: 'Gdy przeszukujesz katalog motywów i gdy klikasz instalację motywu.',
    why: 'Żebyś mógł użyć motywu z VS Code bez instalowania edytora.',
    token: false
  },
  {
    id: 'acp-registry',
    title: 'Rejestr agentów ACP',
    files: ['src/main/services/acp/registry.ts'],
    hosts: 'cdn.agentclientprotocol.com',
    what: 'Pobiera listę agentów zgodnych z Agent Client Protocol wraz z ich źródłem i podglądem polecenia instalacji (wyłącznie jako tekst). Żaden skrypt nie uruchamia się automatycznie.',
    when: 'Tylko gdy otwierasz listę agentów ACP w Ustawieniach albo w oknie nowej sesji.',
    why: 'Żeby ułatwić wybór agentów mówiących protokołem ACP.',
    token: false
  },
  {
    id: 'editor-extension',
    title: 'Rozszerzenie w edytorze',
    files: ['src/main/services/themes.ts'],
    hosts: 'rynek rozszerzeń Twojego edytora',
    what: 'Uruchamia polecenie edytora (code, cursor, windsurf) z opcją --install-extension. Rozszerzenie pobiera sam edytor ze swojego rynku.',
    when: 'Tylko po kliknięciu instalacji rozszerzenia w edytorze.',
    why: 'Żeby zainstalować rozszerzenie bez otwierania edytora.',
    token: false
  },
  {
    id: 'trackers',
    title: 'Trackery zadań',
    files: ['src/main/services/trackers/http.ts', 'src/main/services/trackers/skribly.ts'],
    hosts: 'adres każdego trackera dodanego w Ustawieniach, a dla plików Lineara także uploads.linear.app',
    what: 'Pobiera i zmienia zadania w trackerze, który sam dodałeś: listę, szczegóły, komentarze, statusy i czas pracy, a przy rozpoczęciu zadania także jego załączniki do folderu zadania. Token trafia tylko do tego trackera, w nagłówku zapytania. Skribly Tracker pod adresem localhost nie opuszcza komputera. Zrzuty ekranu raportu testów e2e wysyła do GitLaba, Jiry, Redmine’a albo Lineara tylko wtedy, gdy potwierdzisz komentarz z nimi. Linear przechowuje przesłane pliki na uploads.linear.app: aplikacja wysyła tam plik pod adres, który Linear podał w odpowiedzi, bez tokenu Lineara.',
    when: 'Gdy otwierasz zadania, wybierasz zadanie, komentujesz, zmieniasz status albo testujesz połączenie w Ustawieniach. Przy włączonym przełączniku „Śledź zmiany w trackerze” także w tle: co 30 s, gdy okno ma fokus, co 5 min, gdy jest widoczne bez fokusu, wcale, gdy jest ukryte; pytanie dotyczy tylko zadań zmienionych od ostatniego sprawdzenia.',
    why: 'Żeby agent dostał treść zadania, a Ty nie musiał jej przepisywać.',
    token: true
  },
  {
    id: 'tracker-sessions',
    title: 'Sesje agenta w Skribly Tracker',
    files: ['src/main/services/tracker-sessions.ts'],
    hosts: 'adres Twojego Skribly Trackera dodanego w Ustawieniach',
    what: 'Wysyła stan sesji agenta, aktualizacje planu oraz treść przekazania STATE.md (do 64 KiB) do zadania w Skribly Trackerze. Domyślnie wyłączone dla każdego projektu. Gdy osobno włączysz zapis pracy, wysyła też liczbę tokenów i koszt według cennika aplikacji, skrót pliku AGENTS.md oraz pytania agenta z Twoją odpowiedzią. Z pytania i jego polecenia trafiają tam tylko zwykłe słowa oraz nazwy znanych programów, podpoleceń i opcji, a wartości, ścieżki i adresy są ukryte. Gdy osobno włączysz przyjmowanie wiadomości ze strony zadania, też domyślnie wyłączone, przy działającym panelu agenta pobiera zmiany sesji tego zadania co 20 s, a co 60 s, gdy okno jest ukryte, żeby pokazać wiadomości, które ludzie do niej napisali. Agent dostaje taką wiadomość dopiero po Twoim kliknięciu. Do zadania dopisuje też linki do wypchniętej gałęzi, jej commitów i pull requesta: adres repozytorium, nazwę gałęzi, identyfikatory commitów i adres pull requesta.',
    when: 'Tylko gdy włączysz raportowanie sesji dla projektu i uruchomisz zadanie powiązane ze Skribly Trackerem.',
    why: 'Żeby zespół widział postęp sesji agenta i stan oczekiwania bez kopiowania notatek.',
    token: true
  },
  {
    id: 'git-hosts',
    title: 'Konta Git i aktywność',
    files: ['src/main/services/vcs.ts'],
    hosts: 'api.github.com, gitlab.com, codeberg.org, bitbucket.org, dev.azure.com albo adres Twojego serwera Git',
    what: 'Pyta serwer Git, który połączyłeś, o Twoje konto, adresy e-mail, listę repozytoriów i kalendarz wkładów.',
    when: 'Gdy łączysz konto, otwierasz listę repozytoriów do sklonowania albo kartę aktywności.',
    why: 'Żeby pokazać repozytoria do klonowania i Twoją aktywność z kilku serwerów w jednym miejscu.',
    token: true
  },
  {
    id: 'git-clone',
    title: 'Klonowanie repozytorium',
    files: ['src/main/services/vcs.ts'],
    hosts: 'serwer repozytorium, które wskażesz',
    what: 'Uruchamia git clone (albo gh repo clone) dla repozytorium, które wskazałeś. Jeśli masz połączone konto tego serwera, jego token jest użyty tylko do tego klonowania.',
    when: 'Tylko po kliknięciu klonowania.',
    why: 'Żeby dodać projekt bez terminala.',
    token: true
  },
  {
    id: 'git-sync',
    title: 'Wypchnięcie i pobranie zmian',
    files: ['src/main/services/git.ts'],
    hosts: 'serwer, z którym połączony jest origin projektu',
    what: 'Uruchamia git push i git pull --ff-only w folderze projektu, z tym, co git ma skonfigurowane (klucze SSH, menedżer haseł). Aplikacja nie przekazuje tu żadnego tokenu.',
    when: 'Tylko po kliknięciu wypchnięcia albo pobrania zmian w widoku kodu.',
    why: 'Żeby zsynchronizować gałąź bez terminala.',
    token: false
  },
  {
    id: 'cloud-chats',
    title: 'Wiadomość do zdalnego czatu Claude Code',
    files: ['src/main/services/claude-sessions.ts'],
    hosts: 'serwery Anthropic, z którymi łączy się polecenie claude',
    what: 'Uruchamia claude -p --cloud z identyfikatorem czatu, który dodałeś w panelu agenta, i przekazuje mu wpisaną wiadomość. Loguje się samo polecenie claude; aplikacja nie czyta jego tokenu.',
    when: 'Tylko gdy wyślesz wiadomość do czatu z zakładki Zdalne.',
    why: 'Żeby napisać do czatu, który działa w chmurze, bez przechodzenia do przeglądarki.',
    token: false
  },
  {
    id: 'skills-sync',
    title: 'Repozytorium skilli',
    files: ['src/main/services/skills.ts'],
    hosts: 'github.com/skribly/agent-skills albo adres z Ustawień',
    what: 'Klonuje repozytorium skilli do folderu danych aplikacji albo je aktualizuje (git pull --ff-only).',
    when: 'Po kliknięciu pobrania albo synchronizacji repozytorium skilli w Ustawieniach.',
    why: 'Żeby skille dla agentów były na dysku i aktualne.',
    token: false
  },
  {
    id: 'pull-requests',
    title: 'Pull requesty i merge requesty przez gh i glab',
    files: [
      'src/main/services/github.ts',
      'src/main/services/gitlab.ts',
      'src/main/services/session-settle.ts',
      'src/main/services/pr-artifacts.ts',
      'src/main/services/gh-account.ts'
    ],
    hosts: 'github.com (przez GitHub CLI) albo serwer GitLab (przez GitLab CLI)',
    what: 'Uruchamia GitHub CLI: sprawdza logowanie, listuje otwarte i ostatnio zmergowane pull requesty, czyta jeden, wysyła recenzję, merguje, włącza lub wyłącza auto-merge, cofa merge, zmienia bazę, robi rebase, merguje albo robi rebase stosu, robi checkout gałęzi i tworzy pull request bieżącej gałęzi. Używa logowania, które ma gh; aplikacja nie przekazuje tokenu na zewnątrz. Gdy gh ma kilka kont, sprawdza, które ma dostęp do repozytorium, i podaje token tego konta tylko procesowi gh. Dopracowanie tytułu i opisu przez agenta, na żądanie, idzie bezpośrednio do wybranego agenta, tak jak dopracowanie wiadomości commita. Gdy nie ma jeszcze origin, po potwierdzeniu tworzy zdalne repozytorium na GitHubie i ustawia je jako origin. W projekcie z origin na GitLabie uruchamia zamiast tego GitLab CLI: sprawdza logowanie, szuka otwartego merge requesta bieżącej gałęzi i go tworzy, z logowaniem, które ma glab. Pull request albo merge request może powstać jako szkic; otwartemu zmienia tytuł i opis i oznacza szkic jako gotowy do recenzji. Trasa recenzji, na żądanie, pobiera diff pull requesta przez gh i przekazuje go wybranemu agentowi bez prawa do zmian. Na żądanie wypisuje artefakty kompilacji pull requesta: nazwę, rozmiar i datę wygaśnięcia.',
    when: 'Gdy otwierasz zmiany albo listę pull requestów projektu, którego origin jest na GitHubie, i po kliknięciu utworzenia, otwarcia, recenzji, checkoutu, merga, auto-merge, cofnięcia, zmiany bazy, rebase albo merga stosu pull requestów. Przy włączonym załatwianiu sesji po scaleniu także co 10 minut, gdy okno jest widoczne. Artefakty czyta dopiero po kliknięciu ich przycisku.',
    why: 'Żeby przeglądać, recenzować, mergować, cofać, układać w stos i tworzyć pull requesty prosto z widoku kodu.',
    token: false
  },
  {
    id: 'cli-login',
    title: 'Logowanie gh i glab',
    files: ['src/main/services/vcs.ts'],
    hosts: 'github.com albo serwer GitLab, który wybierzesz',
    what: 'Uruchamia gh albo glab auth status, które pytają serwer, czy zapisane w nich logowanie jest ważne.',
    when: 'Gdy otwierasz okno łączenia konta Git.',
    why: 'Żeby zaproponować logowanie, które już masz, zamiast prosić o token.',
    token: false
  },
  {
    id: 'claude-plugins',
    title: 'Wtyczki Claude Code',
    files: ['src/main/services/integrations.ts'],
    hosts: 'rynek wtyczek Claude Code',
    what: 'Uruchamia claude plugin list --available i claude plugin install, a pobiera je sam Claude Code z rynku wtyczek. Bez sieci katalog pochodzi z lokalnych plików ustawień.',
    when: 'Gdy otwierasz widok Wtyczki i gdy klikasz instalację wtyczki.',
    why: 'Żeby pokazać wtyczki do wyboru i zainstalować je bez wychodzenia z aplikacji.',
    token: false
  },
  {
    id: 'mcp-test',
    title: 'Test serwera MCP',
    files: ['src/main/services/mcp-health.ts'],
    hosts: 'adres serwera MCP z konfiguracji agenta',
    what: 'Wysyła do serwera MCP, który wskazałeś, dwa zapytania: powitanie i listę narzędzi. Nagłówki z konfiguracji agenta idą razem z nimi, a Skribly ich nie wyświetla ani nie zapisuje.',
    when: 'Tylko po kliknięciu „Sprawdź” przy jednym serwerze z adresem, po pokazaniu mu adresu. Adres lokalny (localhost) działa także przy wyłączonej sieci.',
    why: 'Żeby sprawdzić, czy serwer odpowiada i jakie ma narzędzia, zanim agent z niego skorzysta.',
    token: true
  },
  {
    id: 'docker-pull',
    title: 'Obrazy Dockera',
    files: ['src/main/services/docker.ts'],
    hosts: 'rejestry obrazów z pliku compose',
    what: 'Uruchamia docker compose up albo pull, a Docker pobiera obrazy z rejestrów wskazanych w pliku compose.',
    when: 'Tylko po kliknięciu uruchomienia albo pobrania obrazów projektu compose.',
    why: 'Żeby postawić środowisko projektu bez terminala.',
    token: false
  },
  {
    id: 'web-audit',
    title: 'Audyt strony WCAG i SEO',
    files: ['src/main/services/audits/web.ts'],
    hosts: 'adres, który podasz',
    what: 'Ładuje podany adres w ukrytym oknie, a przy audycie SEO sprawdza jeszcze robots.txt, mapę strony i do 25 linków wewnętrznych.',
    when: 'Tylko po uruchomieniu audytu strony.',
    why: 'Żeby sprawdzić działającą stronę projektu.',
    token: false
  },
  {
    id: 'osv-audit',
    title: 'Audyt zależności (OSV)',
    files: ['src/main/services/audits/security.ts'],
    hosts: 'api.osv.dev',
    what: 'Wysyła nazwy i wersje pakietów z plików blokad projektu do bazy podatności OSV. Kod projektu nie jest wysyłany.',
    when: 'Tylko po uruchomieniu audytu bezpieczeństwa projektu, który ma pliki blokad.',
    why: 'Żeby znaleźć znane podatności w zależnościach.',
    token: false
  },
  {
    id: 'tool-install',
    title: 'Instalacja narzędzi',
    files: ['src/main/services/install.ts', 'src/main/services/cli-auto-update.ts'],
    hosts: 'to, co zawiera polecenie: brew, winget, npm, curl i inne',
    what: 'Uruchamia w ukrytym terminalu polecenie instalacji, które pokazało okno (na przykład brew install gh albo npm install -g). Z sieci pobiera to polecenie, nie aplikacja.',
    when: 'Tylko po kliknięciu instalacji, logowania albo aktualizacji CLI agenta. Gdy włączysz automatyczne aktualizacje CLI, polecenie aktualizacji rusza też samo, w tle.',
    why: 'Żeby doinstalować albo zaktualizować agenta albo narzędzie bez przepisywania polecenia.',
    token: false
  },
  {
    id: 'agent-login',
    title: 'Sprawdzenie logowania agenta',
    files: ['src/main/services/agent-login.ts'],
    hosts: 'serwer producenta agenta, jeśli jego CLI go pyta',
    what: 'Pyta CLI agenta, czy jesteś zalogowany: claude auth status, codex login status, cursor-agent status albo agy login --status. Aplikacja nie widzi tokenu i sama nie łączy się z siecią.',
    when: 'Raz, po instalacji agenta z aplikacji.',
    why: 'Żeby po instalacji od razu otworzyć logowanie, ale tylko wtedy, gdy jest potrzebne.',
    token: false
  },
  {
    id: 'agent-cli',
    title: 'Aktualizacje CLI agentów',
    files: ['src/main/services/cli-update.ts'],
    hosts: 'registry.npmjs.org',
    what: 'Pyta publiczny rejestr npm, czy zainstalowane CLI agenta (pakiet z polecenia instalacji) ma nowszą wersję. Nie wysyła tokenu ani danych projektów.',
    when: 'Gdy otwierasz ustawienia agentów albo okno nowej sesji, nie częściej niż co kilka godzin, i tylko gdy CLI jest zainstalowane przez npm. Przy włączonych automatycznych aktualizacjach CLI także w tle, gdy okno jest widoczne.',
    why: 'Żeby pokazać, że jest nowsza wersja, i zaproponować polecenie aktualizacji agenta.',
    token: false
  },
  {
    id: 'plugins',
    title: 'Wtyczki z rozszerzeń',
    files: ['src/main/plugin-host/app.ts'],
    hosts: 'tylko hosty, które wtyczka deklaruje w manifeście i którym na nie pozwolisz',
    what: 'Włączona wtyczka może wysłać zapytanie https wyłącznie do zadeklarowanego i przyznanego hosta. Aplikacja nie idzie za przekierowaniem, a każde inne zapytanie wtyczki odrzuca i zapisuje w jej dzienniku.',
    when: 'Tylko gdy włączona wtyczka sama o to poprosi, na przykład po kliknięciu jej polecenia.',
    why: 'Żeby wtyczka, którą zbudowałeś, mogła czytać dane z usługi, którą wskazałeś.',
    token: false
  },
  {
    id: 'agent-fork',
    title: 'Fork agenta (głębsze zmiany)',
    files: ['src/main/services/agent-fork.ts'],
    hosts: 'github.com/skribly/agent, rejestr npm (registry.npmjs.org) i github.com przez GitHub CLI',
    what: 'Na Twoje polecenie klonuje publiczne repozytorium skribly/agent do folderu danych aplikacji (albo dodaje worktree i gałąź fork/<nazwa> w Twoim klonie) i pobiera jego develop, gdy tworzysz zmianę. Budowanie uruchamia npm ci, które pobiera pakiety z rejestru npm. Szkic pull requesta: GitHub CLI sprawdza logowanie i prawo zapisu, w razie potrzeby tworzy Twój fork skribly/agent, git wypycha gałąź z poświadczeniem z gh, a gh tworzy szkic pull requesta. Używa logowania, które ma gh; aplikacja nie przekazuje tokenu.',
    when: 'Tylko po kliknięciu klonowania, utworzenia zmiany, budowania albo utworzenia szkicu pull requesta w części Głębsze zmiany strony Rozbuduj agenta.',
    why: 'Żeby głębszą zmianę aplikacji zrobić i wypróbować w osobnej wersji deweloperskiej i zaproponować ją jako szkic pull requesta.',
    token: false
  },
  {
    id: 'ecb-rates',
    title: 'Kursy walut EBC',
    files: ['src/main/services/cost.ts'],
    hosts: 'www.ecb.europa.eu',
    what: 'Pobiera darmowy plik dziennych kursów referencyjnych Europejskiego Banku Centralnego (bez klucza). Nic nie wysyła.',
    when: 'Tylko gdy w Ustawieniach → Koszt włączysz dzienny kurs EBC: najwyżej co 12 godzin, przy otwarciu kosztów.',
    why: 'Żeby pokazać szacowany koszt tokenów w Twojej walucie.',
    token: false
  },
  {
    id: 'short-text',
    title: 'Model do krótkich tekstów',
    files: ['src/main/services/short-text.ts'],
    hosts:
      'tylko adres na tym komputerze, który wpiszesz w Ustawieniach → Agenci (na przykład lokalna Ollama albo LM Studio)',
    what: 'Wysyła pierwsze pytanie i pierwszą odpowiedź czatu, każde skrócone do 600 znaków, do zgodnego z OpenAI punktu /chat/completions i odbiera krótki tytuł. Nie wysyła żadnego klucza. Własną instrukcję do tytułów, jeśli ją wpiszesz, wysyła razem z nimi.',
    when: 'Tylko gdy wpiszesz adres i model, raz na czat, po pierwszej odpowiedzi agenta.',
    why: 'Żeby nadać czatowi tytuł bez zużywania na to drogiego agenta.',
    token: false
  },
  {
    id: 'page-images',
    title: 'Obrazy w treści okna aplikacji',
    files: ['src/main/window-security.ts'],
    hosts: 'serwery obrazów wskazanych w wyświetlanej treści (obrazy w Markdownie, odznaki README, awatary)',
    what: 'Okno aplikacji pobiera zdalne obrazy, które wskazuje wyświetlana treść: obraz w Markdownie zadania albo skilla, odznakę w podglądzie README, awatar. Serwer każdego takiego obrazu widzi Twój adres IP i chwilę, w której otwierasz tekst. Gdy przełącznik „Bez połączeń sieciowych aplikacji” jest włączony, aplikacja anuluje każde takie żądanie do adresu spoza tego komputera i te obrazy się nie ładują.',
    when: 'Tylko gdy przełącznik jest wyłączony, przy wyświetlaniu treści z obrazem spoza tego komputera.',
    why: 'Żeby treść wyglądała tak, jak napisał ją jej autor.',
    token: false
  }
] as const satisfies readonly NetworkCall[]

export type NetworkId = (typeof NETWORK_CALLS)[number]['id']

export interface LocalListener {
  id: string
  title: string
  files: readonly string[]
  address: string
  what: string
  when: string
  why: string
}

export const LOCAL_LISTENERS = [
  {
    id: 'control-api',
    title: 'Lokalne API sterowania',
    files: ['src/main/services/control.ts'],
    address: '127.0.0.1, losowy port',
    what: 'Serwer HTTP tylko na pętli zwrotnej. Port i losowy token są w pliku ~/.skribly/control.json z prawami tylko dla właściciela. Polecenie skribly i serwer MCP używają go, żeby uruchamiać i odpytywać agentów.',
    when: 'Od startu aplikacji, gdy włączone jest „Lokalne API sterowania”.',
    why: 'Żeby agent mógł uruchomić innego agenta i poczekać na jego wynik.'
  },
  {
    id: 'browser-share',
    title: 'Port DevTools Protocol',
    files: ['src/main/index.ts'],
    address: '127.0.0.1, port z Ustawień (domyślnie 9333)',
    what: 'Port debugowania Chromium, przez który agenci sterują podglądem przeglądarki. Nie ma uwierzytelnienia: ma do niego dostęp każdy program na tym komputerze.',
    when: 'Tylko gdy włączysz udostępnianie przeglądarki agentom, od następnego uruchomienia aplikacji.',
    why: 'Żeby agent mógł oglądać i obsługiwać stronę w podglądzie.'
  },
  {
    id: 'remote-view',
    title: 'Podgląd zdalny w sieci lokalnej',
    files: ['src/main/services/remote-view.ts'],
    address: 'prywatne adresy IPv4 tego komputera, losowy port',
    what: 'Serwer HTTP, który w przeglądarce telefonu albo komputera w tej samej sieci lokalnej pokazuje wątki czatu i panele terminala, wysyła wiadomość do wątku czatu przez formularz na jego stronie i odpowiada na pytanie agenta o zgodę w panelu terminala. Link gościa (/guest/…) pokazuje tylko jeden udostępniony wątek i przyjmuje propozycje wiadomości, które osoba przy komputerze wysyła albo odrzuca. Każdy link zawiera losowy 32-bajtowy token. Żądanie z nagłówkiem Host spoza adresów tego komputera jest odrzucane, podobnie jak GET z nagłówkiem Origin i POST, który nie pochodzi ze strony tego serwera.',
    when: 'Tylko gdy włączysz go w Ustawieniach → Sesje i sterowanie, do wyłączenia albo zamknięcia aplikacji. Po restarcie jest wyłączony.',
    why: 'Żeby śledzić pracę agentów z telefonu, dopóki aplikacja jest otwarta.'
  },
  {
    id: 'agent-hooks',
    title: 'Punkt odbioru hooków agentów',
    files: ['src/main/services/agent-hooks.ts'],
    address: '127.0.0.1, losowy port',
    what: 'Serwer HTTP tylko na pętli zwrotnej, który przyjmuje od skryptu hooka agenta id panelu i nazwę zdarzenia. Port i sekret tej instalacji są w pliku agent-hooks/endpoint.json w folderze danych, z prawami tylko dla właściciela; żądanie bez sekretu, z innym nagłówkiem Host albo z nagłówkiem Origin jest odrzucane.',
    when: 'Tylko gdy włączysz hooki w Ustawieniach → Sesje i sterowanie, od startu aplikacji do ich usunięcia.',
    why: 'Żeby „Czeka na Ciebie” i koniec tury w panelu pochodziły od samego agenta, a nie z odczytu ekranu.'
  }
] as const satisfies readonly LocalListener[]

export interface FolderUse {
  id: string
  title: string
  paths: string
  access: 'read' | 'write' | 'read-write' | 'start'
  files: readonly string[]
  what: string
  when: string
  why: string
}

export const FOLDER_USES = [
  {
    id: 'agent-policy',
    title: 'Polityka uprawnień',
    paths:
      '~/.skribly/policy.json, policy.json w katalogu danych aplikacji, .skribly/policy.json w projekcie (albo w katalogu nadrzędnym aż do korzenia gita)',
    access: 'read-write',
    files: ['src/main/services/agent-policy.ts'],
    what: 'Czyta pliki polityki, które ograniczają tryby uprawnień i wybrane ustawienia agentów. Zapisuje tylko plik w katalogu danych aplikacji, gdy zapiszesz politykę maszyny w Ustawieniach. Pliku zespołu w repozytorium nie zmienia.',
    when: 'Gdy otwierasz ustawienia strażnika, zaczynasz czat albo zmieniasz tryb uprawnień.',
    why: 'Żeby maszyna albo zespół mogły narzucić sufit uprawnień, którego nie da się poluzować w innych ustawieniach.'
  },
  {
    id: 'agent-sessions',
    title: 'Sesje agentów',
    paths:
      '~/.claude/projects, ~/.codex/sessions, ~/.copilot/session-state (albo foldery z CLAUDE_CONFIG_DIR, CODEX_HOME, COPILOT_HOME)',
    access: 'read',
    files: [
      'src/main/services/usage.ts',
      'src/main/services/native-sessions.ts',
      'src/main/services/session-history.ts',
      'src/main/services/history-search.ts',
      'src/main/services/agent-work.ts'
    ],
    what: 'Czyta pliki sesji agentów, żeby policzyć tokeny, wznowić sesję tego samego agenta i pokazać historię sesji. Do historii czyta tylko początek każdego pliku: identyfikator, czas startu, folder, gałąź i pierwszą linię pierwszej wiadomości, a dla Claude Code także nazwę sesji z końca pliku. Pierwsza linia jest widoczna tylko w oknie historii, na liście czatów w panelu agenta i w widoku Praca agentów i nigdzie nie trafia ani do polecenia, ani do sieci. Niczego w tych plikach nie zmienia. Gdy w Ustawieniach → Prywatność i sieć włączysz „Wczytuj wcześniejsze wiadomości” (domyślnie wyłączone), przy otwarciu sesji z historii jako czat czyta też koniec tego jednego pliku i pokazuje ostatnie wiadomości w czacie; nie trafiają one do sieci ani do logów. Gdy w oknie historii włączysz „Szukaj w wiadomościach” (domyślnie wyłączone), wyszukiwanie czyta też treść plików z listy i pokazuje w tym oknie fragment wiadomości z trafieniem, z zamaskowanymi kluczami; niczego nie zapisuje i nie wysyła do sieci ani do logów. Widok Praca agentów, gdy go otworzysz, czyta z tych plików (także z plików podagentów) wiadomości, zmienione pliki, zgody, czas i ostatnią odpowiedź, a z git w folderze sesji listę commitów; pokazuje je z zamaskowanymi kluczami, trzyma w pamięci do zamknięcia aplikacji, niczego nie zapisuje i nie wysyła do sieci ani do logów.',
    when: 'Dopiero po jednorazowej zgodzie na agenta (Ustawienia → Prywatność i sieć): gdy otwierasz wykres tokenów, tablicę zużycia albo historię sesji, gdy wznawiasz sesję, a także po turze agenta, żeby dolny pasek i zasobnik pokazały zużycie z dzisiaj.',
    why: 'Żeby pokazać zużycie, listę dawnych sesji i wznawiać je bez własnej bazy.'
  },
  {
    id: 'open-sessions',
    title: 'Otwarte sesje agentów',
    paths: '~/.claude/projects, ~/.codex/sessions (albo foldery z CLAUDE_CONFIG_DIR, CODEX_HOME)',
    access: 'read',
    files: ['src/main/services/session-watch.ts', 'src/main/services/session-tail.ts'],
    what: 'Czyta nowe linie w pliku sesji Claude Code albo Codexa, która właśnie pracuje w terminalu: nazwy zmienianych plików, polecenia i to, czy się udały. Trzyma je tylko w pamięci, do następnej tury tej sesji, i pokazuje tylko w oknie aplikacji. Nic nie trafia na dysk, do sieci ani do logów, a pliki sesji się nie zmieniają.',
    when: 'Dopiero po zgodzie na czytanie historii danego agenta: kilka sekund po tym, jak jego terminal coś wypisał, gdy okno aplikacji jest widoczne, i raz po końcu tury. Nie czyta sesji na innych maszynach.',
    why: 'Żeby ostrzec, gdy dwie sesje zmieniają te same pliki albo agent powtarza polecenie, które się nie udaje.'
  },
  {
    id: 'agent-config',
    title: 'Konfiguracja agentów',
    paths:
      '~/.claude.json, ~/.claude/settings.json, ~/.claude/plugins, ~/.codex/config.toml, ~/.cursor/mcp.json, ~/.gemini/settings.json i .claude, .cursor, .gemini w projekcie',
    access: 'read-write',
    files: ['src/main/services/integrations.ts', 'src/main/services/mcp-health.ts'],
    what: 'Czyta konfigurację agentów (serwery MCP, wtyczki). Zmienia ją tylko po Twoim potwierdzeniu: przy włączaniu i wyłączaniu serwera MCP, przy dodaniu serwera z zakładki Rozszerzenia i przy kopiowaniu jednego wpisu do innego agenta, który najpierw odkłada kopię pliku obok.',
    when: 'Gdy otwierasz wtyczki i MCP oraz po potwierdzeniu zmiany.',
    why: 'Żeby zarządzać serwerami MCP wszystkich agentów w jednym miejscu.'
  },
  {
    id: 'agent-login-files',
    title: 'Sprawdzenie logowania agenta',
    paths: '~/.grok/auth.json, ~/.gemini/oauth_creds.json',
    access: 'read',
    files: ['src/main/services/agent-login.ts'],
    what: 'Sprawdza tylko, czy plik logowania Grok Build albo Gemini CLI istnieje. Nie otwiera go i nie czyta jego treści.',
    when: 'Raz, po instalacji agenta z aplikacji.',
    why: 'Żeby po instalacji od razu otworzyć logowanie, ale tylko wtedy, gdy jest potrzebne.'
  },
  {
    id: 'session-mcp',
    title: 'Własny serwer Skribly w konfiguracji agenta',
    paths:
      '~/.claude.json, ~/.codex/config.toml, ~/.copilot/mcp-config.json, ~/.qwen/settings.json, ~/.gemini/settings.json, ~/.cursor/mcp.json, ~/.config/amp, ~/.config/opencode, ~/.config/goose (albo foldery z CLAUDE_CONFIG_DIR, CODEX_HOME, COPILOT_HOME, XDG_CONFIG_HOME) i ich odpowiedniki w projekcie',
    access: 'read',
    files: ['src/main/services/session-mcp.ts'],
    what: 'Sprawdza, czy konfiguracja agenta ma już serwer MCP Skribly. Niczego w niej nie zmienia: serwer na jedną sesję podaje agentowi przy starcie, z pliku w folderze danych aplikacji.',
    when: 'Przy starcie sesji agenta, tylko gdy włączysz serwer MCP Skribly w Ustawieniach → Eksperymentalne.',
    why: 'Żeby każda sesja miała te same narzędzia, a Twój własny wpis zostawał bez zmian.'
  },
  {
    id: 'agent-guard',
    title: 'Strażnik poleceń agentów',
    paths:
      '~/.claude/settings.json, ~/.codex/rules/skribly.rules, ~/.config/opencode/opencode.json (albo foldery z CLAUDE_CONFIG_DIR, CODEX_HOME, XDG_CONFIG_HOME)',
    access: 'read-write',
    files: ['src/main/services/agent-guard.ts', 'src/main/ipc.ts'],
    what: 'Tylko gdy sam włączysz strażnika w Ustawieniach i potwierdzisz listę plików: dopisuje reguły pytania przed groźnymi poleceniami (i wybrane grupy poleceń bez pytania) do konfiguracji Claude Code, Codex i OpenCode oraz skrypt haka do własnego folderu danych. Przed pierwszą zmianą pliku odkłada jego kopię w folderze danych, zapisuje w rejestrze, co dodał, i przy wyłączeniu usuwa dokładnie te wpisy. Twoich własnych wpisów nie zmienia.',
    when: 'Wyłącznie po potwierdzeniu w Ustawieniach, przy zmianie grup i przy wyłączeniu strażnika.',
    why: 'Żeby agenci zawsze pytali przed usuwaniem plików, force pushem, publikacją i innymi groźnymi poleceniami.'
  },
  {
    id: 'agent-hooks',
    title: 'Hooki stanu agentów',
    paths:
      '~/.claude/settings.json (albo folder z CLAUDE_CONFIG_DIR), ~/.gemini/settings.json (albo folder z GEMINI_CLI_HOME) i ~/.codex/hooks.json (albo folder z CODEX_HOME)',
    access: 'read-write',
    files: ['src/main/services/agent-hooks.ts', 'src/main/ipc.ts'],
    what: 'Tylko gdy sam włączysz hooki w Ustawieniach → Sesje i sterowanie i potwierdzisz: dopisuje do klucza hooks po jednym wpisie na zdarzenie, uruchamiającym skrypt z folderu danych aplikacji, a przed pierwszą zmianą odkłada kopię pliku w folderze danych. Usunięcie zabiera dokładnie te wpisy; Twoich własnych hooków nie zmienia.',
    when: 'Wyłącznie po potwierdzeniu w Ustawieniach, przy włączeniu i usunięciu hooków.',
    why: 'Żeby agent sam zgłaszał pracę, pytanie o zgodę i koniec tury.'
  },
  {
    id: 'plan-limits',
    title: 'Limity abonamentu',
    paths:
      '~/.claude/settings.json i najnowszy plik w ~/.codex/sessions (albo foldery z CLAUDE_CONFIG_DIR, CODEX_HOME)',
    access: 'read-write',
    files: ['src/main/services/plan-limits.ts', 'src/main/services/limit-brake.ts', 'src/main/ipc.ts'],
    what: 'Tylko gdy sam zainstalujesz rejestrator w Ustawieniach → Koszt i potwierdzisz: ustawia statusLine Claude Code na skrypt w folderze danych aplikacji, najpierw odkłada kopię pliku, a Twoją własną linię statusu zapamiętuje i uruchamia dalej. Skrypt zapisuje w folderze danych tylko procenty i czasy odnowienia limitów 5-godzinnego i tygodniowego. Usunięcie przywraca poprzednią linię statusu. Dla Codex czyta koniec najnowszego pliku sesji, tylko po zgodzie na odczyt jego historii, i niczego tam nie zmienia.',
    when: 'Instalacja i usunięcie tylko po potwierdzeniu; odczyt przy otwarciu okna i co 3 minuty, gdy okno jest widoczne, jeśli limity w górnym pasku są włączone; także odczyt zapisanych limitów Claude z własnego folderu danych przed automatycznym startem Claude, gdy wstrzymywanie przy niskim limicie jest włączone.',
    why: 'Żeby limity abonamentu Claude i Codex były widoczne w górnym pasku bez przełączania się do terminala.'
  },
  {
    id: 'agent-commands',
    title: 'Polecenia i skille agentów',
    paths:
      '.claude/commands, .claude/skills, .agents/skills, ~/.claude/skills, ~/.agents/skills, ~/.codex/skills, ~/.codex/prompts, ~/.cursor/commands, ~/.cursor/skills, ~/.gemini/commands, ~/.gemini/skills, ~/.copilot/skills, ~/.config/opencode i odpowiedniki w projekcie',
    access: 'read',
    files: ['src/main/services/agent-tools.ts', 'src/main/services/local-skills.ts'],
    what: 'Czyta polecenia i skille agentów, żeby je pokazać i wstawić do panelu.',
    when: 'Gdy otwierasz podpowiedzi poleceń agenta w panelu i gdy wpisujesz dwukropek w polu wiadomości.',
    why: 'Żebyś widział, co agent potrafi w tym projekcie.'
  },
  {
    id: 'project-folders',
    title: 'Foldery projektów',
    paths: 'foldery projektów, które dodałeś, i folder wybrany do klonowania',
    access: 'read-write',
    files: [
      'src/main/services/projects.ts',
      'src/main/services/files.ts',
      'src/main/services/git.ts',
      'src/main/services/additions-store.ts',
      'src/main/services/vcs.ts'
    ],
    what: 'Czyta pliki projektu, jego stan w git i dokumentację. Zapisuje tylko to, co zrobisz sam: edycję pliku, stage i commit, zmianę gałęzi, klon repozytorium, folder .skribly (zadania, rozszerzenia zespołu), reguły .cursor/rules oraz skille w .claude/skills i .agents/skills.',
    when: 'Gdy pracujesz w projekcie.',
    why: 'To są Twoje projekty: po to jest aplikacja.'
  },
  {
    id: 'worktrees',
    title: 'Foldery worktree',
    paths: '~/.skribly/worktrees albo folder z Ustawień',
    access: 'read-write',
    files: [
      'src/main/services/worktrees.ts',
      'src/main/services/worktree-board.ts',
      'src/main/services/worktree-conflicts.ts'
    ],
    what: 'Tworzy i usuwa osobne kopie robocze (git worktree) dla zadań i agentów. Widok Drzewa robocze czyta stan każdego drzewa lokalnym gitem, bez sieci, i usuwa tylko czyste, scalone albo wypchnięte drzewo po Twoim potwierdzeniu, bez kasowania gałęzi. Na próbę scala też drzewa, które zmieniły te same pliki, i od razu usuwa pliki tymczasowe tej próby.',
    when: 'Gdy zaczynasz zadanie w osobnym worktree, gdy otwierasz widok Drzewa robocze i gdy usuwasz drzewo.',
    why: 'Żeby agenci nie edytowali tych samych plików naraz.'
  },
  {
    id: 'control-file',
    title: 'Plik lokalnego API',
    paths: '~/.skribly/control.json',
    access: 'write',
    files: ['src/main/services/control.ts'],
    what: 'Zapisuje port i losowy token lokalnego API, z prawami tylko dla właściciela. Polecenie skribly czyta ten plik.',
    when: 'Przy każdym starcie aplikacji, gdy lokalne API jest włączone.',
    why: 'Żeby polecenie skribly wiedziało, dokąd się połączyć.'
  },
  {
    id: 'cli-shim',
    title: 'Polecenie skribly',
    paths: '~/.local/bin/skribly albo %LOCALAPPDATA%/Skribly/bin',
    access: 'write',
    files: ['src/main/services/cli-shim.ts'],
    what: 'Zapisuje mały skrypt, który uruchamia polecenie skribly.',
    when: 'Tylko po kliknięciu instalacji polecenia skribly.',
    why: 'Żeby agenci i Ty mogli wywołać skribly z terminala.'
  },
  {
    id: 'editor-extensions',
    title: 'Rozszerzenia edytorów',
    paths: '~/.vscode/extensions, ~/.cursor/extensions, ~/.windsurf/extensions, ~/.vscode-oss/extensions',
    access: 'read',
    files: ['src/main/services/themes.ts'],
    what: 'Czyta motywy z zainstalowanych rozszerzeń edytorów: tylko pliki JSON, kod rozszerzeń się nie uruchamia.',
    when: 'Gdy otwierasz wybór motywu.',
    why: 'Żebyś mógł użyć motywu, który już masz w edytorze.'
  },
  {
    id: 'activity-folders',
    title: 'Foldery z kodem do aktywności',
    paths: '~/Developer, ~/Projects, ~/code i inne foldery, które wskażesz',
    access: 'read',
    files: ['src/main/services/activity.ts'],
    what: 'Szuka repozytoriów git i czyta z nich historię commitów, żeby narysować kalendarz aktywności. Niczego nie zmienia.',
    when: 'Gdy otwierasz kartę aktywności i po zmianie listy folderów.',
    why: 'Żeby pokazać Twoją pracę ze wszystkich repozytoriów.'
  },
  {
    id: 'design-downloads',
    title: 'Pobrane projekty z Claude Design',
    paths: '~/Downloads/Skribly Design',
    access: 'write',
    files: ['src/main/services/integrations.ts'],
    what: 'Zapisuje pliki pobrane z claude.ai w karcie Claude (eksport z Claude Design).',
    when: 'Tylko gdy sam pobierzesz plik w tej karcie.',
    why: 'Żeby pobrane pliki były w jednym, znanym miejscu.'
  },
  {
    id: 'update-package',
    title: 'Paczka aktualizacji',
    paths: 'folder tymczasowy systemu (skribly-update-…)',
    access: 'write',
    files: ['src/main/services/mac-updater.ts'],
    what: 'Pobiera i rozpakowuje nową wersję, a po zamknięciu aplikacji podmienia pakiet aplikacji (macOS).',
    when: 'Gdy aktualizacje są włączone i jest nowsza wersja.',
    why: 'Żeby zainstalować aktualizację bez ręcznego kopiowania.'
  },
  {
    id: 'tool-locations',
    title: 'Miejsca instalacji narzędzi',
    paths:
      'PATH, ~/.local/bin, /opt/homebrew/bin, /usr/local/bin, ~/.claude/local, foldery rozszerzeń edytorów, ścieżki Dockera',
    access: 'read',
    files: [
      'src/main/env.ts',
      'src/main/services/agents.ts',
      'src/main/services/cursor.ts',
      'src/main/services/docker.ts'
    ],
    what: 'Szuka programów agentów, gita, gh, dockera i edytorów. Sprawdza tylko, czy istnieją, i pyta je o wersję.',
    when: 'Przy starcie i gdy otwierasz widok agentów.',
    why: 'Żeby pokazać, których agentów już masz.'
  },
  {
    id: 'other-tools',
    title: 'Pliki innych narzędzi (import)',
    paths:
      '~/.local/state/herdr-core, ~/.config/herdr-core, ~/.config/herdr-app/shared.json, ~/.config/herdr/session.json, ~/.claude.json, ~/.claude, ~/.codex, ~/.cursor, ~/.gemini, ~/.config/opencode, ~/.copilot',
    access: 'read',
    files: [
      'src/main/services/transfer/service.ts',
      'src/main/services/importers/files.ts',
      'src/main/services/importers/herdr-app.ts',
      'src/main/services/importers/herdr-terminal.ts',
      'src/main/services/importers/agent-files.ts'
    ],
    what: 'Czyta pliki Herdr (przestrzenie, karty, terminale) oraz reguły, polecenia, skille i wpisy MCP agentów, żeby pokazać podgląd tego, co można zaimportować. Niczego w nich nie zmienia, nie czyta wartości zmiennych środowiskowych ani plików poza folderem domowym i niczego nie wysyła.',
    when: 'Tylko gdy otworzysz Ustawienia, Import i eksport, i klikniesz Podgląd.',
    why: 'Żebyś nie musiał odtwarzać ręcznie tego, co już zbudowałeś w innych narzędziach.'
  },
  {
    id: 'transfer-archive',
    title: 'Archiwum eksportu i kopie zapasowe importu',
    paths: 'plik archiwum, który wskażesz, i folder backups w folderze danych aplikacji',
    access: 'read-write',
    files: ['src/main/services/transfer/service.ts', 'src/main/services/transfer/archive.ts'],
    what: 'Zapisuje archiwum ZIP z Twoimi danymi tam, gdzie wskażesz, i czyta archiwum, które wskażesz. Przy imporcie kopiuje zastępowane dane do folderu backups.',
    when: 'Tylko po kliknięciu Eksportuj albo Importuj zaznaczone.',
    why: 'Żebyś mógł przenieść swoje dane na inny komputer i cofnąć import.'
  },
  {
    id: 'plugin-review-copy',
    title: 'Kopia przejrzanej wtyczki',
    paths: 'nowy folder tymczasowy systemu (skribly-plugin-…)',
    access: 'read-write',
    files: ['src/main/services/plugin-git.ts'],
    what: 'Przy włączaniu wtyczki zapisuje przejrzaną wersję jej plików z historii wtyczki do nowego folderu tymczasowego, czyta z niej manifest i skrót plików, a potem od razu usuwa ten folder.',
    when: 'Tylko gdy włączasz wtyczkę na stronie Rozbuduj agenta.',
    why: 'Żeby włączyć dokładnie tę wersję, którą przejrzałeś, a nie pliki, które mogły się zmienić w międzyczasie.'
  },
  {
    id: 'plugin-code-run',
    title: 'Folder uruchomienia kodu wtyczki',
    paths: 'nowy folder tymczasowy systemu (skribly-plugin-run-…)',
    access: 'read-write',
    files: ['resources/hooks/plugin-sandbox.mjs', 'src/main/services/plugin-git.ts'],
    what: 'Gdy uruchamiasz testy wtyczki albo pozwalasz agentowi uruchomić jej kod, tworzy nowy folder tymczasowy, który w piaskownicy służy temu uruchomieniu jako folder domowy i tymczasowy (z pamięcią podręczną npm), a po uruchomieniu od razu go usuwa.',
    when: 'Tylko gdy uruchamiasz testy wtyczki albo zgadzasz się na uruchomienie jej kodu podczas budowania.',
    why: 'Żeby kod wtyczki nie widział Twojego folderu domowego i nie zostawiał plików poza swoim folderem.'
  },
  {
    id: 'text-only-run',
    title: 'Pusty folder dla krótkich tekstów',
    paths: 'nowy folder tymczasowy systemu (skribly-text-…)',
    access: 'read-write',
    files: ['src/main/services/headless.ts'],
    what: 'Gdy Antigravity pisze dla Ciebie krótki tekst, na przykład opis commita, uruchamia go w nowym pustym folderze, a po odpowiedzi od razu usuwa ten folder.',
    when: 'Gdy prosisz Antigravity o opis commita, opis pull requesta, przewodnik po zmianach albo propozycję następnej wiadomości.',
    why: 'Żeby Antigravity nie mógł przy tym zmienić plików projektu, bo nie ma trybu, który tylko odpowiada.'
  },
  {
    id: 'pane-start',
    title: 'Folder startowy panelu',
    paths: 'folder projektu albo Twój folder domowy',
    access: 'start',
    files: ['src/main/services/pty.ts', 'src/main/services/install.ts'],
    what: 'Panel i terminal instalacji startują w folderze projektu albo, gdy go nie ma, w Twoim folderze domowym. Co tam zrobi program w panelu, zależy od tego programu.',
    when: 'Gdy otwierasz panel albo uruchamiasz instalację.',
    why: 'Żeby panel zaczynał tam, gdzie pracujesz.'
  },
  {
    id: 'pane-processes',
    title: 'Procesy paneli i pamięć komputera',
    paths: 'lista procesów systemu (ps, lsof, ss, netstat albo PowerShell), /proc/meminfo, vm_stat',
    access: 'read',
    files: ['src/main/services/resources.ts'],
    what: 'Widok Zasoby czyta pamięć, procesor i porty procesów w drzewach paneli aplikacji oraz wolną pamięć i swap komputera, narzędziami samego systemu, bez sieci. Niczego nie zapisuje i niczego nie wysyła. Zatrzymuje jeden proces z drzewa panelu tylko po Twoim potwierdzeniu. Czyta też wolne miejsce dysku z folderem domowym.',
    when: 'Co 3 sekundy, tylko gdy widok Zasoby jest otwarty, a okno widoczne.',
    why: 'Żeby było widać, który agent zajmuje pamięć komputera.'
  }
] as const satisfies readonly FolderUse[]

export type FolderUseId = (typeof FOLDER_USES)[number]['id']

export interface Unreached {
  id: string
  title: string
  text: string
}

export const UNREACHED_BY_SWITCH = [
  {
    id: 'agents',
    title: 'Agenci w panelach',
    text: 'Claude Code, Codex, Cursor i inni to programy, które uruchamiasz w panelach. Mają własne połączenia, własne tokeny i własne ustawienia. Ten przełącznik ich nie dotyczy.'
  },
  {
    id: 'background-agents',
    title: 'Agenci uruchamiani w tle',
    text: 'Podpowiedź commita, potoki, recenzja drugiego agenta i zadania z narzędzi MCP uruchamiają tych samych agentów bez panelu. Recenzent dostaje zmiany z folderu rozmowy, bez znalezionych w nich kluczy. Ich ruch sieciowy jest ruchem agenta, nie aplikacji.'
  },
  {
    id: 'mcp-npx',
    title: 'Serwery MCP i npx',
    text: 'Polecenia claude mcp oraz npx uruchamiane z konfiguracji serwerów MCP mają własny ruch sieciowy. To ruch tych programów, nie aplikacji.'
  },
  {
    id: 'terminals',
    title: 'Terminale i SSH',
    text: 'Powłoka, polecenia i połączenia SSH w panelach działają jak w zwykłym terminalu.'
  },
  {
    id: 'browser-pane',
    title: 'Podgląd przeglądarki',
    text: 'Strony, które otwierasz w podglądzie, ładuje sama przeglądarka, jak w każdej innej. Tekst, który nie jest adresem, trafia do wyszukiwarki wybranej w Ustawieniach (na początku DuckDuckGo).'
  },
  {
    id: 'external-links',
    title: 'Odnośniki',
    text: 'Odnośnik otwiera się w systemowej przeglądarce dopiero po Twoim kliknięciu.'
  },
  {
    id: 'window-capture',
    title: 'Zrzut okna',
    text: 'Spinacz, Okno… pokazuje listę okien otwartych na pulpicie i zapisuje zrzut wybranego okna w folderze danych aplikacji, jako załącznik szkicu. Nic nie jest przechwytywane, dopóki nie otworzysz tej listy, a zrzut opuszcza ten komputer tylko wtedy, gdy wyślesz szkic. Na macOS system pyta o zgodę na nagrywanie ekranu. Tekst widoczny na zrzucie odczytuje na tym komputerze systemowe rozpoznawanie tekstu (na macOS Vision, na Windowsie Windows.Media.Ocr, na Linuksie tesseract, jeśli jest zainstalowany) i zapisuje go obok zrzutu jako plik tekstowy, który też trafia do szkicu.'
  }
] as const satisfies readonly Unreached[]
