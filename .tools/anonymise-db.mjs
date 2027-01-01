#!/usr/bin/env node
/*
 * anonymise-db.mjs: an anonymised copy of an app's database for development. It restores a dump into a local Postgres
 * and replaces the personal data column by column, as each module's dataSubject registration names it
 * (`DataSubjectTable.columns` of `@skribly/core/ports`, architecture 7.2 mechanism 21), so a developer can work on real
 * shapes and volumes without a real person in them.
 *
 * - The manifest is the registrations as JSON: `JSON.stringify(deps.dataSubjects.list())` in the app writes it (the
 *   functions drop out, the module, its tables and their columns stay), or `{ "subjects": [...] }`. A table is
 *   `<schema>.<table>`, a column a plain lower-case name, and a kind one of PERSONAL_DATA_KINDS. A registered table
 *   without columns refuses the run, because its personal data would stay in the copy, also when another module names
 *   columns of the same table: the first module's data would stay unseen. So does a module that registers no table and a
 *   table or column name that is not a plain identifier.
 * - A registration says only what its module knows, so the copy is asked too: before the replacement psql lists every
 *   table outside the system schemas, and one that is neither registered nor named in `noPersonalData` of the manifest
 *   ("schema.table", or "schema.*" for a whole schema) refuses the run and is printed. Somebody has read each table once.
 *   The columns of a registered table are asked the same way: one that has no kind and is not reviewed by name
 *   ("schema.table.column") refuses the run too, so a column added after the registration cannot stay unseen. Only uuid
 *   columns pass by themselves; a date, a flag or an enum may say something about a person, so somebody reads it once.
 *   Names come back as JSON, so a name with a dot or a new line in it is never taken for another one.
 * - A foreign table refuses the run, because an UPDATE of it would change another server. Every materialized view is
 *   emptied in the same transaction (WITH NO DATA), because it keeps a copy of the old rows; refresh the ones you need.
 * - The database URL must point at this machine (postgres:// or postgresql:// on localhost, 127.0.0.1, ::1 or a Unix
 *   socket); anything else, a production URL among them, is refused before any command runs. The password goes to psql
 *   and pg_restore in PGPASSWORD, never in their arguments. Only the query parameters host (one socket folder or local
 *   name), sslmode, application_name and connect_timeout pass, so hostaddr, service or a host list cannot point libpq
 *   elsewhere, and psql and pg_restore run without PGHOST, PGHOSTADDR, PGSERVICE, PGSERVICEFILE and PGDATABASE, so the
 *   environment cannot either. Its password is never printed, in the user part or as a query parameter such as
 *   `password` or `sslpassword`; a wrong argument is named by its option or its position, never by its value, which may
 *   be a URL with a password.
 * - With --dump, an archive of pg_dump (-Fc, -Fd or -Ft) is restored with pg_restore (--clean --if-exists --no-owner
 *   --no-acl). A plain `.sql` dump is refused: psql would obey a `\connect` inside it and leave the database that was
 *   checked, so the real data could land in another one. Without --dump the database is anonymised as it is.
 * - The replacement runs in one transaction with psql, with `session_replication_role = replica`, so no trigger copies
 *   an old value into a history table; that needs a superuser, which the local Docker Postgres user is, and a
 *   superuser also passes row-level security. Each value becomes a function of the md5 of a random salt and the old
 *   value; the salt is made for each run, sent to psql on standard input only, never written or printed (the dry run
 *   shows a placeholder), so nobody can recompute the mapping or match a hash against a list of known addresses. Within
 *   one run equal values stay equal across tables and rows (a personal value used as a join key keeps its relations), different values stay
 *   different (a unique index holds), ids and foreign keys are not touched, and null stays null. `email` becomes
 *   `person-<12 hex>@example.invalid`, `name` `Person <6 hex>`, `phone` `+00 <9 digits>`, `ip` an address of
 *   192.0.2.0/24 (TEST-NET-1, an `inet` value; a text column takes it as `192.0.2.<n>/32`), `text` `Redacted <8 hex>`, and
 *   `null` sets null.
 * - An UPDATE leaves the old row version in the table file and old values in the planner's statistics, so a last psql step,
 *   outside the transaction, runs VACUUM (FULL, ANALYZE) on every changed table and VACUUM (FULL) on the
 *   statistics catalogues, which the replacement has emptied; without it the run counts as failed.
 * - When a command fails after the first one has started, the run says that the database still holds real personal data
 *   and has to be dropped or anonymised again; it never ends quietly in that state.
 * - --dry-run prints the commands and the SQL and runs nothing.
 * Usage: node .tools/anonymise-db.mjs --manifest <file> --database <url> [--dump <file>] [--dry-run]
 * Exits 0 when done, 1 on a refusal or a failed command, 2 on wrong usage. Zero dependencies, Node 26.
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PERSONAL_DATA_KINDS = ['email', 'name', 'phone', 'ip', 'text', 'null']

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const ALLOWED_PARAMETERS = new Set(['host', 'sslmode', 'application_name', 'connect_timeout'])
const CONNECTION_ENV = ['PGHOST', 'PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE', 'PGDATABASE']

const HELP = `anonymise-db.mjs: restore a dump into a local Postgres and replace the personal data.

Usage: node .tools/anonymise-db.mjs --manifest <file> --database <url> [--dump <file>] [--dry-run]

  --manifest f   the dataSubject registrations as JSON (JSON.stringify(deps.dataSubjects.list())), or
                 {"subjects": [...], "noPersonalData": ["schema.table", "schema.*", "schema.table.column"]}
  --database u   a postgres:// URL on this machine; any other host is refused
  --dump f       an archive of pg_dump -Fc, -Fd or -Ft to restore first; a plain .sql is refused
  --dry-run      print the commands and the SQL; run nothing
  --help         print this text

Kinds of a column: ${PERSONAL_DATA_KINDS.join(', ')}. A registered table without columns refuses the run,
and so does a table of the copy, or a column of a registered table, that is neither registered nor under
noPersonalData (uuid columns pass by themselves), and a foreign table. Materialized views are left empty.
Exit code 0 when done, 1 on a refusal or a failed command, 2 on a usage error.
`

export class Refusal extends Error {}

export function readManifest(value) {
  const subjects = Array.isArray(value) ? value : value?.subjects
  if (!Array.isArray(subjects)) throw new Refusal('the manifest is not a list of dataSubject registrations')
  const tables = new Map()
  const unmapped = []
  for (const subject of subjects) {
    if (!Array.isArray(subject?.tables) || subject.tables.length === 0) {
      throw new Refusal(`module ${subject?.module} registers no table, so its personal data would stay`)
    }
    for (const table of subject.tables) {
      const name = String(table?.name ?? '')
      const [schema, relation, extra] = name.split('.')
      if (extra !== undefined || !IDENTIFIER.test(schema ?? '') || !IDENTIFIER.test(relation ?? '')) {
        throw new Refusal(`table "${name}" of module ${subject?.module} is not <schema>.<table>`)
      }
      const columns = Object.entries(table.columns ?? {})
      if (columns.length === 0) {
        unmapped.push(`${name} (module ${subject?.module})`)
        continue
      }
      const merged = tables.get(name) ?? new Map()
      for (const [column, kind] of columns) {
        if (!IDENTIFIER.test(column)) throw new Refusal(`column "${column}" of ${name} is not a plain name`)
        if (!PERSONAL_DATA_KINDS.includes(kind))
          throw new Refusal(`column ${name}.${column} has the unknown kind "${kind}"`)
        if (merged.has(column) && merged.get(column) !== kind) {
          throw new Refusal(`column ${name}.${column} is registered with two kinds`)
        }
        merged.set(column, kind)
      }
      tables.set(name, merged)
    }
  }
  if (unmapped.length > 0) {
    throw new Refusal(
      `registered without columns, so their personal data would stay: ${unmapped.toSorted().join(', ')}`
    )
  }
  if (tables.size === 0) throw new Refusal('the manifest names no personal column')
  return tables
}

const REVIEWED = /^[a-z_][a-z0-9_]*\.([a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?|\*)$/

export function readReviewed(value) {
  const names = value?.noPersonalData ?? []
  if (!Array.isArray(names) || !names.every((name) => typeof name === 'string' && REVIEWED.test(name))) {
    throw new Refusal('noPersonalData is not a list of "schema.table", "schema.*" or "schema.table.column"')
  }
  return new Set(names)
}

const OWN_TABLES = `n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'`

export const TABLES_SQL = `SELECT json_build_array(c.relkind, n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p', 'm', 'f') AND ${OWN_TABLES}
ORDER BY n.nspname, c.relname;
`

export const COLUMNS_SQL = `SELECT json_build_array(n.nspname, c.relname, a.attname)
FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p', 'm') AND ${OWN_TABLES}
AND a.attnum > 0 AND NOT a.attisdropped AND a.atttypid <> 'uuid'::regtype
ORDER BY n.nspname, c.relname, a.attnum;
`

const rowsOf = (printed) =>
  printed
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

export function undecided(printed, tables, reviewed) {
  const rows = rowsOf(printed)
  const foreign = rows.filter(([kind]) => kind === 'f').map(([, schema, relation]) => `${schema}.${relation}`)
  if (foreign.length > 0) {
    throw new Refusal(`foreign tables, whose change would reach another server; drop them first: ${foreign.join(', ')}`)
  }
  return rows
    .filter(([, schema, relation]) => {
      const name = `${schema}.${relation}`
      if (tables.has(name)) return false
      return !(IDENTIFIER.test(relation) && reviewed.has(name)) && !reviewed.has(`${schema}.*`)
    })
    .map(([, schema, relation]) => `${schema}.${relation}`)
}

export function undecidedColumns(printed, tables, reviewed) {
  return rowsOf(printed)
    .filter(([schema, relation, column]) => {
      const columns = tables.get(`${schema}.${relation}`)
      if (columns === undefined || columns.has(column)) return false
      return !(IDENTIFIER.test(column) && reviewed.has(`${schema}.${relation}.${column}`))
    })
    .map((row) => row.join('.'))
}

export function rewriteSql(tables) {
  return [...tables.keys()]
    .toSorted((a, b) => a.localeCompare(b))
    .map((name) => `VACUUM (FULL, ANALYZE) "${name.replace('.', '"."')}";\n`)
    .concat('VACUUM (FULL) pg_catalog.pg_statistic;\n', 'VACUUM (FULL) pg_catalog.pg_statistic_ext_data;\n')
    .join('')
}

function replacement(column, kind) {
  const hash = `md5(current_setting('anonymise.salt') || ${column}::text)`
  switch (kind) {
    case 'email':
      return `'person-' || left(${hash}, 12) || '@example.invalid'`
    case 'name':
      return `'Person ' || upper(left(${hash}, 6))`
    case 'phone':
      return `'+00 ' || left(translate(${hash}, 'abcdef', '012345'), 9)`
    case 'ip':
      return `('192.0.2.' || ('x' || left(${hash}, 2))::bit(8)::int)::inet`
    case 'text':
      return `'Redacted ' || left(${hash}, 8)`
    default:
      return 'NULL'
  }
}

const EMPTY_VIEWS_SQL = `DO $$ DECLARE view text; BEGIN
FOR view IN SELECT format('%I.%I', schemaname, matviewname) FROM pg_matviews LOOP
EXECUTE 'REFRESH MATERIALIZED VIEW ' || view || ' WITH NO DATA'; END LOOP; END $$;
DELETE FROM pg_statistic;
DELETE FROM pg_statistic_ext_data;`

export function anonymiseSql(tables, salt = randomBytes(32).toString('hex')) {
  if (!/^([0-9a-f]{64}|<random per run>)$/.test(salt)) throw new Refusal('the salt must be 64 hex characters')
  const lines = [
    'SET LOCAL session_replication_role = replica;',
    `DO $$ BEGIN PERFORM set_config('anonymise.salt', '${salt}', true); END $$;`
  ]
  for (const [name, columns] of [...tables].toSorted(([a], [b]) => a.localeCompare(b))) {
    const [schema, relation] = name.split('.')
    const sets = [...columns]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([column, kind]) => `"${column}" = ${replacement(`"${column}"`, kind)}`)
    lines.push(`UPDATE "${schema}"."${relation}" SET ${sets.join(', ')};`)
  }
  lines.push(EMPTY_VIEWS_SQL)
  return `${lines.join('\n')}\n`
}

export function localDatabase(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Refusal('the database is not a URL')
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Refusal('the database is not a postgres:// URL')
  }
  const unknown = parsed.searchParams
    .keys()
    .toArray()
    .filter((name) => !ALLOWED_PARAMETERS.has(name))
  if (unknown.length > 0) {
    throw new Refusal(
      `the database URL carries ${unknown.join(', ')}; only ${[...ALLOWED_PARAMETERS].join(', ')} are allowed`
    )
  }
  if (parsed.searchParams.getAll('host').length > 1 || parsed.searchParams.get('host')?.includes(',')) {
    throw new Refusal('the database URL names more than one host')
  }
  const socket = parsed.searchParams.get('host')
  const local = parsed.hostname === '' ? socket === null || socket.startsWith('/') : LOCAL_HOSTS.has(parsed.hostname)
  if (!local || (socket !== null && !socket.startsWith('/') && !LOCAL_HOSTS.has(socket))) {
    throw new Refusal('the database is not on this machine; an anonymised copy is only made locally')
  }
  return parsed
}

export function redacted(url) {
  const copy = new URL(url.href)
  if (copy.password !== '') copy.password = '***'
  for (const name of copy.searchParams.keys().toArray()) {
    if (/pass|secret|token/i.test(name)) copy.searchParams.set(name, '***')
  }
  return copy.href
}

function wrongArgument(arg, position) {
  const option = /^(--[a-z][a-z-]*)(=|$)/.exec(arg)
  if (!option) return `argument ${position} is not an option (its value is not shown)`
  return option[2] === '=' ? `${option[1]} takes its value after a space, not after "="` : `unknown option ${option[1]}`
}

function parseArgs(argv) {
  const options = { dryRun: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help') options.help = true
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--manifest' || arg === '--database' || arg === '--dump') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) return { error: `${arg} needs a value` }
      options[arg.slice(2)] = value
      index += 1
    } else return { error: wrongArgument(arg, index + 1) }
  }
  return options
}

function run(command, args, input, password, { capture = false } = {}) {
  const env = { ...process.env }
  for (const name of CONNECTION_ENV) delete env[name]
  if (password === '') delete env.PGPASSWORD
  else env.PGPASSWORD = password
  const result = spawnSync(command, args, {
    env,
    input,
    encoding: 'utf8',
    stdio: [input === undefined ? 'ignore' : 'pipe', capture ? 'pipe' : 'inherit', 'inherit']
  })
  const early = result.error && result.error.code === 'EPIPE' && result.status !== null
  if (result.error && !early) throw new Refusal(`${command} could not start: ${result.error.message}`)
  if (result.status !== 0) throw new Refusal(`${command} exited with ${result.status}`)
  return result.stdout ?? ''
}

const stdout = (text) => process.stdout.write(`${text}\n`)
const stderr = (text) => process.stderr.write(`${text}\n`)

export function main(argv, out = stdout, err = stderr) {
  const options = parseArgs(argv)
  if (options.help) {
    out(HELP)
    return 0
  }
  if (options.error || !options.manifest || !options.database) {
    err(`anonymise-db: ${options.error ?? '--manifest and --database are required'} (see --help)`)
    return 2
  }
  let loaded = false
  try {
    const url = localDatabase(options.database)
    let manifest
    try {
      manifest = JSON.parse(readFileSync(resolve(options.manifest), 'utf8'))
    } catch {
      throw new Refusal('cannot read the file of --manifest as JSON')
    }
    const tables = readManifest(manifest)
    const reviewed = readReviewed(manifest)
    const sql = anonymiseSql(tables)
    const shownSql = anonymiseSql(tables, '<random per run>')
    const password = decodeURIComponent(url.password)
    const target = new URL(url.href)
    target.password = ''
    const steps = []
    if (options.dump) {
      const dump = resolve(options.dump)
      if (/\.sql$/i.test(dump)) {
        throw new Refusal('a plain .sql dump can switch to another database; make an archive with pg_dump -Fc')
      }
      steps.push(['pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-acl', '-d', target.href, dump]])
    }
    const list = ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', target.href]
    steps.push(
      ['psql', list, TABLES_SQL, undecided],
      ['psql', list, COLUMNS_SQL, undecidedColumns],
      ['psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-d', target.href], sql],
      ['psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', target.href], rewriteSql(tables)]
    )
    for (const [command, args, input, openOf] of steps) {
      const shown = args.map((arg) => (arg === target.href ? redacted(target) : arg)).join(' ')
      out(`${options.dryRun ? 'would run' : 'run'}: ${command} ${shown}`)
      loaded ||= !options.dryRun
      if (options.dryRun) continue
      const printed = run(command, args, input, password, { capture: openOf !== undefined })
      if (openOf === undefined) continue
      const open = openOf(printed, tables, reviewed)
      if (open.length > 0) {
        throw new Refusal(
          `neither registered nor under noPersonalData, so nobody decided about them: ${open.join(', ')}`
        )
      }
    }
    if (options.dryRun) out(`${TABLES_SQL}${COLUMNS_SQL}${shownSql}${rewriteSql(tables).trimEnd()}`)
    const columns = [...tables.values()].reduce((sum, table) => sum + table.size, 0)
    out(`anonymise-db: ${tables.size} tables, ${columns} columns${options.dryRun ? ' (dry run)' : ' replaced'}`)
    return 0
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    err(`anonymise-db: ${error.message}`)
    if (loaded)
      err('anonymise-db: NOT anonymised, the database still holds the real personal data: drop it or run this again')
    return 1
  }
}

function isEntry() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isEntry()) {
  process.exit(main(process.argv.slice(2)))
}
