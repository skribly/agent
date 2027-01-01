/*
 * A spinner is drawn in the accent colour. Inside a button that is filled with the accent it was the colour of its own
 * background and could not be seen, for example while skills were being installed. A spinner in a button takes the
 * colour of the button's text instead, which is readable on every variant and theme.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const css = fs.readFileSync(path.join(__dirname, '../src/renderer/src/styles/app.css'), 'utf8')

describe('spinner inside a button', () => {
  it('follows the text of the button, not the accent', () => {
    const rule = css.match(/\nbutton \.spinner \{\s*border-color[^}]*\}/)?.[0] ?? ''
    expect(rule).toContain('border-top-color: currentColor')
    expect(rule).toMatch(/border-color: color-mix\(in srgb, currentColor \d+%, transparent\)/)
    expect(rule).not.toContain('--accent')
  })

  it('comes after the plain spinner', () => {
    expect(css.indexOf('\nbutton .spinner {')).toBeGreaterThan(css.indexOf('\n.spinner {'))
  })
})
