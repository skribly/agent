/*
 * Tests the shared rules of a session's working folder: which project a folder belongs to, what a moved chat keeps and
 * drops, which agents continue a session in any folder, and the repairs accepted from the interface.
 */
import { describe, expect, it } from 'vitest'
import {
  movedChat,
  moveTargets,
  parseFolderFix,
  projectAt,
  resumesAnywhere,
  sameFolder
} from '../src/shared/session-folder'

const projects = [
  { id: 'a', path: '/work/app' },
  { id: 'b', path: '/work/app/packages/site' },
  { id: 'w', path: 'C:\\Work\\Shop' }
]

describe('the projects a chat can move to', () => {
  it('are the active ones without its own', () => {
    const list = [{ id: 'a' }, { id: 'b', archived: true }, { id: 'c' }]
    expect(moveTargets(list, 'a').map((p) => p.id)).toEqual(['c'])
    expect(moveTargets(list, 'b').map((p) => p.id)).toEqual(['a', 'c'])
    expect(moveTargets(list, undefined).map((p) => p.id)).toEqual(['a', 'c'])
  })
})

describe('the project of a folder', () => {
  it('is the innermost project that holds the folder', () => {
    expect(projectAt('/work/app/src', projects)?.id).toBe('a')
    expect(projectAt('/work/app/packages/site/', projects)?.id).toBe('b')
    expect(projectAt('/work/app/packages/site/pages', projects)?.id).toBe('b')
  })

  it('does not match a folder that only starts with the same letters', () => {
    expect(projectAt('/work/application', projects)).toBeUndefined()
    expect(projectAt('/work', projects)).toBeUndefined()
  })

  it('ignores the slash direction and the letter case of a Windows path only', () => {
    expect(projectAt('c:/work/shop/src', projects)?.id).toBe('w')
    expect(projectAt('/Work/App', projects)).toBeUndefined()
    expect(sameFolder('C:\\Work\\', 'c:/work')).toBe(true)
    expect(sameFolder('/', '/')).toBe(true)
  })
})

describe('a moved chat', () => {
  const messages = [
    { role: 'user', text: 'Fix it', head: 'abc1234' },
    { role: 'agent', text: 'Done' }
  ]

  it('keeps its messages without the commits of the old repository and starts a new session of its agent', () => {
    const next = movedChat({ cwd: '/work/app', messages }, { cwd: '/other', projectId: 'b', scratch: false })
    expect(next).toEqual({
      cwd: '/other',
      projectId: 'b',
      scratch: false,
      sessionId: undefined,
      forked: true,
      messages: [
        { role: 'user', text: 'Fix it' },
        { role: 'agent', text: 'Done' }
      ]
    })
    expect(messages[0].head).toBe('abc1234')
  })

  it('keeps the session of its agent when only the project changes', () => {
    const next = movedChat({ cwd: '/work/app', messages }, { cwd: '/work/app/', projectId: 'a', scratch: false })
    expect(next).toEqual({ cwd: '/work/app/', projectId: 'a', scratch: false })
  })
})

describe('a folder repair', () => {
  it('continues a session in another folder only for agents whose sessions belong to no folder', () => {
    expect(['codex', 'copilot'].every((kind) => resumesAnywhere(kind as never))).toBe(true)
    expect(['claude', 'gemini', 'cursor', 'shell', 'custom:demo'].some((k) => resumesAnywhere(k as never))).toBe(false)
  })

  it('is read only in its three known forms', () => {
    expect(parseFolderFix({ action: 'retry', path: '/x' })).toEqual({ action: 'retry' })
    expect(parseFolderFix({ action: 'detach' })).toEqual({ action: 'detach' })
    expect(parseFolderFix({ action: 'folder', path: '/x' })).toEqual({ action: 'folder', path: '/x' })
    for (const bad of [
      undefined,
      null,
      'retry',
      {},
      { action: 'folder' },
      { action: 'folder', path: ' ' },
      { action: 'x' }
    ])
      expect(parseFolderFix(bad)).toBeUndefined()
  })
})
