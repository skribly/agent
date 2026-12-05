/*
 * check-schema-isolation.mjs: fails when SQL or Drizzle code names another
 * module's schema outside the app's kernel list (architecture 7.2 mechanism 10
 * and 7.2.3: one schema per module, foreign keys across schemas only to the few
 * kernel tables one ADR names). A module is a folder of the modules folder
 * (default src/modules); its schemas are its folder name (hyphens as
 * underscores) and every pgSchema('<name>') it declares. Checked:
 * - every .ts, .tsx and .mts file of a module: pgSchema() of another module's
 *   schema (allowed only as pgSchema('<s>').table('<t>') of a kernel table) and
 *   qualified names inside sql`...` templates and sql.raw('...') strings;
 * - every .sql file under the migrations folders (default migrations): qualified
 *   names (schema.table, "schema"."table") and the schema of SCHEMA <name> and
 *   search_path, with comments and string literals ignored. A file under
 *   migrations/<module>/ belongs to that module and may name no other module's
 *   schema; any other file may name the schemas of one module only.
 * A name of a kernel table (schema.table) is always allowed; a whole kernel
 * schema is not. The settings come from .skribly/schema-isolation.json when it
 * exists ({ "modules", "migrations", "kernel" }) and from the flags, which win.
 * Usage: node .tools/check-schema-isolation.mjs [--root <dir>] [--config <file>]
 *        [--modules <dir>] [--migrations <dir>]... [--kernel <schema.table>]...
 * Zero dependencies, Node 26.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const HELP = `check-schema-isolation.mjs: fail on SQL or Drizzle code that names another
module's schema outside the app's kernel list.

Usage: node .tools/check-schema-isolation.mjs [options]

  --root <dir>          the app folder (default: the current folder)
  --config <file>       the settings file (default: <root>/.skribly/schema-isolation.json, if it exists)
  --modules <dir>       the folder whose subfolders are the modules (default: src/modules)
  --migrations <dir>    a folder of .sql migrations, repeatable (default: migrations)
  --kernel <s.t>        a kernel table other modules may name, repeatable; adds to the settings file
  --help                print this text

Settings file (JSON): { "modules": "src/modules", "migrations": ["migrations"], "kernel": ["org.organisations"] }

A module's schemas are its folder name (hyphens as underscores) and every pgSchema('<name>') in
its files. In module code, pgSchema() of another module's schema and qualified names inside
sql\`...\` and sql.raw('...') count; in .sql files, qualified names, SCHEMA <name> and search_path
count, while comments and string literals do not. A file under <migrations>/<module>/ may name
only its module's schemas; any other migration may name the schemas of one module. A kernel
table (schema.table) may be named from anywhere; the rest of its schema may not.
Exit code 0 when nothing names another module's schema, 1 when something does, 2 on a usage error.
`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/
const CODE_EXTENSIONS = ['.ts', '.tsx', '.mts']
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage'])

function usage(message) {
  err(`check-schema-isolation: ${message}`)
  err('Run with --help for the usage.')
  process.exit(2)
}

function parseArgs(argv) {
  const options = { root: '.', config: null, modules: null, migrations: [], kernel: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next === undefined || next.startsWith('--')) usage(`${arg} needs a value`)
      index += 1
      return next
    }
    if (arg === '--help' || arg === '-h') {
      out(HELP)
      process.exit(0)
    } else if (arg === '--root') options.root = value()
    else if (arg === '--config') options.config = value()
    else if (arg === '--modules') options.modules = value()
    else if (arg === '--migrations') options.migrations.push(value())
    else if (arg === '--kernel') options.kernel.push(value())
    else usage(`unknown argument ${arg}`)
  }
  return options
}

function readSettings(root, configPath) {
  const file = configPath === null ? join(root, '.skribly', 'schema-isolation.json') : resolve(configPath)
  if (!existsSync(file)) {
    if (configPath !== null) usage(`the settings file ${configPath} does not exist`)
    return {}
  }
  let settings
  try {
    settings = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    usage(`the settings file ${relative(root, file)} is not JSON: ${error.message}`)
  }
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
    usage('the settings file must hold an object')
  }
  if (settings.modules !== undefined && typeof settings.modules !== 'string') usage('"modules" must be a string')
  for (const key of ['migrations', 'kernel']) {
    const list = settings[key]
    if (list !== undefined && !(Array.isArray(list) && list.every((item) => typeof item === 'string'))) {
      usage(`"${key}" must be a list of strings`)
    }
  }
  return settings
}

function kernelSet(entries) {
  const kernel = new Set()
  for (const entry of entries) {
    const [schema, table, extra] = entry.split('.')
    if (extra !== undefined || !IDENTIFIER.test(schema ?? '') || !IDENTIFIER.test(table ?? '')) {
      usage(`the kernel entry ${entry} is not <schema>.<table> in lower case`)
    }
    kernel.add(entry)
  }
  return kernel
}

function filesUnder(dir, extensions) {
  const found = []
  const visit = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true }).toSorted((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) visit(path)
      } else if (entry.isFile() && extensions.some((extension) => entry.name.endsWith(extension))) {
        if (!entry.name.endsWith('.d.ts')) found.push(path)
      }
    }
  }
  if (existsSync(dir) && statSync(dir).isDirectory()) visit(dir)
  return found
}

function lineOf(text, index) {
  let line = 1
  for (let at = 0; at < index; at += 1) if (text.charCodeAt(at) === 10) line += 1
  return line
}

function blank(text) {
  return text.replace(/[^\n]/g, ' ')
}

function stripSql(text) {
  let result = ''
  let index = 0
  while (index < text.length) {
    const rest = text.slice(index)
    const dollar = /^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/.exec(rest)
    if (rest.startsWith('--')) {
      const end = text.indexOf('\n', index)
      const stop = end === -1 ? text.length : end
      result += blank(text.slice(index, stop))
      index = stop
    } else if (rest.startsWith('/*')) {
      const end = text.indexOf('*/', index + 2)
      const stop = end === -1 ? text.length : end + 2
      result += blank(text.slice(index, stop))
      index = stop
    } else if (rest.startsWith("'")) {
      let stop = index + 1
      while (stop < text.length) {
        if (text[stop] === "'" && text[stop + 1] === "'") stop += 2
        else if (text[stop] === "'") break
        else stop += 1
      }
      stop = Math.min(stop + 1, text.length)
      result += blank(text.slice(index, stop))
      index = stop
    } else if (dollar !== null) {
      result += blank(dollar[0])
      index += dollar[0].length
    } else {
      result += text[index]
      index += 1
    }
  }
  return result
}

const QUALIFIED =
  /(?<![\w$."])(?:"([a-z_][a-z0-9_]*)"|([a-z_][a-z0-9_]*))\s*\.\s*(?:"([a-z_][a-z0-9_]*)"|([a-z_][a-z0-9_]*)\b)/gi
const SCHEMA_WORD = /\bSCHEMA\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:"([a-z_][a-z0-9_]*)"|([a-z_][a-z0-9_]*)\b)/gi
const SEARCH_PATH = /\bsearch_path\s*(?:TO|=)\s*([^;\n]+)/gi

function namesIn(code) {
  const names = []
  for (const match of code.matchAll(QUALIFIED)) {
    const schema = (match[1] ?? match[2]).toLowerCase()
    const table = (match[3] ?? match[4]).toLowerCase()
    names.push({ index: match.index, schema, table })
  }
  for (const match of code.matchAll(SCHEMA_WORD)) {
    names.push({ index: match.index, schema: (match[1] ?? match[2]).toLowerCase(), table: null })
  }
  for (const match of code.matchAll(SEARCH_PATH)) {
    for (const part of match[1].split(',')) {
      const schema = part.trim().replace(/^"|"$/g, '').toLowerCase()
      if (IDENTIFIER.test(schema)) names.push({ index: match.index, schema, table: null })
    }
  }
  return names
}

function closingBacktick(text, start) {
  let depth = 0
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (char === '\\') index += 1
    else if (depth === 0 && char === '`') return index
    else if (char === '$' && text[index + 1] === '{') {
      depth += 1
      index += 1
    } else if (char === '}' && depth > 0) depth -= 1
  }
  return text.length
}

function sqlInCode(text) {
  const pieces = []
  for (const match of text.matchAll(/\bsql\s*`/g)) {
    const start = match.index + match[0].length
    const end = closingBacktick(text, start)
    const body = text.slice(start, end).replace(/\$\{[^}]*\}/g, (expression) => blank(expression))
    pieces.push({ offset: start, code: stripSql(body) })
  }
  for (const match of text.matchAll(/\bsql\.raw\(\s*(['"])((?:[^'"\\\n]|\\.)*)\1/g)) {
    pieces.push({ offset: match.index + match[0].length - match[2].length - 1, code: stripSql(match[2]) })
  }
  return pieces
}

function label(name) {
  return name.table === null ? `the schema ${name.schema}` : `${name.schema}.${name.table}`
}

const PG_SCHEMA = /\bpgSchema\(\s*(['"`])([a-z_][a-z0-9_]*)\1\s*\)(\s*\.\s*table\(\s*(['"`])([a-z_][a-z0-9_]*)\4)?/g

function main() {
  const options = parseArgs(process.argv.slice(2))
  const root = resolve(options.root)
  const settings = readSettings(root, options.config)
  const modulesDir = resolve(root, options.modules ?? settings.modules ?? join('src', 'modules'))
  const migrationDirs = (
    options.migrations.length > 0 ? options.migrations : (settings.migrations ?? ['migrations'])
  ).map((dir) => resolve(root, dir))
  const kernel = kernelSet([...(settings.kernel ?? []), ...options.kernel])
  const show = (file) => relative(root, file).split(sep).join('/')

  if (!existsSync(modulesDir) || !statSync(modulesDir).isDirectory()) {
    out(`check-schema-isolation: no modules folder ${show(modulesDir)}, nothing to check`)
    return 0
  }

  const modules = readdirSync(modulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIP_DIRS.has(entry.name))
    .map((entry) => entry.name)
    .toSorted()
  const owner = new Map()
  const findings = []
  const codeFiles = new Map()
  for (const module of modules) {
    const files = filesUnder(join(modulesDir, module), CODE_EXTENSIONS)
    codeFiles.set(module, files)
    const own = new Set([module.replaceAll('-', '_')])
    for (const file of files) {
      for (const match of readFileSync(file, 'utf8').matchAll(PG_SCHEMA)) {
        if (match[5] === undefined) own.add(match[2])
      }
    }
    for (const schema of own) {
      const other = owner.get(schema)
      if (other !== undefined && other !== module) {
        findings.push(`${show(join(modulesDir, module))}: the schema ${schema} is declared by ${other} and ${module}`)
      } else {
        owner.set(schema, module)
      }
    }
  }

  const foreign = (module, name) => {
    const other = owner.get(name.schema)
    if (other === undefined || other === module) return null
    if (name.table !== null && kernel.has(`${name.schema}.${name.table}`)) return null
    return other
  }

  let checked = 0
  for (const module of modules) {
    for (const file of codeFiles.get(module) ?? []) {
      checked += 1
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(PG_SCHEMA)) {
        const name = { schema: match[2], table: match[5] ?? null }
        const other = foreign(module, name)
        if (other !== null) {
          findings.push(
            `${show(file)}:${lineOf(text, match.index)}: module ${module} declares pgSchema('${name.schema}')${name.table === null ? '' : `.table('${name.table}')`} of module ${other}, which is not in the kernel list`
          )
        }
      }
      for (const piece of sqlInCode(text)) {
        for (const name of namesIn(piece.code)) {
          const other = foreign(module, name)
          if (other !== null) {
            findings.push(
              `${show(file)}:${lineOf(text, piece.offset + name.index)}: module ${module} names ${label(name)} of module ${other} in SQL, which is not in the kernel list`
            )
          }
        }
      }
    }
  }

  for (const dir of migrationDirs) {
    for (const file of filesUnder(dir, ['.sql'])) {
      checked += 1
      const text = readFileSync(file, 'utf8')
      const names = namesIn(stripSql(text)).filter((name) => owner.has(name.schema))
      const folder = relative(dir, file).split(sep)[0]
      const fileOwner = relative(dir, file).includes(sep) && modules.includes(folder) ? folder : null
      if (fileOwner !== null) {
        for (const name of names) {
          const other = foreign(fileOwner, name)
          if (other !== null) {
            findings.push(
              `${show(file)}:${lineOf(text, name.index)}: a migration of module ${fileOwner} names ${label(name)} of module ${other}, which is not in the kernel list`
            )
          }
        }
        continue
      }
      const touched = new Map()
      for (const name of names) {
        if (name.table !== null && kernel.has(`${name.schema}.${name.table}`)) continue
        const module = owner.get(name.schema)
        if (!touched.has(module)) touched.set(module, name)
      }
      if (touched.size > 1) {
        const [first, ...others] = [...touched.entries()]
        for (const [module, name] of others) {
          findings.push(
            `${show(file)}:${lineOf(text, name.index)}: a migration of module ${first[0]} (${label(first[1])}) also names ${label(name)} of module ${module}, which is not in the kernel list`
          )
        }
      }
    }
  }

  for (const finding of findings) out(finding)
  out(
    `check-schema-isolation: ${modules.length} modules, ${checked} files checked, ${findings.length} naming another module's schema`
  )
  return findings.length === 0 ? 0 : 1
}

process.exit(main())
