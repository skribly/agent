/*
 * Tells a script whether it is the program Node was started with. `import.meta.url === pathToFileURL(argv[1]).href`
 * is false when the checkout is reached through a symbolic link (argv[1] keeps the link, import.meta.url is the real
 * path), so a script compared that way did nothing and still exited 0. Both sides are resolved to real paths here,
 * and a path that cannot be resolved is not an entry point.
 */
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function isEntry(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(metaUrl))
  } catch {
    return false
  }
}
