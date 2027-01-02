/*
 * Registers the Electron IPC handlers that expose the application API to the renderer.
 * It routes project, agent, file, terminal, integration, and settings operations to main services.
 * Task management in the tracker, saving a pasted image into the data folder, and editor detection live here;
 * a failed editor detection never blocks the start. Every request waits for the startup promise of startup.ts, so it
 * runs with the login shell's PATH and after the panes from before a restart are back; editor detection runs first.
 */
import { app, desktopCapturer, dialog, ipcMain, shell, systemPreferences, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { Api, ApiMethod } from '@shared/types'
import { PROJECT_DIR } from './legacy'
import { isAppUrl } from './window-security'
import { startFileDrag } from './services/drag-out'
import { plugins, pluginSandbox, showPage } from './plugin-host/app'
import { build } from './plugin-host/build'
import {
  profileDraft,
  profilePick,
  profileRemove,
  profileSave,
  profilesExport,
  profilesImportApply,
  profilesImportPick,
  profilesView
} from './plugin-host/profiles'
import { closePluginPage, focusPluginPage, movePluginPage } from './plugin-host/page-view'
import { fork, forkSourcePick } from './plugin-host/fork'
import { afterReady } from './startup'
import { dataDir, readJson, writeJson } from './store'
import { paneMessageAction, repliesSwitched } from './services/tracker-replies'
import { setWorkRecordMode, workRecordMode } from './services/tracker-work-records'
import {
  isTrackerMessagesEnabled,
  isTrackerSessionReportingEnabled,
  setTrackerMessages,
  setTrackerSessionReporting
} from './services/tracker-sessions'
import { writeFresh } from './services/task-files'
import { captureWindow, listWindows, type CaptureDeps } from './services/window-capture'
import { detectAgents } from './services/agents'
import { agentCliUpdates } from './services/cli-update'
import { auditSecurity } from './services/audits/security'
import { visualCheck, visualClear, visualShot } from './services/audits/visual'
import { auditToPrompt, auditWeb } from './services/audits/web'
import { randomUUID } from 'node:crypto'
import nodePath from 'node:path'
import { agentToolbox, terminalStats } from './services/agent-tools'
import { expandAttachments } from './services/attach-folder'
import { attachmentPdf, attachmentPreview } from './services/attachment-preview'
import { attachmentTokens } from './services/attachment-tokens'
import { chatSend, chatSteer, chatSteerState, chatStop, listRunningChats } from './services/chat'
import { chatSecretRemove, chatSecrets, chatSecretSave } from './services/chat-secrets'
import { exportChat } from './services/chat-export'
import { chatStashList, chatStashRemove, chatStashSave } from './services/chat-stash'
import { installHook, propose } from './services/commit'
import { dashboard } from './services/dashboard'
import { usageBoard, usageBoardExport } from './services/usage-board'
import { costSummary, refreshEcbRates } from './services/cost'
import { exportNetworkLedger } from './services/ledger-export'
import { networkLedger } from './services/network'
import { commitDiff, commitFiles } from './services/commit-diff'
import { browserDevTools, browserDevToolsClose } from './services/browser-devtools'
import { browserPick } from './services/page-pick'
import { installRecorder, recorderState, removeRecorder } from './services/plan-limits'
import { BRAKE_KINDS, type BrakeTargetKind, type LimitBrakeTarget } from '@shared/limit-brake'
import { readAppPlanLimits } from './services/limit-brake'
import { HOOK_AGENTS } from '@shared/agent-hooks'
import { hooksState, installAgentHooks, removeAgentHooks, resumeHookEndpoint } from './services/agent-hooks'
import { getHistoryConsent } from './services/history-consent'
import { codexRoots } from './services/usage'
import { chatPicker, claudeLive, cloudSend } from './services/claude-sessions'
import { historyList, historyResume, historySearch, historyTranscript } from './services/session-history'
import { workDay, workSession } from './services/agent-work'
import { docsGenerate } from './services/docs'
import * as files from './services/files'
import * as git from './services/git'
import { diffNotes } from './services/diff-notes'
import { reviewMarks } from './services/review-marks'
import { reviewRangeFiles, reviewTurns } from './services/review-range'
import { lastTurn, startTurn } from './services/turn-snapshots'
import { reviewScope } from '@shared/review'
import { readSkillFindings } from './services/skill-findings'
import { searchText } from './services/search'
import { runHeadless } from './services/headless'
import { canSuggest, nextPromptRequest, parseSuggestion } from '@shared/next-prompt'
import { SCRATCH_DIR, unusedScratch } from '@shared/scratch-chat'
import { shortTextTitle } from './services/short-text'
import { liftSchedule, scheduleList, scheduleRemove, scheduleSave } from './services/app-schedule'
import {
  liftPipelineRun,
  pipelineAnswer,
  pipelineRemove,
  pipelineRun,
  pipelineRuns,
  pipelineSave,
  pipelineStop,
  pipelineResume,
  pipelineWaiting,
  pipelineWithdraw,
  pipelinesList
} from './services/pipelines'
import { addProject, detectConfig, getProject, listProjects, removeProject, updateProject } from './services/projects'
import { attentionSnapshot } from './services/attention'
import { limitResume } from './services/limit-resume'
import { isSettled } from '@shared/session-park'
import { listParks, orderSessions, setPark } from './services/session-park'
import { archiveAdd, archiveList, archiveRemove, archiveRestore, withoutArchived } from './services/session-archive'
import { sessionActivity, sessionUsed } from './services/session-settle'
import { dismissWarning, forgetSession, interruptPane, sessionWarnings } from './services/session-watch'
import { missingFolders, newScratchDir, repairFolder } from './services/session-folder'
import { closeSessionWindow, openSessionWindow, sessionWindows } from './session-windows'
import { setVisiblePanes } from './services/notices'
import {
  broadcast,
  createTerminal,
  terminalPreviews,
  explainTerminal,
  getTerminal,
  killTerminal,
  listTerminals,
  applyHookState,
  approveTerminal,
  currentApproval,
  markSeen,
  markUnseen,
  readTerminal,
  renameTerminal,
  resizeTerminal,
  terminalBuffer,
  writeTerminal,
  sendText,
  terminalProcesses
} from './services/pty'
import { runChatShell, stopChatShells } from './services/chat-shell'
import {
  acpPrompt,
  acpRegistryChoices,
  acpTranscript,
  approveAcpPane,
  isAcpPaneId,
  killAcpPane,
  listAcpPanes,
  markAcpSeen,
  startAcpPane
} from './services/acp/panes'
import { controlInfo, syncControl } from './services/control'
import {
  guestProposalResolve,
  guestShareInfo,
  guestShareStart,
  guestShareStop,
  remoteSendDone,
  remoteViewInfo,
  setRemoteControl,
  startRemoteView,
  stopRemoteView
} from './services/remote-view'
import { installCli } from './services/cli-shim'
import { installSkriblySkill } from './services/skribly-skill'
import { worktreeCreate, worktreeList, worktreeRemove } from './services/worktrees'
import {
  designDownloads,
  designImport,
  mcpAdd,
  mcpList,
  mcpRemove,
  mcpToggle,
  pluginInstall,
  pluginsCatalog,
  pluginToggle,
  pluginUninstall
} from './services/integrations'
import { mcpCopyApply, mcpCopyPreview, mcpPlan, mcpTest } from './services/mcp-health'
import { getSettings, setSettings } from './services/settings'
import { policySnapshot, writeMachinePolicy } from './services/agent-policy'
import { mt, uiLanguageChanged } from './services/ui-language'
import {
  skillsProfile,
  skillsInit,
  skillsInstall,
  skillsInstalled,
  skillsProject,
  skillsState,
  skillsSwitch,
  skillsSync,
  skillsTrain
} from './services/skills'
import { forgetPromptSkills, promptContext, promptSkills } from './services/prompt-context'
import { localSkills, localSkillText } from './services/local-skills'
import {
  addTaskFiles,
  localState,
  localTasks,
  localTaskText,
  removeTaskFile,
  saveTaskNotes,
  startTask,
  taskFiles,
  taskNotes
} from './services/tasks'
import { runTaskStage, taskStageInfo } from './services/task-stage'
import { taskMergeRequest } from './services/merge-request'
import { removeTaskDraft, saveTaskDraft, taskDrafts } from './services/task-drafts'
import { dismissRecentWork, recentWork, rememberWhere, restoreRecentWork } from './services/recent-work'
import { setTaskLabels, taskLabels } from './services/task-labels'
import { opencodeProvider } from './services/opencode-provider'
import { folderChanges, terminalChanges, terminalDiff } from './services/pane-changes'
import { syncMergedTasks } from './services/task-merged'
import { taskLifecycle } from './services/task-lifecycle'
import {
  releaseTaskWorktree,
  settleSessionWorktree,
  taskBusy,
  worktreePool,
  worktreePoolClean
} from './services/worktree-pool'
import { taskTokens } from './services/task-tokens'
import { addToQueue, clearQueue, liftQueueItem, queueState } from './services/start-queue'
import { harnessState } from './services/harness'
import { commentWithShots, listE2eShots } from './services/task-e2e-shots'
import { acceptOwnChange, trackerChangeSeen, trackerChanges, trackerWatchKick } from './services/tracker-watch'
import { deepLinkTake } from './services/deep-link'
import {
  editorCli,
  extensionInstallInEditor,
  extensionsInstalled,
  marketInstallTheme,
  marketSearch,
  themeLoad,
  themesList
} from './services/themes'
import {
  capabilities,
  client,
  listAccounts,
  logTime,
  removeAccount,
  saveAccount,
  searchTasks,
  tasksMine,
  trackerProjects
} from './services/trackers'
import { isPortable, updateCheck, updateInstall, updateState } from './services/updater'
import { i18nCache, i18nClear, i18nOnline, i18nTranslate } from './services/i18n'
import { deleteUserLanguage, exportLanguageFile, saveUserLanguage, userLanguages } from './services/user-languages'
import { cleanSuggestion, collectCommitContext, commitPrompt } from './services/commit-context'
import { checkedPrText, parsePrSuggestion, prPrompt } from './services/pr-text'
import { which, windowsCommand } from './env'
import { openTarget } from './open-target'
import {
  additionCheck,
  additionCommandRun,
  additionEnable,
  additionMcpApply,
  additionPickSkillFolder,
  additionRemove,
  additionSave,
  additionsExport,
  additionsImportApply,
  additionsImportPick,
  additionsList
} from './services/additions'
import {
  sessionPresetRemove,
  sessionPresetsList,
  sourceItems,
  sourcesDetect,
  sourceTake,
  transferExport,
  transferImportApply,
  transferImportPick,
  transferSections
} from './services/transfer/service'
import { herdrFocus, herdrPrompt, herdrSnapshot } from './services/herdr'
import {
  autoEditorDefault,
  cursorInfo,
  cursorOpenProject,
  cursorRuleRemove,
  cursorRules,
  cursorRuleSave
} from './services/cursor'
import {
  ghInfo,
  ghPrAutoMerge,
  ghPrCheckout,
  ghPrCreate,
  ghPrDraft,
  ghPrLog,
  ghPrGet,
  ghPrDiff,
  ghPrList,
  ghPrListMerged,
  ghPrMerge,
  ghPrRevert,
  ghPrReview,
  ghPrView,
  ghPrSetBase,
  ghPrRebase,
  ghPrMergeStack,
  ghPrRebaseStack,
  ghRepoPublish,
  ghIssueComment,
  ghIssueList,
  ghIssueView
} from './services/github'
import { prArtifacts } from './services/pr-artifacts'
import { prViewDelete, prViewSave, prViewSelect, prViews } from './services/pr-views'
import { reviewGuide } from './services/review-guide'
import { secondReview, stopSecondReview } from './services/second-review'
import { parseTour, tourPrompt } from '@shared/review-tour'
import { prWatchList, prWatchStart, prWatchStop } from './services/pr-watch'
import { productionErrorDraft, productionErrorRange, productionErrorStart } from './services/production-error'
import {
  forgePrAmend,
  forgePrCreate,
  forgePrCurrent,
  forgePrInfo,
  forgePrReady,
  forgePrView
} from './services/forge-pr'
import * as docker from './services/docker'
import {
  guardApply,
  guardPreview,
  guardRemove,
  guardState,
  nodeOnPath,
  emptyLedger,
  type GuardEnv
} from './services/agent-guard'
import { normalizeGuardSettings, type AgentGuardDraft } from '@shared/agent-guard'
import { guardDraftAllowed } from '@shared/settings-experimental'
import os from 'node:os'
import { answerInstall, currentPlan, installTool } from './services/install'
import { acpRegistryList } from './services/acp/registry'
import {
  listVcsAccounts,
  vcsCliStatus,
  vcsClone,
  vcsConnect,
  vcsRemove,
  vcsRepos,
  vcsCloneCancel,
  vcsCloneUrl
} from './services/vcs'
import { activityConfigSet, activityConfigState, getActivity, invalidateActivity } from './services/activity'
import type { WorktreeChat } from '@shared/worktree-board'
import { removeWorktreeChecked, worktreeBoard } from './services/worktree-board'
import { worktreeConflicts } from './services/worktree-conflicts'
import { resourcesRead, resourcesStop } from './services/resources'
import { planPatternsOf } from '@shared/plan'
import { allRepos, findRepo } from '@shared/project-repos'
import { ownMethod } from '@shared/own-method'
import { planStamp, scanPlan } from './services/plan'
import { docsAsset, docsIndex, docsRead, docsSearch, docsStamp } from './services/documents'

const selectedRepo = new Map<string, string>()

const isSessionIds = (ids: unknown): ids is string[] =>
  Array.isArray(ids) && ids.length <= 1000 && ids.every((id) => typeof id === 'string' && id && id.length <= 200)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function reposOf(projectId: string) {
  const project = getProject(projectId)
  return allRepos(project.path, project.config.repos, project.name)
}

const cwdOf = (projectId: string) => {
  const project = getProject(projectId)
  const repo = findRepo(reposOf(projectId), selectedRepo.get(projectId))
  return path.resolve(project.path, repo.path)
}

function repoState(projectId: string) {
  const repos = reposOf(projectId)
  const current = findRepo(repos, selectedRepo.get(projectId))
  return { repos, selected: current.path, cwd: cwdOf(projectId) }
}

const guardEnv = (): GuardEnv => ({
  home: os.homedir(),
  env: process.env,
  dataDir: dataDir(),
  hooksSource: app.isPackaged
    ? path.join(process.resourcesPath, 'hooks')
    : path.join(app.getAppPath(), 'resources', 'hooks'),
  now: () => new Date(),
  nodeAvailable: () => nodeOnPath(process.env),
  ledger: {
    load: () => readJson('agent-guard', emptyLedger()),
    save: (ledger) => void writeJson('agent-guard', ledger)
  }
})

const handlers: Api = {
  appInfo: async () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    dataDir: dataDir(),
    demo: false,
    portable: isPortable(),
    cdpEndpoint: getSettings().shareBrowserWithAgents ? `http://127.0.0.1:${getSettings().cdpPort}` : undefined
  }),
  settingsGet: async () => getSettings(),
  agentPolicy: async (projectId) => policySnapshot(projectId ? getProject(projectId).path : undefined),
  agentPolicySetMachine: async (policy, projectId) =>
    writeMachinePolicy(policy, projectId ? getProject(projectId).path : undefined),
  settingsSet: async (patch) => {
    if (!isPlainPatch(patch)) throw new Error('Niepoprawne ustawienia.')
    const next = setSettings(patch)
    if ('controlApi' in patch) await syncControl()
    if ('docker' in patch) docker.dockerSettingsChanged()
    if ('language' in patch) uiLanguageChanged()
    return next
  },

  projectsList: async () => listProjects(),
  projectAdd: async (dir) => {
    if (!dir) {
      const win = BrowserWindow.getFocusedWindow()
      const result = win
        ? await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: mt('Dodaj projekt') })
        : await dialog.showOpenDialog({ properties: ['openDirectory'] })
      if (result.canceled || !result.filePaths[0]) return null
      dir = result.filePaths[0]
    }
    if (typeof dir !== 'string') throw new Error('To nie jest katalog.')
    return addProject(dir)
  },
  projectUpdate: async (id, patch) => updateProject(id, patch),
  projectRemove: async (id) => removeProject(id),
  projectDetectConfig: async (id) => detectConfig(getProject(id)),
  openInEditor: async (raw, editor) => {
    const chosen = editor || getSettings().editor
    const target = openTarget(raw, chosen === 'none')
    if (chosen === 'none') {
      await shell.openPath(target)
      return
    }
    const cli = editorCli(chosen)
    if (!cli)
      throw new Error(
        `Nie znaleziono edytora ${chosen}. Zainstaluj polecenie w PATH (w VS Code: „Shell Command: Install 'code' command”).`
      )
    const { spawn } = await import('node:child_process')
    const command = windowsCommand(cli, [target])
    spawn(command.file, command.args, {
      detached: true,
      stdio: 'ignore',
      windowsVerbatimArguments: command.windowsVerbatimArguments
    }).unref()
  },
  openExternal: async (url) => {
    if (!/^https?:\/\//.test(url)) throw new Error('Tylko adresy http(s).')
    await shell.openExternal(url)
  },
  revealPath: async (target) => shell.showItemInFolder(target),
  fileSaveAs: async (projectId, file) => {
    if (typeof file !== 'string' || !file.trim()) throw new Error('Niepoprawna ścieżka pliku.')
    const win = BrowserWindow.getFocusedWindow()
    const options = { title: mt('Zapisz plik'), defaultPath: nodePath.basename(file) }
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return null
    files.copyOut(cwdOf(projectId), file, result.filePath)
    return result.filePath
  },

  agentsDetect: async (force) => detectAgents(force),
  trackerSessionReportingGet: async (projectId) => isTrackerSessionReportingEnabled(String(projectId)),
  termMessage: async (id, message, action) =>
    paneMessageAction(String(id), String(message), action === 'now' ? 'now' : 'drop'),
  trackerWorkRecordGet: async (projectId) => workRecordMode(String(projectId)),
  trackerWorkRecordSet: async (projectId, mode) => setWorkRecordMode(String(projectId), mode),
  trackerMessagesGet: async (projectId) => isTrackerMessagesEnabled(String(projectId)),
  trackerMessagesSet: async (projectId, enabled) => {
    setTrackerMessages(String(projectId), enabled === true)
    repliesSwitched(String(projectId))
    return isTrackerMessagesEnabled(String(projectId))
  },
  trackerSessionReportingSet: async (projectId, enabled) => {
    setTrackerSessionReporting(String(projectId), enabled === true)
    repliesSwitched(String(projectId))
    return isTrackerSessionReportingEnabled(String(projectId))
  },
  agentCliUpdates: async (force) => agentCliUpdates(force),

  acpRegistryList: async (refresh) => acpRegistryList(refresh === true),
  termCreate: async (opts) => createTerminal(terminalCreateOpts(opts)),
  termList: async () => [...listTerminals(), ...listAcpPanes()],
  termWrite: async (id, data) => writeTerminal(id, data),
  termResize: async (id, cols, rows) => resizeTerminal(id, cols, rows),
  termKill: async (id) => {
    if (isAcpPaneId(id)) killAcpPane(id)
    else killTerminal(id)
    forgetSession(id)
  },
  termRepairFolder: async (id, fix) => repairFolder(String(id), fix),
  termBuffer: async (id) => terminalBuffer(id),
  termPreviews: async () => terminalPreviews(),
  termBroadcast: async (ids, text) => {
    if (!Array.isArray(ids) || typeof text !== 'string') return
    broadcast(
      ids.filter((id) => typeof id === 'string'),
      text
    )
  },
  termSeen: async (id) => (isAcpPaneId(id) ? markAcpSeen(id) : markSeen(id)),
  termUnseen: async (id) => markUnseen(id),
  termApproval: async (id) => currentApproval(id),
  termApprove: async (id, fingerprint, kind) =>
    kind === 'yes' || kind === 'always' || kind === 'no'
      ? isAcpPaneId(id)
        ? approveAcpPane(id, String(fingerprint), kind)
        : approveTerminal(id, String(fingerprint), kind)
      : { ok: false, reason: 'no-option' },
  acpRegistry: async (refresh) => acpRegistryChoices(refresh === true),
  acpStart: async (opts) => startAcpPane(opts),
  acpTranscript: async (id) => acpTranscript(String(id)),
  acpPrompt: async (id, text) => acpPrompt(String(id), String(text ?? '')),
  termVisible: async (ids) => setVisiblePanes(Array.isArray(ids) ? ids.filter((i) => typeof i === 'string') : []),
  attentionList: async () => attentionSnapshot(),
  sessionWarnings: async () => sessionWarnings(),
  sessionWarningDismiss: async (id, kind) => dismissWarning(String(id), kind === 'retry' ? 'retry' : 'conflict'),
  termInterrupt: async (id) => interruptPane(String(id)),
  sessionWindows: async () => sessionWindows(),
  sessionWindow: async (id, open) => {
    if (!open) closeSessionWindow(String(id))
    else if (getTerminal(String(id))) openSessionWindow(String(id))
    else throw new Error('Terminal został zamknięty.')
  },
  sessionParks: async () => listParks(),
  sessionPark: async (id, patch) => {
    if (typeof id !== 'string' || !id || id.length > 200 || !isRecord(patch)) throw new Error('Niepoprawne dane sesji.')
    if (patch.settledAt === null) sessionUsed(id)
    return setPark(id, patch)
  },
  sessionOrder: async (ids) => {
    if (!isSessionIds(ids)) throw new Error('Niepoprawne dane sesji.')
    return orderSessions(ids)
  },
  sessionActivity: async (ids) => {
    if (!isSessionIds(ids)) throw new Error('Niepoprawne dane sesji.')
    return sessionActivity(ids)
  },
  sessionUsed: async (id) => {
    if (!isSessionIds([id])) throw new Error('Niepoprawne dane sesji.')
    sessionUsed(id)
  },
  archiveList: async () => archiveList(),
  archiveAdd: async (id) => archiveAdd(String(id)),
  archiveRestore: async (id) => archiveRestore(String(id)),
  archiveRemove: async (id) => archiveRemove(String(id)),
  sessionSettleActions: async (id) => {
    const info = getTerminal(id)
    return info ? settleSessionWorktree(info.projectId, info.cwd) : { ran: false }
  },
  termExplain: async (id) =>
    isAcpPaneId(id)
      ? {
          id,
          status: listAcpPanes().find((p) => p.id === id)?.status ?? 'exited',
          source: 'none' as const,
          screen: acpTranscript(id)
            .lines.slice(-20)
            .map((l) => l.text)
        }
      : explainTerminal(id),
  termRead: async (id, lines) => readTerminal(id, lines),
  chatShell: async (chatId, cwd, command, projectId) => runChatShell(chatId, cwd, command, projectId),
  chatShellStop: async (chatId) => stopChatShells(chatId),
  termRename: async (id, title) => renameTerminal(id, title),
  layoutGet: async () => readJson<unknown>('layout', null),
  layoutSet: async (layout) => {
    if (!isRecord(layout)) throw new Error('Niepoprawny układ okna.')
    writeJson('layout', layout)
  },
  chatsGet: async () => readJson<unknown[]>('chats', []),
  chatExport: async (chat) => exportChat(chat),
  chatStashList: async () => chatStashList(),
  chatStashSave: async (input) => chatStashSave(input),
  chatStashRemove: async (id) => chatStashRemove(id),
  chatsSet: async (chats) => {
    if (!Array.isArray(chats)) throw new Error('Niepoprawna lista czatów.')
    writeJson('chats', chats)
  },

  worktreeList: async (projectId) => worktreeList(projectId),
  worktreeCreate: async (opts) => worktreeCreate(opts),
  worktreeRemove: async (opts) => worktreeRemove(opts),

  controlInfo: async () => controlInfo(),
  remoteViewInfo: async () => remoteViewInfo(),
  remoteViewStart: async () => startRemoteView(),
  remoteViewStop: async () => {
    stopRemoteView()
    return remoteViewInfo()
  },
  remoteViewControl: async (on) => setRemoteControl(on === true),
  remoteSendDone: async (requestId, ok) => remoteSendDone(requestId, ok === true),
  guestShareInfo: async () => guestShareInfo(),
  guestShareStart: async (chatId) => guestShareStart(chatId),
  guestShareStop: async (shareId) => guestShareStop(shareId),
  guestProposalResolve: async (proposalId) => guestProposalResolve(proposalId),
  controlInstallCli: async () => installCli(),
  skillInstallSkribly: async (projectId) => installSkriblySkill(projectId),

  chatSend: async (opts) => {
    if (!opts || typeof opts !== 'object') throw new Error('Brak rozmowy.')
    void startTurn(opts.cwd, new Date(), { agent: opts.agent })
    void chatSend(opts)
    const id = String(opts.chatId)
    if (isSettled(listParks()[id])) setPark(id, { settledAt: null })
    sessionUsed(id)
  },
  chatSecrets: async () => chatSecrets(),
  chatSecretSave: async (name, value) => chatSecretSave(name, value),
  chatSecretRemove: async (name) => chatSecretRemove(name),
  chatStop: async (id) => chatStop(id),
  chatNextPrompt: async (opts) => {
    if (!opts || typeof opts.cwd !== 'string' || !Array.isArray(opts.messages)) throw new Error('Brak rozmowy.')
    const messages = opts.messages
      .filter((m) => m && typeof m.role === 'string' && typeof m.text === 'string')
      .map((m) => ({ role: m.role, text: m.text }))
    if (!canSuggest(messages)) throw new Error('Najpierw poczekaj na odpowiedź agenta.')
    const goal = typeof opts.goal === 'string' ? opts.goal.slice(0, 500) : undefined
    const result = await runHeadless({
      agent: opts.agent,
      cwd: opts.cwd,
      prompt: nextPromptRequest(messages, goal),
      allowEdits: false,
      timeoutMs: 90_000
    })
    const suggestion = parseSuggestion(result.text)
    if (!suggestion) throw new Error('Agent nie zaproponował wiadomości.')
    return suggestion
  },
  secondReview: async (opts) => {
    if (!opts || [opts.chatId, opts.cwd, opts.agent, opts.language].some((v) => typeof v !== 'string' || !v))
      throw new Error('Brak rozmowy.')
    const base = opts.projectId ? getProject(opts.projectId).config.baseBranch : undefined
    return secondReview({
      chatId: opts.chatId,
      cwd: opts.cwd,
      agent: opts.agent,
      language: opts.language.slice(0, 60),
      ...(typeof opts.task === 'string' ? { task: opts.task } : {}),
      ...(base ? { base } : {})
    })
  },
  secondReviewStop: async (chatId) => stopSecondReview(chatId),
  scratchDir: async () => newScratchDir(),
  foldersMissing: async (folders) => missingFolders(folders),
  chatTitle: async (question, answer) =>
    typeof question === 'string' && typeof answer === 'string' ? shortTextTitle(question, answer) : null,
  scratchClean: async (inUse) => {
    const root = path.join(dataDir(), SCRATCH_DIR)
    let names: string[] = []
    try {
      names = fs.readdirSync(root)
    } catch {
      return 0
    }
    const asked = Array.isArray(inUse) ? inUse.filter((p): p is string => typeof p === 'string') : []
    const keep = [...asked, ...[...listTerminals(), ...archiveList()].map((t) => t.cwd)]
    let removed = 0
    for (const name of unusedScratch(names, keep, root)) {
      const dir = path.join(root, name)
      try {
        if (!fs.lstatSync(dir).isDirectory()) continue
        fs.rmSync(dir, { recursive: true })
        removed++
      } catch {}
    }
    return removed
  },
  chatSteerState: async (id) => chatSteerState(typeof id === 'string' ? id : ''),
  chatSteer: async (id, text) => chatSteer(typeof id === 'string' ? id : '', typeof text === 'string' ? text : ''),
  agentToolbox: async (agent, cwd, force) => agentToolbox(agent, cwd, force),
  termStats: async (id) => terminalStats(id),
  termLimitResume: async (id, on) => limitResume(String(id), on === true),
  termSend: async (id, text) => (isAcpPaneId(id) ? acpPrompt(id, text) : sendText(id, text)),
  pickFiles: async (title) => pickFiles(title),
  expandAttachments: async (paths) => expandAttachments(paths),
  attachmentSave: async (name, base64) => saveAttachment(name, base64),
  windowCaptureList: async () => listWindows(windowCaptureDeps()),
  windowCaptureSave: async (id) => captureWindow(windowCaptureDeps(), id),
  imageDataUrl: async (file) => imageDataUrl(file),
  attachmentPreview: async (file) => attachmentPreview(file),
  attachmentTokens: async (paths) => attachmentTokens(paths),
  attachmentPdfOpen: async (file) => {
    const problem = await shell.openPath(attachmentPdf(file))
    if (problem) throw new Error(problem)
  },
  vcsCloneUrl: async (opts) => {
    const { url, parentDir, branch } = opts && typeof opts === 'object' ? opts : ({} as Partial<typeof opts>)
    if (
      typeof url !== 'string' ||
      typeof parentDir !== 'string' ||
      (branch !== undefined && branch !== null && typeof branch !== 'string')
    )
      throw new Error('Niepoprawne dane klonowania.')
    writeJson('vcs-clone', { dir: parentDir })
    const project = await vcsCloneUrl({ url, parentDir, branch })
    invalidateActivity()
    return project
  },
  vcsCloneCancel: async () => vcsCloneCancel(),
  cloneFolder: async () => readJson<{ dir?: string }>('vcs-clone', {}).dir,

  trackersList: async () => listAccounts(),
  trackerSave: async (input) => {
    const saved = await saveAccount(input)
    trackerWatchKick()
    return saved
  },
  trackerRemove: async (id) => {
    await removeAccount(id)
    trackerWatchKick()
  },
  trackerChanges: async () => trackerChanges(),
  deepLinkTake: async () => deepLinkTake(),
  trackerChangeSeen: async (trackerId, key) => trackerChangeSeen(trackerId, key),
  trackerTest: async (id) => {
    try {
      return { ok: true, message: `Połączono jako ${await (await client(id)).whoami()}.` }
    } catch (error) {
      return { ok: false, message: (error as Error).message }
    }
  },
  tasksMine: async (trackerId) => tasksMine(trackerId),
  taskGet: async (trackerId, key) => (await client(trackerId)).get(key),
  trackerCapabilities: async (trackerId) => capabilities(trackerId),
  trackerProjects: async (trackerId, projectId) => trackerProjects(trackerId, projectId),
  trackerCreateMeta: async (trackerId, project) => (await client(trackerId)).createMeta(project),
  trackerActivities: async (trackerId) => (await (await client(trackerId)).activities?.()) || [],
  taskComment: async (trackerId, key, markdown) => {
    if (typeof markdown !== 'string' || !markdown.trim()) throw new Error('Komentarz jest pusty.')
    await (await client(trackerId)).comment(key, markdown)
    acceptOwnChange(trackerId, key)
  },
  taskE2eShots: async (projectId, key) => listE2eShots(projectId, key),
  taskCommentShots: async (opts) => {
    const result = await commentWithShots(opts)
    acceptOwnChange(opts.trackerId, opts.key)
    return result
  },
  taskStatuses: async (trackerId, key) => (await client(trackerId)).statuses(key),
  taskSetStatus: async (trackerId, key, statusId) => {
    await (await client(trackerId)).setStatus(key, statusId)
    acceptOwnChange(trackerId, key)
  },
  taskAssign: async (trackerId, key, to) => (await client(trackerId)).assign(key, to),
  taskCreate: async (args) => {
    if (!args || typeof args !== 'object') throw new Error('Podaj tytuł zadania.')
    const { trackerId, ...input } = args
    if (typeof input.title !== 'string' || !input.title.trim()) throw new Error('Podaj tytuł zadania.')
    if (!input.project) throw new Error('Wybierz projekt, repozytorium albo zespół.')
    return (await client(trackerId)).create({ ...input, title: input.title.trim() })
  },
  taskLogTime: async (trackerId, key, entry) => logTime(trackerId, key, entry),
  taskSearch: async (query, opts) => searchTasks(query, opts),
  taskLocalState: async (key, projectId) => localState(key, projectId),
  taskNotes: async (key, projectId) => taskNotes(key, projectId),
  taskNotesSave: async (opts) => saveTaskNotes(opts),
  taskFiles: async (key, projectId) => taskFiles(key, projectId),
  taskFilesAdd: async ({ projectId, key }) =>
    addTaskFiles({ projectId, key, paths: await pickFiles('Dodaj plik do zadania') }),
  taskFileRemove: async (opts) => removeTaskFile(opts),
  taskStart: async (opts) => startTask(opts),
  taskBusy: async (projectId, key) => taskBusy(projectId, key),
  taskWorktreeRelease: async (projectId, key) => releaseTaskWorktree(projectId, key),
  worktreePool: async (projectId) => worktreePool(projectId),
  worktreePoolClean: async (projectId) => worktreePoolClean(projectId),
  localTasks: async (projectId, archived) => localTasks(projectId, archived),
  taskLifecycle: async (opts) => taskLifecycle(opts),
  localTaskText: async (opts) => localTaskText(opts),
  taskLabels: async () => taskLabels(),
  taskLabelsSet: async (trackerId, key, labels) => {
    if (typeof labels !== 'string' && !Array.isArray(labels)) throw new Error('Niepoprawne etykiety.')
    return setTaskLabels(trackerId, key, Array.isArray(labels) ? labels.filter((l) => typeof l === 'string') : labels)
  },
  taskSyncMerged: async (projectId) => syncMergedTasks(projectId),
  taskStageInfo: async (key, projectId) => taskStageInfo(key, projectId),
  taskStage: async (opts) => runTaskStage(opts),
  taskDrafts: async (key, projectId) => taskDrafts(key, projectId),
  taskDraftSave: async (opts) => saveTaskDraft(opts),
  taskDraftRemove: async (opts) => removeTaskDraft(opts),
  taskMergeRequest: async (opts) => taskMergeRequest(opts),
  startQueueAdd: async (jobs) => {
    if (!Array.isArray(jobs)) throw new Error('Niepoprawna lista zadań.')
    return addToQueue(jobs.filter((job) => job && typeof job === 'object'))
  },
  startQueueState: async () => queueState(),
  startQueueClear: async () => clearQueue(),
  recentWork: async () => recentWork(),
  taskTokens: async (key, projectId) => taskTokens(key, projectId),
  recentWorkDismiss: async (day) => dismissRecentWork(day),
  recentWorkRestore: async () => restoreRecentWork(),
  recentWorkWhere: async (opts) => rememberWhere(opts),

  gitStatus: async (projectId) => git.status(cwdOf(projectId)),
  projectRepos: async (projectId) => repoState(projectId),
  projectSelectRepo: async (projectId, key) => {
    if (typeof key === 'string' && key.trim()) selectedRepo.set(projectId, key.trim())
    else selectedRepo.delete(projectId)
    return repoState(projectId)
  },
  termChanges: async (id) => terminalChanges(id),
  folderChanges: async (cwd) => folderChanges(cwd),
  termDiff: async (id, file) => terminalDiff(String(id), String(file)),
  gitDiff: async (projectId, file, staged) => git.diff(cwdOf(projectId), file, staged),
  gitCommitFiles: async (projectId, hash) => commitFiles(cwdOf(projectId), hash),
  gitCommitDiff: async (projectId, hash, file, from) => commitDiff(cwdOf(projectId), hash, file, from),
  gitStage: async (projectId, list, stage) => git.stage(cwdOf(projectId), list, stage),
  gitDiscard: async (projectId, list) => git.discard(cwdOf(projectId), list),
  reviewTurns: async (projectId) => reviewTurns(cwdOf(projectId)),
  reviewLoad: async (projectId, scope, range) => {
    const mode = reviewScope(scope)
    if (mode === 'range') {
      const changed = await reviewRangeFiles(cwdOf(projectId), range)
      return { scope: mode, files: changed, reviewed: reviewMarks.reviewed(projectId, mode, changed) }
    }
    if (mode === 'turn') {
      const cwd = cwdOf(projectId)
      const turn = await lastTurn(cwd)
      const changed = turn ? await git.reviewTurnFiles(cwd, turn.tree) : []
      return {
        scope: mode,
        ...(turn ? { turnAt: turn.at } : {}),
        files: changed,
        reviewed: reviewMarks.reviewed(projectId, mode, changed)
      }
    }
    const { base, files: changed } = await git.reviewFiles(
      cwdOf(projectId),
      mode,
      getProject(projectId).config.baseBranch
    )
    return {
      scope: mode,
      ...(base ? { base } : {}),
      files: changed,
      reviewed: reviewMarks.reviewed(projectId, mode, changed)
    }
  },
  reviewMark: async (projectId, scope, file, print) => {
    if (typeof file !== 'string' || !file) return
    reviewMarks.mark(projectId, reviewScope(scope), file, typeof print === 'string' ? print : null)
  },
  skillFindings: async (projectId) => readSkillFindings(cwdOf(projectId)),
  diffNotesList: async (projectId) => diffNotes.list(projectId),
  diffNoteSave: async (projectId, note) => diffNotes.save(projectId, note),
  diffNotesRemove: async (projectId, ids) =>
    diffNotes.remove(projectId, Array.isArray(ids) ? ids.filter((i) => typeof i === 'string') : []),
  gitLog: async (projectId, limit) => git.log(cwdOf(projectId), limit),
  productionErrorRange: async (projectId, input) => productionErrorRange(projectId, input),
  productionErrorStart: async (projectId, input, agent) => productionErrorStart(projectId, input, agent),
  productionErrorDraft: async (projectId, input) => productionErrorDraft(projectId, input),
  gitBranches: async (projectId, mainRepo) => git.branches(mainRepo ? getProject(projectId).path : cwdOf(projectId)),
  gitCheckout: async (projectId, branch, create) => git.checkout(cwdOf(projectId), branch, create),
  gitCommit: async (projectId, message) => git.commit(cwdOf(projectId), message),
  gitPush: async (projectId) => git.push(cwdOf(projectId)),
  gitPull: async (projectId) => git.pull(cwdOf(projectId)),
  gitHead: async (cwd) => (typeof cwd === 'string' && cwd.trim() ? git.headSha(cwd.trim()) : undefined),
  gitRestoreTo: async (cwd, sha) => {
    if (typeof cwd !== 'string' || !cwd.trim() || typeof sha !== 'string') throw new Error('Invalid restore')
    await git.restoreTo(cwd.trim(), sha)
  },
  commitPropose: async (projectId) => {
    const project = getProject(projectId)
    const st = await git.status(project.path)
    const staged = st.files.filter((f) => f.staged)
    const subjects = (await git.git(project.path, ['log', '-80', '--no-merges', '--format=%s']).catch(() => '')).split(
      '\n'
    )
    const task = localTasks(projectId).find((t) => st.branch.includes(t.key.replace(/[^\w.-]+/g, '-')))
    return propose({
      files: staged.length ? staged : st.files,
      branch: st.branch,
      subjects,
      projectTemplate: project.config.commitTemplate,
      projectLanguage: project.config.commitLanguage,
      taskTitle: task?.title,
      taskKey: task?.key
    })
  },
  commitRefine: async (projectId, agent, draft) => {
    if (draft !== undefined && typeof draft !== 'string') throw new Error('Niepoprawna wiadomość commita.')
    const project = getProject(projectId)
    const prompt = commitPrompt(await collectCommitContext(project), draft ?? '')
    const result = await runHeadless({ agent, cwd: project.path, prompt, allowEdits: false, timeoutMs: 120_000 })
    return cleanSuggestion(result.text, draft)
  },
  commitHookInstall: async (projectId) => {
    const cwd = cwdOf(projectId)
    const gitDir = (await git.git(cwd, ['rev-parse', '--git-common-dir'])).trim()
    return installHook(path.resolve(cwd, gitDir))
  },

  filesTree: async (projectId) => files.tree(cwdOf(projectId)),
  fileRead: async (projectId, file) => files.read(cwdOf(projectId), file),
  filePreview: async (projectId, file) => files.preview(cwdOf(projectId), file),
  filePdfOpen: async (projectId, file) => {
    const problem = await shell.openPath(files.pdfToOpen(cwdOf(projectId), file))
    if (problem) throw new Error(problem)
  },
  fileWrite: async (projectId, file, content) => files.write(cwdOf(projectId), file, content),
  fileStat: async (projectId, file) => files.stat(cwdOf(projectId), file),
  searchText: async (projectId, query, opts) => searchText(cwdOf(projectId), query, isRecord(opts) ? opts : {}),

  skillsState: async () => skillsState(),
  skillsSync: async () => skillsSync().finally(forgetPromptSkills),
  skillsInstalled: async (projectId) => skillsInstalled(projectId),
  skillsInstall: async (opts) => skillsInstall(opts).finally(forgetPromptSkills),
  skillsProfile: async (projectId) => skillsProfile(projectId),
  skillsProject: async (projectId) => skillsProject(projectId),
  skillsInit: async (projectId) => skillsInit(projectId).finally(forgetPromptSkills),
  skillsSwitch: async (opts) => skillsSwitch(opts).finally(forgetPromptSkills),
  skillsTrain: async (opts) => skillsTrain(opts),
  promptSkills: async (projectId) => promptSkills(projectId),
  localSkills: async (cwd) => localSkills(String(cwd || '')),
  localSkillText: async (cwd, name) => localSkillText(String(cwd || ''), String(name)),
  promptContext: async (opts) => promptContext(opts),
  docsGenerate: async (opts) => docsGenerate(opts),

  auditSecurity: async (projectId) => auditSecurity(projectId),
  auditWeb: async (url, kind) => auditWeb(url, kind),
  auditToPrompt: async (report, ids) => {
    if (!report || typeof report !== 'object' || !Array.isArray((report as { findings?: unknown }).findings))
      throw new Error('Niepoprawny raport audytu.')
    return auditToPrompt(report, Array.isArray(ids) ? ids : [])
  },
  visualCheck: async (input) => visualCheck(input),
  visualShot: async (opts) => visualShot(opts),
  visualClear: async (projectId) => visualClear(projectId),

  themesList: async () => themesList(),
  themeLoad: async (id) => themeLoad(id),
  marketSearch: async (query, category) => marketSearch(query, category),
  marketInstallTheme: async (ext) => marketInstallTheme(ext),
  extensionsInstalled: async () => extensionsInstalled(),
  extensionInstallInEditor: async (id, editor) => extensionInstallInEditor(id, editor),

  pipelinesList: async () => pipelinesList(),
  pipelineSave: async (p) => pipelineSave(p),
  pipelineRemove: async (id) => pipelineRemove(id),
  pipelineRun: async (opts) => pipelineRun(opts),
  pipelineStop: async (id) => pipelineStop(id),
  pipelineResume: async (id) => pipelineResume(id),
  pipelineRuns: async () => pipelineRuns(),
  pipelineWaiting: async () => pipelineWaiting(),
  harnessState: async () => harnessState(),
  pipelineAnswer: async (opts) => pipelineAnswer(opts),
  pipelineWithdraw: async (opts) => pipelineWithdraw(opts),
  scheduleList: async () => scheduleList(),
  scheduleSave: async (input) => scheduleSave(input),
  scheduleRemove: async (id) => scheduleRemove(id),

  pluginsCatalog: async (projectId, force) => pluginsCatalog(projectId, force),
  pluginToggle: async (opts) => pluginToggle(opts),
  pluginInstall: async (opts) => pluginInstall(opts),
  pluginUninstall: async (opts) => pluginUninstall(opts),
  extPlugins: async () => plugins.list(),
  extPluginEnable: async (name, granted, reviewed) => plugins.enable(name, granted, reviewed),
  extPluginDisable: async (name) => plugins.disable(name),
  extPluginRemove: async (name) => plugins.remove(name),
  extPluginInvoke: async (name, kind, key, input) => plugins.invoke(name, kind, key, input),
  extPluginPageShow: async (name, kind, id, rect) => showPage(name, kind, id, rect),
  extPluginPageMove: async (rect) => movePluginPage(rect),
  extPluginPageFocus: async () => focusPluginPage(),
  extPluginPageClose: async () => closePluginPage(),
  extPluginReview: async (name) => plugins.review(name),
  extPluginRollback: async (name, sha) => plugins.rollback(name, sha),
  extPluginTest: async (name, shown) => plugins.test(name, shown),
  extPluginSandbox: async () => pluginSandbox(),
  extBuildStart: async (request) => build.start(request),
  extBuildStop: async () => build.stop(),
  extBuildState: async () => build.current(),
  extBuildDismiss: async () => build.dismiss(),
  extProfiles: async (projectId) => profilesView(projectId),
  extProfileDraft: async () => profileDraft(),
  extProfileSave: async (input, projectId) => profileSave(input, projectId),
  extProfileRemove: async (id, projectId) => profileRemove(id, projectId),
  extProfilePick: async (projectId, id) => profilePick(projectId, id),
  extProfilesExport: async (opts) => profilesExport(opts),
  extProfilesImportPick: async (projectId) => profilesImportPick(projectId),
  extProfilesImportApply: async (opts) => profilesImportApply(opts),
  extFork: async () => fork.state(),
  extForkSourcePick: async () => {
    const dir = await forkSourcePick()
    return dir ? fork.useSource(dir) : null
  },
  extForkSourceClone: async () => fork.cloneSource(),
  extForkCreate: async (name) => fork.create(String(name)),
  extForkBuild: async (name) => fork.build(String(name)),
  extForkStart: async (name) => fork.start(String(name)),
  extForkStop: async (name) => fork.stop(String(name)),
  extForkPrDraft: async (name) => fork.prDraft(String(name)),
  extForkPrCreate: async (opts) =>
    fork.prCreate(String(opts.name), { title: String(opts.title ?? ''), body: String(opts.body ?? '') }),
  extForkRemove: async (opts) => fork.remove(String(opts.name), opts.force === true),
  mcpList: async (projectId) => mcpList(projectId),
  mcpToggle: async (opts) => mcpToggle(mcpServerOpts(opts)),
  mcpAdd: async (opts) => mcpAdd(opts),
  mcpPlan: async (opts) => mcpPlan(mcpServerOpts(opts)),
  mcpTest: async (opts) => mcpTest(mcpServerOpts(opts)),
  mcpCopyPreview: async (opts) => mcpCopyPreview(mcpServerOpts(opts)),
  mcpCopyApply: async (opts) => mcpCopyApply(mcpServerOpts(opts)),
  mcpRemove: async (opts) => mcpRemove(mcpServerOpts(opts)),
  designDownloads: async () => designDownloads(),
  designImport: async (opts) => designImport(opts),

  dashboard: async () => dashboard(),
  usageBoard: async (period) => usageBoard(period),
  usageBoardExport: async (csv) => usageBoardExport(csv),
  costSummary: async () => costSummary(),
  networkLedger: async () => networkLedger(),
  networkLedgerExport: async (format) => exportNetworkLedger(format === 'csv' ? 'csv' : 'json'),
  costRates: async (force) => refreshEcbRates(force === true),
  planLimits: async () => readAppPlanLimits(getHistoryConsent().codex === true ? codexRoots() : []),
  limitsRecorder: async (action) =>
    action === 'install'
      ? installRecorder(guardEnv())
      : action === 'remove'
        ? removeRecorder(guardEnv())
        : recorderState(guardEnv()),
  limitBrakeLift: async (target) => {
    const { kind, id } = brakeTarget(target)
    if (kind === 'queue') return liftQueueItem(id)
    if (kind === 'schedule') return liftSchedule(id)
    return liftPipelineRun(id)
  },
  agentHooks: async (action, agent = 'claude') => {
    if (!(HOOK_AGENTS as readonly string[]).includes(agent)) throw new Error('Nieznany agent.')
    return action === 'install'
      ? installAgentHooks(agent, guardEnv(), applyHookState)
      : action === 'remove'
        ? removeAgentHooks(agent, guardEnv())
        : hooksState(guardEnv())
  },
  historyList: async () => {
    const history = await historyList()
    return { ...history, sessions: withoutArchived(history.sessions) }
  },
  historySearch: async (filter) => historySearch(filter),
  historyResume: async (agent, id) => historyResume(agent, id),
  historyTranscript: async (agent, id) => historyTranscript(agent, id),
  claudeLive: async () => claudeLive(),
  cloudSend: async (id, text) => cloudSend(id, text),
  chatPicker: async (agent, projectId, id) => chatPicker(agent, projectId, id),
  workDay: async (day) => workDay(day),
  workSession: async (agent, id) => workSession(agent, id),
  browserDevTools: async (pageId, place) => browserDevTools(pageId, place),
  browserDevToolsClose: async (pageId) => browserDevToolsClose(pageId),
  browserPick,
  shotSave: async (projectId, dataUrl) => {
    if (typeof dataUrl !== 'string') throw new Error('Niepoprawne dane obrazu.')
    const base = projectId ? path.join(getProject(projectId).path, PROJECT_DIR, 'shots') : path.join(dataDir(), 'shots')
    fs.mkdirSync(base, { recursive: true })
    const file = path.join(base, `podglad-${new Date().toISOString().replace(/[:.]/g, '-')}.png`)
    writeFresh(file, Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'))
    if (projectId) await git.excludeLocally(getProject(projectId).path, `${PROJECT_DIR}/`)
    return file
  },

  updateCheck: async () => updateCheck(),
  updateState: async () => updateState(),
  updateInstall: async () => updateInstall(),
  i18nTranslate: async (lang, texts) => i18nTranslate(lang, texts),
  i18nCache: async (lang) => i18nCache(lang),
  i18nClear: async (lang) => i18nClear(lang),
  i18nOnline: async () => i18nOnline(),
  i18nUserLanguages: async () => userLanguages(),
  i18nUserLanguageSave: async (language) => {
    const saved = saveUserLanguage(language)
    uiLanguageChanged()
    return saved
  },
  i18nUserLanguageDelete: async (code) => {
    deleteUserLanguage(code)
    uiLanguageChanged()
  },
  i18nExportFile: async (fileName, content) => exportLanguageFile(fileName, content),

  cursorInfo: async () => cursorInfo(),
  cursorRules: async (projectId) => cursorRules(projectId),
  cursorRuleSave: async (projectId, rule) => cursorRuleSave(projectId, rule),
  cursorRuleRemove: async (projectId, file) => cursorRuleRemove(projectId, file),
  cursorOpenProject: async (projectId) => cursorOpenProject(projectId),
  herdrSnapshot: async () => herdrSnapshot(),
  herdrFocus: async (kind, id) => herdrFocus(kind, id),
  herdrPrompt: async (paneId, text) => herdrPrompt(paneId, text),

  additionsList: async (projectId) => additionsList(projectId),
  additionSave: async (input, opts) => additionSave(input, opts),
  additionRemove: async (id, projectId) => additionRemove(id, projectId),
  additionCheck: async (id, projectId) => additionCheck(id, projectId),
  additionEnable: async (opts) => additionEnable(opts),
  additionPickSkillFolder: async () => additionPickSkillFolder(),
  additionsExport: async (opts) => additionsExport(opts),
  additionsImportPick: async (projectId) => additionsImportPick(projectId),
  additionsImportApply: async (opts) => additionsImportApply(opts),
  transferSections: async () => transferSections(),
  transferExport: async (sections) => {
    if (!Array.isArray(sections)) throw new Error('Niepoprawna lista sekcji.')
    return transferExport(sections)
  },
  transferImportPick: async () => transferImportPick(),
  transferImportApply: async (opts) => transferImportApply(opts),
  importSources: async () => sourcesDetect(),
  importSourcePreview: async (id) => sourceItems(id),
  importSourceApply: async (id, items) => sourceTake(id, items),
  sessionPresetsList: async () => sessionPresetsList(),
  sessionPresetRemove: async (id) => sessionPresetRemove(id),
  additionMcpApply: async (opts) => additionMcpApply(opts),
  additionCommandRun: async (opts) => additionCommandRun(opts),

  ghInfo: async (projectId) => ghInfo(projectId),
  ghPrView: async (projectId) => ghPrView(projectId),
  ghPrList: async (projectId) => ghPrList(projectId),
  ghPrGet: async (projectId, number) => ghPrGet(projectId, number),
  prArtifacts: async (projectId, number) => prArtifacts(projectId, number),
  ghPrReview: async (projectId, number, kind, body) => ghPrReview(projectId, number, kind, body),
  ghPrMerge: async (projectId, number, method, deleteBranch) => ghPrMerge(projectId, number, method, deleteBranch),
  ghPrCheckout: async (projectId, number) => ghPrCheckout(projectId, number),
  ghPrAutoMerge: async (projectId, number, enable, method) => ghPrAutoMerge(projectId, number, enable, method),
  ghPrRevert: async (projectId, number) => ghPrRevert(projectId, number),
  ghPrListMerged: async (projectId) => ghPrListMerged(projectId),
  ghPrSetBase: async (projectId, number, base) => ghPrSetBase(projectId, number, base),
  ghPrRebase: async (projectId, number) => ghPrRebase(projectId, number),
  ghPrMergeStack: async (projectId, numbers, method, base) => ghPrMergeStack(projectId, numbers, method, base),
  ghPrRebaseStack: async (projectId, numbers) => ghPrRebaseStack(projectId, numbers),
  reviewGuide: async (projectId) => reviewGuide(projectId),
  prTour: async (projectId, number, agent) => {
    const project = getProject(projectId)
    const [detail, diff] = await Promise.all([ghPrGet(projectId, number), ghPrDiff(projectId, number)])
    const guide = reviewGuide(projectId)
    const prompt = tourPrompt(detail, diff, guide.fallback ? undefined : guide.text)
    const result = await runHeadless({ agent, cwd: project.path, prompt, allowEdits: false, timeoutMs: 180_000 })
    const stops = parseTour(
      result.text,
      detail.files.map((f) => f.path)
    )
    if (!stops.length) throw new Error('Agent nie zwrócił trasy recenzji.')
    return stops
  },
  prViews: async (projectId) => prViews(projectId),
  prViewSelect: async (projectId, id) => prViewSelect(projectId, id),
  prViewSave: async (projectId, draft) => prViewSave(projectId, draft),
  prViewDelete: async (projectId, id) => prViewDelete(projectId, id),
  ghPrCreate: async (projectId, title, body, draft) => ghPrCreate(projectId, title, body, draft),
  ghPrDraft: async (projectId) => ghPrDraft(projectId),
  prRefine: async (projectId, agent, rawDraft) => {
    const draft = checkedPrText(rawDraft)
    if (typeof agent !== 'string') throw new Error('Nieznany agent.')
    const project = getProject(projectId)
    const { branch, base, log } = await ghPrLog(projectId)
    const prompt = prPrompt(log, branch, base, draft)
    const result = await runHeadless({ agent, cwd: project.path, prompt, allowEdits: false, timeoutMs: 120_000 })
    return parsePrSuggestion(result.text, draft)
  },
  ghRepoPublish: async (projectId, opts) => ghRepoPublish(projectId, opts),
  ghIssueList: async (projectId, state) => ghIssueList(projectId, state),
  ghIssueView: async (projectId, number) => ghIssueView(projectId, number),
  ghIssueComment: async (projectId, number, body) => {
    if (typeof body !== 'string') throw new Error('Komentarz jest pusty.')
    await ghIssueComment(projectId, number, body)
  },
  prWatchStart: async (opts) => prWatchStart(opts),
  prWatchStop: async (id) => {
    if (typeof id !== 'string') return
    prWatchStop(id)
  },
  prWatchList: async (chatId) => prWatchList(typeof chatId === 'string' ? chatId : undefined),
  forgePrInfo: async (projectId) => forgePrInfo(projectId),
  forgePrView: async (projectId) => forgePrView(projectId),
  forgePrCreate: async (projectId, draft) => forgePrCreate(projectId, draft),
  forgePrCurrent: async (projectId) => forgePrCurrent(projectId),
  forgePrAmend: async (projectId, text) => forgePrAmend(projectId, text),
  forgePrReady: async (projectId) => forgePrReady(projectId),

  opencodeProvider: async (action, input) => opencodeProvider(guardEnv(), action, input),
  agentGuardState: async () => guardState(guardEnv(), getSettings().agentGuard),
  agentGuardPreview: async (draft) =>
    guardPreview(guardEnv(), guardDraftAllowed(guardDraft(draft), getSettings().experimental)),
  agentGuardApply: async (raw) => {
    const input = guardDraft(raw)
    const draft = guardDraftAllowed(input, getSettings().experimental)
    const state = guardApply(guardEnv(), draft)
    const saved = normalizeGuardSettings({ ...draft, enabled: true })
    setSettings({ agentGuard: saved })
    return state
  },
  agentGuardRemove: async (agents) => {
    if (agents !== undefined && agents !== null && !Array.isArray(agents)) throw new Error('Niepoprawna lista agentów.')
    const state = guardRemove(guardEnv(), agents)
    const left = state.agents.filter((a) => a.installed).map((a) => a.id)
    const current = getSettings().agentGuard
    setSettings({ agentGuard: { ...current, enabled: left.length > 0, agents: left } })
    return state
  },
  dockerInfo: async () => docker.dockerInfo(),
  dockerStart: async () => docker.dockerStart(),
  dockerContainers: async () => docker.dockerContainers(),
  dockerStats: async () => docker.dockerStats(),
  dockerAction: async (id, action) => docker.dockerAction(id, action),
  dockerLogs: async (id, tail) => docker.dockerLogs(id, tail),
  dockerTerminal: async (id, mode, projectId) => docker.dockerTerminal(id, mode, projectId),
  dockerFix: async (id, opts) => docker.dockerFix(id, opts),
  dockerComposeFiles: async (projectId) => docker.dockerComposeFiles(projectId),
  dockerCompose: async (target, action) => docker.dockerCompose(target, action),
  dockerImages: async () => docker.dockerImages(),
  dockerImagesPrune: async (all) => docker.dockerImagesPrune(all),
  dockerVolumes: async () => docker.dockerVolumes(),
  dockerContexts: async () => docker.dockerContexts(),
  dockerAlerts: async () => docker.dockerAlerts(),
  dockerAlertsClear: async () => docker.dockerAlertsClear(),

  installPlan: async (id) => currentPlan(id),
  installTool: async (id, confirmed) => installTool(id, typeof confirmed === 'string' ? confirmed : undefined),
  installAnswer: async (terminalId, key, answer) => answerInstall(terminalId, key, answer),

  vcsAccounts: async () => listVcsAccounts(),
  vcsCliStatus: async () => vcsCliStatus(),
  vcsConnect: async (input) => {
    const account = await vcsConnect(input)
    invalidateActivity()
    return account
  },
  vcsRemove: async (id) => {
    await vcsRemove(id)
    invalidateActivity()
  },
  vcsRepos: async (accountId, query) => vcsRepos(accountId, query),
  vcsClone: async ({ accountId, repo, parentDir }) => {
    if (!parentDir) {
      parentDir =
        (await pickFolder('Gdzie sklonować repozytorium?', readJson<{ dir?: string }>('vcs-clone', {}).dir)) ||
        undefined
      if (!parentDir) return null
    }
    writeJson('vcs-clone', { dir: parentDir })
    const project = await vcsClone({ accountId, repo, parentDir })
    invalidateActivity()
    return project
  },
  activity: async (force) => getActivity(force),
  activityConfig: async () => activityConfigState(),
  activityConfigSet: async (patch) => {
    if (!isPlainPatch(patch)) throw new Error('Niepoprawne ustawienia.')
    return activityConfigSet(patch)
  },
  pickFolder: async (title) => pickFolder(title),
  worktreeBoard: async () => worktreeBoard(listProjects(), [...listTerminals(), ...listAcpPanes()]),
  worktreeConflicts: async () => worktreeConflicts(listProjects()),
  worktreeRemoveChecked: async ({ projectId, path: tree, chats }) =>
    removeWorktreeChecked(
      getProject(projectId),
      tree,
      [...listTerminals(), ...listAcpPanes()],
      [
        ...validWorktreeChats(chats),
        ...listRunningChats().map((c) => ({ id: c.id, agent: c.agent, cwd: c.cwd, title: c.agent }))
      ]
    ),
  resourcesRead: async () => resourcesRead(terminalProcesses()),
  resourcesStop: async (request) => resourcesStop(terminalProcesses(), request),
  planScan: async (projectId) => scanPlan(cwdOf(projectId), planPatternsOf(getProject(projectId).config)),
  planStamp: async (projectId) => planStamp(cwdOf(projectId), planPatternsOf(getProject(projectId).config)),
  docsIndex: async (projectId) => docsIndex(cwdOf(projectId)),
  docsStamp: async (projectId) => docsStamp(cwdOf(projectId)),
  docsRead: async (projectId, file) => docsRead(cwdOf(projectId), file),
  docsSearch: async (projectId, query) => docsSearch(cwdOf(projectId), query),
  docsAsset: async (projectId, from, src) => docsAsset(cwdOf(projectId), from, src)
}

async function pickFiles(title?: string): Promise<string[]> {
  const win = BrowserWindow.getFocusedWindow()
  const options = {
    properties: ['openFile', 'multiSelections'] as Array<'openFile' | 'multiSelections'>,
    title: typeof title === 'string' && title ? mt(title) : mt('Wybierz pliki')
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return result.canceled ? [] : result.filePaths
}

const ATTACHMENT_LIMIT = 25 * 1024 * 1024

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp'
}

function imageDataUrl(file: string): string {
  if (typeof file !== 'string') throw new Error('To nie jest obraz.')
  const ext = nodePath.extname(file).toLowerCase()
  const type = IMAGE_MIME[ext]
  if (!type) throw new Error('To nie jest obraz.')
  const full = nodePath.resolve(file)
  const buffer = fs.readFileSync(full)
  if (buffer.length > ATTACHMENT_LIMIT) throw new Error('Plik jest za duży (limit 25 MB).')
  return `data:${type};base64,${buffer.toString('base64')}`
}

function windowCaptureDeps(): CaptureDeps {
  return {
    capturer: desktopCapturer,
    screenAccess: () => systemPreferences.getMediaAccessStatus('screen'),
    platform: process.platform,
    attachmentsDir: () => nodePath.join(dataDir(), 'attachments'),
    translate: mt,
    text: { resourcesDir: ocrResourcesDir() }
  }
}

function ocrResourcesDir(): string {
  return app.isPackaged ? process.resourcesPath : nodePath.join(app.getAppPath(), 'resources')
}

const ATTACHMENT_NAME_LIMIT = 200

function shortenName(name: string): string {
  if (name.length <= ATTACHMENT_NAME_LIMIT) return name
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : ''
  return name.slice(0, ATTACHMENT_NAME_LIMIT - ext.length) + ext
}

function mcpServerOpts<T>(opts: T): T {
  const server = opts && typeof opts === 'object' ? (opts as { server?: unknown }).server : undefined
  const s = server && typeof server === 'object' ? (server as Record<string, unknown>) : undefined
  if (!s || typeof s.name !== 'string' || typeof s.agent !== 'string' || typeof s.file !== 'string')
    throw new Error('Niepoprawny serwer MCP.')
  return opts
}

function brakeTarget(input: unknown): LimitBrakeTarget {
  if (
    !isRecord(input) ||
    typeof input.kind !== 'string' ||
    !(BRAKE_KINDS as readonly string[]).includes(input.kind) ||
    typeof input.id !== 'string' ||
    !input.id.trim() ||
    input.id.length > 200
  )
    throw new Error('Niepoprawne dane.')
  return { kind: input.kind as BrakeTargetKind, id: input.id.trim() }
}

function guardDraft(input: unknown): AgentGuardDraft {
  if (!input || typeof input !== 'object' || !Array.isArray((input as { agents?: unknown }).agents))
    throw new Error('Niepoprawne ustawienia strażnika.')
  const { agents, groups } = normalizeGuardSettings(input)
  return { agents, groups }
}

const TERMINAL_TEXT_FIELDS = [
  'projectId',
  'taskKey',
  'title',
  'prompt',
  'name',
  'machine',
  'worktree',
  'resume',
  'model',
  'effort',
  'id',
  'command'
] as const

function terminalCreateOpts<T>(opts: T): T {
  const o = opts && typeof opts === 'object' ? (opts as Record<string, unknown>) : undefined
  if (
    !o ||
    typeof o.kind !== 'string' ||
    typeof o.cwd !== 'string' ||
    TERMINAL_TEXT_FIELDS.some((key) => o[key] !== undefined && o[key] !== null && typeof o[key] !== 'string')
  )
    throw new Error('Niepoprawne ustawienia terminala.')
  return opts
}

const isPlainPatch = (patch: unknown): boolean => Boolean(patch) && typeof patch === 'object' && !Array.isArray(patch)

function validWorktreeChats(input: unknown): WorktreeChat[] {
  if (!Array.isArray(input)) return []
  const out: WorktreeChat[] = []
  for (const item of input) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.cwd !== 'string' || !item.id || !item.cwd)
      continue
    out.push({
      id: item.id,
      agent: typeof item.agent === 'string' && item.agent ? item.agent : 'chat',
      cwd: item.cwd,
      title: typeof item.title === 'string' ? item.title : '',
      ...(item.archived ? { archived: true } : {})
    })
  }
  return out
}

function saveAttachment(name: string, base64: string): string {
  if (typeof name !== 'string') throw new Error('Niepoprawna nazwa pliku.')
  if (typeof base64 !== 'string') throw new Error('Niepoprawne dane pliku.')
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.length > ATTACHMENT_LIMIT) throw new Error('Plik jest za duży (limit 25 MB).')
  const dir = nodePath.join(dataDir(), 'attachments')
  fs.mkdirSync(dir, { recursive: true })
  const safe = shortenName(nodePath.basename(name).replace(/[^\w.-]+/g, '-') || 'file')
  const file = nodePath.join(dir, `${randomUUID().slice(0, 8)}-${safe}`)
  writeFresh(file, buffer)
  return file
}

async function pickFolder(title?: string, defaultPath?: string): Promise<string | null> {
  const win = BrowserWindow.getFocusedWindow()
  const options = {
    properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>,
    title: typeof title === 'string' && title ? mt(title) : mt('Wybierz folder'),
    defaultPath
  }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
}

function hideHome(message: string): string {
  const home = os.homedir()
  if (!home || home === path.sep) return message
  return message
    .split(home + path.sep)
    .join('~' + path.sep)
    .split(home + "'")
    .join("~'")
}

export function registerIpc(appUrl: string, ready: Promise<void> = Promise.resolve()): void {
  void ready.then(() => {
    try {
      autoEditorDefault()
    } catch {}
    void resumeHookEndpoint(guardEnv(), applyHookState).catch(() => undefined)
    return undefined
  })
  ipcMain.on('skribly:drag-file', (event, projectId: unknown, file: unknown) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appUrl)) return
    void startFileDrag(event.sender, projectId, file)
  })
  ipcMain.handle('skribly:invoke', async (event, method: ApiMethod, args: unknown[]) => {
    if (!isAppUrl(event.senderFrame?.url ?? '', appUrl)) throw new Error('Odmowa: to okno nie jest stroną aplikacji.')
    const handler = ownMethod(handlers as unknown as Record<string, unknown>, method) as
      ((...a: unknown[]) => Promise<unknown>) | undefined
    if (!handler) throw new Error(`Nieznana operacja: ${method}`)
    try {
      return await afterReady(ready, handler)(...args)
    } catch (error) {
      if (error instanceof Error) error.message = hideHome(error.message)
      throw error
    }
  })
  void which
}
