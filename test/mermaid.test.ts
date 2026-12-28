/*
 * Tests of Mermaid diagrams in rendered Markdown: which code blocks are diagrams; that a hostile diagram gives an SVG
 * without a script, a handler or a style element, shown only as an image; that text over the limit is refused; and
 * that the drawer goes on after a diagram that never ends, a worker that fails and a syntax error.
 */
import { describe, expect, it } from 'vitest'
import {
  createDrawer,
  darkTheme,
  isMermaidBlock,
  isMermaidClass,
  type StartWorker
} from '../src/renderer/src/lib/mermaid'
import { drawMermaid, imageOf, MAX_DIAGRAM_CHARS } from '../src/renderer/src/lib/mermaid-draw'
import { tokens } from '@skribly/ui/tokens'
import { luminance } from '../src/shared/themes'

describe('mermaid blocks', () => {
  it('recognises the mermaid language', () => {
    expect(isMermaidBlock('mermaid')).toBe(true)
    expect(isMermaidBlock(' Mermaid ')).toBe(true)
    expect(isMermaidBlock('js')).toBe(false)
    expect(isMermaidBlock(undefined)).toBe(false)
    expect(isMermaidClass('hljs language-Mermaid')).toBe(true)
    expect(isMermaidClass('language-mermaid-like')).toBe(false)
  })

  it('knows a dark theme', () => {
    expect(['light', 'dark', undefined].map(darkTheme)).toEqual([false, true, false])
    expect(darkTheme('contrast')).toBe(luminance(tokens.contrast.bg) < 0.2)
  })
})

describe('drawing', () => {
  it('keeps code of the diagram text out of the picture', async () => {
    const svg = await drawMermaid(
      [
        '%%{init: {"securityLevel": "loose", "maxTextSize": 9999999, "themeCSS": "* { background: red }"}}%%',
        'flowchart LR',
        '  A["<img src=x onerror=alert(1)><script>alert(1)</script>"] --> B',
        '  click A call alert()',
        '  click B href "javascript:alert(1)"'
      ].join('\n'),
      false
    )
    expect(svg).toMatch(/^<svg\b/)
    expect(svg).not.toMatch(/<(?:script|style|foreignObject|img|iframe)\b/i)
    expect(svg).not.toMatch(/<[a-z][^>]*\son[a-z]+\s*=/i)
    expect(svg).not.toMatch(/href="\s*javascript:/i)
    const image = imageOf(svg)
    expect(image.url).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/)
    expect(image.width).toBeGreaterThan(0)
  })

  it('refuses a text over the limit and names a syntax error', async () => {
    await expect(drawMermaid(`flowchart LR\n${' A --> B\n'.repeat(MAX_DIAGRAM_CHARS / 8)}`, true)).rejects.toThrow(
      /limit/
    )
    await expect(drawMermaid('flowchart LR\n A -->', false)).rejects.toThrow(/line 2/)
  })
})

const pool = () => {
  const made: { stopped: boolean }[] = []
  const start: StartWorker = (answer, crash) => {
    const entry = { stopped: false }
    made.push(entry)
    return {
      stop: () => void (entry.stopped = true),
      draw: ({ id, source }) => {
        if (source === 'hang') return
        queueMicrotask(() => {
          if (source === 'crash') crash()
          else if (source === 'bad') answer({ id, error: 'line 1' })
          else answer({ id, svg: `<svg viewBox="0 0 12.5 4">${source}</svg>` })
        })
      }
    }
  }
  return { made, start }
}

describe('the drawer', () => {
  it('stops a diagram that takes too long and draws the next one', async () => {
    const { made, start } = pool()
    const draw = createDrawer(start, 20)
    const [slow, good] = await Promise.allSettled([draw('hang', false), draw('ok', false)])
    expect(slow.status).toBe('rejected')
    expect(good).toMatchObject({ status: 'fulfilled', value: { width: 13 } })
    expect(made.map((m) => m.stopped)).toEqual([true, false])
  })

  it('starts a new worker after a crash and keeps it after a syntax error', async () => {
    const { made, start } = pool()
    const draw = createDrawer(start, 1000)
    await expect(draw('crash', false)).rejects.toThrow('Nie udało się')
    await expect(draw('bad', false)).rejects.toThrow('line 1')
    await draw('ok', true)
    expect(made).toHaveLength(2)
  })
})
