/*
 * Documents show raw HTML as text and remove its final line breaks by reading from the end.
 */
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { type DocContext, renderDocument } from '../../src/renderer/src/lib/doc-render'

const ctx: DocContext = {
  from: 'README.md',
  onFile: () => {},
  onAnchor: () => {},
  onExternal: () => {},
  loadImage: async () => null
}

const codes = (node: ReactNode, out: string[] = []): string[] => {
  if (Array.isArray(node)) {
    for (const child of node) codes(child, out)
  } else if (isValidElement(node)) {
    const element = node as ReactElement<{ children?: ReactNode }>
    if (element.type === 'code' && typeof element.props.children === 'string') out.push(element.props.children)
    else codes(element.props.children, out)
  }
  return out
}

describe('final line breaks of HTML shown in documents', () => {
  it('removes the same final line breaks as the earlier pattern and keeps inner ones', () => {
    for (const count of [0, 1, 2, 5]) {
      for (const inner of ['\n', '\n\n', '\n\n\n']) {
        const raw = `<pre>\nfirst${inner}second</pre>`
        const rendered = codes(renderDocument(`${raw}${'\n'.repeat(count)}`, ctx))
        expect(rendered).toEqual([raw.replace(/\n+$/, '')])
      }
    }
  })

  it('reads a long HTML block with many line breaks in one pass', () => {
    const raw = `<pre>${'\n'.repeat(100_000)}end</pre>`
    const started = Date.now()
    const rendered = codes(renderDocument(`${raw}\n\n`, ctx))
    expect(rendered.length === 1 && rendered[0] === raw).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
