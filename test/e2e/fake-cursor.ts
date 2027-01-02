/*
 * Lays out a script as the Cursor CLI in a folder that a test puts on PATH. On Windows it has the shape of the real one:
 * a cursor-agent.cmd that would go through PowerShell, beside a `versions` folder with a node.exe and an index.js.
 */
import fs from 'node:fs'
import path from 'node:path'

export function installCursor(dir: string, script: string): void {
  if (process.platform !== 'win32') {
    fs.writeFileSync(path.join(dir, 'index.js'), script)
    const start = `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/index.js" "$@"\n`
    fs.writeFileSync(path.join(dir, 'cursor-agent'), start, { mode: 0o755 })
    return
  }
  const release = path.join(dir, 'versions', '2026.11.30-abc')
  fs.mkdirSync(release, { recursive: true })
  fs.copyFileSync(process.execPath, path.join(release, 'node.exe'))
  fs.writeFileSync(path.join(release, 'index.js'), script)
  fs.writeFileSync(
    path.join(dir, 'cursor-agent.cmd'),
    '@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0cursor-agent.ps1" %*\r\n'
  )
}
