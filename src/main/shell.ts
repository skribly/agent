/*
 * The shell that runs a command line a person wrote (the setup of a worktree, the check script of a schedule): the
 * person's own shell, or `cmd.exe` on Windows. Returned as a program and its arguments for `run()` of env.ts.
 */
export const shellOf = (command: string): [string, string[]] =>
  process.platform === 'win32'
    ? ['cmd.exe', ['/d', '/s', '/c', command]]
    : [process.env.SHELL || '/bin/sh', ['-c', command]]
