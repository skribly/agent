/*
 * The shape of a command and of an agent's question: the only form in which they leave the computer in the work record.
 * It is an allow list, because a credential can stand anywhere in a command (`-pX`, `-p X`, `--password X`,
 * `-u user:X`, `NAME=X`, an address with a password, a here-document) and no list of patterns finds them all.
 *
 * - `commandShape` keeps the names of the programs below, the subcommands listed for them, names of options without their
 *   values, and the signs that join commands. Everything else, an unknown program too, becomes an ellipsis. A word that
 *   follows an option is taken for its value, so it goes even when it is also a known subcommand.
 * - `questionShape` keeps the plain words the prompts of the agents are made of. A quoted part, and any other word such as
 *   the name of a file, becomes an ellipsis.
 */
const GAP = '…'
const MAX_WORDS = 2

const list = (words: string): string[] => words.split(' ')

const SCRIPTS =
  'test tests lint typecheck types build check dev start serve preview format fmt fix unit e2e integration coverage watch ci all clean verify'
const PACKAGES = `${SCRIPTS} run exec install i add remove uninstall update upgrade audit outdated publish pack version init link login logout`
const GIT =
  'add am apply bisect blame branch checkout cherry-pick clean clone commit config describe diff fetch grep init log ls-files merge mv pull push rebase reflog remote reset restore revert rev-parse rm show stash status submodule switch tag worktree list pop drop prune'
const CONTAINERS =
  'build buildx compose config cp create down exec images inspect kill login logout logs network prune ps pull push restart rm rmi run start stop tag up volume'

const WORDS: Record<string, string> = {
  npm: PACKAGES,
  pnpm: PACKAGES,
  yarn: PACKAGES,
  bun: PACKAGES,
  make: SCRIPTS,
  just: SCRIPTS,
  git: GIT,
  gh: 'api auth browse checkout checks close comment create diff edit issue list login merge pr ready release repo reopen review run status view watch workflow',
  docker: CONTAINERS,
  podman: CONTAINERS,
  'docker-compose': CONTAINERS,
  kubectl: 'apply create delete describe diff exec get logs rollout scale',
  cargo: 'add bench build check clean clippy doc fetch fmt install publish run test update',
  go: 'build clean fmt generate get install list mod run test tidy vet',
  dart: 'analyze compile fix format pub get run test',
  flutter: 'analyze build clean doctor pub get run test',
  dotnet: 'add build clean format publish restore run test',
  composer: 'audit dump-autoload install remove require test update validate',
  pip: 'check download freeze install list show uninstall',
  pip3: 'check download freeze install list show uninstall',
  poetry: 'add build check install lock publish remove run show update',
  uv: 'add build lock pip publish remove run sync',
  brew: 'cleanup info install list search uninstall update upgrade',
  apt: 'install list remove search update upgrade',
  'apt-get': 'install remove update upgrade',
  terraform: 'apply destroy fmt init plan validate',
  systemctl: 'disable enable reload restart start status stop',
  prisma: 'db deploy dev format generate migrate push validate',
  vitest: 'run watch',
  playwright: 'install test'
}

const ALONE =
  'awk base64 basename biome black cat cd chmod chown cmake code cp curl cut date df diff dig dirname du echo eslint exit export false find gradle grep gunzip gzip head hostname java javac jest jq kill ln ls mkdir mktemp mongosh more mv mvn mypy mysql mysqldump nc next nginx node openssl oxlint patch perl php phpstan phpunit ping pkill prettier printf ps psql pwd pytest python python3 redis-cli rg rm rmdir rsync ruby ruff scp sed set sleep sort source sqlite3 ssh stat tail tar tee test touch tr tree true tsc tsx uname uniq unset unzip vite wc wget which zip'
const WRAPPERS = new Set(list('bunx command env nice nohup npx sudo time uvx xargs'))

const PROGRAMS = new Map<string, ReadonlySet<string>>([
  ...list(ALONE).map((name): [string, ReadonlySet<string>] => [name, new Set()]),
  ...Object.entries(WORDS).map(([name, words]): [string, ReadonlySet<string>] => [name, new Set(list(words))])
])

const TOKEN =
  /(?<space>[^\S\n]+)|(?<line>\n)|(?<both>2>&1)|(?<into>[012]?[<>]{1,3}&?)|(?<join>&&|\|\||[;|&()])|(?<word>(?:[^\s;|&()<>"'`\\]|\\[\s\S]|"(?:[^"\\]|\\[\s\S])*"|'[^']*'|`[^`]*`)+)|(?<open>[\s\S])/gy
const LONG = /^(--(?:[a-z]{2,20}(?:-[a-z]{2,20}){0,3})?)(=[\s\S]*)?$/
const SHORT = new Set(list('-am -al -la -lah -rf -fr -rn -it -xzf -czf -xvf -sS -fsSL -aux -ef'))

const isKnown = (word: string, known: ReadonlySet<string>): boolean => word.split(':').every((part) => known.has(part))

function option(word: string): string | undefined {
  const long = LONG.exec(word)
  if (long) return long[2] ? `${long[1]}=${GAP}` : long[1]
  return /^-[A-Za-z]$/.test(word) || SHORT.has(word) ? word : undefined
}

function wordReader(): (word: string) => string {
  let known: ReadonlySet<string> | undefined
  let words = MAX_WORDS
  let isValue = false
  return (word) => {
    const named = option(word)
    if (named) {
      isValue = named !== '--' && !named.endsWith(GAP)
      return named
    }
    if (isValue || !words) {
      isValue = false
      if (known) words = 0
      return GAP
    }
    if (known) {
      const keep = isKnown(word, known)
      words = keep ? words - 1 : 0
      return keep ? word : GAP
    }
    if (/^[A-Za-z_]\w*=/.test(word)) return GAP
    const name = word.replace(/^[\w./~-]*\//, '').replace(/\.exe$/i, '')
    if (WRAPPERS.has(name)) return name
    known = PROGRAMS.get(name)
    if (!known) words = 0
    return known ? name : GAP
  }
}

const tidy = (row: string): string => row.trim().replace(/ ;/g, ';').replace(/\( /g, '(').replace(/ \)/g, ')')

export function commandShape(command: string): string {
  const out: string[] = []
  const put = (part: string): void => {
    if (part !== GAP || out.at(-1) !== GAP) out.push(part)
  }
  let read = wordReader()
  let isTarget = false
  for (const { groups = {} } of command.matchAll(TOKEN)) {
    if (groups.open) {
      put(GAP)
      break
    }
    const sign = groups.line ?? groups.join
    if (sign) {
      put(sign)
      read = wordReader()
      isTarget = false
    } else if (groups.both) put(groups.both)
    else if (groups.into) {
      put(groups.into)
      isTarget = true
    } else if (groups.word) {
      put(isTarget ? GAP : read(groups.word))
      isTarget = false
    }
  }
  const rows = out.join(' ').split('\n').map(tidy)
  return rows.filter((row, i) => row && (row !== GAP || rows[i - 1] !== GAP)).join('\n')
}

const ASKING = new Set(
  list(
    'a access add again agent all allow an and any apply approve attempt change changes chat command commands commit content create delete directory do drop edit edits errors execute execution fetch file files fix folder following for from in install is it lint like make more new of ok on once open or output outside page permission proceed read repo repository run running search session shell task tests that the these this to tool update url use want web with would write yes no you'
  )
)

const withoutQuestionMarks = (word: string): string => {
  let end = word.length
  while (end > 0 && '?:,.'.includes(word.charAt(end - 1))) end -= 1
  return word.slice(0, end)
}

export function questionShape(question: string): string {
  return question
    .replace(/"[^"]*"|'[^']*'|`[^`]*`|«[^»]*»|“[^”]*”/g, GAP)
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const plain = withoutQuestionMarks(word)
      return ASKING.has(plain.toLowerCase()) ? word : GAP + word.slice(plain.length)
    })
    .join(' ')
    .replace(/(?:…[:,.]* )+…/g, GAP)
}
