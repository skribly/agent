/*
 * The screenshots of a task's end-to-end report (`drafts/e2e/` of the task folder, written by the e2e stage) and the
 * comment that carries them to the tracker. Only PNG, JPEG and WebP files directly in that folder count, at most 10
 * and 5 MB each, read through the contained-path helpers, so a link or a path out of the task folder is refused.
 * commentWithShots() runs only from the confirmation dialog of the drafts box, uploads exactly the files the person
 * saw listed there (names checked against a fresh listing) to a tracker that takes files (GitLab, Jira, Redmine, Linear), and then posts
 * the comment with a "Zrzuty ekranu" section that shows them. A tracker without uploads is refused before anything is
 * sent.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { TaskE2eShot } from '@shared/types'
import { inside, readInside, segmentOk } from './contained'
import { getProject } from './projects'
import { taskDir } from './tasks'
import { client, type TrackerClient } from './trackers'

export const MAX_SHOTS = 10
export const MAX_SHOT_BYTES = 5 * 1024 * 1024

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

const SHOTS = ['drafts', 'e2e']

export function listE2eShots(projectId: string, key: string): TaskE2eShot[] {
  const base = taskDir(getProject(projectId).path, key)
  const dir = inside(base, SHOTS, 'dir')
  if (!dir) return []
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && segmentOk(entry.name) && TYPES[path.extname(entry.name).toLowerCase()])
    .map((entry) => ({ name: entry.name, size: fs.lstatSync(path.join(dir, entry.name)).size }))
    .filter((shot) => shot.size <= MAX_SHOT_BYTES)
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .slice(0, MAX_SHOTS)
}

export async function uploadShots(
  tracker: TrackerClient,
  base: string,
  key: string,
  names: string[]
): Promise<string[]> {
  const upload = tracker.upload?.bind(tracker)
  if (!upload) throw new Error('Ten tracker nie przyjmuje plików przez API: zrzuty zostają w drafts/e2e/.')
  return names.reduce<Promise<string[]>>(async (previous, name) => {
    const data = readInside(base, [...SHOTS, name], MAX_SHOT_BYTES)
    if (!data) throw new Error('Zrzut ekranu zniknął z folderu zadania.')
    const type = TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream'
    return [...(await previous), await upload(key, { name, type, data: new Uint8Array(data) })]
  }, Promise.resolve([]))
}

export const withShots = (markdown: string, links: string[]): string =>
  links.length
    ? `${markdown.trimEnd()}\n\n**Zrzuty ekranu**\n\n${links.map((link) => `- ${link}`).join('\n')}\n`
    : markdown

export async function commentWithShots(opts: {
  trackerId: string
  projectId: string
  key: string
  markdown: string
  shots: string[]
}): Promise<{ attached: number }> {
  if (!opts || typeof opts !== 'object' || typeof opts.markdown !== 'string' || !opts.markdown.trim())
    throw new Error('Komentarz jest pusty.')
  if (!Array.isArray(opts.shots) || opts.shots.some((shot) => typeof shot !== 'string'))
    throw new Error('Niepoprawna lista zrzutów ekranu.')
  const listed = new Set(listE2eShots(opts.projectId, opts.key).map((shot) => shot.name))
  const names = [...new Set(opts.shots)]
  if (names.some((name) => !listed.has(name)))
    throw new Error('Lista zrzutów ekranu się zmieniła: otwórz okno ponownie.')
  const tracker = await client(opts.trackerId)
  const links = await uploadShots(tracker, taskDir(getProject(opts.projectId).path, opts.key), opts.key, names)
  await tracker.comment(opts.key, withShots(opts.markdown, links))
  return { attached: links.length }
}
