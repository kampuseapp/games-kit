// The messages between Kampüse and a game's screen. The screen is a sealed page of its own, shown in a
// frame inside Kampüse (or the simulator). It says hello once with window.postMessage; Kampüse answers with
// a private line (a MessagePort), and everything after that goes over the line, only in the shapes below.
// src/screen.ts wraps them for the game, so a game never touches them directly.

/** The kit's version: every message carries it, and one from another version is ignored. */
export const KIT_VERSION = 2

/** What a message must fit in, and how fast a player may move (the simulator warns past them). */
export const LIMITS = {
  /** A move sent by a screen, as JSON. */
  moveBytes: 1_500,
  /** A view sent to one player, as JSON. */
  viewBytes: 16_384,
  /** The whole game state the rules keep, as JSON. */
  stateBytes: 65_536,
  /** One call to the rules (setup, move, view, …). */
  rulesMs: 50,
  /** Moves a player may send in a second; more are refused. */
  movesPerSecond: 10,
  /** Messages of any kind a screen may send in a second; past them the line goes quiet for a moment. */
  messagesPerSecond: 30,
  /** Turns in a row a player may leave to the clock before they count as gone. */
  idleTurns: 3,
  /** A line of text from the rules: a refusal, or what say() returns. */
  lineChars: 160,
} as const

/** A game played at a table, turn by turn, under rules Kampüse runs; or one played alone for a score. */
export type GameKind = 'table' | 'solo'

/** The hour on campus: Kampüse's colours follow it, and so do the theme's. */
export type TimeOfDay = 'day' | 'dawn' | 'dusk' | 'night'
export const TIMES: readonly TimeOfDay[] = ['dawn', 'day', 'dusk', 'night']

/** The sounds Kampüse has for games: ask for one by name, and it plays if the student has sounds on. */
export const SOUNDS = ['tap', 'place', 'take', 'flip', 'dice', 'pop', 'good', 'bad'] as const
export type Sound = (typeof SOUNDS)[number]

/** A player, as the game's screen is told about them. Nothing else about anyone is shared: Kampüse draws their face itself. */
export type Player = {
  /** Their place in playing order: 0, 1, 2, 3. -1 for someone watching. */
  side: number
  /** Their name as Kampüse shows it. */
  name: string
  /** Still in the game: false once they left, or were away for LIMITS.idleTurns turns in a row. */
  in: boolean
}

/** How a game ended: the sides that won. Empty for a draw. */
export type Result = { winners: number[] }

/**
 * A line of text in English, which Kampüse puts into the player's language with the game's tr.json. `{name}` takes `vars.name`;
 * `{p0}`…`{p3}` are the players' names (the rules never know them).
 */
export type Line = string | { text: string; vars?: Record<string, string | number> }

/** The game as one player sees it, with whose turn it is. */
export type Turn<View = unknown> = {
  /** What the rules show this player (Rules.view): never more than they may see. */
  view: View
  /** Whose move it is (sides). Empty when nobody's: the game is over. */
  turn: number[]
  /** When the turn's clock runs out, on this device's clock (ms); null when there is no clock. */
  ends: number | null
  /** Goes up with every change, so an older view arriving late can be told apart. */
  seq: number
  /** How it ended, once it has. */
  over: Result | null
}

/** What the screen is told first. */
export type Welcome = {
  game: string
  kind: GameKind
  /** You. Watching, your side is -1. */
  me: Player
  /** Everyone playing, by side. */
  players: Player[]
  /** The language the student plays Kampüse in. */
  lang: 'tr' | 'en'
  time: TimeOfDay
  watching: boolean
  /** This page is the one in "How to play": it plays the game's guide.ts, and nobody is playing. */
  guide?: boolean
}

/** From Kampüse to the screen. */
export type HostMsg =
  | ({ t: 'welcome' } & Welcome)
  | ({ t: 'view'; /** Kampüse's clock when it was sent (ms), to turn `ends` into the device's. */ now: number } & Turn)
  /** A move the rules turned down. Kampüse has shown why; the screen may shake the piece, or put it back. */
  | { t: 'refused'; reason: string }
  /** Someone left, or came back. */
  | { t: 'players'; players: Player[] }
  /** The hour on campus turned. */
  | { t: 'time'; time: TimeOfDay }
  /** The student put the game away for a moment (closed the phone app, switched away), and came back. */
  | { t: 'pause' }
  | { t: 'resume' }
  /** In "How to play": play this step of the guide. */
  | { t: 'guide'; step: number }

/** From the screen to Kampüse. */
export type ScreenMsg =
  /** A move for the rules to judge (table games). Anything JSON, up to LIMITS.moveBytes. */
  | { t: 'move'; move: unknown }
  /** A score (solo games): the best of a round so far, and whether the round is over. */
  | { t: 'score'; score: number; final: boolean }
  | { t: 'sound'; sound: Sound }
  /** A short buzz of the phone. */
  | { t: 'buzz' }
  /** A game written for kit 1 has a leave button of its own: Kampüse asks "Leave the table?" as for its own. */
  | { t: 'leave' }
  /** The step of the guide has been played. */
  | { t: 'guided' }

/** The one message sent with window.postMessage: the screen asking for its line. Kampüse's answer is the same shape, with the port. */
export type Hello = { kampuse: typeof KIT_VERSION; t: 'hello' }
export const isHello = (data: unknown): data is Hello => {
  const d = data as Hello | null
  return !!d && typeof d === 'object' && d.kampuse === KIT_VERSION && d.t === 'hello'
}

const HOST_TYPES = new Set(['welcome', 'view', 'refused', 'players', 'time', 'pause', 'resume', 'guide'])
/** Whether a message on the line is one of Kampüse's. */
export const isHostMsg = (data: unknown): data is HostMsg => !!data && typeof data === 'object' && HOST_TYPES.has((data as { t?: string }).t ?? '')

/**
 * A screen's message, read by Kampüse: rebuilt field by field, so nothing passes that is not in the list above. Null for anything
 * else. A move is only known to be small JSON here; what it means is for the rules to judge.
 */
export function readScreenMsg(data: unknown): ScreenMsg | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  switch (d.t) {
    case 'move': {
      let json: string | undefined
      try {
        json = JSON.stringify(d.move)
      } catch {
        return null
      }
      if (json === undefined || new TextEncoder().encode(json).length > LIMITS.moveBytes) return null
      return { t: 'move', move: JSON.parse(json) }
    }
    case 'score':
      return typeof d.score === 'number' && Number.isFinite(d.score) ? { t: 'score', score: d.score, final: d.final === true } : null
    case 'sound':
      return (SOUNDS as readonly unknown[]).includes(d.sound) ? { t: 'sound', sound: d.sound as Sound } : null
    case 'buzz':
      return { t: 'buzz' }
    case 'leave':
      return { t: 'leave' }
    case 'guided':
      return { t: 'guided' }
    default:
      return null
  }
}

/** Bytes a value takes as JSON (what the limits count). */
export const jsonBytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value) ?? '').length

/** Fills a line's {vars}, then {p0}…{p3} with the players' names (so a var may be one: `{ who: '{p1}' }`). */
export const fill = (text: string, vars: Record<string, string | number> = {}, names: string[] = []): string =>
  text.replace(/\{(\w+)\}/g, (whole, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : whole)).replace(/\{p([0-3])\}/g, (_, n: string) => names[Number(n)] ?? '')
