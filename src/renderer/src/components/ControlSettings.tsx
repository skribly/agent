/*
 * Settings → Sesje i sterowanie: session restore, tmux keep-alive, auto-settle, reminders, worktree directory, agent
 * hooks, SSH machines, remote view, local control API, the skribly CLI, the skribly skill and MCP snippets, grouped
 * into tabs with lifted form drafts so switching tabs preserves half-filled inputs.
 */
import { Download, Plus, Server, Trash2, Wand2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { activeProjects } from '@shared/project-archive'
import { SETTLE_DAYS } from '@shared/session-settle'
import type { ControlInfo, Machine, Settings } from '@shared/types'
import { Button, IconButton } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'
import { Segmented } from '@skribly/ui/navigation'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { AgentHooksSettings } from './AgentHooksSettings'
import { RemoteViewSettings } from './RemoteViewSettings'
import { Head, Option, Snippet } from './settings-rows'
import { SettingsTabs } from './SettingsTabs'
import { Choice, Switch } from './ui'

const dayChoices = () =>
  SETTLE_DAYS.map((n) => ({
    value: String(n),
    label: n ? `${n} ${tr(n === 1 ? 'dzień' : 'dni')}` : tr('Nigdy')
  }))

export function ControlSettings({ settings }: { settings: Settings }) {
  const { saveSettings, projects, projectId } = useApp()
  const save = (patch: Partial<Settings>) => void attempt(() => saveSettings(patch))
  const [info, setInfo] = useState<ControlInfo>()
  const [dirDraft, setDirDraft] = useState({ base: settings.worktreesDir, value: settings.worktreesDir })
  const dir = dirDraft.base === settings.worktreesDir ? dirDraft.value : settings.worktreesDir
  const [machine, setMachine] = useState<Machine>({ id: '', label: '', host: '' })
  const [target, setTarget] = useState(projectId || activeProjects(projects)[0]?.id || '')
  useEffect(() => {
    let live = true
    const enabled = settings.controlApi
    void api
      .controlInfo()
      .then((next) => {
        if (live) setInfo(enabled ? next : { ...next, running: false })
        return next
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [settings.controlApi])
  const cli = info?.cliInstalled ? 'skribly' : info?.cliPath || 'skribly'
  const [mcpAccess, setMcpAccess] = useState<'read' | 'write'>('read')
  const mcpArgs = mcpAccess === 'write' ? ['mcp', '--allow-writes'] : ['mcp']

  return (
    <>
      <Head
        title="Sesje i sterowanie"
        text="Jak multiplekser agentów: sesje przetrwają restart, każdy agent może dostać własny worktree albo pracować na serwerze przez SSH, a inni agenci i skrypty sterują nimi poleceniem skribly albo przez MCP."
      />
      <SettingsTabs
        section="control"
        label="Sesje i sterowanie"
        panels={{
          sessions: (
            <>
              <div className="card" style={{ padding: '4px 16px' }}>
                <Option
                  title="Odtwarzaj sesje po restarcie"
                  text="Karty, podziały i panele wracają na swoje miejsca. Claude Code i Codex wznawiają rozmowę z natywnej sesji (claude --resume, codex resume); pozostałe panele startują jako świeża powłoka w tym samym katalogu."
                >
                  <Switch
                    on={settings.restoreSessions}
                    onChange={(restoreSessions) => save({ restoreSessions })}
                    label="Odtwarzaj sesje"
                  />
                </Option>
                <Option
                  title="Agenci działają dalej po restarcie"
                  text="Lokalne panele działają w sesjach tmux na osobnym serwerze (gniazdo „skribly”). Zamknięcie albo aktualizacja aplikacji tylko odłącza panele, a po starcie wracają do tych samych procesów. Wymaga zainstalowanego tmux (macOS, Linux); bez niego panele działają jak zwykle. Zamknięcie panelu kończy jego sesję."
                >
                  <Switch
                    on={settings.keepSessions}
                    onChange={(keepSessions) => save({ keepSessions })}
                    label="Agenci działają dalej po restarcie"
                  />
                </Option>
                <Option
                  title="Załatwiaj sesje bez aktywności"
                  text="Bezczynna sesja agenta bez żadnej tury i bez wpisywania przez tyle dni dostaje znak „Załatwiona”. Otworzysz ją ponownie tym samym przyciskiem. Przypięte i odłożone sesje zostają."
                >
                  <Choice
                    label="Załatwiaj sesje bez aktywności"
                    className="choice-narrow"
                    value={String(settings.settleAfterDays)}
                    onChange={(value) => save({ settleAfterDays: Number(value) })}
                    options={dayChoices()}
                  />
                </Option>
                <Option
                  title="Przypominaj o zostawionych sesjach"
                  text="Sesja agenta bez żadnej tury i bez wpisywania przez tyle dni trafia na listę w Skrzynce widoku Agenci, a aplikacja mówi o niej jeden raz. Przypięte, odłożone i załatwione sesje pomija."
                >
                  <Choice
                    label="Przypominaj o zostawionych sesjach"
                    className="choice-narrow"
                    value={String(settings.remindAfterDays)}
                    onChange={(value) => save({ remindAfterDays: Number(value) })}
                    options={dayChoices()}
                  />
                </Option>
                <Option
                  title="Załatwiaj sesje po scaleniu pull requesta"
                  text="Gdy pull request gałęzi z katalogu sesji zostanie scalony, bezczynna sesja dostaje znak „Załatwiona”. Aplikacja pyta gh co 10 minut, tylko przy widocznym oknie."
                >
                  <Switch
                    on={settings.settleMerged}
                    onChange={(settleMerged) => save({ settleMerged })}
                    label="Załatwiaj sesje po scaleniu pull requesta"
                  />
                </Option>
                <Option
                  title="Katalog worktree"
                  text="Gdzie powstają osobne kopie robocze dla agentów (pusty = ~/.skribly/worktrees/<repo>/<gałąź>). Usunięcie worktree nigdy nie kasuje gałęzi."
                >
                  <div className="row">
                    <Input
                      style={{ width: 280 }}
                      value={dir}
                      placeholder="~/.skribly/worktrees"
                      onChange={(e) => setDirDraft({ base: settings.worktreesDir, value: e.target.value })}
                      onBlur={() => dir !== settings.worktreesDir && save({ worktreesDir: dir.trim() })}
                    />
                  </div>
                </Option>
              </div>
              <AgentHooksSettings />
            </>
          ),
          machines: (
            <>
              <h3 style={{ margin: '0 0 8px' }}>Maszyny SSH</h3>
              <p className="muted small" style={{ marginBottom: 10 }}>
                Agent może pracować na serwerze: Skribly otwiera <code>ssh -t</code>, przechodzi do katalogu i uruchamia
                agenta tam. Logowanie obsługuje OpenSSH (klucze w ssh-agent albo ~/.ssh/config) — Skribly nie
                przechowuje haseł.
              </p>
              <div className="card" style={{ padding: 0 }}>
                {settings.machines.map((m) => (
                  <div key={m.id} className="plugin-row">
                    <Server size={16} color="var(--muted)" />
                    <div className="grow">
                      <strong>{m.label}</strong> <code className="small muted">{m.host}</code>
                    </div>
                    <IconButton
                      label="Usuń"
                      variant="danger"
                      size="sm"
                      onPress={() => save({ machines: settings.machines.filter((x) => x.id !== m.id) })}
                    >
                      <Trash2 />
                    </IconButton>
                  </div>
                ))}
                <div className="plugin-row">
                  <Input
                    placeholder="Nazwa, np. serwer-ci"
                    value={machine.label}
                    onChange={(e) => setMachine({ ...machine, label: e.target.value })}
                    style={{ width: 180 }}
                  />
                  <Input
                    className="grow"
                    placeholder="user@host albo alias z ~/.ssh/config"
                    value={machine.host}
                    onChange={(e) => setMachine({ ...machine, host: e.target.value })}
                  />
                  <Button
                    size="sm"
                    isDisabled={!machine.label.trim() || !/^[\w.@:-]+$/.test(machine.host.trim())}
                    onPress={() => (
                      save({
                        machines: [
                          ...settings.machines,
                          {
                            id: `m${Date.now().toString(36)}`,
                            label: machine.label.trim(),
                            host: machine.host.trim()
                          }
                        ]
                      }),
                      setMachine({ id: '', label: '', host: '' })
                    )}
                  >
                    <Plus /> Dodaj
                  </Button>
                </div>
              </div>
              <RemoteViewSettings />
            </>
          ),
          api: (
            <>
              <h3 style={{ margin: '0 0 8px' }}>Sterowanie agentami z CLI i MCP</h3>
              <div className="card" style={{ padding: '4px 16px' }} data-tour="control-mcp">
                <Option
                  title="Lokalne API sterowania"
                  text={
                    <>
                      Nasłuchuje tylko na 127.0.0.1 z losowym tokenem zapisanym w{' '}
                      <code>{info?.file || '~/.skribly/control.json'}</code> (prawa 600). Dzięki niemu agent może
                      uruchomić drugiego agenta, wysłać mu polecenie, poczekać na wynik i go przeczytać.
                    </>
                  }
                >
                  <div className="row">
                    {info && (
                      <span className={`badge ${info.running ? 'ok' : ''}`}>
                        {info.running ? `działa · port ${info.port}` : 'wyłączone'}
                      </span>
                    )}
                    <Switch
                      on={settings.controlApi}
                      onChange={(controlApi) => save({ controlApi })}
                      label="Lokalne API sterowania"
                    />
                  </div>
                </Option>
                <Option
                  title="Polecenie skribly"
                  text={
                    info?.cliInstalled ? (
                      <>
                        Zainstalowane: <code>{info.cliPath}</code>
                      </>
                    ) : (
                      'Dodaje polecenie skribly do PATH (~/.local/bin na macOS i Linuksie, %LOCALAPPDATA%\\Skribly\\bin na Windows).'
                    )
                  }
                >
                  <Button
                    variant="outline"
                    onPress={() =>
                      void attempt(
                        async () => (
                          useApp.getState().toast('ok', await api.controlInstallCli()),
                          setInfo(await api.controlInfo())
                        )
                      )
                    }
                  >
                    <Download /> {info?.cliInstalled ? 'Zainstaluj ponownie' : 'Zainstaluj'}
                  </Button>
                </Option>
                <Option
                  title="Skill „skribly” dla agentów"
                  text="Uczy Claude Code i Codexa, kiedy i jak delegować pracę innym agentom: recenzent obok, wykonawca w osobnym worktree, czekanie na wynik i jego odczyt."
                >
                  <div className="row">
                    <Choice
                      label="Projekt"
                      value={target || undefined}
                      onChange={setTarget}
                      options={activeProjects(projects, target).map((p) => ({ value: p.id, label: p.name }))}
                    />
                    <Button
                      variant="outline"
                      isDisabled={!target}
                      onPress={() =>
                        void attempt(
                          async () => (await api.skillInstallSkribly(target)).join('\n'),
                          'Skill skribly zainstalowany w projekcie.'
                        )
                      }
                    >
                      <Wand2 /> Zainstaluj
                    </Button>
                  </div>
                </Option>
              </div>
              <div className="col" style={{ gap: 10, marginTop: 14 }}>
                <Snippet
                  label="Przykład z terminala albo od agenta"
                  text={`${cli} agent start reviewer --kind claude --project . --prompt "Przejrzyj zmiany z git diff"\n${cli} agent wait reviewer --until done --timeout 600\n${cli} agent read reviewer --lines 60`}
                />
                <div className="row wrap" style={{ gap: 8 }}>
                  <Segmented
                    label="Narzędzia serwera MCP"
                    size="sm"
                    value={mcpAccess}
                    onChange={setMcpAccess}
                    options={[
                      { value: 'read', label: 'Tylko odczyt (domyślnie)' },
                      { value: 'write', label: 'Z zapisem (--allow-writes)' }
                    ]}
                  />
                  <span className="small muted">
                    Z --allow-writes każde narzędzie, które coś zmienia, najpierw pyta Cię w oknie Skribly i działa
                    dopiero po Twojej zgodzie.
                  </span>
                </div>
                <Snippet
                  label="Claude Code — serwer MCP"
                  text={
                    mcpAccess === 'write'
                      ? `claude mcp add skribly -- ${cli} mcp --allow-writes`
                      : `claude mcp add skribly -- ${cli} mcp`
                  }
                />
                <Snippet
                  label="Codex — ~/.codex/config.toml"
                  text={`[mcp_servers.skribly]\ncommand = "${cli}"\nargs = ${JSON.stringify(mcpArgs).replace(/,/g, ', ')}`}
                />
                <Snippet
                  label="Cursor / Gemini — mcp.json / settings.json"
                  text={JSON.stringify({ mcpServers: { skribly: { command: cli, args: mcpArgs } } }, null, 2)}
                />
              </div>
            </>
          )
        }}
      />
    </>
  )
}
