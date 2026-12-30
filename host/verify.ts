// An answer from the sealed space (host/runner.ts), read by Kampüse as a stranger's: the rules share that space and could have changed
// anything in it, so what comes out is text of a limited size, parsed here, and rebuilt field by field. What is left for a game to lie
// about is its own game.
import { readLine, readScores, type Has, type Said, type Shown } from '../src/judge'
import { LIMITS, jsonBytes, type Result } from '../src/protocol'

/** The most an answer may be: the state, a view for each of four and a watcher, and room for the rest. */
export const ANSWER_BYTES = LIMITS.stateBytes + 5 * LIMITS.viewBytes + 16_384

export type Answer = { state: unknown; shown: Shown } | { refused: Said } | { move: unknown } | { has: Has }
export class BadAnswer extends Error {}

const sides = (v: unknown, players: number): v is number[] => Array.isArray(v) && v.length <= players && v.every((s) => Number.isInteger(s) && s >= 0 && s < players) && new Set(v).size === v.length

export function readAnswer(text: string, op: 'has' | 'step' | 'bot', players: number): Answer {
  if (text.length > ANSWER_BYTES) throw new BadAnswer('The answer is too big.')
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new BadAnswer('The answer is not JSON.')
  }
  if (!raw || typeof raw !== 'object') throw new BadAnswer('The answer is not an object.')
  if (raw.ok !== true) throw new BadAnswer(typeof raw.error === 'string' ? raw.error.slice(0, 500) : 'The rules failed.')
  if (op === 'has') {
    const h = (raw.has ?? {}) as Record<string, unknown>
    return { has: { moves: h.moves === true, timeout: h.timeout === true, leave: h.leave === true } }
  }
  if (op === 'bot') {
    if (jsonBytes(raw.move) > LIMITS.moveBytes) throw new BadAnswer('The move is too big.')
    return { move: raw.move ?? null }
  }
  if (raw.refused !== undefined) {
    const refused = readLine(raw.refused)
    if (!refused) throw new BadAnswer('refused is not a line of text.')
    return { refused }
  }
  if (raw.state === undefined || jsonBytes(raw.state) > LIMITS.stateBytes) throw new BadAnswer('The state is missing or too big.')
  const s = raw.shown as Record<string, unknown> | undefined
  if (!s || typeof s !== 'object') throw new BadAnswer('shown is missing.')
  if (!sides(s.turn, players)) throw new BadAnswer('turn is not a list of sides.')
  let over: Result | null = null
  if (s.over !== null) {
    const w = (s.over as { winners?: unknown } | undefined)?.winners
    if (!sides(w, players)) throw new BadAnswer('over is not a result.')
    over = { winners: [...w] }
  }
  const views = s.views
  if (!Array.isArray(views) || views.length !== players || s.watcher === undefined) throw new BadAnswer('A view is missing.')
  for (const v of [...views, s.watcher]) if (jsonBytes(v) > LIMITS.viewBytes) throw new BadAnswer('A view is too big.')
  if (s.scores !== null && !readScores(s.scores, players)) throw new BadAnswer('scores are not a score for each player.')
  if (!Array.isArray(s.says) || s.says.length !== players + 1) throw new BadAnswer('says is not a line for each.')
  const says = s.says.map((line): Said | null => readLine(line))
  // Over is over: nobody has a turn in a finished game, and one that goes on has somebody to wait for.
  if (!over && !s.turn.length) throw new BadAnswer('Nobody has a turn, and the game is not over.')
  return { state: raw.state, shown: { turn: over ? [] : [...s.turn], over, views, watcher: s.watcher, scores: s.scores as Shown['scores'], says } }
}
