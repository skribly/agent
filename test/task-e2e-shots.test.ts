/*
 * Tests of the end-to-end screenshots of a task (src/main/services/task-e2e-shots.ts): the listing keeps only image
 * files directly in drafts/e2e/ (no links, no other types, no oversized files, at most ten), the comment uploads
 * exactly the listed files and shows them under "Zrzuty ekranu", a name that was not listed is refused before anything
 * is sent, and so is a tracker without uploads.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  root: '',
  uploads: [] as string[],
  comments: [] as string[],
  canUpload: true
}))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ id: 'p1', path: state.root }) }))
vi.mock('../src/main/services/tasks', () => ({ taskDir: (root: string, key: string) => path.join(root, 'tasks', key) }))
vi.mock('../src/main/services/trackers', () => ({
  client: async () => ({
    comment: async (_key: string, markdown: string) => {
      state.comments.push(markdown)
    },
    ...(state.canUpload
      ? {
          upload: async (_key: string, file: { name: string; type: string; data: Uint8Array }) => {
            state.uploads.push(`${file.name}:${file.type}:${file.data.length}`)
            return `![${file.name}](/uploads/${file.name})`
          }
        }
      : {})
  })
}))

const { commentWithShots, listE2eShots, withShots, MAX_SHOT_BYTES } =
  await import('../src/main/services/task-e2e-shots')

let shotsDir: string
beforeEach(() => {
  state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-shots-'))
  state.uploads = []
  state.comments = []
  state.canUpload = true
  shotsDir = path.join(state.root, 'tasks', 'SKLEP-1', 'drafts', 'e2e')
  fs.mkdirSync(shotsDir, { recursive: true })
})
afterEach(() => fs.rmSync(state.root, { recursive: true, force: true }))

describe('listE2eShots', () => {
  it('keeps image files only, sorted, at most ten', () => {
    fs.writeFileSync(path.join(shotsDir, 'b.png'), 'png')
    fs.writeFileSync(path.join(shotsDir, 'a.JPG'), 'jpg!')
    fs.writeFileSync(path.join(shotsDir, 'notes.txt'), 'x')
    fs.writeFileSync(path.join(shotsDir, 'huge.png'), Buffer.alloc(MAX_SHOT_BYTES + 1))
    fs.mkdirSync(path.join(shotsDir, 'dir.png'))
    fs.writeFileSync(path.join(state.root, 'secret.png'), 'outside')
    fs.symlinkSync(path.join(state.root, 'secret.png'), path.join(shotsDir, 'link.png'))
    expect(listE2eShots('p1', 'SKLEP-1')).toEqual([
      { name: 'a.JPG', size: 4 },
      { name: 'b.png', size: 3 }
    ])
    for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(shotsDir, `s${String(i).padStart(2, '0')}.png`), 'x')
    expect(listE2eShots('p1', 'SKLEP-1')).toHaveLength(10)
  })

  it('gives nothing without the folder', () => {
    fs.rmSync(shotsDir, { recursive: true })
    expect(listE2eShots('p1', 'SKLEP-1')).toEqual([])
  })
})

describe('commentWithShots', () => {
  it('uploads the listed files and shows them in the comment', async () => {
    fs.writeFileSync(path.join(shotsDir, 'cart.png'), 'png!')
    const r = await commentWithShots({
      trackerId: 't1',
      projectId: 'p1',
      key: 'SKLEP-1',
      markdown: 'Raport\n',
      shots: ['cart.png']
    })
    expect(r).toEqual({ attached: 1 })
    expect(state.uploads).toEqual(['cart.png:image/png:4'])
    expect(state.comments).toEqual(['Raport\n\n**Zrzuty ekranu**\n\n- ![cart.png](/uploads/cart.png)\n'])
  })

  it('refuses a name that was not listed, an empty text and a tracker without uploads, sending nothing', async () => {
    fs.writeFileSync(path.join(shotsDir, 'cart.png'), 'png!')
    const base = { trackerId: 't1', projectId: 'p1', key: 'SKLEP-1', markdown: 'Raport' }
    await expect(commentWithShots({ ...base, shots: ['../secret.png'] })).rejects.toThrow('się zmieniła')
    await expect(commentWithShots({ ...base, markdown: ' ', shots: [] })).rejects.toThrow('pusty')
    state.canUpload = false
    await expect(commentWithShots({ ...base, shots: ['cart.png'] })).rejects.toThrow('nie przyjmuje plików')
    expect(state.uploads).toEqual([])
    expect(state.comments).toEqual([])
  })

  it('leaves a comment without links as it is', () => {
    expect(withShots('Raport', [])).toBe('Raport')
  })
})
