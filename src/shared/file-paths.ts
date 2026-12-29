/*
 * Pure helper that joins a project folder and a path inside it with the separator the project folder uses,
 * so a path copied from the file tree can be pasted into a terminal or the file manager.
 */
function withoutFinalSeparators(path: string): string {
  let end = path.length
  while (end > 0 && (path[end - 1] === '/' || path[end - 1] === '\\')) end -= 1
  return path.slice(0, end)
}

export function absolutePath(root: string, relative: string): string {
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/'
  const base = withoutFinalSeparators(root)
  const rest = relative
    .replace(/^[\\/]+/, '')
    .split(/[\\/]/)
    .join(sep)
  return rest ? `${base}${sep}${rest}` : base
}
