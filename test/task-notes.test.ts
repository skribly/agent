/*
 * Tests the binding notes section of STATE.md: reading, replacing, removing, CRLF and the heading demotion.
 */

import { describe, expect, it } from 'vitest'
import { NOTES_HEADING, NOTES_RULE, notesBody, readSection, replaceSection, writeNotes } from '../src/shared/task-notes'

const STATE = '# Stan: A-1 — Tytuł\n\nEtap: analiza\n\n## Zrobione\n- x\n\n## Decyzje\n- y\n'

describe('readSection', () => {
  it('returns null for a missing section', () => {
    expect(readSection(STATE, '## Brak')).toBeNull()
  })
  it('reads the body up to the next section', () => {
    expect(readSection(STATE, '## Zrobione')).toBe('- x')
  })
  it('reads a section at the end', () => {
    expect(readSection(STATE, '## Decyzje')).toBe('- y')
  })
})

describe('writeNotes and notesBody', () => {
  it('inserts a missing section before the first section and keeps the rest', () => {
    const out = writeNotes(STATE, 'Pliki: src/a.ts\nNie ruszaj b.ts')
    expect(out).toContain(`Etap: analiza\n\n${NOTES_HEADING}\n\n${NOTES_RULE}\n\nPliki: src/a.ts`)
    expect(out).toContain('## Zrobione\n- x\n\n## Decyzje\n- y\n')
    expect(notesBody(out)).toBe('Pliki: src/a.ts\nNie ruszaj b.ts')
  })
  it('replaces only the body of an existing section', () => {
    const once = writeNotes(STATE, 'jeden')
    const twice = writeNotes(once, 'dwa')
    expect(notesBody(twice)).toBe('dwa')
    expect(twice).not.toContain('jeden')
    expect(twice).toContain('## Zrobione\n- x')
    expect(twice.match(new RegExp(NOTES_HEADING.replace(/[()]/g, '\\$&'), 'g'))).toHaveLength(1)
  })
  it('removes the section for empty notes and keeps the other sections', () => {
    const once = writeNotes(STATE, 'jeden')
    expect(writeNotes(once, '  \n ')).toBe(STATE)
  })
  it('leaves a file without the section alone for empty notes', () => {
    expect(writeNotes(STATE, '')).toBe(STATE)
  })
  it('replaces a section at the end of the file', () => {
    const tail = `${STATE}\n${NOTES_HEADING}\n\nstare\n`
    const out = writeNotes(tail, 'nowe')
    expect(notesBody(out)).toBe('nowe')
    expect(out).not.toContain('stare')
    expect(out.indexOf('## Decyzje')).toBeLessThan(out.indexOf(NOTES_HEADING))
  })
  it('keeps CRLF line endings', () => {
    const crlf = STATE.replace(/\n/g, '\r\n')
    const out = writeNotes(crlf, 'a\nb')
    expect(out).not.toMatch(/[^\r]\n/)
    expect(notesBody(out)).toBe('a\nb')
  })
  it('demotes headings in the notes so they cannot end the section', () => {
    const out = writeNotes(STATE, '## Plan\n# Inny\n### trzy')
    expect(notesBody(out)).toBe('### Plan\n### Inny\n### trzy')
  })
  it('returns an empty string when there is no section', () => {
    expect(notesBody(STATE)).toBe('')
  })
})

describe('replaceSection', () => {
  it('works on a file without a title', () => {
    expect(replaceSection('## A\nx\n', '## B', 'y')).toBe('## B\n\ny\n\n## A\nx\n')
  })
})
