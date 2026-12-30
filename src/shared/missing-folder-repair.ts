/*
 * Models recovery actions when a session's project folder is missing on disk:
 * choosing a replacement folder, continuing without a project, or rechecking.
 */

export type FolderRepairAction =
  | { kind: 'rebind-folder'; newFolder: string; folderExists: boolean }
  | { kind: 'detach-project' }
  | { kind: 'recheck-folder'; folderExists: boolean }

export interface SessionFolderState {
  sessionId: string
  projectId?: string
  folder?: string
  folderMissing: boolean
}

export interface FolderRepairOutcome {
  state: SessionFolderState
  repaired: boolean
  reason?: 'replacement-missing' | 'still-missing'
}

export function applyMissingFolderRepair(state: SessionFolderState, action: FolderRepairAction): FolderRepairOutcome {
  if (action.kind === 'detach-project') {
    const next: SessionFolderState = {
      sessionId: state.sessionId,
      folderMissing: false
    }
    return { state: next, repaired: true }
  }

  if (action.kind === 'rebind-folder') {
    const cleanFolder = action.newFolder.trim()
    if (!cleanFolder || !action.folderExists) {
      return { state, repaired: false, reason: 'replacement-missing' }
    }
    return {
      state: {
        ...state,
        folder: cleanFolder,
        folderMissing: false
      },
      repaired: true
    }
  }

  if (action.folderExists) {
    return {
      state: { ...state, folderMissing: false },
      repaired: true
    }
  }
  return {
    state: { ...state, folderMissing: true },
    repaired: false,
    reason: 'still-missing'
  }
}
