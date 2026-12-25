/*
 * Keeps the computer from sleeping while agents work, when the setting keepAwake is on (src/shared/keep-awake.ts).
 * It uses Electron's powerSaveBlocker with prevent-app-suspension, which still lets the screen turn off. The state is
 * checked again when a terminal or ACP pane changes its status, when a chat starts or ends a turn, and when the
 * settings change; nothing polls.
 */
import { powerSaveBlocker } from 'electron'
import { shouldKeepAwake } from '@shared/keep-awake'
import { getSettings, onSettingsChange } from './settings'
import { listTerminals, terminalEvents } from './pty'
import { listAcpPanes } from './acp/panes'
import { onChatRunningChange, runningChats } from './chat'

let blocker: number | undefined

export function updateKeepAwake(): void {
  const statuses = [...listTerminals(), ...listAcpPanes()].map((t) => t.status)
  const want = shouldKeepAwake(getSettings().keepAwake === true, statuses, runningChats())
  if (want && blocker === undefined) blocker = powerSaveBlocker.start('prevent-app-suspension')
  if (!want && blocker !== undefined) {
    if (powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker)
    blocker = undefined
  }
}

export function startKeepAwake(): void {
  terminalEvents.on('status', updateKeepAwake)
  onChatRunningChange(updateKeepAwake)
  onSettingsChange(updateKeepAwake)
  updateKeepAwake()
}
