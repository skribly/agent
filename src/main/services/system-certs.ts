/*
 * Trusts the system certificate store, so trackers and forges behind a company VPN or a TLS-inspecting proxy work. The
 * app's own requests are made by Node, which knows only its bundled roots; with the setting on (the default) the roots
 * of the operating system are added to them for this process, and the panes get NODE_USE_SYSTEM_CA=1 so agents written
 * in Node do the same. Certificates are read from the system and kept in memory only; nothing is written, and nothing is
 * ever switched off (a connection is still refused when its certificate is not trusted). When the running Node cannot
 * do it, the call reports that and changes nothing. The tls module is only asked for its certificate lists, so it is
 * fetched with process.getBuiltinModule: this file opens no connection.
 */
import { mergeCertificates } from '@shared/system-certs'

export interface CertificateResult {
  applied: boolean
  added: number
  reason?: 'unsupported' | 'failed'
}

type TlsApi = {
  getCACertificates?: (type: 'default' | 'system' | 'bundled' | 'extra') => string[]
  setDefaultCACertificates?: (certs: string[]) => void
}

const nodeTls = (): TlsApi => (process.getBuiltinModule('tls') ?? {}) as TlsApi

export function applySystemCertificates(enabled: boolean, api: TlsApi = nodeTls()): CertificateResult {
  if (typeof api.getCACertificates !== 'function' || typeof api.setDefaultCACertificates !== 'function')
    return { applied: false, added: 0, reason: 'unsupported' }
  try {
    const bundled = api.getCACertificates('bundled')
    const merged = enabled ? mergeCertificates(bundled, api.getCACertificates('system')) : bundled
    api.setDefaultCACertificates(merged)
    return { applied: enabled, added: enabled ? merged.length - bundled.length : 0 }
  } catch {
    return { applied: false, added: 0, reason: 'failed' }
  }
}
