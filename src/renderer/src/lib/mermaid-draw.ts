/*
 * Turns the text of a Mermaid diagram into an SVG, and the SVG into the address of an image. It runs without a page, so
 * the worker and the tests share it. securityLevel strict and the length limit are set here; the diagram's own text
 * cannot change them.
 */
import { initialize, render } from 'mermaid'

export interface DrawJob {
  id: number
  source: string
  dark: boolean
}

export type DrawAnswer = { id: number; svg: string } | { id: number; error: string }

export interface MermaidImage {
  url: string
  width?: number
}

export const MAX_DIAGRAM_CHARS = 50_000

export async function drawMermaid(source: string, dark: boolean): Promise<string> {
  initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    maxTextSize: MAX_DIAGRAM_CHARS,
    theme: dark ? 'dark' : 'default'
  })
  return (await render('diagram', source)).svg
}

export function imageOf(svg: string): MermaidImage {
  const box = /<svg\b[^>]*\bviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+[\d.]+\s*"/.exec(svg)
  const width = box ? Math.ceil(Number(box[1])) : 0
  return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, ...(width > 0 ? { width } : {}) }
}
