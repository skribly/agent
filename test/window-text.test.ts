/*
 * Window capture, step 2 of ADR 0006: the on-screen text of a window snapshot read with the system's text recognition.
 * The engine is chosen per system (macOS Vision through the swift interpreter, Windows.Media.Ocr through Windows
 * PowerShell, tesseract on Linux when installed), programs are looked for only in absolute PATH folders, and the output
 * is cleaned. The runner is a fake, so no real OCR runs; the snapshot gets a text file next to it only when text was read.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { captureWindow, type CaptureSource } from '../src/main/services/window-capture'
import { cleanText, engineCall, findAbsolute, readWindowText, type TextRun } from '../src/main/services/window-text'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'window-text-'))
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
const resources = path.resolve(__dirname, '../resources')
const image = (png: string) => ({ isEmpty: () => false, toPNG: () => Buffer.from(png) })

const runner = (result: TextRun, calls: Array<[string, string[]]> = []) => {
  return async (file: string, args: string[]) => {
    calls.push([file, args])
    return result
  }
}

describe('engineCall', () => {
  it('uses the swift interpreter with the Vision script on macOS', () => {
    const call = engineCall(
      { platform: 'darwin', resourcesDir: resources, find: () => '/usr/bin/swift', developerTools: () => true },
      '/tmp/a.png'
    )
    expect(call).toEqual({
      engine: 'macos-vision',
      file: '/usr/bin/swift',
      args: [path.join(resources, 'ocr', 'macos-vision.swift'), '/tmp/a.png']
    })
    expect(
      engineCall(
        { platform: 'darwin', resourcesDir: resources, find: () => undefined, developerTools: () => true },
        '/tmp/a.png'
      )
    ).toBeUndefined()
  })

  it('never runs the macOS swift stub when the developer tools are missing, so no install dialog opens', async () => {
    const calls: Array<[string, string[]]> = []
    const deps = {
      platform: 'darwin' as const,
      resourcesDir: resources,
      find: () => '/usr/bin/swift',
      developerTools: () => false,
      run: runner({ code: 0, stdout: 'x', stderr: '' }, calls)
    }
    expect(engineCall(deps, '/tmp/a.png')).toBeUndefined()
    expect((await readWindowText(deps, '/tmp/a.png')).status).toBe('unavailable')
    expect(calls).toEqual([])
  })

  it('masks a recognised line that looks like a secret and keeps the others', () => {
    const key = ['sk', 'ant', 'api03', 'x'.repeat(40)].join('-')
    const text = cleanText(`Settings\nAPI_KEY=${key}\nSave`)
    expect(text.split('\n')).toEqual(['Settings', '••••••', 'Save'])
    expect(text).not.toContain(key)
  })

  it('uses Windows PowerShell with the OCR script on Windows', () => {
    const call = engineCall(
      { platform: 'win32', resourcesDir: resources, systemRoot: 'D:\\Windows', find: () => undefined },
      'C:\\a.png'
    )
    expect(call?.engine).toBe('windows-ocr')
    expect(call?.file).toBe('D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(call?.args.slice(-2)).toEqual([path.join(resources, 'ocr', 'windows-ocr.ps1'), 'C:\\a.png'])
  })

  it('uses tesseract on Linux only when it is installed', () => {
    expect(
      engineCall({ platform: 'linux', resourcesDir: resources, find: () => '/usr/bin/tesseract' }, 'a.png')
    ).toEqual({
      engine: 'tesseract',
      file: '/usr/bin/tesseract',
      args: ['a.png', 'stdout']
    })
    expect(engineCall({ platform: 'linux', resourcesDir: resources, find: () => undefined }, 'a.png')).toBeUndefined()
  })
})

describe('findAbsolute', () => {
  it('skips relative PATH folders', () => {
    const bin = path.join(dir, 'bin')
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(path.join(bin, 'tesseract'), '')
    fs.writeFileSync(path.join(dir, 'tesseract'), '')
    expect(findAbsolute('tesseract', { PATH: `.${path.delimiter}${bin}` }, 'linux')).toBe(path.join(bin, 'tesseract'))
    expect(findAbsolute('tesseract', { PATH: '.' }, 'linux')).toBeUndefined()
  })
})

describe('readWindowText', () => {
  const linux = { platform: 'linux' as const, resourcesDir: resources, find: () => '/usr/bin/tesseract' }

  it('returns the cleaned text', async () => {
    const calls: Array<[string, string[]]> = []
    const read = await readWindowText(
      { ...linux, run: runner({ code: 0, stdout: '\uFEFFHello\r\nWorld  \r\n\r\n\r\n\r\nEnd\n', stderr: '' }, calls) },
      'a.png'
    )
    expect(read).toEqual({ status: 'ok', text: 'Hello\nWorld\n\nEnd', engine: 'tesseract' })
    expect(calls).toEqual([['/usr/bin/tesseract', ['a.png', 'stdout']]])
  })

  it('says when there is no engine, no text or a failure', async () => {
    const none = await readWindowText({ platform: 'linux', resourcesDir: resources, find: () => undefined }, 'a.png')
    expect(none.status).toBe('unavailable')
    expect(none.message).toMatch(/^Na tym komputerze nie ma rozpoznawania tekstu/)
    const empty = await readWindowText({ ...linux, run: runner({ code: 0, stdout: '\n \n', stderr: '' }) }, 'a.png')
    expect(empty.status).toBe('empty')
    const noLang = await readWindowText(
      { ...linux, run: runner({ code: 3, stdout: '', stderr: 'no-ocr-language' }) },
      'a.png'
    )
    expect(noLang.status).toBe('unavailable')
    const failed = await readWindowText({ ...linux, run: runner({ code: 1, stdout: '', stderr: 'boom' }) }, 'a.png')
    expect(failed.status).toBe('failed')
  })

  it('cleans line ends and blank runs', () => {
    expect(cleanText('a \r\nb\r\n')).toBe('a\nb')
  })
})

describe('captureWindow with text', () => {
  const windows: CaptureSource[] = [{ id: 'window:1:0', name: 'Terminal', thumbnail: image('png') }]
  const capturer = { getSources: async () => windows }

  it('writes the text next to the snapshot and returns both files', async () => {
    const saved = await captureWindow(
      {
        capturer,
        platform: 'linux',
        attachmentsDir: () => path.join(dir, 'att'),
        text: {
          resourcesDir: resources,
          find: () => '/usr/bin/tesseract',
          run: runner({ code: 0, stdout: 'ls -la\n', stderr: '' })
        }
      },
      'window:1:0'
    )
    expect(saved.text).toBe('ok')
    expect(saved.files).toHaveLength(2)
    expect(saved.files[1]).toBe(saved.files[0].replace(/\.png$/, '.txt'))
    expect(fs.readFileSync(saved.files[1], 'utf8')).toBe('ls -la\n')
  })

  it('attaches only the snapshot when no text was read', async () => {
    const saved = await captureWindow(
      {
        capturer,
        platform: 'linux',
        attachmentsDir: () => path.join(dir, 'att2'),
        text: { resourcesDir: resources, find: () => undefined }
      },
      'window:1:0'
    )
    expect(saved.files).toHaveLength(1)
    expect(saved.text).toBe('unavailable')
    expect(saved.message).toMatch(/bez tekstu/)
  })
})
