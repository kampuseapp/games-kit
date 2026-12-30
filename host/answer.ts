// One question to a game's rules, answered through the judge (src/judge.ts). The sealed space on Kampüse's side (host/runner.ts) and the
// simulator's worker both answer with this.
import { RulesError, botMove, play, rulesOf, show, type BotLevel, type Has, type Note, type Said, type Shown, type Step } from '../src/judge'

export type RunnerAsk = { op: 'has' } | { op: 'step'; step: Step; state: unknown; players: number } | { op: 'bot'; state: unknown; side: number; players: number; level: BotLevel; seed: number; now: number }
export type RunnerAnswer =
  | { ok: true; has?: Has; state?: unknown; shown?: Shown; refused?: Said; move?: unknown; notes: Note[] }
  | { ok: false; error: string; notes: Note[] }

/** `make` sets the rules up (rules.js): anew for each question, so that they can keep nothing from one to the next. */
export function answer(make: () => unknown, ask: RunnerAsk): RunnerAnswer {
  const notes: Note[] = []
  try {
    const { rules, has } = rulesOf(make(), notes)
    if (ask.op === 'has') return { ok: true, has, notes }
    if (ask.op === 'bot') return { ok: true, move: botMove(rules, ask.state, ask.side, ask.players, ask.level, ask.seed, ask.now, notes), notes }
    const out = play(rules, ask.step, ask.state, ask.players, notes)
    if ('refused' in out) return { ok: true, refused: out.refused, notes }
    return { ok: true, state: out.state, shown: show(rules, out.state, ask.players, notes), notes }
  } catch (e) {
    return { ok: false, error: e instanceof RulesError ? e.message : `The rules could not run: ${e instanceof Error ? e.message : String(e)}`, notes }
  }
}
