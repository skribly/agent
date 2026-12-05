/*
 * This component manages Cursor detection, project rules, and integration actions.
 * It lets users edit Cursor rules and open related installation, MCP, and theme controls.
 *
 * The Cursor tab of the Plugins and MCP view: detection of Cursor and cursor-agent, project rules
 * (.cursor/rules/*.mdc), opening the project in Cursor and shortcuts to MCP servers and themes.
 */
import {
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  TerminalSquare,
  Trash2
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CursorInfo, CursorRule, CursorRuleInput } from '@shared/types'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { AgentAvatar, Empty, focusOnMount, Modal, RefInput, Spinner, Switch } from './ui'
import { InstallButton, InstallDetails } from './Install'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Input, Switch as LabelledSwitch } from '@skribly/ui/forms'

const EMPTY_RULE: CursorRuleInput = { name: '', description: '', globs: '', alwaysApply: false, body: '' }

function RuleEditor({
  projectId,
  rule,
  onClose,
  onSaved
}: {
  projectId: string
  rule?: CursorRule
  onClose: () => void
  onSaved: () => void
}) {
  const [draft, setDraft] = useState<CursorRuleInput>(rule ? { ...rule } : { ...EMPTY_RULE, body: '# Reguła\n\n- \n' })
  const [busy, setBusy] = useState(false)
  const patch = (p: Partial<CursorRuleInput>) => setDraft((d) => ({ ...d, ...p }))
  const save = () =>
    attempt(
      async () => {
        setBusy(true)
        try {
          await api.cursorRuleSave(projectId, draft)
          onSaved()
          onClose()
        } finally {
          setBusy(false)
        }
      },
      rule ? 'Zapisano regułę.' : 'Dodano regułę Cursora.'
    )
  const mode = draft.alwaysApply
    ? 'zawsze'
    : draft.globs.trim()
      ? 'dla plików'
      : draft.description.trim()
        ? 'gdy agent uzna za potrzebną'
        : 'tylko ręcznie (@nazwa)'
  return (
    <Modal
      wide
      title={rule ? `Reguła ${rule.file}` : 'Nowa reguła Cursora'}
      onClose={onClose}
      footer={
        <>
          <span className="small muted" style={{ marginInlineEnd: 'auto' }}>
            Stosowana: <strong>{mode}</strong>
          </span>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy || (!rule && !draft.name.trim())} onPress={() => void save()}>
            {busy ? <Spinner /> : null} Zapisz
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        {!rule && (
          <label className="field">
            <span>Nazwa pliku (bez .mdc)</span>
            <RefInput
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="np. styl-kodu"
              ref={focusOnMount}
            />
          </label>
        )}
        <label className="field">
          <span>Opis — po nim agent decyduje, czy dołączyć regułę</span>
          <Input
            value={draft.description}
            onChange={(e) => patch({ description: e.target.value })}
            placeholder="np. Konwencje komponentów React"
          />
        </label>
        <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}>
          <label className="field grow">
            <span>Wzorce plików (globs, po przecinku)</span>
            <Input
              style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
              value={draft.globs}
              onChange={(e) => patch({ globs: e.target.value })}
              placeholder="src/**/*.tsx, *.css"
              spellCheck={false}
            />
          </label>
          <LabelledSwitch
            style={{ paddingBottom: 8 }}
            isSelected={draft.alwaysApply}
            onChange={(alwaysApply) => patch({ alwaysApply })}
            aria-label="Zawsze stosuj (alwaysApply)"
          >
            Zawsze stosuj
          </LabelledSwitch>
        </div>
        <label className="field">
          <span>Treść reguły (Markdown)</span>
          <textarea
            className="sk-textarea"
            style={{ minHeight: 260, fontFamily: 'var(--mono)', fontSize: 12.5 }}
            value={draft.body}
            onChange={(e) => patch({ body: e.target.value })}
            spellCheck={false}
          />
        </label>
      </div>
    </Modal>
  )
}

const status = (ok: boolean, yes: string, no: string) => (
  <span className={`badge ${ok ? 'ok' : 'warn'}`}>{ok ? yes : no}</span>
)

export function CursorPanel({ onOpenMcp }: { onOpenMcp: () => void }) {
  const { projectId, projects, settings, saveSettings, setView, set } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const [info, setInfo] = useState<CursorInfo>()
  const [rules, setRules] = useState<CursorRule[]>()
  const [editing, setEditing] = useState<CursorRule | 'new'>()

  const loadInfo = () =>
    void api
      .cursorInfo()
      .then(setInfo)
      .catch((e) => useApp.getState().toast('error', (e as Error).message))
  const loadRules = () => {
    if (!projectId) return setRules([])
    void api
      .cursorRules(projectId)
      .then(setRules)
      .catch(() => setRules([]))
  }
  useEffect(loadInfo, [settings?.editor])
  useEffect(loadRules, [projectId])

  const toggle = (r: CursorRule, alwaysApply: boolean) =>
    projectId &&
    void attempt(
      async () => {
        await api.cursorRuleSave(projectId, { ...r, alwaysApply })
        loadRules()
      },
      alwaysApply ? `${r.name}: stosowana zawsze.` : `${r.name}: stosowana według opisu i wzorców.`
    )
  const remove = (r: CursorRule) => {
    if (!projectId || !window.confirm(`Usunąć regułę ${r.file}?`)) return
    void attempt(async () => {
      await api.cursorRuleRemove(projectId, r.file)
      loadRules()
    }, 'Usunięto regułę.')
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card">
        <div className="card-title">
          <AgentAvatar id="cursor" size={20} /> <span className="grow">Cursor na tym komputerze</span>
          <Tooltip content="Wykryj ponownie">
            <Button variant="outline" size="sm" onPress={loadInfo}>
              <RefreshCw /> Odśwież
            </Button>
          </Tooltip>
        </div>
        {!info ? (
          <Spinner />
        ) : (
          <div className="col" style={{ gap: 10 }}>
            <div className="setting">
              <div className="text">
                <strong>Aplikacja Cursor</strong>
                <span>{info.app ? <code>{info.app}</code> : 'Nie znaleziono aplikacji Cursor.'}</span>
              </div>
              {info.app ? (
                status(true, 'zainstalowana', '')
              ) : (
                <Button variant="outline" onPress={() => void api.openExternal('https://cursor.com/download')}>
                  <Download /> Pobierz Cursora
                </Button>
              )}
            </div>
            <div className="setting">
              <div className="text">
                <strong>
                  Polecenie <code>cursor</code>
                </strong>
                <span>
                  {info.cli ? (
                    <code>{info.cli}</code>
                  ) : (
                    <>
                      Potrzebne do otwierania plików i instalowania rozszerzeń. W Cursorze: paleta poleceń → „Shell
                      Command: Install 'cursor' command in PATH”.
                    </>
                  )}
                </span>
              </div>
              {status(Boolean(info.cli), 'dostępne', 'brak w PATH')}
            </div>
            <div className="setting">
              <div className="text">
                <strong>
                  Cursor Agent w terminalu (<code>cursor-agent</code>)
                </strong>
                <span>
                  {info.agent ? (
                    <>
                      <code>{info.agent}</code>
                      {info.agentVersion ? ` · ${info.agentVersion}` : ''} — uruchomisz go w widoku Agenci, w potokach i
                      w czacie.
                    </>
                  ) : (
                    <>
                      Agent Cursora w terminalu, w potokach i w czacie Skribly. Instalacja trwa około minuty.
                      <InstallDetails tool="cursor" command={info.installCommand} />
                    </>
                  )}
                </span>
              </div>
              {info.agent ? (
                <div className="row" style={{ gap: 6 }}>
                  <InstallButton tool="login:cursor" primary={false} />
                  <Button variant="outline" onPress={() => set({ view: 'agents', pendingAgent: 'cursor' })}>
                    <TerminalSquare /> Uruchom
                  </Button>
                </div>
              ) : (
                <InstallButton tool="cursor" label="Zainstaluj cursor-agent" onDone={(ok) => ok && loadInfo()} />
              )}
            </div>
            <div className="setting">
              <div className="text">
                <strong>Edytor Skribly</strong>
                <span>
                  {info.isEditor
                    ? 'Pliki z widoków Kod, Audyty i Skille otwierają się w Cursorze.'
                    : `Teraz: ${settings?.editor === 'vscode' ? 'VS Code' : settings?.editor === 'windsurf' ? 'Windsurf' : 'aplikacja systemu'}.`}
                </span>
              </div>
              {info.isEditor ? (
                status(true, 'Cursor', '')
              ) : (
                <Button
                  variant="outline"
                  onPress={() =>
                    void attempt(() => saveSettings({ editor: 'cursor' }), 'Cursor jest teraz edytorem Skribly.')
                  }
                >
                  Ustaw Cursor jako edytor
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="row wrap" style={{ marginTop: 12 }}>
          <Tooltip content={projectId ? undefined : 'Wybierz projekt na górnym pasku'}>
            <Button
              isDisabled={!projectId}

              onPress={() =>
                projectId &&
                void attempt(() => api.cursorOpenProject(projectId), `Otwieram ${project?.name} w Cursorze.`)
              }
            >
              <FolderOpen /> Otwórz projekt w Cursorze
            </Button>
          </Tooltip>
          <Button variant="outline" onPress={onOpenMcp}>
            <Server /> Serwery MCP Cursora
          </Button>
          <Button variant="outline" onPress={() => setView('themes')}>
            <Palette /> Motywy i rozszerzenia Cursora
          </Button>
          <span className="grow" />
          <Button variant="ghost" onPress={() => void api.openExternal('https://docs.cursor.com/context/rules')}>
            <ExternalLink /> Dokumentacja reguł
          </Button>
        </div>
      </div>

      <div className="card" style={{ padding: 0 }}>
        <div className="pane-head">
          <FileText size={14} />{' '}
          <span className="grow">
            Reguły projektu {project ? <span className="muted">· {project.name}/.cursor/rules</span> : null}
          </span>
          <Button variant="outline" size="sm" isDisabled={!projectId} onPress={() => setEditing('new')}>
            <Plus /> Nowa reguła
          </Button>
        </div>
        {!projectId ? (
          <Empty
            icon={<FileText />}
            title="Wybierz projekt"
            text="Reguły Cursora leżą w katalogu projektu (.cursor/rules). Wybierz albo dodaj projekt na górnym pasku."
          />
        ) : !rules ? (
          <div className="empty">
            <Spinner />
          </div>
        ) : !rules.length ? (
          <Empty
            icon={<FileText />}
            title="Brak reguł Cursora"
            text="Reguły to instrukcje, które Cursor (edytor i cursor-agent) dołącza do kontekstu: zawsze, dla pasujących plików albo gdy agent uzna je za potrzebne."
          >
            <Button onPress={() => setEditing('new')}>
              <Plus /> Utwórz pierwszą regułę
            </Button>
          </Empty>
        ) : (
          rules.map((r) => (
            <div key={r.file} className="rule-row">
              <Switch
                on={r.alwaysApply}
                onChange={(v) => toggle(r, v)}
                label={r.alwaysApply ? `Nie stosuj zawsze: ${r.name}` : `Stosuj zawsze: ${r.name}`}
              />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>
                  <strong>{r.name}</strong>
                  {r.alwaysApply ? (
                    <span className="badge accent">zawsze</span>
                  ) : r.globs ? (
                    <span className="badge">dla plików</span>
                  ) : r.description ? (
                    <span className="badge">według opisu</span>
                  ) : (
                    <span className="badge">ręcznie</span>
                  )}
                  {r.globs && <code className="tiny muted ellipsis">{r.globs}</code>}
                </div>
                <div className="small muted ellipsis">{r.description || <em>bez opisu</em>}</div>
              </div>
              <Tooltip content="Edytuj regułę">
                <IconButton
                  label={`Edytuj ${r.name}`}
                  tooltip={false}
                  size="sm"

                  onPress={() => setEditing(r)}
                >
                  <Pencil />
                </IconButton>
              </Tooltip>
              {project && (
                <Tooltip content="Otwórz w edytorze">
                  <IconButton
                    label={`Otwórz ${r.name} w edytorze`}
                    tooltip={false}
                    size="sm"

                    onPress={() => void attempt(() => api.openInEditor(`${project.path}/${r.file}`))}
                  >
                    <ExternalLink />
                  </IconButton>
                </Tooltip>
              )}
              <Tooltip content="Usuń regułę">
                <IconButton
                  label={`Usuń ${r.name}`}
                  tooltip={false}
                  variant="danger"
                  size="sm"

                  onPress={() => remove(r)}
                >
                  <Trash2 />
                </IconButton>
              </Tooltip>
            </div>
          ))
        )}
      </div>
      {editing && projectId && (
        <RuleEditor
          projectId={projectId}
          rule={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={loadRules}
        />
      )}
    </div>
  )
}
