/*
 * Drags a file of a project out of the app into the file manager or another app. The renderer asks for it when a file
 * row of the file tree starts to be dragged; only a file inside the project can be dragged, and the drag carries the
 * file itself, so the other app gets a copy and the project file stays where it is.
 */
import { app, type WebContents } from 'electron'
import fs from 'node:fs'
import { inside } from './files'
import { getProject } from './projects'

export async function startFileDrag(sender: WebContents, projectId: unknown, file: unknown): Promise<void> {
  if (typeof projectId !== 'string' || typeof file !== 'string' || !file.trim()) return
  let full: string
  try {
    full = inside(getProject(projectId).path, file)
    if (!fs.statSync(full).isFile()) return
  } catch {
    return
  }
  let icon = await app.getFileIcon(process.execPath).catch(() => undefined)
  try {
    const own = await app.getFileIcon(full, { size: 'normal' })
    if (!own.isEmpty()) icon = own
  } catch {}
  if (icon && !icon.isEmpty() && !sender.isDestroyed()) sender.startDrag({ file: full, icon })
}
