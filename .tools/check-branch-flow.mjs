/*
 * check-branch-flow.mjs: the branch model check. Fails when a commit that
 * is new on main in the range <before>..<after> is neither a merge nor reachable
 * from develop. A fast-forward of main to develop passes, because every new
 * commit is reachable from develop; a direct commit on main fails. Used by the
 * branch-flow workflow on every push to main and by the pre-push hook.
 * Usage: node .tools/check-branch-flow.mjs <before> <after> [--develop <ref>]...
 * Zero dependencies, Node 26.
 */
import { execFileSync } from 'node:child_process'

const HELP = `check-branch-flow.mjs: fail on a commit new on main that is neither a merge nor in develop.

Usage: node .tools/check-branch-flow.mjs <before> <after> [--develop <ref>]...

  before          the commit main pointed at before the push (all zeros for a new branch)
  after           the commit main points at after the push
  --develop <ref> a ref or commit that counts as develop; repeat it to give several
                  (default: origin/develop)
  --help          print this text

A commit passes when it is a merge commit or reachable from develop. Exit code 0 when all
pass, 1 when one fails or develop cannot be found, 2 on a usage error.
`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)
const isZero = (sha) => /^0+$/.test(sha)

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function exists(ref) {
  try {
    git(['rev-parse', '--verify', '-q', `${ref}^{commit}`])
    return true
  } catch {
    return false
  }
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  const positional = []
  const develop = []
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--develop') {
      const value = argv[i + 1]
      if (!value) {
        err('check-branch-flow: --develop needs a ref')
        return 2
      }
      develop.push(value)
      i += 1
    } else if (argv[i].startsWith('--')) {
      err(`check-branch-flow: unknown option ${argv[i]}`)
      return 2
    } else positional.push(argv[i])
  }
  if (positional.length !== 2) {
    err('check-branch-flow: give <before> and <after>; see --help')
    return 2
  }
  const [before, after] = positional
  if (isZero(after)) {
    out('check-branch-flow: main is deleted by this push, nothing to check')
    return 0
  }
  const wanted = develop.length > 0 ? develop : ['origin/develop']
  const found = wanted.filter(exists)
  if (found.length === 0) {
    out(`check-branch-flow: develop not found (looked for ${wanted.join(', ')}); push develop first, or fetch it`)
    return 1
  }
  if (!exists(after)) {
    out(`check-branch-flow: commit ${after} is not in this clone`)
    return 1
  }
  if (!isZero(before) && !exists(before)) {
    out(`check-branch-flow: commit ${before} is not in this clone; fetch the full history`)
    return 1
  }
  const range = isZero(before) ? [after] : [`${before}..${after}`]
  const listing = git(['rev-list', '--no-merges', '--reverse', ...range, '--not', ...found])
    .split('\n')
    .filter(Boolean)
  for (const sha of listing) {
    const subject = git(['log', '-1', '--format=%s', sha]).trim()
    out(`not allowed on main: ${sha.slice(0, 10)} ${subject}`)
  }
  if (listing.length > 0) {
    out(
      `check-branch-flow: ${listing.length} commit(s) on main are neither a merge nor reachable from develop; commit on develop, then merge develop into main`
    )
    return 1
  }
  out('check-branch-flow: every new commit on main is a merge or reachable from develop')
  return 0
}

process.exit(main(process.argv.slice(2)))
