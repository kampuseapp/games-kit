// What Kampüse and the simulator share: each player's own clock, and an answer from the rules' sealed space read as a stranger's.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import xox from '../examples/xox/rules'
import { readAnswer } from '../host/verify'
import { FIRST_TURN_MS, clocks, fuzz as judged, rulesOf } from '../src/judge'
import { LIMITS } from '../src/protocol'
import { fuzz } from '../src/testing'

test('a turn starts its own clock, and the one before it stops', () => {
  assert.deepEqual(clocks([0], [100, 0], [1], 0, 500), [0, 500])
})
test('when several play at once, a move gives nobody else more time', () => {
  assert.deepEqual(clocks([0, 1, 2], [100, 100, 100], [1, 2], 0, 500), [0, 100, 100])
  assert.deepEqual(clocks([0, 1], [100, 100], [0, 1], 0, 500), [500, 100])
})
test('the start starts everyone who is waited for', () => {
  assert.deepEqual(clocks([], [0, 0, 0], [0, 2], null, 500), [500, 0, 500])
  // The first turns are longer.
  assert.deepEqual(clocks([0], [100, 0], [1], 0, 500, true), [0, 500 + FIRST_TURN_MS])
})

const shown = { turn: [0], over: null, views: [{}, {}], watcher: {}, scores: null, says: [null, null, null] }
const step = (more: object, top: object = {}) => readAnswer(JSON.stringify({ ok: true, state: { n: 1 }, shown: { ...shown, ...more }, ...top }), 'step', 2)
test('a true answer is read', () => {
  assert.deepEqual(step({}), { state: { n: 1 }, shown })
})
const LIES: Record<string, () => unknown> = {
  'a turn for a side that is not there': () => step({ turn: [7] }),
  'a side twice': () => step({ turn: [0, 0] }),
  'a turn that is no list': () => step({ turn: '0' }),
  'nobody to wait for in a game that goes on': () => step({ turn: [] }),
  'a winner who is not there': () => step({ over: { winners: [2] } }),
  'a view short': () => step({ views: [{}] }),
  'no view for whoever watches': () => step({ watcher: undefined }),
  'a view too big': () => step({ views: ['x'.repeat(LIMITS.viewBytes + 1), {}] }),
  'a state too big': () => step({}, { state: 'x'.repeat(LIMITS.stateBytes + 1) }),
  'a line of text that is none': () => step({ says: [] }),
  'something else than JSON': () => readAnswer('<html>', 'step', 2),
  'nothing': () => readAnswer('null', 'step', 2),
}
for (const [name, lie] of Object.entries(LIES)) test(`turned down: ${name}`, () => assert.throws(lie))

/** XOX whose view() keeps the computer busy when `late` says so. */
const slowly = (late: () => boolean) => ({
  ...xox,
  view: (...a: Parameters<typeof xox.view>) => {
    for (const until = late() ? performance.now() + LIMITS.rulesMs + 10 : 0; performance.now() < until; );
    return xox.view(...a)
  },
})
test('a computer that was busy for a moment is no fault of the rules', () => {
  let n = 0
  assert.deepEqual(fuzz(slowly(() => ++n === 20), { games: 5, seed: 3 }).problems, [])
})
test('rules that are slow every time are told', () => {
  const { problems } = fuzz(slowly(() => true), { games: 1, seed: 3 })
  assert.ok(problems.length > 0 && problems.every((p) => p.text.startsWith('rules.view took')))
})

test('rules that keep something for the next move are found out, though each game starts them over', () => {
  const make = () => {
    let moves = 0
    return {
      ...xox,
      setup: (...a: Parameters<typeof xox.setup>) => {
        moves = 0
        return xox.setup(...a)
      },
      move: (...a: Parameters<typeof xox.move>) => {
        const out = xox.move(...a)
        return 'refused' in out ? out : { ...out, moves: ++moves }
      },
    }
  }
  const rules = () => rulesOf(make(), []).rules
  assert.deepEqual(judged(rules(), { games: 5 }).problems, [])
  assert.match(judged(rules(), { games: 5, fresh: rules }).problems[0]?.text ?? '', /ended differently/)
})
