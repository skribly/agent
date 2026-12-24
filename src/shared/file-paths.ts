/*
 * Pure helper that joins a project folder and a path inside it with the separator the project folder uses,
 * so a path copied from the file tree can be pasted into a terminal or the file manager.
 */
export function absolutePath(root: string, relative: string): string {
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/'
  const base = root.replace(/[\\/]+$/, '')
  const rest = relative
    .replace(/^[\\/]+/, '')
    .split(/[\\/]/)
    .join(sep)
  return rest ? `${base}${sep}${rest}` : base
}
