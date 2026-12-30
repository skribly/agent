/*
 * Formats picked DOM elements and annotated page regions from the built-in
 * browser into concise, structured context blocks attached to the composer.
 */

export interface PageBoundingBox {
  x: number
  y: number
  width: number
  height: number
}

export interface PickedBrowserContext {
  url: string
  pageTitle?: string
  selector?: string
  tagName?: string
  textSnippet?: string
  bounds?: PageBoundingBox
  annotation?: string
}

export function formatPickedBrowserContext(ctx: PickedBrowserContext): string {
  const lines = [`Browser context: ${ctx.url.trim()}`]
  if (ctx.pageTitle?.trim()) {
    lines.push(`Page: ${ctx.pageTitle.trim()}`)
  }
  if (ctx.selector?.trim()) {
    const tag = ctx.tagName?.trim() ? `<${ctx.tagName.trim().toLowerCase()}> ` : ''
    lines.push(`Element: ${tag}${ctx.selector.trim()}`)
  }
  if (ctx.bounds) {
    const { x, y, width, height } = ctx.bounds
    lines.push(`Region: ${Math.round(width)}x${Math.round(height)} at (${Math.round(x)}, ${Math.round(y)})`)
  }
  if (ctx.textSnippet?.trim()) {
    const clean = ctx.textSnippet.replace(/\s+/g, ' ').trim().slice(0, 240)
    lines.push(`Text: "${clean}"`)
  }
  if (ctx.annotation?.trim()) {
    lines.push(`Note: ${ctx.annotation.trim()}`)
  }
  return lines.join('\n')
}
