/*
 * Tests the pure parts of WSL support: how a Windows folder is seen from WSL (drive letters and \\wsl$ paths), the check of
 * a distribution name and the command that opens a pane. It could not be run against a real WSL here.
 */

import { describe, expect, it } from 'vitest'
import { validDistro, wslFolder, wslSpawn } from '../src/shared/wsl'

describe('wslFolder', () => {
  it.each([
    ['C:\\Users\\Ala\\proj', { path: '/mnt/c/Users/Ala/proj' }],
    ['D:/code/app/', { path: '/mnt/d/code/app' }],
    ['c:\\', { path: '/mnt/c' }],
    ['\\\\wsl$\\Ubuntu\\home\\user\\proj', { path: '/home/user/proj', distro: 'Ubuntu' }],
    ['\\\\wsl.localhost\\Debian\\srv', { path: '/srv', distro: 'Debian' }],
    ['\\\\wsl$\\Ubuntu', { path: '/', distro: 'Ubuntu' }]
  ])('%s', (input, expected) => {
    expect(wslFolder(input)).toEqual(expected)
  })
  it('does not guess for a path it does not know', () => {
    expect(wslFolder('/home/ala')).toBeUndefined()
    expect(wslFolder('\\\\server\\share')).toBeUndefined()
  })
})

describe('wslSpawn', () => {
  it('does nothing when off', () => {
    expect(wslSpawn({ enabled: false }, 'C:\\p')).toBeUndefined()
  })
  it('opens wsl.exe in the folder, with the distro of a \\\\wsl$ path or the chosen one', () => {
    expect(wslSpawn({ enabled: true }, 'C:\\p')).toEqual({ file: 'wsl.exe', args: ['--cd', '/mnt/c/p'] })
    expect(wslSpawn({ enabled: true, distro: 'Ubuntu-24.04' }, 'C:\\p')?.args).toEqual([
      '-d',
      'Ubuntu-24.04',
      '--cd',
      '/mnt/c/p'
    ])
    expect(wslSpawn({ enabled: true, distro: 'Other' }, '\\\\wsl$\\Ubuntu\\home\\a')?.args).toEqual([
      '-d',
      'Ubuntu',
      '--cd',
      '/home/a'
    ])
  })
  it('refuses a distribution name that could be an option', () => {
    expect(validDistro('--exec')).toBe(false)
    expect(validDistro('Ubuntu')).toBe(true)
    expect(wslSpawn({ enabled: true, distro: '--exec sh' }, 'C:\\p')?.args).toEqual(['--cd', '/mnt/c/p'])
  })
})
