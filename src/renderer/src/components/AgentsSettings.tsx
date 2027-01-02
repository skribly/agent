/*
 * Settings → Agenci: default agent, automatic CLI updates, detected agent cards, custom CLI agents, default and
 * stage-based models, prompt suggestions, short-text model, chat title instruction, and queue, compacting, keep-awake
 * and concurrency pool limits, grouped into tabs with lifted form drafts so switching tabs keeps half-filled inputs.
 */
import { BookMarked, Check, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { validModelName } from '@shared/preferences'
import type { AgentId, Settings } from '@shared/types'
import { Button, IconButton } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { LOGIN_AGENTS } from '../lib/first-agent'
import { attempt, useApp } from '../store/app'
import { CliUpdateButton, InstallButton, InstallDetails, useCliUpdates } from './Install'
import { ResetSetting } from './PrefRow'
import { PromptLibrary } from './PromptSuggest'
import { Head, Option, splitArgs } from './settings-rows'
import { SettingsTabs } from './SettingsTabs'
import { AgentLimitsCard, StageModelsCard } from './StageModelSettings'
import { AgentAvatar, Choice, Spinner, Switch } from './ui'

interface ShortTextDraft {
  baseUrl: string
  baseModel: string
  url: string
  model: string
}

interface TitleDraft {
  base: string
  value: string
}

interface CustomAgentDraft {
  name: string
  command: string
  args: string
  resume: string
  color: string
}

const EMPTY_CUSTOM_AGENT: CustomAgentDraft = {
  name: '',
  command: '',
  args: '',
  resume: '',
  color: '#64748B'
}

function ShortTextSettings({
  settings,
  draft,
  setDraft
}: {
  settings: Settings
  draft: ShortTextDraft
  setDraft: (next: ShortTextDraft) => void
}) {
  const saveSettings = useApp((s) => s.saveSettings)
  const savedUrl = settings.shortText?.url || ''
  const savedModel = settings.shortText?.model || ''
  const synced = draft.baseUrl === savedUrl && draft.baseModel === savedModel
  const url = synced ? draft.url : savedUrl
  const model = synced ? draft.model : savedModel
  const save = () =>
    void attempt(async () => {
      const next = url.trim() && model.trim() ? { url: url.trim(), model: model.trim() } : undefined
      await saveSettings({ shortText: next })
      const kept = useApp.getState().settings?.shortText
      setDraft({ baseUrl: kept?.url || '', baseModel: kept?.model || '', url, model })
      if (next && !useApp.getState().settings?.shortText)
        throw new Error(
          'Adres musi wskazywać ten komputer (localhost, 127.0.0.1 albo [::1]), zaczynać się od http:// albo https:// i nie może zawierać hasła.'
        )
    })
  return (
    <Option
      title="Model do krótkich tekstów"
      text="Opcjonalny punkt zgodny z OpenAI na tym komputerze (na przykład lokalna Ollama: http://localhost:11434/v1). Nadaje czatom tytuł po pierwszej odpowiedzi, zamiast używać do tego agenta. Puste pola wyłączają tę funkcję. Adres spoza tego komputera jest odrzucany i żaden klucz nie jest wysyłany."
    >
      <div className="row" style={{ gap: 8 }}>
        <Input
          aria-label="Adres modelu do krótkich tekstów"
          placeholder="http://localhost:11434/v1"
          value={url}
          onChange={(e) => setDraft({ baseUrl: savedUrl, baseModel: savedModel, url: e.target.value, model })}
          onBlur={save}
          style={{ fontFamily: 'var(--mono)', fontSize: 12, minWidth: 220 }}
        />
        <Input
          aria-label="Nazwa modelu do krótkich tekstów"
          placeholder="llama3.2"
          value={model}
          onChange={(e) => setDraft({ baseUrl: savedUrl, baseModel: savedModel, url, model: e.target.value })}
          onBlur={save}
          style={{ fontFamily: 'var(--mono)', fontSize: 12, width: 140 }}
        />
      </div>
    </Option>
  )
}

function TitleInstructionSettings({
  settings,
  draft,
  setDraft
}: {
  settings: Settings
  draft: TitleDraft
  setDraft: (next: TitleDraft) => void
}) {
  const saveSettings = useApp((s) => s.saveSettings)
  const saved = settings.titleInstruction || ''
  const instruction = draft.base === saved ? draft.value : saved
  const save = () =>
    void attempt(async () => {
      const next = instruction.trim() || undefined
      if ((next || '') === (useApp.getState().settings?.titleInstruction || '')) return
      await saveSettings({ titleInstruction: next })
    })
  return (
    <Option
      title="Instrukcja do tytułów czatów"
      text="Własna wskazówka dodawana do polecenia, które pisze tytuł czatu, na przykład „zacznij od nazwy projektu” albo „po angielsku”. Działa, gdy ustawiony jest model do krótkich tekstów. Puste pole nic nie dodaje."
    >
      <Input
        aria-label="Instrukcja do tytułów czatów"
        placeholder="na przykład: zacznij od nazwy projektu"
        value={instruction}
        maxLength={500}
        onChange={(e) => setDraft({ base: saved, value: e.target.value })}
        onBlur={save}
        style={{ fontSize: 12, minWidth: 320 }}
      />
    </Option>
  )
}

function DefaultModels({
  settings,
  drafts,
  setDrafts
}: {
  settings: Settings
  drafts: Record<string, string>
  setDrafts: (next: Record<string, string>) => void
}) {
  const { agents, saveSettings } = useApp()
  const installed = agents.filter((a) => a.installed)
  const commit = (agent: string) => {
    if (drafts[agent] === undefined) return
    const text = drafts[agent].trim()
    const rest = { ...drafts }
    delete rest[agent]
    setDrafts(rest)
    if (text && !validModelName(text)) {
      useApp.getState().toast('error', 'Nieprawidłowa nazwa modelu.')
      return
    }
    if (text === (settings.defaultModels[agent] ?? '')) return
    const next = { ...settings.defaultModels }
    if (text) next[agent] = text
    else delete next[agent]
    void attempt(() => saveSettings({ defaultModels: next }))
  }
  if (!installed.length) return null
  return (
    <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
      <div className="setting stacked" id="setting-defaultModels">
        <div className="text">
          <strong>Domyślny model</strong>
          <span>Model nowej sesji agenta, gdy nie wybierzesz innego. Puste pole: domyślny model samego agenta.</span>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {installed.map((a) => (
            <label key={a.id} className="row" style={{ gap: 6 }}>
              <span className="small">{a.name}</span>
              <Input
                aria-label={`${tr('Domyślny model')}: ${a.name}`}
                value={drafts[a.id] ?? settings.defaultModels[a.id] ?? ''}
                spellCheck={false}
                style={{ width: 160 }}
                onChange={(e) => setDrafts({ ...drafts, [a.id]: e.target.value })}
                onBlur={() => commit(a.id)}
              />
            </label>
          ))}
          <ResetSetting setting="defaultModels" />
        </div>
      </div>
    </div>
  )
}

function CustomAgents({ draft, setDraft }: { draft: CustomAgentDraft; setDraft: (next: CustomAgentDraft) => void }) {
  const { settings, saveSettings } = useApp()
  const list = settings?.customAgents || []
  const add = () => {
    const id =
      draft.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `agent-${Date.now().toString(36)}`
    if (list.some((c) => c.id === id)) return useApp.getState().toast('error', 'Agent o tej nazwie już istnieje.')
    void attempt(
      () =>
        saveSettings({
          customAgents: [
            ...list,
            {
              id,
              name: draft.name.trim(),
              command: draft.command.trim(),
              args: splitArgs(draft.args),
              resumeArgs: draft.resume.trim() ? splitArgs(draft.resume) : undefined,
              color: draft.color
            }
          ]
        }),
      `Dodano ${draft.name}. Znajdziesz go w oknie „Nowa sesja”.`
    )
    setDraft(EMPTY_CUSTOM_AGENT)
  }
  return (
    <>
      <h3 style={{ margin: '22px 0 8px' }}>Własni agenci</h3>
      <p className="muted small" style={{ marginBottom: 10 }}>
        Dowolne narzędzie wiersza poleceń jako agent — z panelem, stanem, powiadomieniami i sterowaniem przez{' '}
        <code>skribly</code>. Pierwsza wiadomość trafia jako ostatni argument. W poleceniu wznowienia{' '}
        <code>{'{id}'}</code> zastępuje identyfikator sesji.
      </p>
      <div className="card" style={{ padding: 0 }}>
        {list.map((c) => (
          <div key={c.id} className="plugin-row">
            <AgentAvatar id={`custom:${c.id}`} color={c.color} />
            <div className="grow">
              <strong>{c.name}</strong> <code className="small muted">{[c.command, ...(c.args || [])].join(' ')}</code>
            </div>
            <IconButton
              label="Usuń"
              variant="danger"
              size="sm"
              onPress={() => void attempt(() => saveSettings({ customAgents: list.filter((x) => x.id !== c.id) }))}
            >
              <Trash2 />
            </IconButton>
          </div>
        ))}
        <div className="plugin-row" style={{ flexWrap: 'wrap' }}>
          <Input
            style={{ width: 150 }}
            placeholder="Nazwa"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <Input
            style={{ width: 150 }}
            placeholder="Polecenie, np. llm"
            value={draft.command}
            onChange={(e) => setDraft({ ...draft, command: e.target.value })}
          />
          <Input
            className="grow"
            placeholder="Argumenty (opcjonalnie)"
            value={draft.args}
            onChange={(e) => setDraft({ ...draft, args: e.target.value })}
          />
          <Input
            style={{ width: 170 }}
            placeholder="Wznowienie, np. --resume {id}"
            value={draft.resume}
            onChange={(e) => setDraft({ ...draft, resume: e.target.value })}
          />
          <input
            type="color"
            aria-label="Kolor"
            value={draft.color}
            onChange={(e) => setDraft({ ...draft, color: e.target.value })}
            style={{ width: 34, height: 30, border: 0, background: 'none' }}
          />
          <Button size="sm" isDisabled={!draft.name.trim() || !draft.command.trim()} onPress={add}>
            <Plus /> Dodaj
          </Button>
        </div>
      </div>
    </>
  )
}

export function AgentsSettings() {
  const { agents, settings, saveSettings, refreshAgents } = useApp()
  const updates = useCliUpdates()
  const [busy, setBusy] = useState(false)
  const [library, setLibrary] = useState(false)
  const [customDraft, setCustomDraft] = useState<CustomAgentDraft>(EMPTY_CUSTOM_AGENT)
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({})
  const [shortText, setShortText] = useState<ShortTextDraft>(() => ({
    baseUrl: settings?.shortText?.url || '',
    baseModel: settings?.shortText?.model || '',
    url: settings?.shortText?.url || '',
    model: settings?.shortText?.model || ''
  }))
  const [titleDraft, setTitleDraft] = useState<TitleDraft>(() => ({
    base: settings?.titleInstruction || '',
    value: settings?.titleInstruction || ''
  }))

  const detect = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await refreshAgents(true)
        const all = useApp.getState().agents
        useApp.getState().toast('ok', `Wykryto ${all.filter((a) => a.installed).length} z ${all.length} agentów.`)
      } finally {
        setBusy(false)
      }
    })

  return (
    <>
      <Head
        title="Agenci"
        text="Skribly szuka agentów w PATH i w typowych katalogach instalacji. Po zainstalowaniu nowego kliknij „Wykryj ponownie”."
      >
        <Button variant="outline" onPress={() => void detect()} isDisabled={busy}>
          {busy ? <Spinner /> : <RefreshCw />} Wykryj ponownie
        </Button>
      </Head>
      <SettingsTabs
        section="agents"
        label="Agenci"
        panels={{
          agents: (
            <>
              {settings && (
                <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
                  <Option
                    title="Agent domyślny"
                    text="Podpowiadany przy zadaniach, audytach, skillach i poprawianiu commitów."
                  >
                    <Choice
                      label="Agent domyślny"
                      value={settings.defaultAgent}
                      onChange={(defaultAgent: AgentId) => void attempt(() => saveSettings({ defaultAgent }))}
                      options={agents.map((a) => ({
                        value: a.id,
                        label: a.name,
                        description: a.installed ? undefined : 'nie zainstalowano',
                        disabled: !a.installed && a.id !== settings.defaultAgent
                      }))}
                    />
                  </Option>
                  <Option
                    title="Aktualizuj CLI agentów automatycznie"
                    text="Gdy pojawi się nowsza wersja, aplikacja sama uruchomi w tle polecenie aktualizacji, to samo co pod przyciskiem Aktualizuj. Czeka, aż zamkniesz wszystkie sesje tego agenta. Dotyczy agentów zainstalowanych przez npm."
                  >
                    <Switch
                      on={settings.autoUpdateAgents}
                      onChange={(autoUpdateAgents) => void attempt(() => saveSettings({ autoUpdateAgents }))}
                      label="Aktualizuj CLI agentów automatycznie"
                    />
                  </Option>
                </div>
              )}
              <div className="grid cols-2">
                {agents.map((a) => {
                  const offer = updates[a.id]
                  return (
                    <div key={a.id} className="card col agent-card">
                      <div className="agent-card-head">
                        <div className="agent-card-id">
                          <AgentAvatar id={a.id} size={32} />
                          <div className="agent-card-meta">
                            <div className="agent-card-title">
                              <strong>{a.name}</strong>
                              {settings?.defaultAgent === a.id && <span className="badge accent">domyślny</span>}
                            </div>
                            <div className="tiny muted ellipsis">
                              {a.vendor} · <code>{a.command}</code>
                            </div>
                          </div>
                        </div>
                        <div className="agent-card-status">
                          {a.installed ? (
                            <span className="badge ok">
                              <Check />
                              <span className="ellipsis">{a.version || 'zainstalowany'}</span>
                            </span>
                          ) : (
                            <span className="badge warn">nie zainstalowano</span>
                          )}
                          {offer && <CliUpdateButton id={a.id} name={a.name} update={offer} />}
                        </div>
                      </div>
                      {a.installed ? (
                        <div className="row" style={{ gap: 6 }}>
                          <div
                            className="tiny muted ellipsis grow"
                            style={{ fontFamily: 'var(--mono)' }}
                            title={a.path}
                          >
                            {a.path || a.command}
                          </div>
                          {LOGIN_AGENTS.includes(a.id) && (
                            <InstallButton tool={`login:${a.id}`} primary={false} small />
                          )}
                        </div>
                      ) : (
                        <div className="col" style={{ gap: 6 }}>
                          <InstallButton tool={a.id} small label={`Zainstaluj ${a.name}`} />
                          <InstallDetails tool={a.id} command={a.install} />
                        </div>
                      )}
                      <div className="agent-card-foot">
                        <span
                          className="badge"
                          title={a.headless ? 'Ma tryb bez interfejsu' : 'Tylko interaktywny terminal'}
                        >
                          <span className="ellipsis">{a.headless ? <>terminal · czat · potoki</> : 'terminal'}</span>
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="agent-card-docs"
                          onPress={() => void api.openExternal(a.docs)}
                        >
                          <ExternalLink /> Dokumentacja
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
              <CustomAgents draft={customDraft} setDraft={setCustomDraft} />
            </>
          ),
          models: (
            <>
              {settings && <DefaultModels settings={settings} drafts={modelDrafts} setDrafts={setModelDrafts} />}
              <StageModelsCard />
            </>
          ),
          prompts: settings && (
            <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
              <Option
                title="Podpowiedzi promptów"
                text="Podczas pisania do agenta pole wiadomości podpowiada skille projektu po znaku /, zapisane prompty i propozycje na start: wznowienie zadania, przegląd zmian, commit, naprawę nieudanego sprawdzenia, otwarty plik."
              >
                <div className="row" style={{ gap: 8 }}>
                  <Button variant="outline" size="sm" onPress={() => setLibrary(true)}>
                    <BookMarked /> Zapisane prompty
                  </Button>
                  <Switch
                    on={settings.prompts.suggestions}
                    onChange={(suggestions) =>
                      void attempt(() => saveSettings({ prompts: { ...settings.prompts, suggestions } }))
                    }
                    label="Podpowiedzi promptów"
                  />
                </div>
              </Option>
              <ShortTextSettings settings={settings} draft={shortText} setDraft={setShortText} />
              <TitleInstructionSettings settings={settings} draft={titleDraft} setDraft={setTitleDraft} />
            </div>
          ),
          limits: <AgentLimitsCard />
        }}
      />
      {library && <PromptLibrary onClose={() => setLibrary(false)} />}
    </>
  )
}
