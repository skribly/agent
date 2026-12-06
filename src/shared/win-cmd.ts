/*
 * Runs a Windows batch file (`.cmd` or `.bat`, such as the npm shims of `claude`, `codex` or `code`) without handing
 * the arguments to cmd.exe as they are. Node can start a batch file only through cmd.exe, and `shell: true` only joins
 * the arguments with spaces, so `&`, `|`, `>`, `%` or `"` in a prompt, a branch name or a path would run as commands.
 * cmdInvocation builds `cmd.exe /d /s /c "<line>"` with every metacharacter escaped by `^` and every argument quoted
 * the way the C runtime reads it (the rules of cross-spawn), to be spawned with windowsVerbatimArguments. An argument
 * with a line break is refused, since cmd.exe ends the command there whatever the quoting.
 * npmShimScript reads the script an npm shim (made by cmd-shim) starts with node, so the caller can start node with
 * that script directly: no cmd.exe at all, and an argument with a line break (a multi-line prompt) arrives whole.
 */

const META = /([()\][%!^"`<>&|;, *?])/g

export const isBatchFile = (file: string): boolean => /\.(cmd|bat)$/i.test(file)

export function escapeCommand(file: string): string {
  return file.replace(META, '^$1')
}

export function escapeArgument(arg: string, doubleEscape = false): string {
  if (/[\r\n]/.test(arg)) throw new Error('Argument polecenia nie może zawierać znaku nowej linii.')
  let quoted = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')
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
