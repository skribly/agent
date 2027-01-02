/*
 * Runs a Windows batch file (`.cmd` or `.bat`, such as the npm shims of `claude`, `codex` or `code`) without handing
 * the arguments to cmd.exe as they are. Node can start a batch file only through cmd.exe, and `shell: true` only joins
 * the arguments with spaces, so `&`, `|`, `>`, `%` or `"` in a prompt, a branch name or a path would run as commands.
 * cmdInvocation builds `cmd.exe /d /s /c "<line>"` with every metacharacter escaped by `^` and every argument quoted
 * the way the C runtime reads it (the rules of cross-spawn), to be spawned with windowsVerbatimArguments. An argument
 * with a line break is refused, since cmd.exe ends the command there whatever the quoting.
 * npmShimScript reads the script an npm shim (made by cmd-shim) starts with node, so the caller can start node with
 * that script directly: no cmd.exe at all, and an argument with a line break (a multi-line prompt) arrives whole.
 * exeShimTarget reads the program of a shim that only starts one `.exe` with the arguments it got (the shims pnpm,
 * Bun and Scoop write): a shim whose lines are only `@echo off`, `setlocal`, `rem` or `::` and one
 * `"<program>.exe" %*` line. The caller starts that program directly, so a multi-line argument arrives whole there too.
 * startsCursorScript knows the launcher of the Cursor CLI, a batch file that hands its arguments to PowerShell, and
 * cursorReleases lists the folders of its `versions` folder, newest first, without a half-finished update. The caller
 * starts the node.exe of the newest one, as the launcher does.
 * stdinPromptArgs moves a headless prompt out of the arguments for the agents that read it from standard input: Claude
 * Code takes the prompt from stdin when `-p` is last and has no value, and `codex exec` reads stdin when the prompt is
 * `-`. It returns undefined for another agent or when the prompt is not where expected, so the caller keeps the
 * arguments as they are.
 */

const META = /([()\][%!^"`<>&|;, *?])/g

export const isBatchFile = (file: string): boolean => /\.(cmd|bat)$/i.test(file)

export function escapeCommand(file: string): string {
  return file.replace(META, '^$1')
}

export function escapeArgument(arg: string, doubleEscape = false): string {
  if (/[\r\n]/.test(arg)) throw new Error('Argument polecenia nie może zawierać znaku nowej linii.')
  const parts: string[] = []
  let copied = 0
  let slashes = 0
  for (let at = 0; at < arg.length; at += 1) {
    const ch = arg[at]
    if (ch === '\\') {
      slashes += 1
    } else {
      if (ch === '"') {
        parts.push(arg.slice(copied, at), '\\'.repeat(slashes), '\\"')
        copied = at + 1
      }
      slashes = 0
    }
  }
  parts.push(arg.slice(copied), '\\'.repeat(slashes))
  let quoted = parts.join('')
  quoted = `"${quoted}"`.replace(META, '^$1')
  return doubleEscape ? quoted.replace(META, '^$1') : quoted
}

export function cmdInvocation(
  file: string,
  args: readonly string[],
  comspec = 'cmd.exe'
): { file: string; args: string[]; windowsVerbatimArguments: true } {
  const shim = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i.test(file)
  const line = [escapeCommand(file), ...args.map((a) => escapeArgument(a, shim))].join(' ')
  return { file: comspec, args: ['/d', '/s', '/c', `"${line}"`], windowsVerbatimArguments: true }
}

const SHIM_SCRIPT = /"%(?:~dp0|dp0%)\\([^"%\r\n]+?\.[cm]?js)"\s+%\*/i

export const npmShimScript = (text: string): string | undefined => SHIM_SCRIPT.exec(text)?.[1]

export const startsCursorScript = (text: string): boolean => /cursor-agent\.ps1/i.test(text)

export const cursorReleases = (names: readonly string[]): string[] =>
  names
    .filter((name) => /^\d/.test(name) && !/\.(?:new|previous)$/i.test(name))
    .toSorted((a, b) => b.localeCompare(a, 'en', { numeric: true }))

const EXE_SHIM = /^(?:@\s*)?"([^"\r\n]+\.exe)"\s+(?:%\*|%1\s+%2\s+%3\s+%4\s+%5\s+%6\s+%7\s+%8\s+%9)$/i
const SHIM_NOISE = /^(?:@?echo\s+off|@?setlocal(?:\s.*)?|@?endlocal|rem(?:\s.*)?|::.*|@?chcp\s+\d+(?:\s*>\s*nul)?)$/i

export function exeShimTarget(text: string): string | undefined {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !SHIM_NOISE.test(line))
  if (lines.length !== 1) return undefined
  return EXE_SHIM.exec(lines[0])?.[1]
}

export function stdinPromptArgs(agent: string, args: readonly string[], prompt: string): string[] | undefined {
  if (!prompt || !args.includes(prompt)) return undefined
  if (agent === 'claude') {
    const at = args.indexOf('-p')
    if (at < 0 || args[at + 1] !== prompt) return undefined
    return [...args.slice(0, at), ...args.slice(at + 2), '-p']
  }
  if (agent === 'codex' && args.at(-1) === prompt) return [...args.slice(0, -1), '-']
  return undefined
}
