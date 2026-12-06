/*
 * The interface of busy-folder detection and the pool of prepared worktrees: the "main folder is busy" notice in the
 * start dialog with "Pracuj równolegle", the first-worktree questions (setup command, local files to copy, "Nie czekaj"),
 * the project settings for them, and the "Usuń wolne worktree" button. Each reads from the main process when shown and
 * after an action; nothing is polled.
 *
 * When the repository checks in `.skribly/actions.json`, the settings show its setup and settle commands with a button
 * to trust exactly those commands; nothing from the file runs before that.
 */

import { GitBranch, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { PoolInfo, ProjectConfig, TaskBusy } from '@shared/types'
import {
  AUTOMATION_ACTIONS,
  normalizeAutomation,
  type AutomationAction,
  type AutomationLevel
} from '@shared/automation'
import { cleanCopyList } from '@shared/worktree-pool'
import { Button } from '@skribly/ui/actions'
import { Checkbox, Input, Select } from '@skribly/ui/forms'
import { ACTIONS_FILE } from '@shared/project-actions'
import { api } from '../lib/api'
import { tr } from '../i18n'
import { attempt, useApp } from '../store/app'

export function useBusy(projectId: string, key: string): TaskBusy | undefined {
  const [busy, setBusy] = useState<{ id: string; value: TaskBusy }>()
  const id = `${projectId}:${key}`
  useEffect(() => {
    if (!projectId) return
    let live = true
    void api.taskBusy(projectId, key).then(
      (value) => live && setBusy({ id, value }),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [id, projectId, key])
  return busy?.id === id ? busy.value : undefined
}

export function ParallelNotice({
  busy,
  auto,
  onParallel,
  chosen
}: {
  busy: TaskBusy
  auto: boolean
  onParallel: () => void
  chosen: boolean
}) {
  if (!busy.busy || !busy.by) return null
  return (
    <output className="card flat col parallel-notice" style={{ gap: 6, display: 'flex' }}>
      <div className="small">
        <GitBranch size={13} /> Folder główny jest zajęty: ma wybraną gałąź <code>{busy.branch}</code> zadania{' '}
        <strong>{busy.by.key}</strong>
        {busy.by.title ? ` (${busy.by.title})` : ''}
        {busy.dirty ? ' i niezatwierdzone zmiany' : ''}.
      </div>
      {auto ? (
        <span className="tiny muted">Ustawienie projektu: takie zadanie startuje równolegle bez pytania.</span>
      ) : chosen ? (
        <span className="tiny muted">Zadanie wystartuje w osobnym worktree.</span>
      ) : (
        <div className="row">
          <Button size="sm" onPress={onParallel}>
            Pracuj równolegle
          </Button>
          <span className="tiny muted">Osobny worktree z własną gałęzią; folder główny zostaje, jak jest.</span>
        </div>
      )}
    </output>
  )
}

export interface SetupAnswer {
  command: string
  copy: string
  noWait: boolean
}

export function SetupForm({
  asked,
  hasSetup,
  value,
  onChange
}: {
  asked: boolean
  hasSetup: boolean
  value: SetupAnswer
  onChange: (next: SetupAnswer) => void
}) {
  return (
    <div className="col setup-form" style={{ gap: 8 }}>
      {!asked && (
        <>
          <p className="tiny muted" style={{ margin: 0 }}>
            To pierwszy worktree tego projektu. Możesz wskazać polecenie, które go przygotuje (np. instalacja
            zależności; uruchomi się znowu tylko po zmianie pliku lock), i pliki lokalne do skopiowania (np. .env).
            Zostawienie pustych pól pomija ten krok; ustawisz je później w Ustawieniach → Projekty.
          </p>
          <label className="field">
            <span>Polecenie przygotowania</span>
            <Input
              style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
              placeholder="npm ci"
              value={value.command}
              onChange={(e) => onChange({ ...value, command: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Pliki do skopiowania (po przecinku)</span>
            <Input
              style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
              placeholder=".env, .env.local"
              value={value.copy}
              onChange={(e) => onChange({ ...value, copy: e.target.value })}
            />
          </label>
        </>
      )}
      {(!asked || hasSetup) && (
        <Checkbox isSelected={value.noWait} onChange={(noWait) => onChange({ ...value, noWait })}>
          Nie czekaj na przygotowanie — agent startuje od razu, przygotowanie trwa w tle
        </Checkbox>
      )}
    </div>
  )
}

export function ProjectWorktreeSettings({
  projectId,
  config,
  patch
}: {
  projectId: string
  config: ProjectConfig
  patch: (p: Partial<ProjectConfig>) => void
}) {
  const [copy, setCopy] = useState((config.worktreeCopy || []).join(', '))
  const [pool, setPool] = useState<PoolInfo>()
  const load = () => void api.worktreePool(projectId).then(setPool, () => undefined)
  useEffect(load, [projectId])
  const clean = () =>
    attempt(async () => {
      const r = await api.worktreePoolClean(projectId)
      setPool({ free: r.free, used: r.used })
      useApp.getState().toast('ok', `Usunięto wolnych worktree: ${r.removed}.`)
    })
  return (
    <div className="col" style={{ gap: 10 }}>
      <h4>Worktree</h4>
      <div className="grid cols-2" style={{ gap: 10 }}>
        <Select
          label="Gdy folder główny jest zajęty"
          items={[
            { id: 'ask', label: 'Pytaj, czy pracować równolegle' },
            { id: 'auto', label: 'Zawsze równolegle, bez pytania' }
          ]}
          selectedKey={config.parallel || 'ask'}
          onSelectionChange={(k) => patch({ parallel: String(k) as ProjectConfig['parallel'] })}
        />
        <label className="field">
          <span>Polecenie przygotowania worktree</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            placeholder="np. npm ci (puste = nic)"
            value={config.worktreeSetup || ''}
            onChange={(e) => patch({ worktreeSetup: e.target.value || undefined, worktreeAsked: true })}
          />
        </label>
        <label className="field">
          <span>Pliki lokalne do skopiowania (po przecinku)</span>
          <Input
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            placeholder=".env, .env.local"
            value={copy}
            onChange={(e) => {
              setCopy(e.target.value)
              patch({ worktreeCopy: cleanCopyList(e.target.value), worktreeAsked: true })
            }}
          />
        </label>
        <div className="field">
          <span>Wolne worktree</span>
          <div className="row" style={{ gap: 8 }}>
            <span className="small grow">{pool ? `${pool.free} wolnych, ${pool.used} w użyciu` : '…'}</span>
            <Button variant="outline" size="sm" isDisabled={!pool?.free} onPress={() => void clean()}>
              <Trash2 /> Usuń wolne worktree
            </Button>
          </div>
        </div>
      </div>
      {pool?.actions && (
        <div className="field">
          <span>{tr('Akcje z repozytorium ({0})').replace('{0}', ACTIONS_FILE)}</span>
          <div className="col tiny" style={{ gap: 4 }}>
            {pool.actions.setup && (
              <span>
                {tr('Przygotowanie')}: <code>{pool.actions.setup}</code>
                {config.worktreeSetup ? ` — ${tr('Twoje polecenie wyżej ma pierwszeństwo')}` : ''}
              </span>
            )}
            {pool.actions.settle && (
              <span>
                {tr('Sprzątanie przy zwolnieniu')}: <code>{pool.actions.settle}</code>
              </span>
            )}
          </div>
          <div className="row" style={{ gap: 8 }}>
            {config.actionsTrusted === pool.actions.key ? (
              <>
                <span className="small grow">{tr('Ufasz tym poleceniom.')}</span>
                <Button variant="outline" size="sm" onPress={() => patch({ actionsTrusted: undefined })}>
                  Cofnij zaufanie
                </Button>
              </>
            ) : (
              <>
                <span className="small grow">
                  {tr('Nie uruchomią się, dopóki im nie zaufasz. Zmiana pliku wymaga ponownej zgody.')}
                </span>
                <Button size="sm" onPress={() => patch({ actionsTrusted: pool.actions?.key })}>
                  Zaufaj tym poleceniom
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      <div className="tiny muted">
        Worktree wolne to takie bez gałęzi, bez zmian i bez zadania; wraca do puli, gdy zadanie jest gotowe i zwolnisz
        je na zadaniu. Polecenie przygotowania uruchamia się w folderze worktree, powtórnie dopiero po zmianie pliku
        lock. Pliki lokalne są kopiowane tylko wtedy, gdy ich tam jeszcze nie ma.
      </div>
    </div>
  )
}

const LEVEL_ITEMS = [
  { id: 'ask', label: 'Pytaj najpierw' },
  { id: 'auto', label: 'Rób bez pytania' },
  { id: 'never', label: 'Nigdy' }
]

const ACTION_LABEL: Record<AutomationAction, string> = {
  commit: 'Commit',
  push: 'Push',
  merge: 'Merge'
}

export function ProjectAutomationSettings({
  config,
  patch
}: {
  config: ProjectConfig
  patch: (p: Partial<ProjectConfig>) => void
}) {
  const levels = normalizeAutomation(config.automation)
  return (
    <div className="col" style={{ gap: 10 }}>
      <h4>Automatyzacja agentów</h4>
      <div className="grid cols-3" style={{ gap: 10 }}>
        {AUTOMATION_ACTIONS.map((action) => (
          <Select
            key={action}
            label={ACTION_LABEL[action]}
            items={LEVEL_ITEMS}
            selectedKey={levels[action]}
            onSelectionChange={(k) => patch({ automation: { ...levels, [action]: String(k) as AutomationLevel } })}
          />
        ))}
      </div>
      <div className="tiny muted">
        Każdy agent uruchomiony w tym projekcie dostaje te poziomy w zmiennej SKRIBLY_AUTOMATION i, gdy startuje od
        zwykłego polecenia, jednym zdaniem na jego końcu. Gdy straż agentów jest włączona, hak Claude Code odmawia
        poleceń ustawionych na „Nigdy” i pyta o te na „Pytaj najpierw”, jeśli ustawiono którykolwiek poziom.
      </div>
    </div>
  )
}

export function ProjectWslSettings({
  config,
  patch
}: {
  config: ProjectConfig
  patch: (p: Partial<ProjectConfig>) => void
}) {
  const wsl = config.wsl || { enabled: false }
  return (
    <div className="col" style={{ gap: 10 }}>
      <h4>WSL (Windows)</h4>
      <Checkbox isSelected={wsl.enabled} onChange={(enabled) => patch({ wsl: { ...wsl, enabled } })}>
        Uruchamiaj panele tego projektu w WSL
      </Checkbox>
      <label className="field">
        <span>Dystrybucja (puste = domyślna)</span>
        <Input
          style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
          placeholder="np. Ubuntu"
          value={wsl.distro || ''}
          disabled={!wsl.enabled}
          onChange={(e) => patch({ wsl: { ...wsl, distro: e.target.value.trim() || undefined } })}
        />
      </label>
      <div className="tiny muted">
        Działa tylko w Windows. Panel otwiera się poleceniem wsl.exe w folderze projektu widzianym z WSL (C:\ jako
        /mnt/c), a agent musi być zainstalowany wewnątrz dystrybucji. Skribly niczego w WSL nie instaluje.
      </div>
    </div>
  )
}
