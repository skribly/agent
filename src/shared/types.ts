/*
 * The contract between the main process and the interface. Every method of `Api` has a handler in
 * `src/main/ipc.ts` and is called from the interface as `api.<method>(...)` (src/renderer/src/lib/api.ts).
 *
 * Notes by area.
 * Agents: `custom:<id>` is a custom agent from Settings (Settings.customAgents); its sessions use `custom:<id>` and the
 * state is detected by a generic manifest. A definition has the program run in the terminal (from PATH or a full path),
 * the resume arguments (`{id}` is replaced by the native session id), an install command for when the agent is missing and
 * a flag for a headless mode (needed by pipelines and chat). Detection is either `manifest` (the screen is matched
 * against the agent pattern) or `activity` (output traffic only). The attention state is as in agent multiplexers:
 * `blocked` the agent asks for a decision or consent, `done` it finished a turn that you have not seen yet, `idle` ready
 * and seen.
 * Sessions: an agent can be detected in the foreground of the terminal (also started by hand in a shell). The native
 * session id (claude --resume, codex resume) resumes after a restart. The name is for the CLI and the API
 * ([a-z][a-z0-9_-]{0,31}). A session may carry the branch of its own worktree, the label of a remote machine (SSH), a
 * restored flag and whether the person saw the last result (what tells `done` from `idle`). A Code view terminal (bottom
 * panel) and other helper terminals are not placed in the Agents layout. A start request may carry a machine id from
 * Settings (SSH, the target is user@server or an alias from ~/.ssh/config), a native session to resume, a model, a flag
 * for remote control from another device, a fixed id when the layout is restored, and for `shell` a command typed into the
 * shell after start (for example `docker logs -f ...`). The control file holds the port and the token used by the
 * `skribly` command.
 * Trackers: the account holds an e-mail for Jira Cloud (empty for the rest) and, for GitHub and GitLab, an optional limit
 * to repositories or projects (`owner/repo`, `group/project`). Each kind supports some actions and the interface disables
 * the rest with a hint. Time can be logged with an activity kind (Redmine). An item of the list carries the status or
 * transition, type, priority, label and activity. A place where a task can be created is a Redmine, Jira or GitLab
 * project, a GitHub repository or a Linear team, inferred from the remote of the current project or from the limit of the
 * account; the creation input refers to it by its id from `trackerProjects`. The description is Markdown, converted to ADF
 * for Jira Cloud and to wiki notation for Jira Server; labels are names (Linear: label ids); a date is YYYY-MM-DD, today by
 * default. Assigning takes `'me'`, `null` to unassign or a tracker user id. Search covers all accounts or one, not only
 * the assigned items, and `project` narrows it. A local task offers its STATE.md for the summary in a comment.
 * Project search: globs are comma separated (`*.ts, !*.test.ts`); a match has a line and column (from 1, in characters),
 * a preview of the line (long lines are shortened around the match), the match length and the start of the match in the
 * text when the preview is shortened (otherwise `col - 1`). Search uses ripgrep, or a walk in Node without it. Git: diff
 * notes are kept until sent as one message or dropped; discarding changes returns tracked files to the index and removes
 * untracked ones; a file stat holds the modification time and size, null when the file is missing.
 * Cost: a usage row may carry the detail that pricing needs (cache writes to the longer cache, the part of the counts
 * from requests over a model's long-context threshold, Copilot premium requests); UsageCost is an estimate in USD.
 * Usage and history: the board says per agent what it can; `none` means the agent is read but left no usage in the period, `withheld` that consent to read its history files was not given.
 * A session folder is an empty string when the file does not say. A repository found in scanned folders has an empty
 * `projectId`. History entries are `<agent>:<id>`, unique in the list, with the folder and whether it still exists, the
 * project folder and name, the first line of the first user message, tokens of the last 14 days, whether the agent has a
 * resume command (without it the entry offers a new session in the folder), the agents whose files are not listed and a
 * flag when more sessions exist than the list holds. Past sessions are newest first and read only; reopening one starts
 * the agent's resume command in its own folder. A search in the messages names the sessions whose messages hold a term,
 * with the terms found and one cut line around the hit, and how many of the listed sessions it got through.
 * Plugins and MCP: a plugin is `name@marketplace`, the id used by `claude plugin`, and works in claude_code, cowork or
 * claude_ai. An MCP entry names the configuration file it comes from. A test of one MCP server shows before anything
 * starts what would run, with secrets masked: the command with arguments, the address of a remote server, the folder, the
 * names of environment variables and of headers (never values) and the reason a test will not start. A result has the
 * time to the first handshake and a technical detail without secrets (exit code, last stderr lines, HTTP status; the
 * sentence is the renderer's). A copy writes one entry with secrets masked and names the file that would change. Adding a
 * server to chosen agents returns where it was written (Codex only in the user configuration).
 * Editors and rules: Cursor has the app path (or the command folder) when installed, the `cursor` command (PATH or in the
 * app bundle), `cursor-agent` for Cursor in the terminal and a flag whether it is the editor in Settings. A Cursor project
 * rule is `.cursor/rules/*.mdc` with a path relative to the project; a new rule is named by `name`.
 * Setup: an install step covers a tool (agent, gh, Node.js and so on) or a login (`login:<tool>`), with a command for this
 * system (without it only the download page `url`), what it needs before it runs, whether the command asks something
 * (password, browser login), and a missing requirement is a `prerequisite` tool id to install first. Install and login run
 * in a Skribly terminal and end with the `install:done` event. A pull request lookup tells whether the origin of the
 * project is on GitHub, `false` means the pull request for the branch already existed, and the open pull request of the
 * current branch is returned or null.
 * Settings: accessibility holds the reader settings of the sites' accessibility panel in its stored shape (a text size in
 * percent and the switches that are on), validated by normalizeAccessibility in shared/accessibility.ts; the theme is one
 * of the four sk-theme values, and legacy keeps the values older builds stored, as the migrations found them. Quiet notifications cover the sound and the muted agents and projects. The layout of tabs and panes
 * is restored after a restart, with agents resumed from their native session. The local API and the `skribly` command let
 * agents start and query other agents. Docker integration monitors containers and notifies about failures; the host is
 * DOCKER_HOST (tcp://... or unix://...), which wins over the context, the context comes from `docker context ls` (empty
 * means the current one), and the installed runtimes that can start the daemon are Docker Desktop, OrbStack and colima.
 * A container status is the `docker ps` text (for example "Up 2 hours (healthy)") with the seconds since it stopped. A
 * compose project is named by its `name:` field or the folder name and files are relative to the project.
 * Attention: the interface tells when a panel is shown (`done` becomes `idle`) and which panes are on the screen now; a
 * session on the screen of a focused window never notifies. Sessions that wait for the person come newest first with the
 * count shown on the badges. Screen text and the last lines come without ANSI codes. A skill "skribly" can be installed in
 * a project so an agent drives other agents through the CLI. The interface can import and export (Settings): the sections
 * that can be ticked, the archive and the other tools. A GitHub token for updates from a private repository is kept in the
 * system password store, and empty removes it. Interface translations from Polish are cached in userData with the missing
 * ones fetched from the network and only the successes returned; the whole cache of a language can be read, and the
 * reachability of the network translator is checked. A user language (Settings, "Translate the Agent") keeps its texts
 * keyed by the Polish source in the data folder, so it survives updates; from says where it started, and English fills
 * every gap. A translation file is saved where the user picks.
 * Git accounts: GitHub, GitLab, Bitbucket, Gitea or Forgejo and Azure DevOps, with tokens in safeStorage. The state of gh
 * and glab is installed, logged in and the login. Connecting checks the token (`whoami`) and stores it encrypted, or takes
 * it from the CLI (`source: 'gh' | 'glab'`), and for GitHub and GitLab can create a tracker account with the same token.
 * An account has the instance address (the site, not the API: https://github.com, https://gitlab.example.com,
 * https://dev.azure.com/organization), the id of the user on the platform (GitHub noreply, GitLab events), its e-mail
 * addresses (they count as yours in local commits), where the token came from (pasted or from a logged in CLI), the
 * Bitbucket user name for the app password and the linked tracker account. Repositories of an account (also private) are
 * filtered by `query` by name; a repository is `owner/repo`, `group/subgroup/project` or `project/repo` (Azure), with an
 * HTTPS clone address without a token. Cloning goes to a chosen folder (a picker when `parentDir` is missing), adds the
 * project and returns null when cancelled; progress is the `vcs:clone` event with percent and stage of `git clone`. The
 * activity calendar comes from local repositories and Git accounts, served from memory and refreshed in the background
 * (`activity:update`); counts are per source (`local` or an account id), commits in 14 days, 3 months and a year, the last
 * 371 days (53 weeks) oldest first, the e-mails treated as yours, how many repositories were scanned locally and a flag
 * for a refresh in progress. Its settings are the folders scanned for repositories (depth 3), extra author e-mails, and
 * whether repositories from the folders count (apart from Skribly projects); suggestions are the existing usual folders
 * (~/Developer, ~/Projects, ~/code), `git config --global --get-all user.email`, the e-mails of connected accounts
 * (with GitHub noreply addresses) and the count of repositories found in the folders. A folder picker returns null when
 * cancelled.
 * Events from the main process to the interface: a background agent waits for a decision or finished a turn (shows what
 * the screen does not); the list of sessions that need the person changed (a status change, a look at a session, a closed
 * pane); a click on a failure notification opens the Docker view on that container; a choice in the tray menu shows a
 * project in the Agents view or opens Settings.
 */
import type { AttachmentPreview } from './attachment-preview'
import type { InstallAnswer, InstallScreen } from './install-screen'
import type { CommitDiff, CommitFiles } from './commit-files'
import type { AcpPaneStart, AcpRegistryChoice, AcpTranscript } from './acp-pane'
import type { AcpRegistryEntry } from './acp-registry'
import type { IssueListState, RepoIssue } from './github-issues'

import type { PrWatch } from './pr-watch'
import type { AgentHooksAction, AgentHooksState, HookAgent } from './agent-hooks'
import type { NetworkLedgerEntry } from './privacy'
import type { SteerReason } from './chat-steer'
import type { GuestShareInfo, RemoteInfo } from './remote-view'
export type { GuestShareInfo }
export type { RemoteInfo }
import type { ProjectRepo } from './project-repos'
import type { PipelineAnswer, PipelineQuestion, WaitingPipelineQuestion } from './pipeline-questions'
import type { HarnessState } from './harness'
import type { RunSubject } from './run-links'
export type { RunSubject }

import type { A11ySettings } from '@skribly/ui/site/a11y.js'
import type { AppSchedule } from './app-schedule'
import type { ProjectProfileState } from './project-profile'
import type { BuildRequest, BuildState } from './extension-build'
export type { AppSchedule }
import type { CommitRange, ProductionError } from './production-error'
export type { CommitRange, ProductionError }
import type { Forge } from './merge-request'
export type { Forge }

import type { AttentionSnapshot } from './attention'
import type { VisualDiff } from './visual-diff'
import type { SessionParkPatch, SessionParks } from './session-park'
import type { SessionWarnings, WarningKind } from './session-warnings'
import type { ArchivedTerminal } from './session-archive'
import type { QuietSettings } from './quiet'
import type { CostSettings } from './cost'
import type { WorkRecordMode } from './work-record'
import type { LimitsRecorderState, PlanLimitsReport, RecorderAction } from './plan-limits'
import type { BrakeTargetKind, LimitBrakeTarget, LimitHold, LimitHoldWindow } from './limit-brake'
export type { BrakeTargetKind, LimitBrakeTarget, LimitHold, LimitHoldWindow }
import type { HistoryConsent } from './history-consent'
import type { FolderFix } from './session-folder'
import type { TranscriptMessage } from './history-import'
import type { HistoryFilter } from './history'
import type { SettleRun } from './project-actions'
import type { AgentPolicy, PolicySnapshot } from './agent-policy'
import type { Preferences } from './preferences'
import type { DiffNote } from './diff-notes'
import type { Approval, ApprovalKind, ApprovalResult } from './approval'
import type { ReviewData, ReviewScope } from './review'
import type { ReviewRange, TurnPoint } from './compare-range'
import type { PermissionMode } from './permission-mode'
import type { FindingsRead } from './skill-findings'
import type { PaneMessage, PaneMessageAction } from './pane-message'
import type { TapePart } from './terminal-tape'
import type { UsageLimit } from './usage-limit'
import type { AgentTodo } from './agent-todos'
import type { ShellResult } from './chat-shell'
import type { SubagentCall, SubagentRun } from './subagents'
import type { AgentCliUpdate } from './cli-update'
import type { PrArtifact } from './pr-artifacts'
import type { PrMergeMethod, PrReviewKind, PrSavedView, PullRequestDetail, PullRequestSummary } from './pull-request'
import type { ReviewGuide } from './review-guide'
import type { SecondReview } from './second-review'
import type { TourStop } from './review-tour'
import type { ShortTextModel } from './short-text'
import type { ChatExport } from './chat-export'
import type { ChatStash } from './chat-stash'
import type {
  ArchiveApply,
  ArchivePreview,
  ArchiveResult,
  ExportResult,
  ExportSection,
  ExportSectionInfo,
  SessionPreset,
  SourceInfo,
  SourcePreview,
  SourceResult
} from './transfer'
import type { AdditionCheck, AdditionInput, AdditionItem, AdditionsImportPreview, AdditionsState } from './additions'
import type { WorktreeBoard, WorktreeChat, WorktreeConflicts } from './worktree-board'
import type { ForkInfo, ForkPrDraft, ForkPrResult, ForkState } from './agent-fork'
import type {
  ExtensionProfile,
  ProfileDraftEntry,
  ProfilesImportPreview,
  ProfilesImportSummary,
  ProfilesState
} from './plugin-profiles'
import type {
  ExtPluginCommit,
  ExtPluginInfo,
  ExtPluginLog,
  ExtPluginReview,
  ExtPluginTestRun,
  PluginPageKind,
  PluginPageRect,
  NoSandboxReason,
  SandboxInfo
} from './extension-plugins'
import type { PluginPermission } from './plugin-api'
import type { HandlerKind } from './plugin-host-protocol'
export type {
  ExtPluginCommit,
  ExtPluginInfo,
  ExtPluginLog,
  ExtPluginReview,
  ExtPluginTestRun,
  PluginPageKind,
  PluginPageRect,
  NoSandboxReason,
  SandboxInfo
}
import type { AgentGuardDraft, AgentGuardPreview, AgentGuardSettings, AgentGuardState, GuardAgent } from './agent-guard'
import type { RecentWork, ResumeWhere } from './recent-work'
import type { OpencodeProviderAction, OpencodeProviderInput, OpencodeProviderState } from './opencode-provider'
import type { TaskLabels } from './task-labels'
import type { ProjectLabels } from './labels'
import type { PaneChanges, PaneDiff } from './pane-changes'
import type { WslSetting } from './wsl'
import type { UpdateChannel } from './update-feed'
import type { ExperimentalSettings } from './settings-experimental'
import type { ProjectAutomation } from './automation'
import type { TaskTokens } from './task-tokens'
import type { DraftKind, StageModels, TaskSize, TaskStageId } from './task-stages'
import type { ResourcesSnapshot, StopRequest } from './resources'
import type { PlanScan } from './plan'
import type { WorkDay, WorkDetail } from './agent-work'
import type { PageMark, PickRequest } from './page-pick'
import type { DocFile, DocHit, DocsIndex } from './documents'
import type { PromptContext, PromptSettings, PromptSkill } from './prompt-suggest'
import type { LocalSkill, LocalSkillText } from './skill-colon-expand'
import type { ExpandedAttachments } from './attach-folder'
export type AgentId =
  | 'claude'
  | 'codex'
  | 'cursor'
  | 'gemini'
  | 'opencode'
  | 'aider'
  | 'copilot'
  | 'amp'
  | 'droid'
  | 'qwen'
  | 'goose'
  | 'crush'
  | 'kimi'
  | 'grok'
  | 'antigravity'
export type SessionKind = AgentId | 'shell' | `custom:${string}`

export interface CustomAgent {
  id: string
  name: string
  command: string
  args?: string[]
  resumeArgs?: string[]
  color?: string
}

export interface AgentInfo {
  id: AgentId
  name: string
  vendor: string
  command: string
  installed: boolean
  version?: string
  path?: string
  install: string
  docs: string
  color: string
  headless: boolean
}

export interface ProjectConfig {
  baseBranch?: string
  branchTemplate?: string
  commitTemplate?: string
  commitLanguage?: 'pl' | 'en' | 'auto'
  devUrl?: string
  visualPages?: string[]
  visualWidths?: number[]
  checks?: string[]
  trackerId?: string
  trackerProject?: string
  planPaths?: string[]
  parallel?: 'ask' | 'auto'
  worktreeSetup?: string
  worktreeCopy?: string[]
  worktreeAsked?: boolean
  actionsTrusted?: string
  automation?: ProjectAutomation
  wsl?: WslSetting
  labels?: ProjectLabels
  defaultPermissionMode?: PermissionMode
  repos?: ProjectRepo[]
}

export interface Project {
  id: string
  name: string
  path: string
  color: string
  addedAt: string
  pinned?: boolean
  archived?: boolean
  config: ProjectConfig
}

export type TerminalStatus = 'starting' | 'working' | 'blocked' | 'done' | 'idle' | 'exited'

export interface TerminalPreview {
  id: string
  lines: string[]
}

export interface TerminalInfo {
  id: string
  kind: SessionKind
  title: string
  cwd: string
  projectId?: string
  taskKey?: string
  status: TerminalStatus
  startedAt: string
  exitCode?: number
  approval?: Approval
  agent?: AgentId
  agentSession?: string
  name?: string
  worktree?: string
  machine?: string
  restored?: boolean
  cwdMissing?: boolean
  seen: boolean
  hidden?: boolean
  limit?: UsageLimit
  messages?: PaneMessage[]
  acp?: { agentId: string; name: string }
}

export interface TerminalCreate {
  kind: SessionKind
  cwd: string
  projectId?: string
  taskKey?: string
  title?: string
  prompt?: string
  cols?: number
  rows?: number
  name?: string
  machine?: string
  worktree?: string
  resume?: string
  hidden?: boolean
  model?: string
  effort?: string
  remoteControl?: boolean
  id?: string
  command?: string
}

export interface DetectionExplain {
  id: string
  status: TerminalStatus
  agent?: AgentId
  source: 'manifest' | 'activity' | 'exit' | 'none'
  rule?: string
  process?: string
  screen: string[]
}

export interface Worktree {
  path: string
  branch: string
  head: string
  main: boolean
  locked?: boolean
}

export interface Machine {
  id: string
  label: string
  host: string
}

export interface ControlInfo {
  running: boolean
  port?: number
  file: string
  cliPath?: string
  cliInstalled: boolean
}

export type TrackerKind = 'skribly' | 'redmine' | 'jira' | 'github' | 'gitlab' | 'linear'

export interface TrackerAccount {
  id: string
  kind: TrackerKind
  name: string
  url: string
  user?: string
  hasSecret: boolean
  scope?: string[]
}

export interface TrackerAccountInput extends Omit<TrackerAccount, 'id' | 'hasSecret'> {
  id?: string
  secret?: string
}

export interface TrackerCapabilities {
  comment: boolean
  statuses: boolean
  assign: boolean
  create: boolean
  search: boolean
  logTime: boolean
  activities: boolean
  types: boolean
  priority: boolean
  labels: boolean
  attach: boolean
}

export interface TrackerOption {
  id: string
  name: string
  current?: boolean
}

export interface TrackerProject {
  id: string
  name: string
  key?: string
  suggested?: boolean
}

export interface TrackerCreateMeta {
  types: TrackerOption[]
  priorities: TrackerOption[]
  labels: TrackerOption[]
}

export interface TaskCreateInput {
  trackerId: string
  project: string
  title: string
  description?: string
  type?: string
  priority?: string
  labels?: string[]
}

export interface TimeEntryInput {
  hours: number
  comment?: string
  date?: string
  activityId?: string
}

export interface TaskComment {
  author: string
  date: string
  body: string
}

export interface TaskAttachment {
  name: string
  url: string
  size?: number
  mime?: string
}

export interface TaskFile {
  name: string
  rel: string
  path?: string
  size: number
  source: 'tracker' | 'user'
  image: boolean
  text?: string
  error?: string
}

export interface Task {
  key: string
  trackerId: string
  trackerKind: TrackerKind | 'local'
  title: string
  status: string
  priority?: string
  url: string
  updated: string
  assignee?: string
  labels: string[]
  project?: string
  description?: string
  comments?: TaskComment[]
  attachments?: TaskAttachment[]
}

export interface TrackerChange {
  trackerId: string
  key: string
  at: string
  comments: Array<{ author: string; date: string; preview: string }>
  descriptionChanged: boolean
  statusChanged?: { from: string; to: string }
  generic?: boolean
}

export interface TaskStageInfo {
  started: boolean
  size?: TaskSize
  spec: boolean
  branch?: string
  worktree?: string
}

export interface TaskStageStart {
  projectId: string
  task: Task
  agent: AgentId
  stage: Exclude<TaskStageId, 'start'>
  model?: string
  effort?: string
}

export interface TaskBusy {
  busy: boolean
  branch: string
  dirty: boolean
  by?: { key: string; title: string; branch?: string }
}

export interface PoolInfo {
  free: number
  used: number
  actions?: { setup?: string; settle?: string; key: string; trusted: boolean }
}

export type SetupResult = 'none' | 'ran' | 'unchanged' | 'running' | `failed: ${string}`

export type MergeRequestInfo =
  | { url: string; forge: 'github' | 'gitlab'; descriptionIncluded: boolean; reason?: undefined }
  | { reason: 'no-branch' | 'no-remote' | 'unknown-forge'; url?: undefined }

export interface TaskDraft {
  kind: DraftKind
  text: string
  updated: string
}

export type QueueJob =
  | {
      kind: 'estimate'
      projectId: string
      trackerId: string
      key: string
      agent: AgentId
      model?: string
      effort?: string
    }
  | {
      kind: 'resume'
      projectId: string
      key: string
      agent: AgentId
      mode: 'last' | 'fresh'
      sessionId?: string
      model?: string
      effort?: string
    }

import type { ConcurrencyPool } from './concurrency-pools'
export type { ConcurrencyPool }
export type { RecentTask, RecentWork, ResumeWhere } from './recent-work'
export type { TaskSessionRow, TaskTokens, FreshReason } from './task-tokens'
export type { PromptContext, PromptSettings, PromptSkill, SavedPrompt } from './prompt-suggest'

export interface QueueItem {
  id: string
  label: string
  status: 'waiting' | 'starting' | 'done' | 'failed'
  error?: string
  terminalId?: string
  hold?: LimitHold
}

export interface QueueState {
  limit: number
  items: QueueItem[]
}

export interface DeepLinkOpen {
  key: string
  projectId?: string
  trackerHost?: string
  sessionId?: string
  rejected?: boolean
  reason?: string
}

export interface LocalTask {
  key: string
  projectId: string
  title: string
  branch?: string
  stage: 'analiza' | 'implementacja' | 'weryfikacja' | 'gotowe'
  dir: string
  updated: string
  next?: string
  archived?: boolean
}

export type TaskLifecycleAction = 'archive' | 'restore' | 'reset' | 'purge'

export interface GitFile {
  path: string
  index: string
  worktree: string
  staged: boolean
  kind: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'conflict'
}

export interface GitStatus {
  isRepo: boolean
  branch: string
  upstream?: string
  ahead: number
  behind: number
  files: GitFile[]
}

export interface GitCommit {
  hash: string
  parents: string[]
  author: string
  email: string
  date: string
  subject: string
  refs: string[]
}

export interface CommitProposal {
  message: string
  template: string
  templateSource: 'project' | 'history' | 'default'
  type?: string
  scope?: string
  reasons: string[]
  alternatives: string[]
}

export interface SearchOptions {
  regex?: boolean
  caseSensitive?: boolean
  glob?: string
  max?: number
}

export interface SearchMatch {
  file: string
  line: number
  col: number
  text: string
  len?: number
  at?: number
}

export interface FileNode {
  name: string
  path: string
  dir: boolean
  children?: FileNode[]
  git?: string
}

export type SkillTarget = 'claude' | 'codex' | 'cursor' | 'gemini' | 'opencode' | 'windsurf' | 'copilot'

export interface SkillInfo {
  name: string
  title: string
  description: string
  category: string
  targets: SkillTarget[]
  tags: string[]
  path: string
  body?: string
  installed: Partial<Record<SkillTarget, boolean>>
}

export interface SkillsRepoState {
  path: string
  url: string
  present: boolean
  commit?: string
  updated?: string
  skills: SkillInfo[]
  error?: string
}

export type ProjectSkillState = 'fits' | 'left out' | 'enabled' | 'disabled'

export interface ProjectSkill {
  name: string
  title: string
  summary: string
  stacks: string[]
  tokens?: number
  budget?: number
  fits: boolean
  installed: boolean
  state: ProjectSkillState
  on: boolean
}

export interface SkillsIssue {
  problem: string
  fix: string
}

export interface ProjectSkillsState {
  root: string
  tags: string[]
  skills: ProjectSkill[]
  issues: SkillsIssue[]
  cli: boolean
  error?: string
}

export interface SkillsInitSummary {
  root: string
  targets: string[]
  skills: string[]
  leftOut: Array<{ name: string; why: string }>
  changed: number
}

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'
export type AuditKind = 'security' | 'wcag' | 'seo'

export interface AuditFinding {
  id: string
  kind: AuditKind
  rule: string
  severity: Severity
  title: string
  detail: string
  file?: string
  line?: number
  target?: string
  help?: string
  fix?: string
}

export interface AuditReport {
  kind: AuditKind
  target: string
  startedAt: string
  durationMs: number
  score: number
  findings: AuditFinding[]
  stats: Record<string, number | string>
}

export type VisualMode = 'baseline' | 'compare'
export type VisualShotKind = 'baseline' | 'after'

export interface VisualCheckInput {
  projectId: string
  urls: string[]
  widths?: number[]
  mode: VisualMode
  ratioTolerance?: number
}

export interface VisualPageResult {
  url: string
  width: number
  status: 'baseline' | 'passed' | 'changed' | 'no-baseline' | 'failed'
  diff?: VisualDiff
  error?: string
}

export interface TaskE2eShot {
  name: string
  size: number
}

export type ThemeSource = 'builtin' | 'vscode' | 'cursor' | 'windsurf' | 'vscodium' | 'downloaded'

export interface ThemeInfo {
  id: string
  label: string
  source: ThemeSource
  type: 'light' | 'dark' | 'hc'
  extension?: string
  file?: string
  preview?: { bg: string; fg: string; accent: string; side: string }
}

export interface ThemeData {
  id: string
  label: string
  type: 'light' | 'dark' | 'hc'
  colors: Record<string, string>
  tokenColors: Array<{
    scope?: string | string[]
    settings: { foreground?: string; background?: string; fontStyle?: string }
  }>
}

export interface MarketExtension {
  id: string
  namespace: string
  name: string
  displayName: string
  description: string
  version: string
  downloads: number
  icon?: string
  categories: string[]
  download: string
}

export interface InstalledExtension {
  id: string
  name: string
  version: string
  editor: 'vscode' | 'cursor' | 'windsurf' | 'vscodium'
  themes: number
}

export interface PipelineStep {
  id: string
  agent: AgentId
  role: string
  prompt: string
  stage: number
  allowEdits: boolean
  question?: PipelineQuestion
  pool?: string
}

export interface PipelineNodeLayout {
  x: number
  y: number
  width?: number
  height?: number
}

export interface Pipeline {
  id: string
  name: string
  description: string
  steps: PipelineStep[]
  layout?: Record<string, PipelineNodeLayout>
  pool?: string
}

export type StepStatus = 'pending' | 'running' | 'waiting' | 'done' | 'failed' | 'skipped'

export interface PipelineRun {
  id: string
  pipelineId: string
  projectId: string
  goal: string
  status: 'running' | 'done' | 'failed' | 'paused' | 'stopped'
  startedAt: string
  finishedAt?: string
  steps: Array<{
    stepId: string
    status: StepStatus
    output: string
    result?: string
    handedOff?: boolean
    startedAt?: string
    finishedAt?: string
    withdrawn?: boolean
    answer?: PipelineAnswer
    usage?: UsageRow[]
    hold?: LimitHold
  }>
  handoffFile: string
  pipeline?: Pipeline
  tags?: string[]
  subject?: RunSubject
  hold?: LimitHold
}

export type UsageAgent = 'claude' | 'codex' | 'copilot'

export interface UsageCounts {
  input: number
  output: number
  cacheWrite: number
  cacheRead: number
}

export interface UsageExtra {
  write1h?: number
  long?: UsageCounts
  long1h?: number
  premium?: number
}

export interface UsageRow extends UsageCounts, UsageExtra {
  agent: UsageAgent
  model: string
}

export interface AttachmentTokens {
  tokens: number
  uncounted: number
}

export interface UsageCost {
  input: number
  output: number
  cacheWrite: number
  cacheRead: number
  requests: number
  total: number
  saved: number
  unpriced: number
  premium: number
  missing: string[]
}

export interface CostTotals {
  today: UsageCost
  month: UsageCost
}

export interface CostSummary {
  day: string
  month: string
  total: CostTotals
  agents: Record<UsageAgent, CostTotals>
}

export interface UsageDay {
  date: string
  sessions: number
  rows: UsageRow[]
}

export interface UsageSource {
  agent: UsageAgent
  folders: string[]
  files: number
}

export interface UsageReport {
  days: UsageDay[]
  sources: UsageSource[]
  timeZone: string
}

export type UsageStatus = 'measured' | 'none' | 'no-data' | 'withheld'

export interface UsageCoverage {
  agent: AgentId
  status: UsageStatus
  files: number
  records: number
  folders: string[]
}

export interface UsageBoardRow extends UsageCounts, UsageExtra {
  date: string
  agent: UsageAgent
  model: string
  project: string
  projectName: string
}

export interface UsageBoard {
  period: number
  from: string
  to: string
  timeZone: string
  rows: UsageBoardRow[]
  coverage: UsageCoverage[]
}

export interface DashboardData {
  projects: number
  runningAgents: number
  waitingAgents: number
  openTasks: number
  commitsWeek: number
  activity: Array<{ date: string; commits: number }>
  usage: UsageReport
  recent: Array<{ projectId: string; project: string; subject: string; date: string; hash: string; path?: string }>
}

export type PluginScope = 'user' | 'project' | 'local'

export interface ClaudePlugin {
  id: string
  name: string
  title: string
  description: string
  marketplace: string
  version?: string
  repo?: string
  surfaces: string[]
  installed: boolean
  enabled: boolean
  scope?: PluginScope
}

export interface PluginCatalog {
  cli?: string
  installed: ClaudePlugin[]
  available: ClaudePlugin[]
  error?: string
}

export type McpAgent = 'claude' | 'codex' | 'cursor' | 'gemini'

export interface McpServer {
  name: string
  agent: McpAgent
  scope: PluginScope
  enabled: boolean
  transport: string
  target: string
  file: string
}

export interface McpSpec {
  name: string
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
  envVars?: string[]
  bearerTokenEnv?: string
}

export interface McpPlan {
  command?: string
  url?: string
  cwd?: string
  envNames: string[]
  headerNames: string[]
  blocked?: 'network-off' | 'disabled' | 'missing'
}

export interface McpTestResult {
  ok: boolean
  ms: number
  tools: string[]
  serverName?: string
  serverVersion?: string
  detail?: string
  reason?: 'network-off' | 'timeout' | 'exit' | 'garbage' | 'error' | 'not-found' | 'auth' | 'disabled' | 'missing'
}

export interface McpCopyOpts {
  server: McpServer
  toAgent: McpAgent
  toScope: PluginScope
  projectId?: string
}

export interface McpCopyPreview {
  file: string
  entry: string
  exists: boolean
  backup: string
}

export interface DesignDownload {
  file: string
  name: string
  date: string
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error' | 'manual' | 'off'
  version?: string
  progress?: number
  message?: string
  releaseUrl?: string
  command?: string
}

export interface CursorInfo {
  app?: string
  cli?: string
  agent?: string
  agentVersion?: string
  installCommand: string
  isEditor: boolean
}

export type HerdrState = 'working' | 'blocked' | 'done' | 'idle' | 'unknown'

export interface HerdrAgent {
  paneId: string
  name: string
  kind: string
  state: HerdrState
  cwd: string
  focused: boolean
}

export interface HerdrWorkspace {
  id: string
  label: string
  number: number
  focused: boolean
  state: HerdrState
  paneCount: number
  agents: HerdrAgent[]
}

export interface HerdrSnapshot {
  status: 'ready' | 'missing' | 'stopped'
  workspaces: HerdrWorkspace[]
  version?: string
}

export interface CursorRule {
  file: string
  name: string
  description: string
  globs: string
  alwaysApply: boolean
  body: string
}

export interface CursorRuleInput {
  file?: string
  name: string
  description: string
  globs: string
  alwaysApply: boolean
  body: string
}

export interface InstallPlan {
  id: string
  name: string
  command?: string
  requires?: 'node' | 'python' | 'brew'
  interactive: boolean
  stays?: boolean
  signIn?: boolean
  url?: string
}

export type InstallStart =
  | { kind: 'terminal'; plan: InstallPlan; terminalId: string }
  | { kind: 'url'; plan: InstallPlan }
  | { kind: 'needs'; plan: InstallPlan; prerequisite: string }

export interface GhInfo {
  installed: boolean
  authenticated: boolean
  user?: string
  account?: string
  remote?: boolean
  origin?: string
  install: string
}

export interface ForgePrInfo extends GhInfo {
  forge: Forge
  tool: 'gh' | 'glab'
}

export interface PrResult {
  url: string
  created: boolean
}

export interface PrCurrent {
  url: string
  title: string
  body: string
  draft: boolean
}

export interface PrTextDraft {
  title: string
  body: string
}

export type AccessibilitySettings = A11ySettings

export type ThemeChoice = 'light' | 'dark' | 'contrast' | 'system'

export interface LegacySettings {
  theme?: { themeMode?: unknown; highContrast?: unknown }
  accessibility?: unknown
}

export interface Settings extends Preferences {
  language: string
  theme: ThemeChoice
  customThemes: boolean
  lightTheme: string
  darkTheme: string
  fontSize: number
  editor: 'vscode' | 'cursor' | 'windsurf' | 'none'
  notifications: boolean
  quiet: QuietSettings
  tourDone: boolean
  skillsRepoUrl: string
  shareBrowserWithAgents: boolean
  cdpPort: number
  defaultAgent: AgentId
  autoUpdate: boolean
  autoUpdateAgents: boolean
  updateChannel: UpdateChannel
  networkOff: boolean
  maskPrivate: boolean
  historyConsent: HistoryConsent
  historyTranscript: boolean
  shortText?: ShortTextModel
  titleInstruction?: string
  trackerWatch: boolean
  systemCertificates: boolean
  restoreSessions: boolean
  keepSessions: boolean
  settleAfterDays: number
  remindAfterDays: number
  settleMerged: boolean
  worktreesDir: string
  machines: Machine[]
  controlApi: boolean
  customAgents: CustomAgent[]
  docker: DockerSettings
  agentGuard: AgentGuardSettings
  accessibility: AccessibilitySettings
  stageModels: StageModels
  startQueueLimit: number
  compactAt: number
  autoCompact: boolean
  keepAwake: boolean
  concurrencyPools: ConcurrencyPool[]
  cost: CostSettings
  experimental: ExperimentalSettings
  prompts: PromptSettings
  legacy?: LegacySettings
}

export interface AppInfo {
  version: string
  platform: string
  arch: string
  dataDir: string
  demo: boolean
  portable?: boolean
  cdpEndpoint?: string
}

export interface AgentModel {
  id: string
  label: string
  hint?: string
}

export interface AgentCommand {
  name: string
  description?: string
  source: 'builtin' | 'project' | 'user' | 'plugin'
}

export interface AgentToolbox {
  agent: AgentId
  models: AgentModel[]
  canPickModel: boolean
  modelCommand?: 'argument' | 'picker'
  efforts: string[]
  commands: AgentCommand[]
  remoteControl: boolean
  plugins: boolean
}

export interface SessionStats {
  subagents: number
  subagentsRunning: number
  subagentList?: SubagentRun[]
  model?: string
  contextTokens?: number
  usage?: UsageRow[]
  usagePartial?: boolean
  todos?: AgentTodo[]
}

export type ChatEvent =
  | { t: 'text'; text: string }
  | { t: 'tool'; name: string; detail: string; id?: string; subagent?: SubagentCall }
  | { t: 'tool-end'; id: string; failed: boolean }
  | {
      t: 'done'
      failed?: boolean
      sessionId?: string
      cost?: number
      tokens?: number
      contextWindow?: number
      usage?: UsageRow[]
    }
  | { t: 'init'; model?: string; sessionId?: string; commands?: string[]; plugins?: number }
  | { t: 'error'; message: string }

export interface UserLanguage {
  code: string
  name: string
  strings: Record<string, string>
  updated: string
  from: 'shipped' | 'machine' | 'file' | 'new'
}

export interface WindowCapture {
  id: string
  name: string
  thumbnail: string
}

export interface WindowCaptureSaved {
  files: string[]
  text?: 'ok' | 'empty' | 'unavailable' | 'failed'
  message?: string
}

export type WindowCaptureList =
  { status: 'ok'; windows: WindowCapture[] } | { status: 'denied' | 'failed'; message: string }

export interface ToolsPlace {
  x: number
  y: number
  width: number
  height: number
}

export interface Api {
  appInfo(): Promise<AppInfo>
  settingsGet(): Promise<Settings>
  settingsSet(patch: Partial<Settings>): Promise<Settings>
  agentPolicy(projectId?: string): Promise<PolicySnapshot>
  agentPolicySetMachine(policy: AgentPolicy, projectId?: string): Promise<PolicySnapshot>

  projectsList(): Promise<Project[]>
  projectAdd(path?: string): Promise<Project | null>
  projectUpdate(
    id: string,
    patch: Partial<Pick<Project, 'name' | 'color' | 'pinned' | 'archived' | 'config'>>
  ): Promise<Project>
  projectRepos(projectId: string): Promise<{ repos: ProjectRepo[]; selected: string; cwd: string }>
  projectSelectRepo(projectId: string, key: string): Promise<{ repos: ProjectRepo[]; selected: string; cwd: string }>
  projectRemove(id: string): Promise<void>
  projectDetectConfig(id: string): Promise<ProjectConfig>
  openInEditor(path: string, editor?: Settings['editor']): Promise<void>
  openExternal(url: string): Promise<void>
  revealPath(path: string): Promise<void>
  fileSaveAs(projectId: string, file: string): Promise<string | null>

  agentsDetect(force?: boolean): Promise<AgentInfo[]>
  trackerSessionReportingGet(projectId: string): Promise<boolean>
  trackerSessionReportingSet(projectId: string, enabled: boolean): Promise<boolean>
  trackerMessagesGet(projectId: string): Promise<boolean>
  trackerMessagesSet(projectId: string, enabled: boolean): Promise<boolean>
  termMessage(id: string, message: string, action: PaneMessageAction): Promise<boolean>
  trackerWorkRecordGet(projectId: string): Promise<WorkRecordMode>
  trackerWorkRecordSet(projectId: string, mode: WorkRecordMode): Promise<WorkRecordMode>
  agentCliUpdates(force?: boolean): Promise<Partial<Record<AgentId, AgentCliUpdate>>>

  acpRegistryList(refresh?: boolean): Promise<AcpRegistryEntry[]>
  termCreate(opts: TerminalCreate): Promise<TerminalInfo>
  termList(): Promise<TerminalInfo[]>
  acpRegistry(refresh?: boolean): Promise<AcpRegistryChoice[]>
  acpStart(opts: AcpPaneStart): Promise<TerminalInfo>
  acpTranscript(id: string): Promise<AcpTranscript>
  acpPrompt(id: string, text: string): Promise<void>
  termWrite(id: string, data: string): Promise<void>
  termResize(id: string, cols: number, rows: number): Promise<void>
  termKill(id: string): Promise<void>
  termRepairFolder(id: string, fix: FolderFix): Promise<TerminalInfo>
  termBuffer(id: string): Promise<TapePart[]>
  termPreviews(): Promise<TerminalPreview[]>
  termBroadcast(ids: string[], text: string): Promise<void>
  termSeen(id: string): Promise<void>
  termUnseen(id: string): Promise<void>
  termApproval(id: string): Promise<Approval | undefined>
  termApprove(id: string, fingerprint: string, kind: ApprovalKind): Promise<ApprovalResult>
  termVisible(ids: string[]): Promise<void>
  attentionList(): Promise<AttentionSnapshot>
  sessionWarnings(): Promise<SessionWarnings>
  sessionWarningDismiss(id: string, kind: WarningKind): Promise<void>
  termInterrupt(id: string): Promise<boolean>
  sessionWindows(): Promise<string[]>
  sessionWindow(id: string, open: boolean): Promise<void>
  sessionParks(): Promise<SessionParks>
  sessionPark(id: string, patch: SessionParkPatch): Promise<SessionParks>
  sessionOrder(ids: string[]): Promise<SessionParks>
  sessionActivity(ids: string[]): Promise<Record<string, number>>
  sessionUsed(id: string): Promise<void>
  sessionSettleActions(id: string): Promise<SettleRun>
  archiveList(): Promise<ArchivedTerminal[]>
  archiveAdd(id: string): Promise<ArchivedTerminal[]>
  archiveRestore(id: string): Promise<TerminalInfo>
  archiveRemove(id: string): Promise<ArchivedTerminal[]>
  termExplain(id: string): Promise<DetectionExplain>
  termRead(id: string, lines?: number): Promise<string>
  chatShell(chatId: string, cwd: string, command: string, projectId?: string): Promise<ShellResult>
  chatShellStop(chatId: string): Promise<void>
  termRename(id: string, title: string): Promise<TerminalInfo>
  layoutGet(): Promise<unknown>
  layoutSet(layout: unknown): Promise<void>
  chatsGet(): Promise<unknown[]>
  chatsSet(chats: unknown[]): Promise<void>
  chatExport(chat: ChatExport): Promise<string | null>
  chatStashList(): Promise<ChatStash[]>
  chatStashSave(input: { text: string; files?: string[]; chatId?: string }): Promise<ChatStash>
  chatStashRemove(id: string): Promise<ChatStash[]>

  worktreeList(projectId: string): Promise<Worktree[]>
  worktreeCreate(opts: { projectId: string; branch: string; base?: string }): Promise<Worktree>
  worktreeRemove(opts: { projectId: string; path: string; force?: boolean }): Promise<void>

  controlInfo(): Promise<ControlInfo>
  remoteViewInfo(): Promise<RemoteInfo>
  remoteViewStart(): Promise<RemoteInfo>
  remoteViewStop(): Promise<RemoteInfo>
  remoteViewControl(on: boolean): Promise<RemoteInfo>
  remoteSendDone(requestId: string, ok: boolean): Promise<void>
  guestShareInfo(): Promise<GuestShareInfo>
  guestShareStart(chatId: string): Promise<GuestShareInfo>
  guestShareStop(shareId: string): Promise<GuestShareInfo>
  guestProposalResolve(proposalId: string): Promise<GuestShareInfo>
  controlInstallCli(): Promise<string>
  skillInstallSkribly(projectId: string): Promise<string[]>

  chatSend(opts: {
    chatId: string
    agent: AgentId
    cwd: string
    text: string
    sessionId?: string
    allowEdits: boolean
    permissionMode?: PermissionMode
    model?: string
    effort?: string
    files?: string[]
    secrets?: string[]
  }): Promise<void>
  chatSecrets(): Promise<string[]>
  chatSecretSave(name: string, value: string): Promise<string[]>
  chatSecretRemove(name: string): Promise<string[]>
  agentToolbox(agent: AgentId, cwd: string, force?: boolean): Promise<AgentToolbox>
  termStats(id: string): Promise<SessionStats>
  termSend(id: string, text: string): Promise<void>
  termLimitResume(id: string, on: boolean): Promise<void>
  pickFiles(title?: string): Promise<string[]>
  expandAttachments(paths: string[]): Promise<ExpandedAttachments>
  attachmentSave(name: string, base64: string): Promise<string>
  windowCaptureList(): Promise<WindowCaptureList>
  windowCaptureSave(id: string): Promise<WindowCaptureSaved>
  imageDataUrl(path: string): Promise<string>
  attachmentPreview(path: string): Promise<AttachmentPreview>
  attachmentTokens(paths: string[]): Promise<AttachmentTokens>
  attachmentPdfOpen(path: string): Promise<void>
  vcsCloneUrl(opts: { url: string; parentDir: string; branch?: string }): Promise<Project>
  vcsCloneCancel(): Promise<void>
  cloneFolder(): Promise<string | undefined>
  chatStop(chatId: string): Promise<void>
  chatNextPrompt(opts: {
    cwd: string
    agent: AgentId
    messages: { role: string; text: string }[]
    goal?: string
  }): Promise<string>
  secondReview(opts: {
    chatId: string
    cwd: string
    agent: AgentId
    projectId?: string
    task?: string
    language: string
  }): Promise<SecondReview>
  secondReviewStop(chatId: string): Promise<void>
  scratchDir(): Promise<string>
  foldersMissing(folders: string[]): Promise<string[]>
  chatTitle(question: string, answer: string): Promise<string | null>
  scratchClean(inUse: string[]): Promise<number>
  chatSteerState(chatId: string): Promise<{ busy: boolean; injectable: boolean }>
  chatSteer(chatId: string, text: string): Promise<{ ok: boolean; reason: SteerReason }>

  trackersList(): Promise<TrackerAccount[]>
  trackerSave(input: TrackerAccountInput): Promise<TrackerAccount>
  trackerRemove(id: string): Promise<void>
  trackerTest(id: string): Promise<{ ok: boolean; message: string }>
  tasksMine(trackerId?: string): Promise<Task[]>
  taskGet(trackerId: string, key: string): Promise<Task>
  trackerCapabilities(trackerId: string): Promise<TrackerCapabilities>
  trackerProjects(trackerId: string, projectId?: string): Promise<TrackerProject[]>
  trackerCreateMeta(trackerId: string, project: string): Promise<TrackerCreateMeta>
  trackerActivities(trackerId: string): Promise<TrackerOption[]>
  taskComment(trackerId: string, key: string, markdown: string): Promise<void>
  taskE2eShots(projectId: string, key: string): Promise<TaskE2eShot[]>
  taskCommentShots(opts: {
    trackerId: string
    projectId: string
    key: string
    markdown: string
    shots: string[]
  }): Promise<{ attached: number }>
  taskStatuses(trackerId: string, key: string): Promise<TrackerOption[]>
  taskSetStatus(trackerId: string, key: string, statusId: string): Promise<void>
  taskAssign(trackerId: string, key: string, to: 'me' | null | string): Promise<void>
  taskCreate(input: TaskCreateInput): Promise<Task>
  taskLogTime(trackerId: string, key: string, entry: TimeEntryInput): Promise<void>
  taskSearch(query: string, opts?: { trackerId?: string; project?: string }): Promise<Task[]>
  taskLocalState(key: string, projectId?: string): Promise<string | null>
  taskNotes(key: string, projectId: string): Promise<string>
  taskNotesSave(opts: { projectId: string; key: string; title: string; notes: string }): Promise<void>
  taskFiles(key: string, projectId: string): Promise<TaskFile[]>
  taskFilesAdd(opts: { projectId: string; key: string }): Promise<{ files: TaskFile[]; rejected: string[] }>
  taskFileRemove(opts: { projectId: string; key: string; rel: string }): Promise<TaskFile[]>
  taskStart(opts: {
    projectId: string
    task: Task
    agent: AgentId
    createBranch: boolean
    worktree?: boolean
    waitSetup?: boolean
    model?: string
    effort?: string
  }): Promise<{ terminal: TerminalInfo; dir: string; branch?: string; setup?: SetupResult }>
  taskBusy(projectId: string, key: string): Promise<TaskBusy>
  taskWorktreeRelease(projectId: string, key: string): Promise<{ released: boolean; reason?: string }>
  worktreePool(projectId: string): Promise<PoolInfo>
  worktreePoolClean(projectId: string): Promise<PoolInfo & { removed: number }>
  localTasks(projectId?: string, archived?: boolean): Promise<LocalTask[]>
  localTaskText(opts: {
    projectId: string
    key: string
    title?: string
    description?: string
  }): Promise<{ title: string; description: string }>
  taskLabels(): Promise<TaskLabels>
  taskLabelsSet(trackerId: string, key: string, labels: string[]): Promise<TaskLabels>
  taskSyncMerged(projectId?: string): Promise<string[]>
  taskLifecycle(opts: { projectId: string; key: string; action: TaskLifecycleAction }): Promise<void>
  taskStageInfo(key: string, projectId: string): Promise<TaskStageInfo>
  taskStage(opts: TaskStageStart): Promise<{ terminal: TerminalInfo; dir: string }>
  taskDrafts(key: string, projectId: string): Promise<TaskDraft[]>
  taskDraftSave(opts: { projectId: string; key: string; kind: DraftKind; text: string }): Promise<TaskDraft[]>
  taskDraftRemove(opts: { projectId: string; key: string; kind: DraftKind }): Promise<TaskDraft[]>
  taskMergeRequest(opts: { projectId: string; key: string; text: string }): Promise<MergeRequestInfo>
  startQueueAdd(jobs: QueueJob[]): Promise<QueueState>
  startQueueState(): Promise<QueueState>
  startQueueClear(): Promise<QueueState>
  recentWork(): Promise<RecentWork>
  taskTokens(key: string, projectId: string): Promise<TaskTokens>
  recentWorkDismiss(day: string): Promise<void>
  recentWorkRestore(): Promise<void>
  recentWorkWhere(opts: { projectId: string; key: string; where: ResumeWhere }): Promise<void>
  trackerChanges(): Promise<TrackerChange[]>
  deepLinkTake(): Promise<DeepLinkOpen | null>
  trackerChangeSeen(trackerId: string, key: string): Promise<void>

  gitStatus(projectId: string): Promise<GitStatus>
  termChanges(id: string): Promise<PaneChanges>
  folderChanges(cwd: string): Promise<PaneChanges>
  termDiff(id: string, file: string): Promise<PaneDiff>
  gitDiff(
    projectId: string,
    file: string,
    staged: boolean
  ): Promise<{ original: string; modified: string; language: string; binary?: boolean; deleted?: boolean }>
  reviewLoad(projectId: string, scope: ReviewScope, range?: ReviewRange): Promise<ReviewData>
  reviewTurns(projectId: string): Promise<TurnPoint[]>
  reviewMark(projectId: string, scope: ReviewScope, file: string, fingerprint: string | null): Promise<void>
  skillFindings(projectId: string): Promise<FindingsRead>
  diffNotesList(projectId: string): Promise<DiffNote[]>
  diffNoteSave(projectId: string, note: Omit<DiffNote, 'id' | 'createdAt'> & { id?: string }): Promise<DiffNote>
  diffNotesRemove(projectId: string, ids: string[]): Promise<void>
  gitStage(projectId: string, files: string[], stage: boolean): Promise<void>
  gitDiscard(projectId: string, files: string[]): Promise<void>
  gitLog(projectId: string, limit?: number): Promise<GitCommit[]>
  gitCommitFiles(projectId: string, hash: string): Promise<CommitFiles>
  gitCommitDiff(projectId: string, hash: string, file: string, from?: string): Promise<CommitDiff>
  productionErrorRange(projectId: string, input: unknown): Promise<CommitRange>
  productionErrorStart(
    projectId: string,
    input: unknown,
    agent: AgentId
  ): Promise<{ terminal: TerminalInfo; range: CommitRange; fingerprint: string }>
  productionErrorDraft(projectId: string, input: unknown): Promise<{ url: string; branch: string }>
  gitBranches(projectId: string, mainRepo?: boolean): Promise<{ current: string; local: string[]; remote: string[] }>
  gitCheckout(projectId: string, branch: string, create?: boolean): Promise<void>
  gitCommit(projectId: string, message: string): Promise<{ hash: string }>
  gitPush(projectId: string): Promise<string>
  gitPull(projectId: string): Promise<string>
  gitHead(cwd: string): Promise<string | undefined>
  gitRestoreTo(cwd: string, sha: string): Promise<void>
  commitPropose(projectId: string): Promise<CommitProposal>
  commitRefine(projectId: string, agent: AgentId, draft: string): Promise<string>
  commitHookInstall(projectId: string): Promise<string>

  filesTree(projectId: string): Promise<FileNode[]>
  fileRead(projectId: string, file: string): Promise<{ content: string; language: string; tooLarge?: boolean }>
  filePreview(projectId: string, file: string): Promise<{ url: string } | { tooLarge: true } | null>
  filePdfOpen(projectId: string, file: string): Promise<void>
  fileWrite(projectId: string, file: string, content: string): Promise<void>
  fileStat(projectId: string, file: string): Promise<{ mtimeMs: number; size: number } | null>
  searchText(projectId: string, query: string, opts?: SearchOptions): Promise<SearchMatch[]>

  skillsState(): Promise<SkillsRepoState>
  skillsSync(): Promise<SkillsRepoState>
  skillsInstalled(projectId: string): Promise<SkillsRepoState>
  skillsInstall(opts: { projectId: string; skills: string[]; targets: SkillTarget[] }): Promise<string[]>
  skillsProfile(projectId: string): Promise<ProjectProfileState>
  skillsProject(projectId: string): Promise<ProjectSkillsState>
  skillsInit(projectId: string): Promise<SkillsInitSummary>
  skillsSwitch(opts: { projectId: string; action: 'enable' | 'disable'; skills: string[] }): Promise<string[]>
  skillsTrain(opts: { projectId: string; agent: AgentId }): Promise<TerminalInfo>
  promptSkills(projectId: string): Promise<PromptSkill[]>
  localSkills(cwd: string): Promise<LocalSkill[]>
  localSkillText(cwd: string, name: string): Promise<LocalSkillText>
  promptContext(opts: { projectId?: string; cwd: string }): Promise<PromptContext>
  docsGenerate(opts: { projectId: string; agent: AgentId }): Promise<{ created: string[]; terminal?: TerminalInfo }>

  auditSecurity(projectId: string): Promise<AuditReport>
  auditWeb(url: string, kind: 'wcag' | 'seo'): Promise<AuditReport>
  auditToPrompt(report: AuditReport, ids: string[]): Promise<string>
  visualCheck(input: VisualCheckInput): Promise<VisualPageResult[]>
  visualShot(opts: { projectId: string; url: string; width: number; kind: VisualShotKind }): Promise<string | undefined>
  visualClear(projectId: string): Promise<boolean>

  themesList(): Promise<ThemeInfo[]>
  themeLoad(id: string): Promise<ThemeData>
  marketSearch(query: string, category?: string): Promise<MarketExtension[]>
  marketInstallTheme(ext: MarketExtension): Promise<ThemeInfo[]>
  extensionsInstalled(): Promise<InstalledExtension[]>
  extensionInstallInEditor(id: string, editor: 'vscode' | 'cursor' | 'windsurf'): Promise<string>

  pipelinesList(): Promise<Pipeline[]>
  pipelineSave(p: Pipeline): Promise<Pipeline>
  pipelineRemove(id: string): Promise<void>
  pipelineRun(opts: {
    pipelineId: string
    projectId: string
    goal: string
    tags?: string[]
    subject?: RunSubject
  }): Promise<PipelineRun>
  pipelineStop(runId: string): Promise<void>
  pipelineResume(runId: string): Promise<PipelineRun>
  pipelineRuns(): Promise<PipelineRun[]>
  pipelineWaiting(): Promise<WaitingPipelineQuestion[]>
  pipelineAnswer(opts: { runId: string; stepId: string; choice: string; reason?: string }): Promise<PipelineRun>
  pipelineWithdraw(opts: { runId: string; stepId: string }): Promise<PipelineRun>
  harnessState(): Promise<HarnessState>
  scheduleList(): Promise<AppSchedule[]>
  scheduleSave(input: unknown): Promise<AppSchedule>
  scheduleRemove(id: string): Promise<AppSchedule[]>

  pluginsCatalog(projectId?: string, force?: boolean): Promise<PluginCatalog>
  pluginToggle(opts: { id: string; enabled: boolean; scope: PluginScope; projectId?: string }): Promise<void>
  pluginInstall(opts: { id: string; scope: PluginScope; projectId?: string }): Promise<string>
  pluginUninstall(opts: { id: string; scope: PluginScope; projectId?: string }): Promise<string>
  extPlugins(): Promise<ExtPluginInfo[]>
  extPluginEnable(name: string, granted: PluginPermission[], reviewed: string): Promise<ExtPluginInfo[]>
  extPluginDisable(name: string): Promise<ExtPluginInfo[]>
  extPluginRemove(name: string): Promise<ExtPluginInfo[]>
  extPluginInvoke(name: string, kind: HandlerKind, key: string, input?: unknown): Promise<unknown>
  extPluginPageShow(name: string, kind: PluginPageKind, id: string, rect: PluginPageRect | null): Promise<string>
  extPluginPageMove(rect: PluginPageRect | null): Promise<void>
  extPluginPageFocus(): Promise<void>
  extPluginPageClose(): Promise<void>
  extPluginReview(name: string): Promise<ExtPluginReview>
  extPluginRollback(name: string, sha: string): Promise<ExtPluginInfo[]>
  extPluginTest(name: string, shown?: SandboxInfo): Promise<ExtPluginTestRun>
  extPluginSandbox(): Promise<SandboxInfo>
  extBuildStart(request: BuildRequest): Promise<BuildState>
  extBuildStop(): Promise<BuildState | undefined>
  extBuildState(): Promise<BuildState | undefined>
  extBuildDismiss(): Promise<void>
  extProfiles(projectId?: string): Promise<ProfilesState>
  extProfileDraft(): Promise<ProfileDraftEntry[]>
  extProfileSave(input: Omit<ExtensionProfile, 'updatedAt'>, projectId?: string): Promise<ExtensionProfile>
  extProfileRemove(id: string, projectId?: string): Promise<void>
  extProfilePick(projectId: string, id: string | null): Promise<void>
  extProfilesExport(opts: { ids?: string[]; projectId?: string }): Promise<string | null>
  extProfilesImportPick(projectId?: string): Promise<ProfilesImportPreview | null>
  extProfilesImportApply(opts: { file: string; replace: boolean; projectId?: string }): Promise<ProfilesImportSummary>
  extFork(): Promise<ForkState>
  extForkSourcePick(): Promise<ForkState | null>
  extForkSourceClone(): Promise<ForkState>
  extForkCreate(name: string): Promise<ForkInfo>
  extForkBuild(name: string): Promise<ForkInfo>
  extForkStart(name: string): Promise<ForkInfo>
  extForkStop(name: string): Promise<ForkInfo>
  extForkPrDraft(name: string): Promise<ForkPrDraft>
  extForkPrCreate(opts: { name: string; title: string; body: string }): Promise<ForkPrResult>
  extForkRemove(opts: { name: string; force?: boolean }): Promise<ForkState>
  mcpList(projectId?: string): Promise<McpServer[]>
  mcpToggle(opts: { server: McpServer; enabled: boolean; projectId?: string }): Promise<void>
  mcpAdd(opts: { agents: McpAgent[]; scope: PluginScope; projectId?: string; spec: McpSpec }): Promise<string[]>
  mcpRemove(opts: { server: McpServer; projectId?: string }): Promise<void>
  mcpPlan(opts: { server: McpServer; projectId?: string }): Promise<McpPlan>
  mcpTest(opts: { server: McpServer; projectId?: string }): Promise<McpTestResult>
  mcpCopyPreview(opts: McpCopyOpts): Promise<McpCopyPreview>
  mcpCopyApply(opts: McpCopyOpts): Promise<{ file: string; backup?: string }>
  designDownloads(): Promise<DesignDownload[]>
  designImport(opts: {
    projectId: string
    agent: AgentId
    file?: string
  }): Promise<{ dir: string; files: number; terminal: TerminalInfo } | null>

  dashboard(): Promise<DashboardData>
  usageBoard(period: number): Promise<UsageBoard>
  usageBoardExport(csv: string): Promise<string | null>
  costSummary(): Promise<CostSummary>
  networkLedger(): Promise<NetworkLedgerEntry[]>
  networkLedgerExport(format: 'json' | 'csv'): Promise<string | null>
  costRates(force?: boolean): Promise<Settings>
  planLimits(): Promise<PlanLimitsReport>
  limitsRecorder(action: RecorderAction): Promise<LimitsRecorderState>
  limitBrakeLift(target: LimitBrakeTarget): Promise<boolean>
  agentHooks(action: AgentHooksAction, agent?: HookAgent): Promise<AgentHooksState>
  historyList(): Promise<HistoryResult>
  historySearch(filter: HistoryFilter): Promise<HistorySearchResult>
  historyResume(agent: AgentId, id: string): Promise<TerminalInfo>
  historyTranscript(agent: AgentId, id: string): Promise<TranscriptMessage[]>
  claudeLive(): Promise<ClaudeLive>
  cloudSend(id: string, text: string): Promise<CloudSendResult>
  chatPicker(agent: AgentId, projectId: string, id?: string): Promise<TerminalInfo>
  workDay(day: string): Promise<WorkDay>
  workSession(agent: AgentId, id: string): Promise<WorkDetail>
  shotSave(projectId: string | undefined, dataUrl: string): Promise<string>
  browserDevTools(pageId: number, place: ToolsPlace | undefined): Promise<void>
  browserDevToolsClose(pageId: number): Promise<void>
  browserPick(contentsId: number, request: PickRequest): Promise<PageMark | undefined>

  updateCheck(): Promise<UpdateState>
  updateState(): Promise<UpdateState>
  updateInstall(): Promise<void>

  i18nTranslate(lang: string, texts: string[]): Promise<Record<string, string>>
  i18nCache(lang: string): Promise<Record<string, string>>
  i18nClear(lang: string): Promise<void>
  i18nOnline(): Promise<boolean>
  i18nUserLanguages(): Promise<UserLanguage[]>
  i18nUserLanguageSave(language: UserLanguage): Promise<UserLanguage>
  i18nUserLanguageDelete(code: string): Promise<void>
  i18nExportFile(fileName: string, content: string): Promise<string | null>

  cursorInfo(): Promise<CursorInfo>
  cursorRules(projectId: string): Promise<CursorRule[]>
  cursorRuleSave(projectId: string, rule: CursorRuleInput): Promise<CursorRule>
  cursorRuleRemove(projectId: string, file: string): Promise<void>
  cursorOpenProject(projectId: string): Promise<void>

  herdrSnapshot(): Promise<HerdrSnapshot>
  herdrFocus(kind: 'workspace' | 'agent', id: string): Promise<void>
  herdrPrompt(paneId: string, text: string): Promise<void>

  additionsList(projectId?: string): Promise<AdditionsState>
  additionSave(input: AdditionInput, opts?: { projectId?: string; enable?: boolean }): Promise<AdditionItem>
  additionRemove(id: string, projectId?: string): Promise<void>
  additionCheck(id: string, projectId?: string): Promise<AdditionCheck>
  additionEnable(opts: { id: string; projectId: string; enabled: boolean; hash?: string }): Promise<void>
  additionPickSkillFolder(): Promise<string | null>
  additionsExport(opts: { ids?: string[]; projectId?: string }): Promise<string | null>
  additionsImportPick(projectId?: string): Promise<AdditionsImportPreview | null>
  additionsImportApply(opts: { file: string; projectId?: string }): Promise<number>
  transferSections(): Promise<ExportSectionInfo[]>
  transferExport(sections: ExportSection[]): Promise<ExportResult | null>
  transferImportPick(): Promise<ArchivePreview | null>
  transferImportApply(opts: ArchiveApply): Promise<ArchiveResult>
  importSources(): Promise<SourceInfo[]>
  importSourcePreview(id: string): Promise<SourcePreview>
  importSourceApply(id: string, items: string[]): Promise<SourceResult>
  sessionPresetsList(): Promise<SessionPreset[]>
  sessionPresetRemove(id: string): Promise<void>
  additionMcpApply(opts: {
    id: string
    projectId?: string
    agents: McpAgent[]
    scope: PluginScope
    shown: { transport: 'stdio' | 'http' | 'sse'; command?: string; args?: string[]; url?: string }
  }): Promise<string[]>
  additionCommandRun(opts: { id: string; projectId: string; command: string }): Promise<TerminalInfo>

  ghInfo(projectId?: string): Promise<GhInfo>
  ghPrView(projectId: string): Promise<string | null>
  ghPrList(projectId: string): Promise<PullRequestSummary[]>
  ghPrGet(projectId: string, number: number): Promise<PullRequestDetail>
  prArtifacts(projectId: string, number: number): Promise<PrArtifact[]>
  ghPrReview(projectId: string, number: number, kind: PrReviewKind, body?: string): Promise<void>
  ghPrMerge(
    projectId: string,
    number: number,
    method: PrMergeMethod,
    deleteBranch?: boolean
  ): Promise<string | undefined>
  ghPrCheckout(projectId: string, number: number): Promise<void>
  ghPrAutoMerge(projectId: string, number: number, enable: boolean, method?: PrMergeMethod): Promise<void>
  ghPrRevert(projectId: string, number: number): Promise<string | undefined>
  ghPrListMerged(projectId: string): Promise<PullRequestSummary[]>
  ghPrSetBase(projectId: string, number: number, base: string): Promise<void>
  ghPrRebase(projectId: string, number: number): Promise<void>
  ghPrMergeStack(projectId: string, numbers: number[], method: PrMergeMethod, base: string): Promise<void>
  ghPrRebaseStack(projectId: string, numbers: number[]): Promise<void>
  reviewGuide(projectId: string): Promise<ReviewGuide>
  prTour(projectId: string, number: number, agent: AgentId): Promise<TourStop[]>
  prViews(projectId: string): Promise<{ selected: string; views: PrSavedView[] }>
  prViewSelect(projectId: string, id: string): Promise<{ selected: string; views: PrSavedView[] }>
  prViewSave(
    projectId: string,
    draft: Omit<PrSavedView, 'id' | 'builtin'>
  ): Promise<{ selected: string; views: PrSavedView[] }>
  prViewDelete(projectId: string, id: string): Promise<{ selected: string; views: PrSavedView[] }>
  ghPrCreate(projectId: string, title?: string, body?: string, draft?: boolean): Promise<PrResult>
  ghPrDraft(projectId: string): Promise<PrTextDraft>
  prRefine(projectId: string, agent: AgentId, draft: PrTextDraft): Promise<PrTextDraft>
  ghRepoPublish(
    projectId: string,
    opts: { name?: string; visibility: 'private' | 'public'; push?: boolean }
  ): Promise<{ url: string }>
  ghIssueList(projectId: string, state?: IssueListState): Promise<RepoIssue[]>
  ghIssueView(projectId: string, number: number): Promise<RepoIssue>
  ghIssueComment(projectId: string, number: number, body: string): Promise<void>
  prWatchStart(opts: { projectId: string; ref: string; chatId?: string }): Promise<PrWatch>
  prWatchStop(id: string): Promise<void>
  prWatchList(chatId?: string): Promise<PrWatch[]>
  forgePrInfo(projectId?: string): Promise<ForgePrInfo>
  forgePrView(projectId: string): Promise<string | null>
  forgePrCreate(projectId: string, draft?: boolean): Promise<PrResult>
  forgePrCurrent(projectId: string): Promise<PrCurrent | null>
  forgePrAmend(projectId: string, text: { title: string; body: string }): Promise<void>
  forgePrReady(projectId: string): Promise<void>

  installPlan(id: string): Promise<InstallPlan>
  installTool(id: string, confirmed?: string): Promise<InstallStart>
  installAnswer(terminalId: string, key: string, answer: InstallAnswer): Promise<boolean>

  opencodeProvider(
    action: OpencodeProviderAction,
    input?: Partial<OpencodeProviderInput>
  ): Promise<OpencodeProviderState>
  agentGuardState(): Promise<AgentGuardState>
  agentGuardPreview(draft: AgentGuardDraft): Promise<AgentGuardPreview>
  agentGuardApply(draft: AgentGuardDraft): Promise<AgentGuardState>
  agentGuardRemove(agents?: GuardAgent[]): Promise<AgentGuardState>

  dockerInfo(): Promise<DockerInfo>
  dockerStart(): Promise<string>
  dockerContainers(): Promise<DockerContainer[]>
  dockerStats(): Promise<DockerStats[]>
  dockerAction(id: string, action: DockerAction): Promise<void>
  dockerLogs(id: string, tail?: number): Promise<string>
  dockerTerminal(id: string, mode: 'logs' | 'shell', projectId?: string): Promise<TerminalInfo>
  dockerFix(id: string, opts?: { agent?: SessionKind; projectId?: string }): Promise<TerminalInfo>
  dockerComposeFiles(projectId: string): Promise<DockerComposeFile[]>
  dockerCompose(target: DockerComposeTarget, action: DockerComposeAction): Promise<string>
  dockerImages(): Promise<DockerImage[]>
  dockerImagesPrune(all?: boolean): Promise<string>
  dockerVolumes(): Promise<DockerVolume[]>
  dockerContexts(): Promise<DockerContext[]>
  dockerAlerts(): Promise<DockerAlert[]>
  dockerAlertsClear(): Promise<void>

  vcsAccounts(): Promise<VcsAccount[]>
  vcsCliStatus(): Promise<VcsCliStatus>
  vcsConnect(input: VcsAccountInput): Promise<VcsAccount>
  vcsRemove(id: string): Promise<void>
  vcsRepos(accountId: string, query?: string): Promise<VcsRepo[]>
  vcsClone(opts: { accountId: string; repo: VcsRepo; parentDir?: string }): Promise<Project | null>
  activity(force?: boolean): Promise<ActivityData>
  activityConfig(): Promise<ActivityConfigState>
  activityConfigSet(patch: Partial<ActivityConfig>): Promise<ActivityConfigState>
  pickFolder(title?: string): Promise<string | null>
  worktreeBoard(): Promise<WorktreeBoard>
  worktreeConflicts(): Promise<WorktreeConflicts>
  worktreeRemoveChecked(opts: { projectId: string; path: string; chats?: WorktreeChat[] }): Promise<void>
  resourcesRead(): Promise<ResourcesSnapshot>
  resourcesStop(request: StopRequest): Promise<void>
  planScan(projectId: string): Promise<PlanScan>
  planStamp(projectId: string): Promise<string>
  docsIndex(projectId: string): Promise<DocsIndex>
  docsStamp(projectId: string): Promise<string>
  docsRead(projectId: string, path: string): Promise<DocFile>
  docsSearch(projectId: string, query: string): Promise<DocHit[]>
  docsAsset(projectId: string, from: string, src: string): Promise<string | null>
}

export type ApiMethod = keyof Api

export interface Events {
  'ext:build': BuildState
  'ext:fork': ForkState
  'term:data': { id: string; data: string }
  'term:status': TerminalInfo
  'term:exit': { id: string; exitCode: number }
  'acp:transcript': string
  'term:attention': { id: string; status: 'blocked' | 'done' }
  'attention:update': AttentionSnapshot
  'session:warnings': SessionWarnings
  'park:update': SessionParks
  'session:activity': { id: string; at: number }
  'session:windows': string[]
  'chat:event': { chatId: string; event: ChatEvent }
  'pipeline:update': PipelineRun
  'harness:changed': Record<string, never>
  'update:state': UpdateState
  'notify:click': { terminalId?: string }
  'notify:inbox': Record<string, never>
  'theme:system': { dark: boolean }
  'settings:changed': Settings
  'agent-cli:updated': { id: AgentId; name: string; ok: boolean; version: string }
  'install:step': { id: string; terminalId: string; step: InstallScreen }
  'install:done': { id: string; terminalId: string; ok: boolean; code: number; missing?: boolean; next?: string }
  'design:download': DesignDownload
  'docker:alert': DockerAlert
  'docker:changed': { containers: DockerContainer[]; problems: number; available: boolean }
  'docker:open': { containerId: string }
  'activity:update': ActivityData
  'vcs:clone': { repo: string; line: string }
  'tray:open': { view?: 'settings' | 'tasks'; projectId?: string }
  'browser:find': { contentsId: number }
  'tracker:changes': { changes: TrackerChange[] }
  'deeplink:task': DeepLinkOpen
  'pr-watch:update': { watch: PrWatch; notice: string }
  'queue:state': QueueState
  'recent-work:changed': Record<string, never>
  'worktree:setup': { path: string; ok: boolean; message: string }
  'schedule:list': AppSchedule[]
  'schedule:run': AppSchedule
  'schedule:error': { id: string; message: string }
  'remote:send': { requestId: string; chatId: string; text: string }
  'guest:proposals': GuestShareInfo
}

export type EventName = keyof Events

export type DockerAlertKind = 'crash' | 'oom' | 'unhealthy' | 'restart-loop'

export interface DockerSettings {
  enabled: boolean
  notifyOn: DockerAlertKind[]
  host?: string
  context?: string
}

export interface DockerInfo {
  installed: boolean
  running: boolean
  path?: string
  clientVersion?: string
  serverVersion?: string
  context?: string
  os?: string
  error?: string
  engines: string[]
}

export type DockerState = 'running' | 'exited' | 'restarting' | 'paused' | 'created' | 'dead' | 'removing'

export interface DockerPort {
  ip?: string
  hostPort?: number
  containerPort: number
  proto: string
}

export interface DockerContainer {
  id: string
  name: string
  image: string
  state: DockerState
  status: string
  health?: 'healthy' | 'unhealthy' | 'starting'
  exitCode?: number
  finishedAgo?: number
  ports: DockerPort[]
  createdAt?: string
  runningFor?: string
  project?: string
  service?: string
  workingDir?: string
  configFiles?: string[]
}

export interface DockerStats {
  id: string
  name: string
  cpu: number
  memUsage: string
  memPerc: number
  netIO?: string
  blockIO?: string
  pids?: number
}

export type DockerAction = 'start' | 'stop' | 'restart' | 'remove' | 'pause' | 'unpause'
export type DockerComposeAction = 'up' | 'down' | 'restart' | 'pull' | 'ps' | 'stop'

export interface DockerComposeFile {
  file: string
  path: string
  project: string
}

export interface DockerComposeTarget {
  files?: string[]
  cwd?: string
  project?: string
}

export interface DockerImage {
  id: string
  repository: string
  tag: string
  size: string
  createdSince: string
}

export interface DockerVolume {
  name: string
  driver: string
  mountpoint?: string
}

export interface DockerContext {
  name: string
  current: boolean
  endpoint: string
  description?: string
}

export interface DockerAlert {
  id: string
  kind: DockerAlertKind
  containerId: string
  container: string
  project?: string
  message: string
  exitCode?: number
  at: string
}

export type VcsKind = 'github' | 'gitlab' | 'bitbucket' | 'gitea' | 'azure'

export interface VcsAccount {
  id: string
  kind: VcsKind
  url: string
  login: string
  name?: string
  avatarUrl?: string
  userId?: string
  emails: string[]
  source: 'token' | 'gh' | 'glab'
  username?: string
  trackerId?: string
  addedAt: string
  hasSecret: boolean
}

export interface VcsAccountInput {
  kind: VcsKind
  url?: string
  token?: string
  username?: string
  source?: 'token' | 'gh' | 'glab'
  alsoTracker?: boolean
}

export interface VcsCliStatus {
  gh: { installed: boolean; authenticated: boolean; user?: string }
  glab: { installed: boolean; authenticated: boolean; user?: string }
}

export interface VcsRepo {
  id: string
  fullName: string
  name: string
  description?: string
  private: boolean
  cloneUrl: string
  webUrl: string
  updatedAt?: string
}

export interface ActivityDay {
  date: string
  total: number
  counts: Record<string, number>
}

export interface ActivitySource {
  id: string
  label: string
  kind: 'local' | VcsKind
  total: number
  error?: string
}

export interface ActivityRepo {
  name: string
  path: string
  projectId?: string
  d14: number
  m3: number
  y1: number
}

export interface ActivityData {
  days: ActivityDay[]
  sources: ActivitySource[]
  totalYear: number
  week: number
  streak: number
  longestStreak: number
  topRepos: ActivityRepo[]
  recent: DashboardData['recent']
  identities: string[]
  repos: number
  updatedAt: string
  refreshing: boolean
}

export interface ActivityConfig {
  folders: string[]
  extraEmails: string[]
  discover: boolean
}

export interface ActivityConfigState {
  config: ActivityConfig
  suggested: string[]
  gitEmails: string[]
  accountEmails: string[]
  discovered: number
}

export interface HistorySession {
  key: string
  agent: AgentId
  id: string
  cwd: string
  exists: boolean
  project: string
  projectName: string
  branch: string
  startedAt: number
  endedAt: number
  title: string
  name?: string
  tokens?: UsageCounts
  resume: boolean
}

export type ClaudeLiveStatus = 'busy' | 'waiting' | 'idle'
export type ClaudeLive = Record<string, ClaudeLiveStatus>

export interface CloudSendResult {
  ok: boolean
  error?: string
}

export interface HistoryResult {
  sessions: HistorySession[]
  unread: AgentId[]
  withheld?: AgentId[]
  truncated: boolean
}

export interface HistoryMatch {
  key: string
  terms: string[]
  role: 'user' | 'agent'
  before: string
  hit: string
  after: string
}

export interface HistorySearchResult {
  matches: HistoryMatch[]
  searched: number
  total: number
}
