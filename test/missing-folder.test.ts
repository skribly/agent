/*
 * Tests of the missing working folder rule: a local folder that is gone is reported, an existing folder, a remote
 * machine and a pane without a folder are not.
 */
import { describe, expect, it } from 'vitest'
import { workingFolderMissing } from '../src/shared/missing-folder'

const only =
  (...folders: string[]) =>
  (folder: string) =>
    folders.includes(folder)

describe('workingFolderMissing', () => {
  it('reports a local folder that no longer exists', () => {
    expect(workingFolderMissing('/gone', false, only('/home/me'))).toBe(true)
  })

  it('says nothing for a folder that exists', () => {
    expect(workingFolderMissing('/work', false, only('/work'))).toBe(false)
  })

  it('says nothing for a remote or WSL pane, or a pane without a folder', () => {
    expect(workingFolderMissing('/gone', true, only())).toBe(false)
    expect(workingFolderMissing(undefined, false, only())).toBe(false)
    expect(workingFolderMissing('', false, only())).toBe(false)
  })
})
