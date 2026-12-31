// The kit for a game's screen: connect() once, then draw what you are sent and send moves back.
//
//   const kampuse = await connect<MyView>()
//   kampuse.on('view', (turn) => draw(turn.view))
//   button.onclick = () => kampuse.move({ cell: 4 })
//
// Kampüse draws everything around the board: the players and their scores, whose turn it is and the clock, why a move was
// refused, how to play, who won, and the way out. A screen draws the board, and nothing else.

import { guiding } from './guiding'
import { KIT_VERSION, fill, isHello, isHostMsg, type GameKind, type HostMsg, type Player, type ScreenMsg, type Sound, type TimeOfDay, type Turn, type Welcome } from './protocol'

type Events<V> = {
  /** The game as you see it, after every change (and at once when you start listening). */
  view: (turn: Turn<V>) => void
  /** Your last move was turned down. Kampüse has said why; put the piece back, or shake it. */
  refused: (reason: string) => void
  /** Someone left or came back. */
  players: (players: Player[]) => void
  /** The student put the game away for a moment: stop animations. */
  pause: () => void
  /** They came back. */
  resume: () => void
  /** In "How to play" (solo games with a guide.ts): show the round as this step begins it, as if it had been so all along. */
  guide: (state: unknown) => void
  /** The hour on campus turned (the theme has changed its colours already; for anything you draw on a canvas). */
  time: (time: TimeOfDay) => void
}

/** The game's line to Kampüse. */
export type Kampuse<V = unknown> = {
  readonly game: string
  readonly kind: GameKind
  /** You (side -1 when watching). */
  readonly me: Player
  /** Everyone playing, by side; kept up to date. */
  readonly players: Player[]
  readonly lang: 'tr' | 'en'
  readonly time: TimeOfDay
  readonly watching: boolean
  /** Whether it is your move now. */
  readonly myTurn: boolean
  /** The latest view, or null before the first. */
  readonly last: Turn<V> | null
  /** Text in the student's language: English in your code, its Turkish in the game's tr.json. `{name}` takes vars.name. */
  t(text: string, vars?: Record<string, string | number>): string
  /** Listens for an event; returns a function that stops listening. */
  on<E extends keyof Events<V>>(event: E, fn: Events<V>[E]): () => void
  /** Sends a move for the rules to judge (table games). */
  move(move: unknown): void
  /** Reports a score (solo games): call it as it changes, and with final = true when the round ends. */
  score(score: number, final?: boolean): void
  /** One of Kampüse's sounds, played if the student has sounds on. */
  sound(sound: Sound): void
  /** A short buzz of the phone. */
  buzz(): void
}

/** The game's tr.json, put in the page when it is built. */
declare const __KAMPUSE_TR__: Record<string, string>
const TR: Record<string, string> = typeof __KAMPUSE_TR__ === 'undefined' ? {} : __KAMPUSE_TR__

/** The kit the game says it is written for (game.json "kit"), put in the page when it is built. */
declare const __KAMPUSE_KIT__: number
const OLD = typeof __KAMPUSE_KIT__ !== 'undefined' && __KAMPUSE_KIT__ === 1
/** A game written for kit 1 draws the players itself, each with a picture: a plain face with their initial. */
const face = (p: Player) => ({ ...p, username: '', avatar: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="19" fill="${['#ffc233', '#7fd1ff', '#ffb3b6', '#8be8b9'][p.side] ?? '#e4eaf4'}"/><text x="20" y="27" font-family="system-ui" font-size="19" font-weight="800" text-anchor="middle" fill="#0e2148">${[...p.name][0]?.toLocaleUpperCase('tr').replace(/[<&]/g, '') ?? ''}</text></svg>`)}` })
const dressed = (players: Player[]) => (OLD ? players.map(face) : players)

/** Ends whatever began to move: a step of the guide starts from a board that stands still. */
function settle() {
  for (const a of document.getAnimations())
    try {
      a.finish()
    } catch {
      // One that never ends goes on.
    }
}

/** How long connect() waits for Kampüse before it gives up (ms). */
const WAIT_MS = 10_000

/** Connects to Kampüse (or the simulator) from inside its frame. Resolves once Kampüse has said who you are. */
export function connect<V = unknown>(_game?: string): Promise<Kampuse<V>> {
  if (window.parent === window) return Promise.reject(new Error('Open this game in Kampüse or in the simulator (npm run dev).'))
  const listeners: { [E in keyof Events<V>]: Set<Events<V>[E]> } = { view: new Set(), refused: new Set(), players: new Set(), pause: new Set(), resume: new Set(), guide: new Set(), time: new Set() }
  const emit = <E extends keyof Events<V>>(event: E, ...args: Parameters<Events<V>[E]>) => {
    for (const fn of listeners[event]) (fn as (...a: Parameters<Events<V>[E]>) => void)(...args)
  }
  const wear = (time: TimeOfDay) => (document.documentElement.dataset.time = time)

  return new Promise((resolve, reject) => {
    let line: MessagePort | null = null
    let state: Welcome | null = null
    let last: Turn<V> | null = null
    let paused = false
    const send = (msg: ScreenMsg) => line?.postMessage(msg)

    const api: Kampuse<V> = {
      get game() { return state!.game },
      get kind() { return state!.kind },
      get me() { return state!.me },
      get players() { return state!.players },
      get lang() { return state!.lang },
      get time() { return state!.time },
      get watching() { return state!.watching },
      get myTurn() { return !state!.watching && !!last && !last.over && last.turn.includes(state!.me.side) },
      get last() { return last },
      t: (text, vars) => fill(state!.lang === 'tr' ? TR[text] ?? text : text, vars, state!.players.map((p) => p.name)),
      on(event, fn) {
        listeners[event].add(fn)
        // Late listeners still get what they missed.
        if (event === 'view' && last) (fn as Events<V>['view'])(last)
        if (event === 'pause' && paused) (fn as Events<V>['pause'])()
        return () => void listeners[event].delete(fn)
      },
      // In "How to play" the page plays with itself (guide.ts).
      move: (move) => (state!.guide ? guiding.move?.(move) : send({ t: 'move', move })),
      score: (score, final = false) => send({ t: 'score', score: Number.isFinite(score) ? score : 0, final }),
      sound: (sound) => send({ t: 'sound', sound }),
      buzz: () => send({ t: 'buzz' }),
    }
    if (OLD) Object.assign(api, { leave: () => send({ t: 'leave' }) })

    const onLine = (e: MessageEvent) => {
      if (!isHostMsg(e.data)) return
      const msg = e.data as HostMsg
      switch (msg.t) {
        case 'welcome': {
          const first = !state
          const { t: _, ...welcome } = msg
          state = { ...welcome, me: dressed([welcome.me])[0], players: dressed(welcome.players) }
          document.documentElement.lang = state.lang
          wear(state.time)
          if (first) {
            clearTimeout(giveUp)
            resolve(api)
          } else emit('players', state.players)
          break
        }
        case 'view': {
          if (last && msg.seq < last.seq) return
          // Kampüse's clock to this device's.
          const ends = msg.ends === null ? null : msg.ends - msg.now + Date.now()
          last = { view: msg.view as V, turn: msg.turn, ends, seq: msg.seq, over: msg.over }
          emit('view', last)
          break
        }
        case 'guide':
          if (!state?.guide) break
          if (!guiding.run) return send({ t: 'guided' })
          guiding.run(msg.step, {
            side: state.me.side,
            players: state.players.length,
            show(turn, still) {
              last = { view: turn.view as V, turn: turn.turn, over: turn.over, ends: null, seq: (last?.seq ?? 0) + 1 }
              emit('view', last)
              if (still) settle()
            },
            set(begins) {
              emit('guide', begins)
              settle()
            },
            done: () => send({ t: 'guided' }),
          })
          break
        case 'refused':
          emit('refused', msg.reason)
          break
        case 'players':
          if (state) state.players = dressed(msg.players)
          emit('players', dressed(msg.players))
          break
        case 'time':
          if (state) state.time = msg.time
          wear(msg.time)
          emit('time', msg.time)
          break
        case 'pause':
          paused = true
          emit('pause')
          break
        case 'resume':
          paused = false
          emit('resume')
          break
      }
    }

    // The line: asked for with one message, answered once, by Kampüse's own window and nobody else.
    const onAnswer = (e: MessageEvent) => {
      if (line || e.source !== window.parent || !isHello(e.data) || !e.ports[0]) return
      line = e.ports[0]
      line.onmessage = onLine
      clearInterval(hello)
      window.removeEventListener('message', onAnswer)
    }
    window.addEventListener('message', onAnswer)
    const ask = () => window.parent.postMessage({ kampuse: KIT_VERSION, t: 'hello' }, '*')
    const hello = setInterval(ask, 250)
    const giveUp = setTimeout(() => {
      clearInterval(hello)
      window.removeEventListener('message', onAnswer)
      reject(new Error('Kampüse did not answer. Is this page open in the simulator?'))
    }, WAIT_MS)
    ask()
  })
}
