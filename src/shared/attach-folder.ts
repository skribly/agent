/*
 * Which files of a folder can be attached to a chat or a terminal session: the folders that are skipped (dependencies,
 * build output, version control and caches) and the cap, so a large tree does not flood the composer. The walk itself
 * lives in the main process. It also names the files over the attachment size limit (src/shared/large-attachment.ts).
 */

export const ATTACH_SKIP = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.cache'
] as const

export const ATTACH_FOLDER_LIMIT = 80

export const isAttachSkipped = (name: string): boolean =>
  (ATTACH_SKIP as readonly string[]).includes(name) || (name.startsWith('.') && name !== '.')

export interface ExpandedAttachments {
  files: string[]
  truncated?: boolean
  large?: string[]
}
