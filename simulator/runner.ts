// A web worker that runs a game's rules for the simulator: the module that ships (rules.js), asked one thing at a time through the same
// answerer as Kampüse's sealed space (host/answer.ts). It keeps no game state between calls: the simulator holds it.
import { answer, type RunnerAsk } from '../host/answer'
import { still } from '../host/still'
import { fuzz, replay, rulesOf, type FuzzOptions, type FuzzReport, type Note, type Step } from '../src/judge'

export type RunnerReq = { id: number } & ({ op: 'load'; url: string } | { op: 'ask'; ask: RunnerAsk } | { op: 'replay'; steps: Step[]; players: number } | { op: 'fuzz'; opts: FuzzOptions })
/** `text`: an answer as JSON, for host/verify.ts to read. */
export type RunnerRes = { id: number; ok: true; text?: string; final?: string; report?: FuzzReport } | { id: number; ok: false; error: string }

// Kept from before the room is nailed down (host/still.ts), which takes these names away.
const self_ = self
const postMessage = self.postMessage as (msg: unknown) => void
const scope = self_ as unknown as { onmessage: ((e: MessageEvent<RunnerReq>) => void) | null }
const say = (msg: RunnerRes) => postMessage.call(self_, msg)
let make: () => unknown = () => null
let fresh = () => {}

scope.onmessage = async (e) => {
  const req = e.data
  try {
    if (req.op === 'load') {
      make = ((await import(/* @vite-ignore */ req.url)) as { make: () => unknown }).make
      fresh = still()
      return say({ id: req.id, ok: true, text: JSON.stringify(answer(make, { op: 'has' })) })
    }
    fresh()
    if (req.op === 'ask') return say({ id: req.id, ok: true, text: JSON.stringify(answer(make, req.ask)) })
    const notes: Note[] = []
    const { rules } = rulesOf(make(), notes)
    // In a worker of its own (the simulator starts a fresh one), so nothing kept outside the state carries over.
    if (req.op === 'replay') return say({ id: req.id, ok: true, final: replay(rules, req.steps, req.players) })
    return say({ id: req.id, ok: true, report: fuzz(rules, { ...req.opts, fresh: () => rulesOf(make(), []).rules }) })
  } catch (err) {
    say({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
