/*
 * Zod schemas and types for the local agent hook endpoint (W3-A-T13, ADR 0007).
 * Uses the exact W3-A-T01 agent session state enum so hook events map directly
 * to pane attention state and Tracker session updates.
 */

import { z } from 'zod'

export const HookStateSchema = z.enum(['started', 'working', 'waiting', 'finished', 'failed'])
export const HookAgentKindSchema = z.enum(['claude-code', 'codex', 'gemini', 'cursor', 'other'])

export const HookEventSchema = z.object({
  paneId: z.string().min(1).max(128),
  state: HookStateSchema,
  agentKind: HookAgentKindSchema.optional(),
  summary: z.string().max(512).optional(),
  at: z.number().int().positive().optional()
})

export type HookState = z.output<typeof HookStateSchema>
export type HookAgentKind = z.output<typeof HookAgentKindSchema>
export type HookEvent = z.output<typeof HookEventSchema>
