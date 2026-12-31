// How to play, shown by the game itself. The board in Kampüse's "How to play" is the real one: a finger presses it where guide.ts says,
// your rules judge what your screen sends, and your screen draws what comes of it. So it always looks as the game does.
//
//   import { defineGuide } from '@kampuse/games-kit/guide'
//   import rules from './rules'
//
//   export default defineGuide(rules, [
//     { state: { … }, play: [{ tap: '[data-cell="4"]' }, { side: 1, move: { cell: 0 } }] },
//   ])
//
// One step for each line of "how" in game.json, in the same order.
import { guiding } from './guiding'
import { play, rulesOf, status, stepSeed, viewOf, type Step } from './judge'
import type { Rules } from './rules'

export type GuideStep<State, Move> = {
  /** The game as the step begins, as your rules keep it. Left out: as the step before left it (or as a game starts, in the first). */
  state?: State
  /** What happens, one after the other: a finger pressing something on your screen (a CSS selector), somebody else's move, or a pause (ms). */
  play: ({ tap: string } | { side: number; move: Move } | { wait: number })[]
  /** What chance brings (ctx.random): another number, other dice. */
  seed?: number
}
export type Guide = { rules: unknown; steps: GuideStep<unknown, unknown>[] }

const BEFORE = 900
const FINGER = 700
const AFTER = 1_150

export function defineGuide<State, Move, View>(rules: Rules<State, Move, View>, steps: GuideStep<State, Move>[]): Guide {
  const r = rulesOf(rules, []).rules
  let state: unknown = null
  let run = 0
  const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))
  guiding.run = (n, on) => {
    const mine = ++run
    const step = steps[n]
    if (!step) return on.done()
    const seed = step.seed ?? n + 1
    let made = 0
    const look = (still = false) => on.show({ view: viewOf(r, state, on.side, []), ...status(r, state, on.players, []) }, still)
    const take = (what: { op: 'start' } | { op: 'move'; side: number; move: unknown }) => {
      const out = play(r, { ...what, seed: stepSeed(seed, made++), now: 0 } as Step, state, on.players, [])
      if ('refused' in out) return console.error(`guide.ts, step ${n + 1}: the rules turned a move down: ${out.refused.text}`)
      state = out.state
    }
    guiding.move = (move) => {
      if (mine !== run) return
      take({ op: 'move', side: on.side, move })
      look()
    }
    void (async () => {
      if (step.state !== undefined) state = step.state
      else if (n === 0 || state === null) take({ op: 'start' })
      look(true)
      await wait(BEFORE)
      for (const act of step.play) {
        if (mine !== run) return
        if ('wait' in act) {
          await wait(act.wait)
          continue
        }
        if ('tap' in act) {
          const at = document.querySelector(act.tap)
          if (!at) {
            console.error(`guide.ts, step ${n + 1}: there is no ${act.tap} on the screen.`)
            continue
          }
          const { left, top, width, height } = at.getBoundingClientRect()
          const finger = document.createElement('div')
          finger.className = 'k-finger'
          finger.textContent = '👆'
          finger.style.left = `${left + width / 2}px`
          finger.style.top = `${top + height / 2}px`
          document.body.append(finger)
          await wait(FINGER)
          finger.remove()
          if (mine !== run) return
          at.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
        } else {
          take({ op: 'move', side: act.side, move: act.move })
          look()
        }
        await wait(AFTER)
      }
      if (mine === run) on.done()
    })()
  }
  return { rules, steps: steps as GuideStep<unknown, unknown>[] }
}
