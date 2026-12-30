// A web worker that runs a game's rules for the simulator: the module that ships (rules.js), asked one thing at a time through the same
// answerer as Kampüse's sealed space (host/answer.ts). It keeps no game state between calls: the simulator holds it.
import { answer, type RunnerAsk } from '../host/answer'
import { fuzz, replay, rulesOf, type FuzzOptions, type FuzzReport, type Note, type Step } from '../src/judge'

export type RunnerReq = { id: number } & ({ op: 'load'; url: string } | { op: 'ask'; ask: RunnerAsk } | { op: 'replay'; steps: Step[]; players: number } | { op: 'fuzz'; opts: FuzzOptions })
/** `text`: an answer as JSON, for host/verify.ts to read. */
export type RunnerRes = { id: number; ok: true; text?: string; final?: string; report?: FuzzReport } | { id: number; ok: false; error: string }

const scope = self as unknown as { onmessage: ((e: MessageEvent<RunnerReq>) => void) | null; postMessage(msg: RunnerRes): void }
let game: unknown = null

scope.onmessage = async (e) => {
  const req = e.data
  try {
    if (req.op === 'load') {
      game = await import(/* @vite-ignore */ req.url)
      return scope.postMessage({ id: req.id, ok: true, text: JSON.stringify(answer(game, { op: 'has' })) })
    }
    if (req.op === 'ask') return scope.postMessage({ id: req.id, ok: true, text: JSON.stringify(answer(game, req.ask)) })
    const notes: Note[] = []
    const { rules } = rulesOf(game, notes)
    // In a worker of its own (the simulator starts a fresh one), so nothing kept outside the state carries over.
    if (req.op === 'replay') return scope.postMessage({ id: req.id, ok: true, final: replay(rules, req.steps, req.players) })
    return scope.postMessage({ id: req.id, ok: true, report: fuzz(rules, req.opts) })
  } catch (err) {
    scope.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
