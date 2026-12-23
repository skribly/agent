/*
 * Tests the length of the names made from a title: the slug of a task title (used in a branch name) and the file name of
 * a Cursor rule are cut to a length a file system and git accept, so a title or name made of one very long word no longer
 * gives a name that ends in ENAMETOOLONG. Short titles keep the name they had.
 */
import { describe, expect, it, vi } from 'vitest'
import { slugRule } from '../src/main/services/cursor'
import { slug } from '../src/main/services/tasks'

vi.mock('electron', () => import('./helpers/electron'))

describe('names made from a title', () => {
  it('cuts the slug of a task title and leaves no trailing dash', () => {
    const long = slug('a'.repeat(400))
    expect(long.length).toBeLessThanOrEqual(80)
    const words = slug(`${'abcdefgh '.repeat(5)}${'z'.repeat(200)}`)
    expect(words.length).toBeLessThanOrEqual(80)
    expect(words.endsWith('-')).toBe(false)
    expect(slug('Napraw logowanie przez Google')).toBe('napraw-logowanie-przez-google')
  })

  it('leaves no trailing dash on the file name of a Cursor rule cut to 60 characters', () => {
    expect(slugRule('r'.repeat(400)).length).toBeLessThanOrEqual(60)
    expect(`${slugRule('x'.repeat(300))}.mdc`.length).toBeLessThan(255)
    expect(slugRule(`${'abcdefghi '.repeat(6)}${'q'.repeat(20)}`).endsWith('-')).toBe(false)
    expect(slugRule('Styl komponentów React')).toBe('styl-komponentow-react')
  })
})
