/*
 * In the Arabic interface the page direction is rtl, but a few rules in src/renderer/src/styles/app.css use physical
 * left and right spacing and borders for content, so indents, gaps and divider lines stay on the left-to-right side.
 * Content rules use logical properties instead. The title bar keeps physical padding, because the window controls of
 * macOS, Windows and Linux stay on their own side of the window whatever the language. A spacing written under a name
 * the browser does not know ("-block: padding 4px") is dropped without a word, so no rule of the app may hold one.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const css = fs.readFileSync(path.join(__dirname, '../src/renderer/src/styles/app.css'), 'utf8')

const ruleOf = (selector: string): string => {
  const at = css.indexOf(`\n${selector} {`)
  if (at < 0) throw new Error(`no rule ${selector}`)
  return css.slice(at, css.indexOf('}', at))
}

const CONTENT: Array<[string, string, string]> = [
  ['.rv-no', 'border-right', 'border-inline-end'],
  ['.rv-no', 'text-align: right', 'text-align: end'],
  ['.rv-pick', 'text-align: right', 'text-align: end'],
  ['.rv-findings .rv-note', 'padding-left', 'padding-inline-start'],
  ['.rv-composer', 'padding-left', 'padding-inline-start'],
  ['.task-stages .stage-model', 'margin-left', 'margin-inline-start'],
  ['.cost-mine', 'margin-left', 'margin-inline-start'],
  ['.pane-changes', 'border-left', 'border-inline-start'],
  ['.ship-steps', 'padding-left', 'padding-inline-start'],
  ['.chat-mention', 'padding-left', 'padding-inline-start'],
  ['.approval-file', 'padding-left', 'padding-inline-start']
]

describe('right-to-left layout of content', () => {
  it('uses logical spacing and borders in content rules', () => {
    const physical: string[] = []
    for (const [selector, old, logical] of CONTENT) {
      const rule = ruleOf(selector)
      if (rule.includes(old) || !rule.includes(logical)) physical.push(`${selector}: ${old}`)
    }
    expect(physical).toEqual([])
  })

  it('names every spacing in a way the browser reads', () => {
    expect(css.match(/^\s*-(?:block|inline):.*$/gm) ?? []).toEqual([])
    expect(ruleOf('.term-host .xterm')).toContain('padding: 12px 4px 12px 16px')
    expect(ruleOf('.term-host')).not.toContain('padding')
  })

  it('keeps the title bar padding physical for the window controls', () => {
    expect(ruleOf('.platform-linux .titlebar')).toContain('padding-right: 150px')
  })
})
