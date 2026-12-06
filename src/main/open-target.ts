/*
 * Checks a path before the app opens it in an editor or with the system default app (openInEditor). The renderer
 * builds these paths from a project folder and a file name that can come from a repository (an audit findings file)
 * or from an agent's answer, so the path must be absolute, must not climb out with `..` segments, and must exist.
 * With no editor chosen the system opens the file, which runs a program or a launcher, so an executable type
 * (`.exe`, `.bat`, `.cmd`, `.ps1`, `.app`, `.desktop`, `.sh`, …) is refused there; an editor only shows its text.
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
    'pkg'
  ].map((ext) => `.${ext}`)
)

export function openTarget(target: unknown, systemOpen: boolean): string {
  if (typeof target !== 'string' || !target.trim()) throw new Error('Brak ścieżki do otwarcia.')
  if (!path.isAbsolute(target)) throw new Error('Otworzyć można tylko pełną ścieżkę pliku.')
  if (target.split(/[\\/]+/).includes('..')) throw new Error('Ścieżka nie może wychodzić poza folder przez „..”.')
  const full = path.normalize(target)
  if (!fs.existsSync(full)) throw new Error('Nie ma takiego pliku do otwarcia.')
  if (systemOpen && RUNS.has(path.extname(full).toLowerCase()))
    throw new Error('Ten plik uruchamia program, więc aplikacja go nie otwiera. Wybierz edytor w Ustawieniach.')
  return full
}
