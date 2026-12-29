/*
 * Reads the on-screen text of a window snapshot with the system's own text recognition (ADR 0006, step 2), with no OCR
 * library added. macOS uses the Vision framework through resources/ocr/macos-vision.swift, run by the swift interpreter
 * of the Xcode Command Line Tools when it is installed; Windows uses Windows.Media.Ocr through
 * resources/ocr/windows-ocr.ps1, run by Windows PowerShell 5.1 from its absolute path under %SystemRoot%; Linux has no
 * system OCR, so it uses the person's tesseract only when it is on the PATH. A program is looked for only in absolute
 * PATH folders, so a file planted in the working folder is never run. The programs run without a shell, with a time
 * limit and an output cap. On macOS /usr/bin/swift is only a stub that opens the system's "install the command line
 * developer tools" dialog when the tools are missing, so swift is used only when the developer tools are installed
 * (/Library/Developer/CommandLineTools or a folder chosen with xcode-select). When no engine is there or it fails, the
 * snapshot is attached without text and the reason is returned in plain words. A recognised line that looks like a
 * secret (a key, a token, a password assignment) is replaced with a mask in the text file; the image itself is not
 * changed. The text stays on this computer like the snapshot.
 */
import fs from 'node:fs'
import path from 'node:path'
import { maskText } from '@shared/transfer'
import { run } from '../env'

export type TextEngine = 'macos-vision' | 'windows-ocr' | 'tesseract'
export type TextStatus = 'ok' | 'empty' | 'unavailable' | 'failed'

export interface WindowText {
  status: TextStatus
  text: string
  engine?: TextEngine
  message?: string
}

export interface TextRun {
  code: number
  stdout: string
  stderr: string
}

export interface TextDeps {
  platform: NodeJS.Platform
  resourcesDir: string
  find?: (command: string) => string | undefined
  run?: (file: string, args: string[]) => Promise<TextRun>
  systemRoot?: string
  developerTools?: () => boolean
  translate?: (text: string) => string
}

export const DEVELOPER_TOOLS = ['/Library/Developer/CommandLineTools/usr/bin/swift', '/var/db/xcode_select_link']

export const macDeveloperTools = (): boolean => DEVELOPER_TOOLS.some((p) => fs.existsSync(p))

const NO_ENGINE =
  'Na tym komputerze nie ma rozpoznawania tekstu: na macOS potrzebne są narzędzia wiersza poleceń Xcode (swift), na Windowsie zainstalowany język OCR, na Linuksie tesseract. Zrzut okna dołączono bez tekstu.'
const NO_TEXT = 'Rozpoznawanie tekstu nie znalazło tekstu na tym oknie.'
const FAILED = 'Nie udało się odczytać tekstu z tego okna. Zrzut okna dołączono bez tekstu.'

export function findAbsolute(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform
): string | undefined {
  const exts =
    platform === 'win32' ? (env.PATHEXT || '.EXE;.COM').split(';').filter((e) => /\.(exe|com)$/i.test(e)) : ['']
  for (const dir of (env.PATH || '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext.toLowerCase())
      try {
        if (fs.statSync(candidate).isFile()) return candidate
      } catch {}
    }
  }
  return undefined
}

export function windowsPowerShell(systemRoot = process.env.SystemRoot || 'C:\\Windows'): string {
  return path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

export interface EngineCall {
  engine: TextEngine
  file: string
  args: string[]
}

export function engineCall(deps: TextDeps, image: string): EngineCall | undefined {
  const find = deps.find ?? ((command: string) => findAbsolute(command, process.env, deps.platform))
  if (deps.platform === 'darwin') {
    if (!(deps.developerTools ?? macDeveloperTools)()) return undefined
    const swift = find('swift')
    const script = path.join(deps.resourcesDir, 'ocr', 'macos-vision.swift')
    return swift && fs.existsSync(script) ? { engine: 'macos-vision', file: swift, args: [script, image] } : undefined
  }
  if (deps.platform === 'win32') {
    const shell = windowsPowerShell(deps.systemRoot)
    const script = path.join(deps.resourcesDir, 'ocr', 'windows-ocr.ps1')
    return fs.existsSync(script)
      ? {
          engine: 'windows-ocr',
          file: shell,
          args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, image]
        }
      : undefined
  }
  if (deps.platform === 'linux') {
    const tesseract = find('tesseract')
    return tesseract ? { engine: 'tesseract', file: tesseract, args: [image, 'stdout'] } : undefined
  }
  return undefined
}

const withoutFinalSpaces = (line: string): string => {
  let end = line.length
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1
  return line.slice(0, end)
}

export function cleanText(stdout: string): string {
  return stdout
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => maskText(withoutFinalSpaces(line)))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function readWindowText(deps: TextDeps, image: string): Promise<WindowText> {
  const t = deps.translate ?? ((text: string) => text)
  const call = engineCall(deps, image)
  if (!call) return { status: 'unavailable', text: '', message: t(NO_ENGINE) }
  const runner =
    deps.run ?? ((file: string, args: string[]) => run(file, args, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }))
  let result: TextRun
  try {
    result = await runner(call.file, call.args)
  } catch {
    return { status: 'failed', text: '', engine: call.engine, message: t(FAILED) }
  }
  if (result.code !== 0) {
    const unavailable = result.code === 3 || /no-ocr-language/.test(result.stderr)
    return {
      status: unavailable ? 'unavailable' : 'failed',
      text: '',
      engine: call.engine,
      message: t(unavailable ? NO_ENGINE : FAILED)
    }
  }
  const text = cleanText(result.stdout)
  if (!text) return { status: 'empty', text: '', engine: call.engine, message: t(NO_TEXT) }
  return { status: 'ok', text, engine: call.engine }
}
