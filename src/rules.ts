// The rules of a table game: what Kampüse runs on its side to judge every move, so nobody can cheat by
// changing their own screen. They are plain functions over plain data. Kampüse keeps the state between
// calls and gives each call its own copy, so a function may change the state it is given and return it.
//
// Kampüse runs them in a sealed space: no network, no storage, no timers, no DOM. Keep them small and
// quick (LIMITS.rulesMs a call), and use ctx.random and ctx.now, never Math.random or Date.now, so a
// game can be replayed move by move and come out the same.

import type { Line, Result } from './protocol'

export type { Line, Result }

/** What every call to the rules is given. */
export type Ctx = {
  /** How many sit at the table, from the start: sides 0 to players - 1. */
  players: number
  /** A random number from 0 (included) to 1 (not included), the same on every replay. */
  random: () => number
  /** Kampüse's clock (ms). */
  now: number
}

/** A move turned down, with a short reason the player is shown (English, with its Turkish in tr.json). */
export type Refusal = { readonly refused: string; readonly vars?: Record<string, string | number> }

/** Turns a move down: `return refuse('That square is taken.')`, or with a word in it: `refuse('{word} is not in the list.', { word })`. */
export const refuse = (reason: string, vars?: Record<string, string | number>): Refusal => (vars ? { refused: reason, vars } : { refused: reason })

/** Whether a rules call turned the move down. */
export const isRefusal = (value: unknown): value is Refusal =>
  !!value && typeof value === 'object' && typeof (value as Refusal).refused === 'string' && Object.keys(value).every((k) => k === 'refused' || k === 'vars')

/**
 * A table game's rules. State is anything JSON (objects, arrays, strings, numbers, booleans, null)
 * up to LIMITS.stateBytes; Move is what the screen sends (check it: it comes from a player's phone);
 * View is what one player is shown.
 */
export type Rules<State, Move = unknown, View = unknown> = {
  /** The game as it starts. */
  setup(ctx: Ctx): State
  /**
   * Whose move it is: the sides that may move now (usually one; several when everyone plays at once). Empty once the game is over.
   * Kampüse passes on a move only from a side listed here, and runs the turn clock for them.
   */
  turn(state: State): number[]
  /** A move from a side whose turn it is: the state after it, or refuse(reason). */
  move(state: State, side: number, move: Move, ctx: Ctx): State | Refusal
  /** What a side is shown (null: someone watching). Leave out anything they may not see, such as other hands. */
  view(state: State, side: number | null): View
  /**
   * How the game ended, or null while it goes on. Level at the top: list everyone who is, and they share the win; an empty list (a
   * draw) only when nobody did better than anybody.
   */
  result(state: State): Result | null
  /**
   * Each side's score, for Kampüse to show by their name (optional): a number or a few letters, null for none. Everyone sees them,
   * so never anything hidden.
   */
  scores?(state: State): (number | string | null)[]
  /**
   * A line about the game for this side (null: someone watching), which Kampüse shows under the board (optional): what the last move
   * did, what to do next. In English, with its Turkish in tr.json; `{p0}`…`{p3}` become the players' names. Null for nothing to say:
   * whose turn it is, who won and why a move was refused are said by Kampüse already. Not asked once the game is over.
   */
  say?(state: State, side: number | null): Line | null
  /**
   * Every move a side could make now (optional, but worth it). With it, the simulator can seat bots and play
   * hundreds of random games to find bugs (Fuzz), tests can do the same (fuzz() in the testing kit), and when the
   * clock runs out and there is no timeout(), Kampüse plays one of these at random. Keep the order the same for
   * the same state: a replay picks by position.
   */
  moves?(state: State, side: number): Move[]
  /**
   * How good the game looks for a side, higher is better (optional). With it Kampüse's robots play: the middle one takes the move that
   * looks best at once, the strong one also looks at what the others could answer. Without it robots play any legal move.
   */
  good?(state: State, side: number): number
  /**
   * What a robot plays (optional; it goes before good()). For games where something is hidden: trying moves out, as good() does, would let
   * a robot peek, so choose here from what this side could know. Null: any legal move.
   */
  bot?(state: State, side: number, level: 'low' | 'mid' | 'high', ctx: Ctx): Move | null
  /**
   * The turn's clock ran out for a side: what happens instead (play a move for them, or pass). Without it, a
   * random move from moves() is played; without either, running out of time counts as leaving.
   */
  timeout?(state: State, side: number, ctx: Ctx): State
  /**
   * A side left (or was away LIMITS.idleTurns turns in a row): the game without them. Without it,
   * the game ends there, and everyone still in wins.
   */
  leave?(state: State, side: number, ctx: Ctx): State
}

/** Declares a game's rules, with their types checked: `export default defineRules({ … })`. */
export const defineRules = <State, Move = unknown, View = unknown>(rules: Rules<State, Move, View>): Rules<State, Move, View> => rules
