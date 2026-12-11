/*
 * Checks a path before the app opens it in an editor or with the system default app (openInEditor). The renderer
 * builds these paths from a project folder and a file name that can come from a repository (an audit findings file)
 * or from an agent's answer, so the path must be absolute, must not climb out with `..` segments, and must exist.
 * With no editor chosen the system opens the file, which runs a program or a launcher, so an executable type
 * (`.exe`, `.bat`, `.cmd`, `.ps1`, `.app`, `.desktop`, `.sh`, a macOS `.terminal` or `.workflow`, a Windows
 * `.appref-ms` or `.settingcontent-ms`, a disk image, …) is refused there, and so is, outside Windows, a file with an
 * execute bit, which macOS runs in Terminal whatever its name. Both checks read the real file behind a symbolic link.
 * An editor only shows the text, so it may open any of them.
 */
import fs from 'node:fs'
import path from 'node:path'

const RUNS = new Set(
  [
    'exe',
    'com',
    'bat',
    'cmd',
    'msi',
    'msc',
    'ps1',
    'psm1',
    'vbs',
    'vbe',
    'js',
    'jse',
    'wsf',
    'wsh',
    'scr',
    'pif',
    'cpl',
    'hta',
    'lnk',
    'url',
    'reg',
    'jar',
    'app',
    'command',
    'tool',
    'desktop',
    'sh',
    'appimage',
    'run',
    'pkg',
    'mpkg',
    'terminal',
    'workflow',
    'action',
    'prefpane',
    'fileloc',
    'webloc',
    'inetloc',
    'py',
    'pyw',
    'pl',
    'rb',
    'bash',
    'zsh',
    'ksh',
    'csh',
    'fish',
    'appref-ms',
    'application',
    'settingcontent-ms',
    'library-ms',
    'search-ms',
    'scf',
    'inf',
    'msp',
    'mst',
    'ws',
    'gadget',
    'xbap',
    'xll',
    'chm',
    'diagcab',
    'ps1xml',
    'psc1',
    'msh',
    'msh1',
    'msh2',
    'mshxml',
    'appx',
    'appxbundle',
    'msix',
    'msixbundle',
    'appinstaller',
    'iso',
    'img',
    'vhd',
    'vhdx',
    'dmg',
    'jnlp',
    'deb',
    'rpm',
    'snap',
    'flatpakref'
  ].map((ext) => `.${ext}`)
)

function runsProgram(full: string, platform: NodeJS.Platform): boolean {
  const real = fs.realpathSync(full)
  if (RUNS.has(path.extname(full).toLowerCase()) || RUNS.has(path.extname(real).toLowerCase())) return true
  if (platform === 'win32') return false
  const info = fs.statSync(real)
  return info.isFile() && (info.mode & 0o111) !== 0
}

export function openTarget(target: unknown, systemOpen: boolean, platform: NodeJS.Platform = process.platform): string {
  if (typeof target !== 'string' || !target.trim()) throw new Error('Brak ścieżki do otwarcia.')
  if (!path.isAbsolute(target)) throw new Error('Otworzyć można tylko pełną ścieżkę pliku.')
  if (target.split(/[\\/]+/).includes('..')) throw new Error('Ścieżka nie może wychodzić poza folder przez „..”.')
  const full = path.normalize(target)
  if (!fs.existsSync(full)) throw new Error('Nie ma takiego pliku do otwarcia.')
  if (systemOpen && runsProgram(full, platform))
    throw new Error('Ten plik uruchamia program, więc aplikacja go nie otwiera. Wybierz edytor w Ustawieniach.')
  return full
}
