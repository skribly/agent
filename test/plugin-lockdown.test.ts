/*
 * Tests of the WebRTC lockdown of a plugin's page (src/plugin-host/lockdown.ts) on a stand-in window: every blocked
 * name is gone from the window and from its prototype chain, reads as undefined and cannot be defined again.
 */
import { describe, expect, it } from 'vitest'
import { BLOCKED_GLOBALS, lockDown } from '../src/plugin-host/lockdown'

function Stand(this: unknown): void {
  void this
}

describe('plugin page lockdown', () => {
  it('removes WebRTC from the window and its prototype and keeps it removed', () => {
    const proto: Record<string, unknown> = { RTCIceCandidate: Stand }
    const scope = Object.create(proto) as Record<string, unknown>
    scope.RTCPeerConnection = Stand
    scope.webkitRTCPeerConnection = Stand
    scope.RTCDataChannel = Stand
    scope.RTCSessionDescription = Stand
    scope.fetch = () => undefined
    lockDown(scope)
    for (const name of BLOCKED_GLOBALS) expect(scope[name]).toBeUndefined()
    expect(Object.hasOwn(proto, 'RTCIceCandidate')).toBe(false)
    expect(() => {
      scope.RTCPeerConnection = Stand
    }).toThrow(TypeError)
    expect(() => Object.defineProperty(scope, 'RTCPeerConnection', { value: Stand })).toThrow(TypeError)
    expect(typeof scope.fetch).toBe('function')
  })
})
