/*
 * Tests trusting the system certificate store: the merge keeps the bundled roots first and each certificate once, the
 * setting off leaves only the bundled roots, and a Node without the API or a failing store changes nothing.
 */

import { describe, expect, it, vi } from 'vitest'
import { mergeCertificates } from '../src/shared/system-certs'
import { applySystemCertificates } from '../src/main/services/system-certs'

const pem = (n: string) => `-----BEGIN CERTIFICATE-----\n${n}\n-----END CERTIFICATE-----`

describe('mergeCertificates', () => {
  it('puts the bundled roots first and lists each certificate once', () => {
    const merged = mergeCertificates([pem('A'), pem('B')], [pem('B'), pem('C'), `${pem('C')}\n`, 'junk'])
    expect(merged).toEqual([pem('A'), pem('B'), pem('C')])
  })
})

const fake = (system: string[], boom = false) => {
  const set = vi.fn<(certs: string[]) => void>()
  return {
    set,
    api: {
      getCACertificates: (type: string) => {
        if (boom && type === 'system') throw new Error('no store')
        return type === 'system' ? system : [pem('A')]
      },
      setDefaultCACertificates: set
    }
  }
}

describe('applySystemCertificates', () => {
  it('adds the system roots when on', () => {
    const f = fake([pem('B'), pem('C')])
    expect(applySystemCertificates(true, f.api)).toEqual({ applied: true, added: 2 })
    expect(f.set).toHaveBeenCalledWith([pem('A'), pem('B'), pem('C')])
  })

  it('goes back to the bundled roots when off', () => {
    const f = fake([pem('B')])
    expect(applySystemCertificates(false, f.api)).toEqual({ applied: false, added: 0 })
    expect(f.set).toHaveBeenCalledWith([pem('A')])
  })

  it('reports a Node without the API and a failing store, and changes nothing', () => {
    expect(applySystemCertificates(true, {})).toEqual({ applied: false, added: 0, reason: 'unsupported' })
    const f = fake([], true)
    expect(applySystemCertificates(true, f.api)).toEqual({ applied: false, added: 0, reason: 'failed' })
    expect(f.set).not.toHaveBeenCalled()
  })
})
