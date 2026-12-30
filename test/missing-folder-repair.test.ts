/*
 * Verifies missing-folder session recovery actions: rebinding to a new folder,
 * detaching the project to continue standalone, and rechecking restoration.
 */

import { describe, expect, it } from 'vitest'
import { applyMissingFolderRepair, type SessionFolderState } from '../src/shared/missing-folder-repair'

describe('missing-folder-repair', () => {
  const broken: SessionFolderState = {
    sessionId: 's1',
    projectId: 'p1',
    folder: '/missing/path',
    folderMissing: true
  }

  it('rebinds to an existing folder and rejects a non-existent replacement', () => {
    const failed = applyMissingFolderRepair(broken, {
      kind: 'rebind-folder',
      newFolder: '/still/gone',
      folderExists: false
    })
    expect(failed.repaired).toBe(false)
    expect(failed.reason).toBe('replacement-missing')

    const fixed = applyMissingFolderRepair(broken, {
      kind: 'rebind-folder',
      newFolder: '/restored/path',
      folderExists: true
    })
    expect(fixed.repaired).toBe(true)
    expect(fixed.state.folder).toBe('/restored/path')
    expect(fixed.state.folderMissing).toBe(false)
  })

  it('supports detaching the project or rechecking the original folder', () => {
    const detached = applyMissingFolderRepair(broken, { kind: 'detach-project' })
    expect(detached.repaired).toBe(true)
    expect(detached.state.projectId).toBeUndefined()
    expect(detached.state.folderMissing).toBe(false)

    const stillMissing = applyMissingFolderRepair(broken, {
      kind: 'recheck-folder',
      folderExists: false
    })
    expect(stillMissing.repaired).toBe(false)
    expect(stillMissing.reason).toBe('still-missing')

    const restored = applyMissingFolderRepair(broken, {
      kind: 'recheck-folder',
      folderExists: true
    })
    expect(restored.repaired).toBe(true)
    expect(restored.state.folderMissing).toBe(false)
  })
})
