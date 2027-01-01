/*
 * check-role-switch.mjs: fails when the code of an app changes the database role or the organisation of its transaction
 * (ADR 0073). The kit opens every transaction as the right role for one organisation, and whoever holds the transaction
 * could undo that with one statement, so no such statement may stand in the code: SET ROLE, SET LOCAL ROLE, SET SESSION
 * ROLE, RESET ROLE, RESET ALL, DISCARD, SESSION AUTHORIZATION, SET app.org_id and set_config() of `role`,
 * `session_authorization` or `app.org_id`, in any case and with any space between the words. Read are the .ts, .tsx,
 * .mts, .js and .mjs files of the folders given (default src and app, those that exist), without the comments that begin
 * a line (one behind code is read too, because a string such as '/api/*' looks like the start of a comment) and
 * once more without any SQL comment, so one between two words hides nothing; a test
 * (*.test.*, *.spec.*) may try one to prove what it does. An exception is a file named in --allow, which a person
 * reviews: core has three, the transactions themselves (src/server/db/tenant.ts, src/server/db/driver.ts) and the seed
 * runner. A statement put together from parts at run time is not found by this check; the kit's own check after an
 * anonymous write is the second lock. Usage: node .tools/check-role-switch.mjs [--root <dir>] [--dir <folder>]...
 * [--allow <file>]... Zero dependencies, Node 26.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const HELP = `check-role-switch.mjs: fail on code that changes the role or the organisation of a transaction.

Usage: node .tools/check-role-switch.mjs [options]

  --root <dir>     the repository (default: the current folder)
  --dir <folder>   a folder to read, repeatable (default: src and app)
  --allow <file>   a reviewed file that may hold such a statement, repeatable
  --help           print this text
`
const CODE = /\.(?:ts|tsx|mts|js|mjs)$/
const TEST = /\.(?:test|spec)\.[a-z]+$/
const SKIPPED = new Set(['node_modules', 'dist', '.next'])
const STATEMENTS = [
  /\bset\s+(?:local\s+|session\s+)?role\b/i,
  /\breset\s+(?:role|all|session\s+authorization|app\.org_id)\b/i,
  /\bsession\s+authorization\b/i,
  /\bdiscard\s+(?:all|temp|plans|sequences)\b/i,
  /\bset\s+(?:local\s+|session\s+)?app\.org_id\b/i,
  /\bset_config\s*\(\s*['"`](?:role|session_authorization|app\.org_id)['"`]/i
]

function options(argv) {
  const found = { root: '.', dirs: [], allow: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index]
    if (name === '--help') {
      process.stdout.write(HELP)
      process.exit(0)
    }
    const value = argv[index + 1]
    if (value === undefined || !['--root', '--dir', '--allow'].includes(name)) {
      process.stderr.write(`Unknown or incomplete option ${name}.\n${HELP}`)
      process.exit(2)
    }
    if (name === '--root') found.root = value
    else found[name === '--dir' ? 'dirs' : 'allow'].push(value)
    index += 1
  }
  return found
}

function filesOf(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED.has(entry.name)) return []
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return filesOf(path)
    return CODE.test(entry.name) && !TEST.test(entry.name) ? [path] : []
  })
}

const blank = (text) => text.replace(/[^\n]/g, ' ')

const withoutSqlComments = (text) => text.replace(/\/\*[\s\S]*?\*\/|--.*$/gm, blank)

const withoutComments = (text) => text.replace(/^[ \t]*(?:\/\*[\s\S]*?\*\/|\/\/.*$)/gm, blank)

const { root, dirs, allow } = options(process.argv.slice(2))
const base = resolve(root)
const folders = (dirs.length > 0 ? dirs : ['src', 'app'])
  .map((dir) => resolve(base, dir))
  .filter((dir) => existsSync(dir))
const allowed = new Set(allow.map((file) => resolve(base, file)))
if (folders.length === 0) {
  process.stderr.write('check-role-switch: no folder to read.\n')
  process.exit(2)
}

const files = folders.flatMap(filesOf).filter((file) => !allowed.has(file))
const problems = files.flatMap((file) => {
  const text = withoutComments(readFileSync(file, 'utf8'))
  const plain = withoutSqlComments(text)
  return STATEMENTS.flatMap((statement) => {
    const match = statement.exec(text) ?? statement.exec(plain)
    if (match === null) return []
    const line = text.slice(0, match.index).split('\n').length
    return [`${relative(base, file).split(sep).join('/')}:${line}: ${match[0].replace(/\s+/g, ' ')}`]
  })
})
if (problems.length > 0) {
  process.stderr.write(
    `check-role-switch: only the kit chooses the role and the organisation of a transaction:\n${problems.join('\n')}\n`
  )
  process.exit(1)
}
process.stdout.write(`check-role-switch: ${files.length} files, no change of role or organisation\n`)
