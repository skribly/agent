/*
 * Splits a submitted composer draft into a background-started session payload
 * and a fresh follow-up draft that preserves project, model, and effort settings.
 */

export interface ComposerDraftSettings {
  projectId?: string
  agent: string
  model?: string
  effort?: 'low' | 'medium' | 'high'
  worktree?: boolean
  permissionMode?: string
}

export interface ComposerDraft extends ComposerDraftSettings {
  id: string
  text: string
  attachments: readonly string[]
}

export interface BackgroundLaunchResult {
  launch: {
    prompt: string
    attachments: string[]
    settings: ComposerDraftSettings
    startedInBackground: true
  }
  nextDraft: ComposerDraft
}

export function launchDraftInBackground(draft: ComposerDraft, nextDraftId: string): BackgroundLaunchResult | undefined {
  const prompt = draft.text.trim()
  if (!prompt && draft.attachments.length === 0) return undefined

  const settings: ComposerDraftSettings = {
    agent: draft.agent,
    ...(draft.projectId !== undefined ? { projectId: draft.projectId } : {}),
    ...(draft.model !== undefined ? { model: draft.model } : {}),
    ...(draft.effort !== undefined ? { effort: draft.effort } : {}),
    ...(draft.worktree !== undefined ? { worktree: draft.worktree } : {}),
    ...(draft.permissionMode !== undefined ? { permissionMode: draft.permissionMode } : {})
  }

  return {
    launch: {
      prompt,
      attachments: [...draft.attachments],
      settings,
      startedInBackground: true
    },
    nextDraft: {
      id: nextDraftId,
      text: '',
      attachments: [],
      ...settings
    }
  }
}
