/*
 * Removes from a plugin's page the web APIs that reach the network without passing the session's request filter
 * (.docs/adr/0005-extension-runtime-and-review.md): WebRTC can send data over STUN, TURN or UDP, which
 * webRequest.onBeforeRequest never sees. The host page script calls lockDown on its window before the plugin's entry
 * is loaded, so the names are gone, cannot be defined again and cannot be reached through the prototype of the
 * window. It is the first of three layers; the window's WebRTC policy and the black-hole proxy of its session are the
 * others (src/main/plugin-host/runtime.ts).
 */
export const BLOCKED_GLOBALS = [
  'RTCPeerConnection',
  'webkitRTCPeerConnection',
  'RTCDataChannel',
  'RTCSessionDescription',
  'RTCIceCandidate',
  'RTCRtpSender',
  'RTCRtpReceiver',
  'RTCRtpTransceiver',
  'RTCDtlsTransport',
  'RTCIceTransport',
  'RTCSctpTransport',
  'RTCCertificate'
] as const

export function lockDown(scope: object): void {
  for (const name of BLOCKED_GLOBALS) {
    for (let at: object | null = scope; at; at = Object.getPrototypeOf(at) as object | null)
      if (Object.prototype.hasOwnProperty.call(at, name)) Reflect.deleteProperty(at, name)
    Object.defineProperty(scope, name, { value: undefined, writable: false, configurable: false, enumerable: false })
  }
}
