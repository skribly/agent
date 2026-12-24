/*
 * Decides whether a pane starts without its working folder: a local folder that was given but no longer exists, so the
 * pane falls back to the home folder. A pane on a remote machine or in WSL has its folder elsewhere and is not judged.
 */

export function workingFolderMissing(
  cwd: string | undefined,
  remote: boolean,
  exists: (folder: string) => boolean
): boolean {
  if (!cwd || remote) return false
  return !exists(cwd)
}
