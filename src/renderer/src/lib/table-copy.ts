/*
 * Copies a Markdown table of a chat answer to the clipboard as tab-separated text, as HTML with a plain-text fallback, or
 * as a PNG drawn on a canvas in the theme's text and border colours over the panel background.
 */
import { tableAsHtml, tableAsText, type MarkdownTable } from '@shared/markdown-table'

export type TableFormat = 'text' | 'html' | 'image'

const PAD = 8
const ROW = 26

function drawTable(table: MarkdownTable): Promise<Blob> {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  const font = `13px ${style.getPropertyValue('--font').trim() || 'sans-serif'}`
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('Nie udało się narysować tabeli.'))
  ctx.font = `600 ${font}`
  const all = [table.header, ...table.rows]
  const widths = table.header.map((_, c) =>
    Math.ceil(Math.max(...all.map((row) => ctx.measureText(row[c] ?? '').width)) + PAD * 2)
  )
  const scale = window.devicePixelRatio || 1
  const width = widths.reduce((a, b) => a + b, 0) + 1
  const height = all.length * ROW + 1
  canvas.width = width * scale
  canvas.height = height * scale
  ctx.scale(scale, scale)
  ctx.fillStyle = color('--panel', '#ffffff')
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = color('--border', '#d0d0d0')
  ctx.textBaseline = 'middle'
  all.forEach((row, r) => {
    ctx.font = r === 0 ? `600 ${font}` : font
    ctx.fillStyle = color('--fg', '#111111')
    let x = 0
    row.forEach((cell, c) => {
      const w = widths[c] ?? 0
      ctx.strokeRect(x + 0.5, r * ROW + 0.5, w, ROW)
      ctx.fillText(cell, x + PAD, r * ROW + ROW / 2)
      x += w
    })
  })
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Nie udało się narysować tabeli.'))), 'image/png')
  )
}

export async function copyTable(table: MarkdownTable, format: TableFormat): Promise<void> {
  if (format === 'text') return navigator.clipboard.writeText(tableAsText(table))
  if (format === 'html') {
    const item = new ClipboardItem({
      'text/html': new Blob([tableAsHtml(table)], { type: 'text/html' }),
      'text/plain': new Blob([tableAsText(table)], { type: 'text/plain' })
    })
    return navigator.clipboard.write([item])
  }
  const png = await drawTable(table)
  return navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}
