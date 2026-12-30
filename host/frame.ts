// A game's screen in its sealed frame, from Kampüse's side. The simulator and Kampüse open every game with this one file.
//
// - The frame is `sandbox="allow-scripts"` and nothing else: the page in it has an origin of its own that matches nothing, so it has no
//   cookies, no storage and no way to read or move the page around it, open windows, or submit forms.
// - The page is told nothing until it asks, and is answered with a private line (a MessagePort) that dies with it: were the frame to
//   go to another page, that page would find no line.
// - Every message is rebuilt field by field (readScreenMsg) and counted; a screen that floods the line is not listened to for a while.
import { KIT_VERSION, LIMITS, isHello, readScreenMsg, type HostMsg, type ScreenMsg } from '../src/protocol'

export type FrameOptions = {
  /** The sealed page's address. */
  src: string
  title: string
  /** What the page is told each time it takes its line (once; again after it reloads): the welcome, then the view if there is one. */
  greet(): HostMsg[]
  /** A message from the screen, checked. */
  heard(msg: ScreenMsg): void
  /** Something a game's maker should know: a message the kit does not know, too many of them. */
  problem?(text: string, data?: unknown): void
}

export type GameFrame = {
  el: HTMLIFrameElement
  readonly ready: boolean
  send(msg: HostMsg): void
  reload(): void
  close(): void
}

export function openFrame(o: FrameOptions): GameFrame {
  const el = document.createElement('iframe')
  // Before anything is loaded: a sandbox set later does not hold for the page already there.
  el.setAttribute('sandbox', 'allow-scripts')
  el.referrerPolicy = 'no-referrer'
  el.allow = ''
  el.title = o.title
  // See-through, so the table's felt shows behind the board: a browser paints a frame's back when its colour scheme is not its page's.
  el.style.colorScheme = 'light'
  let line: MessagePort | null = null
  let budget: number = LIMITS.messagesPerSecond
  let at = Date.now()
  let told = false

  const heard = (e: MessageEvent) => {
    const now = Date.now()
    budget = Math.min(LIMITS.messagesPerSecond, budget + ((now - at) / 1000) * LIMITS.messagesPerSecond)
    at = now
    if (budget < 1) {
      if (!told) o.problem?.(`More than ${LIMITS.messagesPerSecond} messages in a second: the rest are dropped.`)
      told = true
      return
    }
    told = false
    budget -= 1
    const msg = readScreenMsg(e.data)
    if (msg) o.heard(msg)
    else o.problem?.('sent a message the kit does not know, or a move that is too big (ignored).', e.data)
  }

  const asked = (e: MessageEvent) => {
    // Only this frame, only a sealed page (its origin is opaque, "null"), and only its one question.
    if (e.source !== el.contentWindow || e.origin !== 'null' || !isHello(e.data)) return
    line?.close()
    const { port1, port2 } = new MessageChannel()
    line = port1
    line.onmessage = heard
    el.contentWindow!.postMessage({ kampuse: KIT_VERSION, t: 'hello' }, '*', [port2])
    for (const msg of o.greet()) port1.postMessage(msg)
  }
  window.addEventListener('message', asked)
  el.src = o.src

  return {
    el,
    get ready() { return !!line },
    send: (msg) => line?.postMessage(msg),
    reload() {
      line?.close()
      line = null
      const src = el.src
      el.src = src
    },
    close() {
      window.removeEventListener('message', asked)
      line?.close()
      line = null
      el.remove()
    },
  }
}
