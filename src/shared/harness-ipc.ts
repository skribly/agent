/*
 * Defines typed IPC channel names and request/payload contracts shared between
 * the Electron main-process HarnessBootstrap controller and the renderer UI.
 */

export const HARNESS_IPC_CHANNELS = {
  getStatus: 'harness:get-status',
  getDigest: 'harness:get-digest',
  getSnapshot: 'harness:get-snapshot',
  statusChanged: 'harness:status-changed'
} as const

export interface HarnessStatusRequest {
  locale?: 'pl' | 'en'
}

export interface HarnessDigestRequest {
  date: string
  locale?: 'pl' | 'en'
}
