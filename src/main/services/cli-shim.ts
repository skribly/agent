/*
 * Creates compatibility command line shims for installed Skribly command names.
 * It writes executable wrappers that forward terminal invocations to the desktop control service.
 * The `skribly` command is a plain Node script (resources/cli/skribly.mjs) that the app binary runs in its headless mode,
 * `<app> --skribly-cli <args>` (cli-mode.ts), so it works without a separate Node.js install while the RunAsNode fuse is
 * off. The shim in PATH only calls that mode: `exec '<app>' --skribly-cli "$@"` on macOS and Linux and
 * `"<app>" --skribly-cli %*` on Windows, the form scripts/release-smoke.mjs writes too; in development the app folder
 * follows the Electron binary. On Linux `--ozone-platform=headless` comes before the flag, because Chromium ends at once
 * without a display, and an agent such as Codex starts an MCP server without DISPLAY; so does a shell over ssh. agentSkillsCli finds the CLI of the synced skills repository; the Skills view runs it in a worker
 * (script-worker.ts), never through the shim. The shim folder is put first in the PATH
 * of every panel, so agents have `skribly` without installing it. The former command name keeps working (skills and MCP
 * servers added before the rename use it); on Windows the new command goes into the former folder when it exists, because
 * the user already has that folder in PATH. After an update or a move of the app the path to Electron changes, so the own
 * shim is refreshed and a command installed under the former name gets the new target. A development build started
 * through the fork path (fork-build.ts) refuses to install the command, which belongs to the installed app.
 */
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LEGACY_CLI, LEGACY_SHIM_MARK, LEGACY_WIN_SHIM_DIR } from '../legacy'
import { dataDir } from '../store'
import { writeFresh } from './task-files'
import { isForkBuild } from '../fork-build'

const isWin = process.platform === 'win32'
const MARK = 'Skribly Agent'

export const cliScript = (): string =>
  app.isPackaged
    ? path.join(process.resourcesPath, 'cli', 'skribly.mjs')
    : path.join(app.getAppPath(), 'resources', 'cli', 'skribly.mjs')

export const skillsRepoDir = (): string => path.join(dataDir(), 'agent-skills')

export function agentSkillsCli(): string | undefined {
  for (const rel of ['cli/agent-skills.mjs', 'bin/agent-skills.mjs']) {
    const file = path.join(skillsRepoDir(), rel)
    if (fs.existsSync(file)) return file
  }
  return undefined
}

export const CLI_FLAG = '--skribly-cli'

const appArgs = (): string[] => (app.isPackaged ? [] : [app.getAppPath()])

const NO_DISPLAY = process.platform === 'linux' ? '--ozone-platform=headless ' : ''

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

export function shimContent(): string {
  const exe = process.execPath
  if (isWin)
    return [
      '@echo off',
      `rem ${MARK} — polecenie skribly (wygenerowane przez aplikację)`,
      [exe, ...appArgs()].map((part) => `"${part}"`).join(' ') + ` ${CLI_FLAG} %*`,
      ''
    ].join('\r\n')
  return [
    '#!/bin/sh',
    `# ${MARK} — polecenie skribly (wygenerowane przez aplikację)`,
    `exec ${[exe, ...appArgs()].map(q).join(' ')} ${NO_DISPLAY}${CLI_FLAG} "$@"`,
    ''
  ].join('\n')
}

const shimFile = (name: string): string => (isWin ? `${name}.cmd` : name)
const shimName = shimFile('skribly')
const legacyShimName = shimFile(LEGACY_CLI)

function writeShim(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const content = shimContent()
  let current = ''
  try {
    current = fs.readFileSync(file, 'utf8')
  } catch {}
  if (current !== content) {
    writeFresh(file, content)
    fs.chmodSync(file, 0o755)
  }
  if (!isWin) fs.chmodSync(file, 0o755)
}

let paneDir: string | undefined

export function paneBinDir(): string | undefined {
  if (paneDir) return paneDir
  try {
    const dir = path.join(dataDir(), 'bin')
    writeShim(path.join(dir, shimName))
    writeShim(path.join(dir, legacyShimName))
    paneDir = dir
  } catch {
    return undefined
  }
  return paneDir
}

const legacyUserShim = (): string =>
  isWin
    ? path.join(
        process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
        LEGACY_WIN_SHIM_DIR,
        'bin',
        legacyShimName
      )
    : path.join(os.homedir(), '.local', 'bin', legacyShimName)

const isOurs = (file: string): boolean => {
  try {
    const text = fs.readFileSync(file, 'utf8')
    return text.includes(MARK) || text.includes(LEGACY_SHIM_MARK)
  } catch {
    return false
  }
}

export const userShimPath = (): string =>
  isWin
    ? path.join(
        isOurs(legacyUserShim())
          ? path.dirname(legacyUserShim())
          : path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Skribly', 'bin'),
        shimName
      )
    : path.join(os.homedir(), '.local', 'bin', shimName)

const onPath = (dir: string): boolean =>
  (process.env.PATH || '')
    .split(path.delimiter)
    .some((p) => p && path.resolve(p).toLowerCase() === path.resolve(dir).toLowerCase())

export function installCli(): string {
  if (isForkBuild())
    throw new Error('To wersja deweloperska z forka: polecenie skribly należy do zainstalowanej aplikacji.')
  const file = userShimPath()
  if (fs.existsSync(file) && !isOurs(file)) {
    throw new Error(
      `${file} istnieje i nie pochodzi ze Skribly — usuń go albo zmień nazwę, zanim zainstalujesz polecenie.`
    )
  }
  writeShim(file)
  const dir = path.dirname(file)
  const pathNote = onPath(dir)
    ? 'Katalog jest w PATH — w nowym terminalu wpisz `skribly --help`.'
    : isWin
      ? `Katalogu ${dir} nie ma w PATH — dodaj go w Ustawieniach systemu (Zmienne środowiskowe → Path) i otwórz nowy terminal.`
      : `Katalogu ${dir} nie ma w PATH — dopisz do ~/.zshrc lub ~/.bashrc: export PATH="$HOME/.local/bin:$PATH".`
  return `Zainstalowano polecenie skribly: ${file}. ${pathNote} Dla agentów (MCP): claude mcp add skribly -- skribly mcp`
}

export const cliInstalled = (): boolean => isOurs(userShimPath()) || isOurs(legacyUserShim())

export function refreshUserShim(): void {
  try {
    const legacy = isOurs(legacyUserShim())
    if (legacy) writeShim(legacyUserShim())
    const file = userShimPath()
    if (isOurs(file) || (legacy && !fs.existsSync(file))) writeShim(file)
  } catch {}
}
