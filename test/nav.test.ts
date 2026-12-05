/*
 * Checks the sections of the sidebar: every view of the navigation sits in exactly one section (so none is lost when the
 * sidebar changes), every section id is unique, and the view links the sidebar builds map back to their view.
 */
import { describe, expect, it } from 'vitest'
import { hrefView, NAV, NAV_BOTTOM, sectionViews, SECTIONS, viewHref, VIEW_ICONS } from '../src/renderer/src/nav'

const views = [...NAV, ...NAV_BOTTOM].map((n) => n.id)

describe('sidebar sections', () => {
  it('holds every view exactly once', () => {
    const held = SECTIONS.flatMap(sectionViews)
    expect([...held].toSorted()).toEqual([...views].toSorted())
  })

  it('has unique section ids and no empty section', () => {
    const ids = SECTIONS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of SECTIONS) expect(sectionViews(s).length).toBeGreaterThan(0)
  })

  it('uses only the standard groups the app has and gives every view an icon', () => {
    const standard = ['home', 'content', 'commerce', 'marketing', 'insights', 'settings']
    for (const s of SECTIONS) expect(standard).toContain(s.id)
    expect(SECTIONS[0]?.id).toBe('home')
    expect(SECTIONS.at(-1)?.id).toBe('settings')
    for (const id of views) expect(VIEW_ICONS[id]).toMatch(/^[a-z]+\.[a-z-]+$/)
  })

  it('keeps the first nine shortcuts on the first nine views', () => {
    expect(NAV.slice(0, 9).map((n) => n.id)).toEqual([
      'home',
      'agents',
      'tasks',
      'code',
      'pipelines',
      'skills',
      'audits',
      'browser',
      'docker'
    ])
  })

  it('maps a link back to its view and ignores a foreign one', () => {
    for (const id of views) expect(hrefView(viewHref(id))).toBe(id)
    expect(hrefView('/nowhere')).toBeUndefined()
  })
})
