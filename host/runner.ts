// What runs beside a game's rules in their sealed space on Kampüse's side: one question in, one answer out, both as JSON text. It keeps
// nothing between questions, and neither can the rules (still.ts): Kampüse holds the state and sends it each time. The rules are another
// module ('./rules.js', put there when the space is made), so this file never changes from game to game.
//
// The rules run in the same space as this file, so nothing it says is trusted: host/verify.ts reads its answers as a stranger's.
// @ts-expect-error the game's own module, beside this one in the sealed space
import { make } from './rules.js'
import { answer, type RunnerAsk } from './answer'
import { still } from './still'

const Answer = Response
const fresh = still()

export default {
  async fetch(req: Request): Promise<Response> {
    const ask = (await req.json()) as RunnerAsk
    fresh()
    return new Answer(JSON.stringify(answer(make, ask)))
  },
}
