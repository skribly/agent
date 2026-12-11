/*
 * Writes src/renderer/src/lib/demo-cast.json, the Agent's copy of the shared demo cast of Skribly: the people,
 * organisations, memberships, projects and labels of core's src/server/seed/cast.ts (exported by
 * @skribly/core/server/seed, described in core's .docs/reference/demo-cast.md). The demo mode
 * (src/renderer/src/lib/mock.ts), and so the README screenshots and recordings, takes its people, project names and
 * labels from this copy.
 *
 * The Agent does not import core's seed entry: the vendored core tarball is pruned to the subpaths the Agent reaches,
 * and that entry also brings the database layer of the server apps, which the Agent neither has nor wants in its
 * renderer. Core's cast file imports only types, so Node 26 loads it as it is, from a core checkout.
 * Usage: node scripts/demo-cast.mjs [--core <dir>] [--check]   (core: --core, else $SKRIBLY_CORE, else ../skriblyCore)
 * Then: npx prettier --write src/renderer/src/lib/demo-cast.json. --check changes nothing and fails when the copy
 * differs from the cast of that core; test/demo-cast.test.ts runs it whenever a core checkout is found.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const CAST_COPY = path.join(root, 'src/renderer/src/lib/demo-cast.json')
const CAST_SOURCE = 'src/server/seed/cast.ts'

export function coreDir(argv = process.argv.slice(2), env = process.env) {
  const flag = argv.indexOf('--core')
  if (flag >= 0 && argv[flag + 1]) return path.resolve(argv[flag + 1])
  return path.resolve(env.SKRIBLY_CORE || path.join(root, '..', 'skriblyCore'))
}

export const castSourceOf = (dir) => path.join(dir, CAST_SOURCE)

export async function readCoreCast(dir) {
  const cast = await import(pathToFileURL(castSourceOf(dir)).href)
  return JSON.parse(
    JSON.stringify({
      people: cast.CAST_PEOPLE,
      organisations: cast.CAST_ORGANISATIONS,
      memberships: cast.CAST_MEMBERSHIPS,
      projects: cast.CAST_PROJECTS,
      labels: cast.CAST_LABELS
    })
  )
}

export const readCopy = () => JSON.parse(fs.readFileSync(CAST_COPY, 'utf8'))

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = coreDir()
  if (!fs.existsSync(castSourceOf(dir))) {
    process.stderr.write(`demo-cast: no ${CAST_SOURCE} in ${dir}; pass --core <dir> or set SKRIBLY_CORE\n`)
    process.exit(2)
  }
  const cast = await readCoreCast(dir)
  if (process.argv.includes('--check')) {
    const same = JSON.stringify(readCopy()) === JSON.stringify(cast)
    process.stdout.write(same ? 'demo-cast: the copy matches core\n' : 'demo-cast: the copy differs from core\n')
    process.exit(same ? 0 : 1)
  }
  fs.writeFileSync(CAST_COPY, `${JSON.stringify(cast, null, 2)}\n`)
  process.stdout.write(`demo-cast: wrote ${path.relative(root, CAST_COPY)} from ${dir}\n`)
}
