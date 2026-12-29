/*
 * WSL folders remove final slashes from converted paths by reading from the end.
 */
import { describe, expect, it } from 'vitest'
import { wslFolder } from '../src/shared/wsl'

describe('slashes in WSL folders', () => {
  it('converts the same folders as the earlier pattern', () => {
    const values = ['']
    let level = ['']
    for (let count = 0; count < 4; count += 1) {
      level = level.flatMap((text) => ['/', '\\', 'a'].map((part) => text + part))
      values.push(...level)
    }
    for (const value of new Set(values)) {
      const rest = value.replace(/\\/g, '/')
      const trimmed = rest.replace(/\/+$/, '')
      const unc = `\\\\wsl.localhost\\Ubuntu`
      expect(wslFolder(unc)).toEqual({ path: '/', distro: 'Ubuntu' })
      expect(wslFolder(`${unc}\\${value}`)).toEqual({
        path: `/${rest}`.replace(/\/+$/, '') || '/',
        distro: 'Ubuntu'
      })
      expect(wslFolder(`C:\\${value}`)).toEqual({ path: `/mnt/c${trimmed ? `/${trimmed}` : ''}` })
    }
    expect(wslFolder('relative')).toBeUndefined()
  })

  it('reads a long folder with many slashes in one pass', () => {
    const value = `home${'\\'.repeat(100_000)}app`
    const expected = `home${'/'.repeat(100_000)}app`
    const started = Date.now()
    expect(wslFolder(`C:\\${value}\\\\`)?.path === `/mnt/c/${expected}`).toBe(true)
    expect(wslFolder(`\\\\wsl$\\Ubuntu\\${value}\\\\`)?.path === `/${expected}`).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
