/*
 * The screenshots of the visual regression check, kept in the app's data folder under `visual/<project>/`: one
 * baseline per page and width (`<page>-<width>.png`, taken before a release) and the latest capture next to it
 * (`<page>-<width>.after.png`). A page is named by a short slug of its address plus a hash, so any URL maps to one
 * safe file name. Every read and write goes through the containment helper (no symbolic link, nothing outside the
 * folder, files at most 20 MB), and a project id outside the id form is refused. No Electron import, so it is tested
 * on temporary folders; the capture lives in audits/visual.ts.
 */
import { createHash } from 'node:crypto'
import { readInside, removeInside, replaceFile, segmentOk } from './contained'

export const SHOT_LIMIT = 20 * 1024 * 1024
const PROJECT_ID = /^[A-Za-z0-9_-]{1,64}$/

export type ShotKind = 'baseline' | 'after'

export function pageKey(url: string, width: number): string {
  const parsed = new URL(url)
  const slug = `${parsed.hostname}${parsed.pathname}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  const hash = createHash('sha256').update(url).digest('hex').slice(0, 10)
  return `${slug || 'page'}-${hash}-${Math.round(width)}`
}

export interface VisualStore {
  save(projectId: string, url: string, width: number, kind: ShotKind, png: Buffer): void
  read(projectId: string, url: string, width: number, kind: ShotKind): Buffer | undefined
  clear(projectId: string): boolean
}

function partsOf(projectId: string, url: string, width: number, kind: ShotKind): string[] {
  if (!PROJECT_ID.test(projectId)) throw new TypeError('the project id is not valid')
  const name = `${pageKey(url, width)}${kind === 'after' ? '.after' : ''}.png`
  if (!segmentOk(name)) throw new TypeError('the page name is not valid')
  return [projectId, name]
}

export function createVisualStore(root: string): VisualStore {
  return {
    save: (projectId, url, width, kind, png) => {
      if (png.length > SHOT_LIMIT) throw new TypeError('the screenshot is larger than 20 MB')
      replaceFile(root, partsOf(projectId, url, width, kind), png)
    },
    read: (projectId, url, width, kind) => readInside(root, partsOf(projectId, url, width, kind), SHOT_LIMIT),
    clear: (projectId) => {
      if (!PROJECT_ID.test(projectId)) throw new TypeError('the project id is not valid')
      return removeInside(root, [projectId])
    }
  }
}
