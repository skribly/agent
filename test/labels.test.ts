/*
 * Tests the labels of a project: create, recolour, rename, delete, assign, filter, group, the contrast of every colour in
 * every theme (3:1), the reading of a typed hex colour and the automatic text colour on a custom colour, the cleaning of what is stored or imported, the move of the older own labels, and the export of
 * the labels with the project's settings (and their import back, cleaned).
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkColour,
  createLabel,
  deleteLabel,
  EMPTY_LABELS,
  groupByLabel,
  labelsOf,
  labelUsage,
  LABEL_TONES,
  matchesLabel,
  MAX_LABEL_DEFS,
  migrateLegacyLabels,
  parseHex,
  pipelineItemKey,
  sanitizeLabels,
  setItemLabels,
  taskItemKey,
  todoItemKey,
  toggleItemLabel,
  textOn,
  toneTextContrast,
  updateLabel,
  type ProjectLabels
} from '../src/shared/labels'
import { contrast } from '../src/shared/themes'
import { tokens } from '@skribly/ui/tokens'
import { applyArchive, buildArchive, previewArchive } from '../src/main/services/transfer/archive'
import { readZip } from '../src/main/services/transfer/zip'
import { must } from './helpers/must'
import { makeEnv, tmp } from './transfer/helpers'

const made = (labels: ProjectLabels, name: string, color: string): { labels: ProjectLabels; id: string } => {
  const r = createLabel(labels, name, color)
  if (!r.ok) throw new Error(r.error)
  return r
}

describe('create, rename, recolour, delete', () => {
  it('creates a label with a tone or a custom colour and refuses a bad name, a twin and a pale colour', () => {
    const a = made(EMPTY_LABELS, '  pilne  ', 'danger')
    expect(a.labels.defs).toEqual([{ id: a.id, name: 'pilne', color: 'danger' }])
    const b = made(a.labels, 'klient', '#7c3aed')
    expect(b.labels.defs[1].color).toBe('#7c3aed')
    expect(createLabel(b.labels, '   ', 'ok')).toEqual({ ok: false, error: 'name' })
    expect(createLabel(b.labels, 'PILNE', 'ok')).toEqual({ ok: false, error: 'duplicate' })
    expect(createLabel(b.labels, 'blady', '#ffff99')).toEqual({ ok: false, error: 'colour' })
    expect(createLabel(b.labels, 'zly', 'red')).toEqual({ ok: false, error: 'colour' })
    expect(EMPTY_LABELS.defs).toEqual([])
  })

  it('stops at the limit', () => {
    let labels = EMPTY_LABELS
    for (let i = 0; i < MAX_LABEL_DEFS; i++) labels = made(labels, `l-${i}`, 'info').labels
    expect(createLabel(labels, 'one more', 'info')).toEqual({ ok: false, error: 'limit' })
  })

  it('recolours and renames, keeping the assignments', () => {
    const a = made(EMPTY_LABELS, 'pilne', 'danger')
    const item = taskItemKey('jira', 'A-1')
    const assigned = setItemLabels(a.labels, item, [a.id])
    const recoloured = updateLabel(assigned, a.id, { color: 'ok' })
    expect(recoloured.ok && labelsOf(recoloured.labels, item)[0].color).toBe('ok')
    const renamed = updateLabel(assigned, a.id, { name: 'Gorące' })
    expect(renamed.ok && labelsOf(renamed.labels, item)[0].name).toBe('Gorące')
    expect(updateLabel(assigned, a.id, { color: '#eeeeee' })).toEqual({ ok: false, error: 'colour' })
    const other = made(assigned, 'inne', 'info')
    expect(updateLabel(other.labels, other.id, { name: 'PILNE' })).toEqual({ ok: false, error: 'duplicate' })
    expect(updateLabel(assigned, a.id, { name: ' ' })).toEqual({ ok: false, error: 'name' })
  })

  it('deleting a label takes it off every item and drops items left with none', () => {
    const a = made(EMPTY_LABELS, 'a', 'ok')
    const b = made(a.labels, 'b', 'info')
    let labels = setItemLabels(b.labels, taskItemKey('t', '1'), [a.id, b.id])
    labels = setItemLabels(labels, todoItemKey('TODO.md', 'x'), [a.id])
    const after = deleteLabel(labels, a.id)
    expect(after.defs.map((d) => d.id)).toEqual([b.id])
    expect(after.items).toEqual({ [taskItemKey('t', '1')]: [b.id] })
  })
})

describe('assign, filter and group', () => {
  const a = made(EMPTY_LABELS, 'pilne', 'danger')
  const b = made(a.labels, 'klient', 'info')
  const [pilne, klient] = [a.id, b.id]
  let labels = b.labels
  const t1 = taskItemKey('jira', 'A-1')
  const t2 = taskItemKey('jira', 'A-2')
  const t3 = taskItemKey('local', 'W-3')
  labels = setItemLabels(labels, t1, [pilne, klient])
  labels = setItemLabels(labels, t2, [klient])

  it('puts labels on tasks, TODO items and pipelines and toggles them', () => {
    expect(labelsOf(labels, t1).map((d) => d.name)).toEqual(['pilne', 'klient'])
    const todo = todoItemKey('.docs/TODO.md', '  Labels,   beautiful ')
    expect(todo).toBe('todo:.docs/TODO.md:Labels, beautiful')
    const pipe = pipelineItemKey('release')
    let next = toggleItemLabel(labels, todo, pilne)
    next = toggleItemLabel(next, pipe, klient)
    expect(next.items[todo]).toEqual([pilne])
    expect(toggleItemLabel(next, todo, pilne).items[todo]).toBeUndefined()
    expect(setItemLabels(labels, t3, ['unknown']).items[t3]).toBeUndefined()
  })

  it('filters by one label, by none, and keeps everything for an empty filter', () => {
    const keys = [t1, t2, t3]
    expect(keys.filter((k) => matchesLabel(labels, k, ''))).toEqual(keys)
    expect(keys.filter((k) => matchesLabel(labels, k, pilne))).toEqual([t1])
    expect(keys.filter((k) => matchesLabel(labels, k, klient))).toEqual([t1, t2])
    expect(keys.filter((k) => matchesLabel(labels, k, 'none'))).toEqual([t3])
  })

  it('groups by label in the order of the labels, an item under each of its labels, unlabelled last', () => {
    const groups = groupByLabel(labels, [t1, t2, t3], (k) => k)
    expect(groups.map((g) => [g.id, g.items])).toEqual([
      [pilne, [t1]],
      [klient, [t1, t2]],
      ['none', [t3]]
    ])
    expect(groupByLabel(labels, [], (k: string) => k)).toEqual([])
  })

  it('counts how many items carry each label', () => {
    expect(labelUsage(labels).map((d) => [d.name, d.count])).toEqual([
      ['pilne', 1],
      ['klient', 2]
    ])
  })
})

describe('contrast, 3:1 in every theme', () => {
  const themes = ['light', 'dark', 'contrast'] as const

  it.each(themes)('the text of every kit tone on its badge reaches 3:1 in %s', (theme) => {
    for (const tone of LABEL_TONES)
      expect(toneTextContrast(tone, theme), `${tone} in ${theme}`).toBeGreaterThanOrEqual(3)
  })

  it.each(themes)('the swatch of every kit tone stands out from the surface by 3:1 in %s', (theme) => {
    const t = tokens[theme]
    const mark: Record<string, string> = {
      neutral: t.fg,
      accent: t.accent,
      ok: t.ok,
      warn: t.warn,
      danger: t.danger,
      info: t.info
    }
    for (const tone of LABEL_TONES) {
      for (const surface of [t.bg, t.surface, t.sunken])
        expect(contrast(mark[tone], surface), `${tone} on ${surface} in ${theme}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('accepts a custom colour only if every surface of every theme gives 3:1', () => {
    expect(checkColour('#7c3aed').ok).toBe(true)
    expect(checkColour('#ffffff')).toMatchObject({ ok: false, theme: 'light' })
    expect(checkColour('#111111')).toMatchObject({ ok: false, theme: 'dark' })
    expect(checkColour('#ffff99').ok).toBe(false)
    expect(checkColour('not a colour').ok).toBe(false)
    expect(checkColour('ok')).toMatchObject({ ok: true })
    const lowest = checkColour('#7c3aed').lowest
    expect(lowest).toBeGreaterThanOrEqual(3)
  })
})

describe('a typed hex colour and the text on it', () => {
  it('reads six or three digits, with or without #, in any case and with spaces around', () => {
    expect(parseHex('#7C3AED')).toBe('#7c3aed')
    expect(parseHex('7c3aed')).toBe('#7c3aed')
    expect(parseHex('  #abc ')).toBe('#aabbcc')
    expect(parseHex('F0A')).toBe('#ff00aa')
  })

  it('refuses what is not a hex colour', () => {
    const bad = ['', '#', '#12', '#1234', '#12345', '#1234567', '#ggg000', 'red', '##abc', 'rgb(1,2,3)']
    expect(bad.filter((raw) => parseHex(raw) !== undefined)).toEqual([])
  })

  it('picks black or white text, whichever contrasts more, and it always reaches 4.5:1', () => {
    expect(textOn('#ffffff')).toBe('#000000')
    expect(textOn('#000000')).toBe('#ffffff')
    expect(textOn('#ffff99')).toBe('#000000')
    expect(textOn('#1d4ed8')).toBe('#ffffff')
    const weak = Array.from({ length: 4096 }, (_, i) => parseHex(i.toString(16).padStart(3, '0')) ?? '').filter(
      (hex) => contrast(hex, textOn(hex)) < 4.5
    )
    expect(weak).toEqual([])
  })

  it('stores a colour typed with three digits or in capitals as six lower-case digits', () => {
    const { labels, id } = made(EMPTY_LABELS, 'klient', '#7C3AED')
    expect(labels.defs[0]?.color).toBe('#7c3aed')
    const short = updateLabel(labels, id, { color: '#07C' })
    expect(short.ok && short.labels.defs[0]?.color).toBe('#0077cc')
    expect(sanitizeLabels({ defs: [{ id: 'a', name: 'x', color: '7C3AED' }] }).defs[0]?.color).toBe('#7c3aed')
  })

  it('refuses a weak colour however it is typed', () => {
    expect(createLabel(EMPTY_LABELS, 'blady', 'ff9')).toMatchObject({ ok: false, error: 'colour' })
    expect(createLabel(EMPTY_LABELS, 'blady', '#FFFF99')).toMatchObject({ ok: false, error: 'colour' })
  })
})

describe('what is stored or imported', () => {
  it('drops what is unknown, twins, pale colours and assignments to labels that do not exist', () => {
    const clean = sanitizeLabels({
      defs: [
        { id: 'a', name: ' pilne ', color: 'danger' },
        { id: 'b', name: 'PILNE', color: 'ok' },
        { id: 'c', name: 'blady', color: '#ffffee' },
        { id: 'd', name: 'x'.repeat(80), color: '#7c3aed' },
        { id: '', name: 'bez id', color: 'ok' },
        'junk',
        null
      ],
      items: { k1: ['a', 'zz', 'a'], k2: ['zz'], k3: 'a', ['x'.repeat(500)]: ['a'] }
    })
    expect(clean.defs.map((d) => [d.id, d.name.length, d.color])).toEqual([
      ['a', 5, 'danger'],
      ['c', 5, 'neutral'],
      ['d', 24, '#7c3aed']
    ])
    expect(Object.keys(clean.items).map((k) => k.length)).toEqual([2, 400])
    expect(clean.items.k1).toEqual(['a'])
    expect(sanitizeLabels(undefined)).toEqual(EMPTY_LABELS)
    expect(sanitizeLabels([])).toEqual(EMPTY_LABELS)
  })

  it('moves the older own labels into the project as grey labels, reusing names', () => {
    const have = made(EMPTY_LABELS, 'Pilne', 'danger').labels
    const out = migrateLegacyLabels(have, { 'jira:A-1': ['pilne', 'dom'], 'local:W-1': ['dom'] })
    expect(out.defs.map((d) => [d.name, d.color])).toEqual([
      ['Pilne', 'danger'],
      ['dom', 'neutral']
    ])
    expect(labelsOf(out, taskItemKey('jira', 'A-1')).map((d) => d.name)).toEqual(['Pilne', 'dom'])
    expect(labelsOf(out, taskItemKey('local', 'W-1')).map((d) => d.name)).toEqual(['dom'])
  })
})

const project = (dir: string, labels: unknown) => ({
  id: 'p1',
  name: 'timetable',
  path: dir,
  color: '#111111',
  addedAt: 'x',
  config: { baseBranch: 'main', labels }
})

describe('export with the project settings', () => {
  it('writes the labels into projects.json and brings them back on import', () => {
    const proj = tmp('lab-proj')
    const a = made(EMPTY_LABELS, 'pilne', 'danger')
    const labels = setItemLabels(a.labels, taskItemKey('jira', 'A-1'), [a.id])
    const src = makeEnv(tmp('lab-src'))
    src.write('projects', [project(proj, labels)])
    const built = buildArchive(src, ['projects'])
    const json = JSON.parse(must(readZip(built.data).get('projects.json')).toString())
    expect(json[0].config.labels).toEqual(labels)

    const file = path.join(tmp('lab-zip'), 'a.zip')
    fs.writeFileSync(file, built.data)
    const dst = makeEnv(tmp('lab-dst'))
    const id = `projects:${proj}`
    expect(previewArchive(dst, file).changes.find((c) => c.id === id)?.status).toBe('new')
    applyArchive(dst, { file, take: [id], choices: {} })
    const got = dst.read<Array<{ config: { labels: ProjectLabels } }>>('projects', [])
    expect(got[0].config.labels).toEqual(labels)
  })

  it('cleans labels in an imported file', () => {
    const proj = tmp('lab-proj')
    const src = makeEnv(tmp('lab-src'))
    src.write('projects', [
      project(proj, {
        defs: [
          { id: 'a', name: 'ok', color: '#ffffff' },
          { id: 'b', name: 'b', color: 'info' }
        ],
        items: { k: ['a', 'zz'] }
      })
    ])
    const file = path.join(tmp('lab-zip'), 'a.zip')
    fs.writeFileSync(file, buildArchive(src, ['projects']).data)
    const dst = makeEnv(tmp('lab-dst'))
    applyArchive(dst, { file, take: [`projects:${proj}`], choices: {} })
    const got = dst.read<Array<{ config: { labels: ProjectLabels } }>>('projects', [])[0].config.labels
    expect(got.defs.map((d) => d.color)).toEqual(['neutral', 'info'])
    expect(got.items.k).toEqual(['a'])
  })
})
