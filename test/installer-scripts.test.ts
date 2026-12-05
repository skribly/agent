/*
 * Tests of the installer scripts that keep an install, update and uninstall clean:
 * build/linux/after-remove.sh, the deb and rpm after-remove script, leaves the /usr/bin link and the AppArmor profile
 * alone on an upgrade (rpm "$1" >= 1, dpkg "upgrade") and removes the link on a removal; build/installer.nsh, the
 * NSIS uninstall hook, removes the command shims, the update cache with its installer copy and the link handlers only
 * on a real uninstall and compiles with the
 * makensis electron-builder downloads, when that one is on this machine (or MAKENSIS names one).
 * The scripts run against stubs in a temporary folder, so nothing outside it is touched.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const posix = process.platform !== 'win32'

function filled(): string {
  const options: Record<string, string> = {
    executable: 'skribly-agent',
    sanitizedProductName: 'Skribly Agent',
    productFilename: 'Skribly Agent'
  }
  return read('build/linux/after-remove.sh').replace(/\$\{([a-zA-Z]+)\}/g, (_, name: string) => {
    if (!(name in options)) throw new Error(`electron-builder does not define \${${name}}`)
    return options[name]
  })
}

function afterRemove(arg: string): string[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-remove-'))
  try {
    const log = path.join(dir, 'calls.log')
    fs.mkdirSync(path.join(dir, 'bin'))
    fs.writeFileSync(
      path.join(dir, 'bin', 'update-alternatives'),
      `#!/bin/sh\nprintf '%s|' "$@" >> '${log}'\necho >> '${log}'\n`,
      { mode: 0o755 }
    )
    fs.writeFileSync(path.join(dir, 'after-remove.sh'), filled(), { mode: 0o755 })
    execFileSync('bash', [path.join(dir, 'after-remove.sh'), arg], {
      env: { PATH: `${path.join(dir, 'bin')}:/usr/bin:/bin` }
    })
    return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

describe('the deb and rpm after-remove script', () => {
  it('is the one electron-builder.yml gives both packages', () => {
    const yml = read('electron-builder.yml')
    for (const target of ['deb', 'rpm']) {
      const block = new RegExp(`^${target}:\\n((?: {2}.+\\n)+)`, 'm').exec(yml)?.[1] ?? ''
      expect({ target, block }).toEqual({
        target,
        block: expect.stringContaining('afterRemove: build/linux/after-remove.sh')
      })
    }
    expect(() => filled()).not.toThrow()
  })

  it.runIf(posix)('keeps the command link on an upgrade', () => {
    for (const arg of ['1', '2', 'upgrade', 'failed-upgrade', 'abort-upgrade'])
      expect({ arg, calls: afterRemove(arg) }).toEqual({ arg, calls: [] })
  })

  it.runIf(posix)('removes the command link when the package is removed', () => {
    for (const arg of ['0', 'remove', 'purge'])
      expect({ arg, calls: afterRemove(arg) }).toEqual({
        arg,
        calls: ['--remove|skribly-agent|/opt/Skribly Agent/skribly-agent|']
      })
  })
})

function makensis(): { bin: string; dir: string } | undefined {
  if (process.env.MAKENSIS) return { bin: process.env.MAKENSIS, dir: path.dirname(path.dirname(process.env.MAKENSIS)) }
  const caches = [
    path.join(os.homedir(), 'Library', 'Caches', 'electron-builder'),
    path.join(os.homedir(), '.cache', 'electron-builder')
  ]
  const sub = process.platform === 'darwin' ? 'mac' : 'linux'
  for (const cache of caches) {
    if (!fs.existsSync(cache)) continue
    for (const version of fs.readdirSync(cache).filter((n) => n.startsWith('nsis-') && !n.includes('resources'))) {
      const root = path.join(cache, version)
      for (const inner of fs.readdirSync(root)) {
        const bin = path.join(root, inner, sub, 'makensis')
        if (fs.existsSync(bin)) return { bin, dir: path.join(root, inner) }
      }
    }
  }
  return undefined
}

describe('the NSIS uninstall hook', () => {
  const nsh = read('build/installer.nsh')

  it('is included and cleans up only on a real uninstall', () => {
    expect(read('electron-builder.yml')).toMatch(/^ {2}include: build\/installer\.nsh$/m)
    const body = nsh.slice(nsh.indexOf('!macro customUnInstall'), nsh.indexOf('!macroend'))
    expect(body.trim().split('\n')[1].trim()).toBe('${ifNot} ${isUpdated}')
    expect(body.trim().split('\n').at(-1)?.trim()).toBe('${endIf}')
  })

  it('removes the shims the app writes and the link handlers it registers', () => {
    const shim = read('src/main/services/cli-shim.ts')
    expect(shim).toContain("'Skribly', 'bin'")
    expect(read('src/main/legacy.ts')).toMatch(/LEGACY_WIN_SHIM_DIR = 'Skryba'/)
    for (const line of [
      'Delete "$0\\Skribly\\bin\\skribly.cmd"',
      'Delete "$0\\Skryba\\bin\\skribly.cmd"',
      'Delete "$0\\Skryba\\bin\\skryba.cmd"',
      `RMDir /r "$0\\${JSON.parse(read('package.json')).name}-updater"`
    ])
      expect(nsh).toContain(line)
    const schemes = /schemes: \[([^\]]+)\]/
      .exec(read('electron-builder.yml'))?.[1]
      .split(',')
      .map((s) => s.trim())
    expect(schemes).toEqual(['skribly', 'skryba'])
    for (const scheme of schemes ?? []) expect(nsh).toContain(`DeleteRegKey HKCU "Software\\Classes\\${scheme}"`)
  })

  const tool = makensis()
  it.runIf(tool !== undefined)('compiles with makensis', () => {
    const { bin, dir: nsisDir } = tool ?? { bin: '', dir: '' }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nsis-'))
    try {
      const script = path.join(dir, 'check.nsi')
      fs.writeFileSync(
        script,
        [
          'Unicode true',
          '!include LogicLib.nsh',
          'Var updated',
          '!macro _isUpdated _a _b _t _f',
          '  StrCmp $updated "1" `${_t}` `${_f}`',
          '!macroend',
          '!define isUpdated `"" isUpdated ""`',
          `!include "${path.join(ROOT, 'build', 'installer.nsh')}"`,
          'Name "check"',
          `OutFile "${path.join(dir, 'check.exe')}"`,
          'RequestExecutionLevel user',
          'Section',
          '  StrCpy $updated "0"',
          '  !insertmacro customUnInstall',
          'SectionEnd',
          ''
        ].join('\n')
      )
      const result = spawnSync(bin, ['-V2', script], { env: { ...process.env, NSISDIR: nsisDir }, encoding: 'utf8' })
      expect({ status: result.status, output: result.status === 0 ? '' : result.stdout + result.stderr }).toEqual({
        status: 0,
        output: ''
      })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
