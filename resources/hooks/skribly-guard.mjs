/*
 * The pre-tool hook that Skribly Agent installs for Claude Code when the agent guard is on. Claude Code runs it before
 * every tool call and sends the call as JSON on standard input. For a Bash command that guard-classify.mjs finds
 * dangerous it prints an "ask" decision, so the person is asked. It also reads the automation levels that Skribly puts
 * in SKRIBLY_AUTOMATION (for example `commit=ask,push=never,merge=auto`): a git commit, push or merge, or `gh pr merge`,
 * is denied at "never" and asked at "ask"; a command that cannot be read safely (an unknown name, a git alias, too deep a nesting) is asked about once any level is set; a project without the variable gets no decision. For everything else it
 * prints nothing. A command longer than 65536 characters is asked about without being classified (the patterns
 * are not meant for such input and a synchronous scan cannot be interrupted by the timer). Any error, a
 * missing field or unreadable input ends with no output and exit code 0, which means "no decision", never "allow".
 */
import { classifyCommand, classifyGitAction } from './guard-classify.mjs'

const MAX_COMMAND_LENGTH = 65536

const REASONS = {
  delete: 'deletes files',
  'git-discard': 'discards changes in git',
  history: 'rewrites or deletes git history',
  database: 'wipes a database',
  containers: 'removes containers, images, volumes or cluster objects',
  kill: 'kills processes',
  publish: 'publishes a package or release',
  sudo: 'runs with elevated rights or changes permissions recursively',
  'pipe-shell': 'pipes a downloaded script into a shell',
  'script-delete': 'deletes files from inside a script',
  indirect: 'runs a command that is only known when it runs'
}

const chunks = []
const timer = setTimeout(() => {
  if (/(?:^|,)\w+=(?:never|ask)(?:,|$)/.test(String(process.env.SKRIBLY_AUTOMATION || ''))) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason:
            'Skribly automation level of this project: the command could not be checked in time, so it asks.'
        }
      })
    )
  }
  process.exit(0)
}, 5000)
process.stdin.on('data', (c) => chunks.push(c))
process.stdin.on('error', () => process.exit(0))
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (input.tool_name !== 'Bash') return
    const command = String(input.tool_input?.command ?? '')
    if (command.length > MAX_COMMAND_LENGTH) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'ask',
            permissionDecisionReason: `Skribly guard: the command is longer than ${MAX_COMMAND_LENGTH} characters and cannot be checked in time, so it asks.`
          }
        })
      )
      return
    }
    const levels = Object.fromEntries(
      String(process.env.SKRIBLY_AUTOMATION || '')
        .split(',')
        .map((p) => p.split('='))
    )
    const acts = classifyGitAction(command)
    const strict = Object.values(levels).some((l) => l === 'never' || l === 'ask')
    const never = acts.find((a) => levels[a] === 'never')
    const ask = acts.find((a) => levels[a] === 'ask') || (acts.includes('unknown') && strict ? 'git' : undefined)
    if (never || ask) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: never ? 'deny' : 'ask',
            permissionDecisionReason: `Skribly automation level of this project: ${
              ask === 'git' && !never
                ? 'this command may run git commit, push or merge and cannot be read safely, so it asks.'
                : `git ${never || ask} is set to "${never ? 'never' : 'ask first'}".`
            }`
          }
        })
      )
      return
    }
    const group = classifyCommand(command)
    if (!group) return
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: `Skribly guard: this command ${REASONS[group] || 'is dangerous'}.`
        }
      })
    )
  } catch {
    return
  } finally {
    clearTimeout(timer)
  }
})
