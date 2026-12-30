// The first thing a game's page runs, before any of the game's own code (cli/build-game.ts puts it there). The page's
// Content-Security-Policy already forbids every connection, frame, worker, form and script but its own; this closes what a policy
// does not: new windows, the ways to talk to other pages, and WebRTC above all. (Chrome does not heed the policy's `webrtc 'block'`:
// tried on 2026-12-31, packets went out with it as without it. Closed here they do not, and a page cannot get a fresh one from a
// blank frame inside it, since in a sandbox that frame is a stranger to it.)
const CLOSED = [
  'RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport', 'RTCRtpTransceiver', 'WebTransport', 'WebSocket', 'WebSocketStream', 'EventSource',
  'BroadcastChannel', 'SharedWorker', 'Worker', 'Notification', 'PaymentRequest', 'PresentationRequest', 'open', 'print', 'alert', 'confirm', 'prompt',
]
for (const name of CLOSED) {
  if (!(name in window)) continue
  try {
    Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false })
  } catch {
    // Already fixed by the browser: the page's policy still holds.
  }
}
export {}
