/*
 * Tests the rules of archived projects: which projects a list offers, and which project is the current one after a
 * project was archived, removed or brought back.
 */
import { describe, expect, it } from 'vitest'
import { activeProjects, archivedProjects, nextProject } from '../src/shared/project-archive'

const p = (id: string, archived?: boolean) => ({ id, ...(archived ? { archived } : {}) })
const ids = (list: { id: string }[]) => list.map((x) => x.id)

describe('the projects a list offers', () => {
  it('leave out the archived ones, except the one that is already chosen', () => {
    const all = [p('a'), p('b', true), p('c')]
    expect(ids(activeProjects(all))).toEqual(['a', 'c'])
    expect(ids(activeProjects(all, 'b'))).toEqual(['a', 'b', 'c'])
    expect(ids(archivedProjects(all))).toEqual(['b'])
  })

  it('are all projects of a file from a version without the archive', () => {
    expect(ids(activeProjects([p('a'), p('b')]))).toEqual(['a', 'b'])
    expect(archivedProjects([p('a')])).toEqual([])
  })
})

describe('the current project after the list changed', () => {
  it('gives way to the first active one when it was archived or removed', () => {
    const before = [p('a'), p('b'), p('c')]
    expect(nextProject(before, [p('a', true), p('b', true), p('c')], 'b')).toBe('c')
    expect(nextProject(before, [p('a', true), p('c')], 'b')).toBe('c')
    expect(nextProject(before, [p('a', true)], 'a')).toBeUndefined()
  })

  it('stays when another project was archived', () => {
    expect(nextProject([p('a'), p('b')], [p('a', true), p('b')], 'b')).toBe('b')
  })

  it('stays when it had been archived before and was opened through one of its sessions', () => {
    expect(nextProject([p('a'), p('b', true)], [p('a'), p('b', true), p('c')], 'b')).toBe('b')
  })

  it('is the first active one at the start of the app', () => {
    expect(nextProject([], [p('a', true), p('b')], undefined)).toBe('b')
    expect(nextProject([], [], undefined)).toBeUndefined()
  })
})
