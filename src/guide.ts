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
// One step for each line of "how" in game.json, in the same order. A game played alone has no rules to ask: defineSoloGuide, below.
import { guiding } from './guiding'
import { play, rulesOf, status, stepSeed, viewOf, type Step } from './judge'
import type { Rules } from './rules'

/** What the finger does: presses something on your screen (a CSS selector), carries it to something else, or waits (ms). */
export type Hand = { tap: string } | { drag: string; to: string } | { wait: number }
export type GuideStep<State, Move> = {
  /** The game as the step begins, as your rules keep it. Left out: as the step before left it (or as a game starts, in the first). */
  state?: State
  /** What happens, one after the other: the finger's doing, or somebody else's move. */
  play: (Hand | { side: number; move: Move })[]
  /** What chance brings (ctx.random): another number, other dice. */
  seed?: number
}
export type SoloStep<State> = { /** What your screen is to show as the step begins: it gets this with kampuse.on('guide', …). */ state: State; play: Hand[] }
/** `rules`: null for a game played alone. */
export type Guide = { rules: unknown; steps: GuideStep<unknown, unknown>[] }

const BEFORE = 900
const FINGER = 700
const CARRY = 850
const THERE = 450
const AFTER = 1_150

const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))
const middle = (el: Element) => {
  const { left, top, width, height } = el.getBoundingClientRect()
  return { x: left + width / 2, y: top + height / 2 }
}
type Spot = ReturnType<typeof middle>
const pointer = (el: Element, type: string, { x, y }: Spot) =>
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }))

/** The finger, which does one thing after the other. `on`: whether this step is still the one being shown. */
async function hand(act: Hand, step: number, on: () => boolean) {
  if ('wait' in act) return wait(act.wait)
  const find = (selector: string) => {
    const el = document.querySelector(selector)
    if (!el) console.error(`guide.ts, step ${step + 1}: there is no ${selector} on the screen.`)
    return el
  }
  const from = find('tap' in act ? act.tap : act.drag)
  const to = 'to' in act ? find(act.to) : from
  if (!from || !to) return
  const start = middle(from)
  const finger = document.createElement('div')
  finger.className = 'k-finger'
  finger.textContent = '👆'
  const point = ({ x, y }: Spot) => {
    finger.style.left = `${x}px`
    finger.style.top = `${y}px`
  }
  point(start)
  document.body.append(finger)
  await wait(FINGER)
  if (on()) {
    if ('tap' in act) {
      finger.remove()
      pointer(from, 'pointerdown', start)
      pointer(from, 'pointerup', start)
      from.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    } else {
      const end = middle(to)
      pointer(from, 'pointerdown', start)
      for (let t = 0, began = performance.now(); t < 1 && on(); ) {
        await new Promise(requestAnimationFrame)
        t = Math.min(1, (performance.now() - began) / CARRY)
        const way = t * t * (3 - 2 * t)
        const now = { x: start.x + (end.x - start.x) * way, y: start.y + (end.y - start.y) * way }
        point(now)
        pointer(from, 'pointermove', now)
      }
      // Held there a moment: what it is about to do can be seen.
      if (on()) await wait(THERE)
      pointer(from, on() ? 'pointerup' : 'pointercancel', end)
    }
  }
  finger.remove()
}

let run = 0
/** Goes through a step: how it begins, then one thing after the other. */
async function go(acts: (() => void | Promise<void>)[], begin: () => void, done: () => void) {
  const mine = ++run
  // The finger is no pointer the browser knows, so it cannot be captured: what it does goes to what it took hold of anyway.
  Element.prototype.setPointerCapture = Element.prototype.releasePointerCapture = () => {}
  begin()
  await wait(BEFORE)
  for (const act of acts) {
    if (mine !== run) return
    await act()
    if (mine !== run) return
    await wait(AFTER)
  }
  if (mine === run) done()
}
const still = () => {
  const mine = run
  return () => mine === run
}

export function defineGuide<State, Move, View>(rules: Rules<State, Move, View>, steps: GuideStep<State, Move>[]): Guide {
  const r = rulesOf(rules, []).rules
  let state: unknown = null
  guiding.run = (n, on) => {
    const step = steps[n]
    if (!step) return on.done()
    const seed = step.seed ?? n + 1
    let made = 0
    const look = (quiet = false) => on.show({ view: viewOf(r, state, on.side, []), ...status(r, state, on.players, []) }, quiet)
    const take = (what: { op: 'start' } | { op: 'move'; side: number; move: unknown }) => {
      const out = play(r, { ...what, seed: stepSeed(seed, made++), now: 0 } as Step, state, on.players, [])
      if ('refused' in out) return console.error(`guide.ts, step ${n + 1}: the rules turned a move down: ${out.refused.text}`)
      state = out.state
    }
    const move = (side: number, what: unknown) => {
      take({ op: 'move', side, move: what })
      look()
    }
    const begin = () => {
      const shown = still()
      guiding.move = (what) => {
        if (shown()) move(on.side, what)
      }
      if (step.state !== undefined) state = step.state
      else if (n === 0 || state === null) take({ op: 'start' })
      look(true)
    }
    void go(step.play.map((act) => () => ('side' in act ? move(act.side, act.move) : hand(act, n, still()))), begin, on.done)
  }
  return { rules, steps: steps as GuideStep<unknown, unknown>[] }
}

/**
 * The same for a game played alone. Your screen is told what each step begins with, and shows it as if it had been so all along; from
 * there the finger plays it as a student would.
 *
 *   export default defineSoloGuide<State>([{ state: { … }, play: [{ drag: '[data-piece="0"]', to: '[data-cell="12"]' }] }])
 *   kampuse.on('guide', (state) => show(state as State))          // in screen.ts
 */
export function defineSoloGuide<State>(steps: SoloStep<State>[]): Guide {
  guiding.run = (n, on) => {
    const step = steps[n]
    if (!step) return on.done()
    void go(step.play.map((act) => () => hand(act, n, still())), () => on.set(step.state), on.done)
  }
  return { rules: null, steps: steps as GuideStep<unknown, unknown>[] }
}
