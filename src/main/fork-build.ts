/*
 * Tells a development build started through the fork path of "Extend the Agent" (src/main/services/agent-fork.ts)
 * apart from every other start: an unpackaged app with SKRIBLY_FORK_BUILD=1, which the installed app sets when it
 * starts a fork's own Electron on its own data folder. Such a build takes its own application name (so its encryption
 * key in the system password store is its own) and leaves alone what belongs to the installed app: the `skribly:`
 * link handler, the local API file `~/.skribly/control.json` and the `skribly` command. The fork path starts a
 * worktree only when this file is in it, so a source without these guards is never started beside the installed app.
 */
import { app } from 'electron'
import { FORK_ENV } from '@shared/agent-fork'

export const isForkBuild = (): boolean => !app.isPackaged && process.env[FORK_ENV] === '1'

export const FORK_APP_SUFFIX = ' (fork)'
