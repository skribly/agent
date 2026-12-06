/*
 * Tests the saved views of the pull requests panel (src/main/services/pr-views.ts) on an in-memory store: the built-in
 * views are always listed and `open` is the default; a custom view is saved, selected and deleted per project; a
 * built-in view cannot be deleted and an empty name is refused; a stored file with junk keeps only the valid custom
 * views and falls back to `open` for an unknown selection; and a new view is saved in the shape it is read back in,
 * without `builtin` or unknown fields, so it looks the same after a restart.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILTIN_PR_VIEWS } from '../src/shared/pull-request'

const files = new Map<string, unknown>()
vi.mock('../src/main/store', () => ({
  readJson: <T>(name: string, fallback: T): T => (files.has(name) ? (structuredClone(files.get(name)) as T) : fallback),
  writeJson: (name: string, value: unknown): void => {
    files.set(name, structuredClone(value))
  }
}))

const views = await import('../src/main/services/pr-views')

beforeEach(() => files.clear())

const custom = (projectId: string) => views.prViews(projectId).views.filter((v) => !v.builtin)

describe('saved pull request views', () => {
  it('lists the built-in views with open selected by default', () => {
    expect(views.prViews('p')).toStrictEqual({ selected: 'open', views: [...BUILTIN_PR_VIEWS] })
  })

  it('saves, selects and deletes a custom view per project', () => {
    const saved = views.prViewSave('p', { name: '  Mine failing ', state: 'open', authorMe: true, checks: 'failing' })
    const view = saved.views.at(-1)
    expect(view).toMatchObject({ name: 'Mine failing', state: 'open', authorMe: true, checks: 'failing' })
    expect(saved.selected).toBe(view?.id)
    expect(custom('other')).toStrictEqual([])
    expect(views.prViewSelect('p', 'merged').selected).toBe('merged')
    const after = views.prViewDelete('p', view?.id ?? '')
    expect(after.views.some((v) => v.id === view?.id)).toBe(false)
    expect(after.selected).toBe('merged')
  })

  it('moves the selection back to open when the selected view is deleted', () => {
    const { selected } = views.prViewSave('p', { name: 'Drafts of mine', draft: true, authorMe: true })
    expect(views.prViewDelete('p', selected).selected).toBe('open')
  })

  it('refuses an empty name and deleting a built-in view', () => {
    expect(() => views.prViewSave('p', { name: '   ' })).toThrow('Nazwa widoku jest wymagana.')
    expect(() => views.prViewDelete('p', 'open')).toThrow('Wbudowanego widoku nie można usunąć.')
  })

  it('keeps only valid custom views from a stored file and falls back to open', () => {
    files.set('pr-views', {
      version: 1,
      byProject: {
        p: {
          selected: 'gone',
          custom: [
            { id: 'v1', name: 'Good', state: 'weird', reviewDecision: 'NOPE', checks: 'passing' },
            { id: 'open', name: 'Shadows a built-in' },
            { id: '', name: 'No id' },
            'junk'
          ]
        }
      }
    })
    const snap = views.prViews('p')
    expect(snap.selected).toBe('open')
    expect(custom('p')).toStrictEqual([{ id: 'v1', name: 'Good', state: 'open', checks: 'passing' }])
  })

  it('saves a new view in the shape it is read back in', () => {
    const draft = { name: 'Odd', state: 'open', builtin: true, extra: 'x', checks: 'bogus' } as unknown as Parameters<
      typeof views.prViewSave
    >[1]
    const saved = views.prViewSave('p', draft).views.at(-1)
    expect(saved).toStrictEqual({ id: saved?.id, name: 'Odd', state: 'open' })
    expect(custom('p')).toStrictEqual([saved])
    expect(() => views.prViewDelete('p', saved?.id ?? '')).not.toThrow()
  })
})
