// How to play as a game plays it itself, what is asked of a game.json for it, and robots that choose for themselves.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { KIT, readGame } from '../cli/build-game'
import guide from '../examples/xox/guide'
import { readScreenMsg } from '../src/protocol'
import { defineRules } from '../src/rules'
import { botMove, rulesOf } from '../src/judge'

test('XOX has a guide with a step for each line of "how"', () => {
  const { manifest } = readGame(join(KIT, 'examples/xox'))
  assert.equal(manifest.guide, true)
  assert.equal(guide.steps.length, manifest.how.length)
})
test('a game played alone has one too, with nothing to ask of rules', async () => {
  const { manifest } = readGame(join(KIT, 'examples/ari'))
  const { default: alone } = await import('../examples/ari/guide')
  assert.deepEqual([manifest.kind, manifest.guide, alone.rules, alone.steps.length], ['solo', true, null, manifest.how.length])
})
test('a screen may say that a step of its guide was played, and nothing more with it', () => {
  assert.deepEqual(readScreenMsg({ t: 'guided', step: 9 }), { t: 'guided' })
})

/** Guess a number nobody was shown. */
const secret = (bot: (state: { n: number }) => { n: number } | null) =>
  rulesOf(
    defineRules<{ n: number; over: boolean }, { n: number }, null>({
      setup: () => ({ n: 7, over: false }),
      turn: (s) => (s.over ? [] : [0]),
      move: (s, _side, m) => (m.n > 9 ? ({ refused: 'Too high.' } as const) : { ...s, over: m.n === s.n }),
      moves: () => [{ n: 1 }],
      view: () => null,
      result: (s) => (s.over ? { winners: [0] } : null),
      good: () => assert.fail('good() is not asked where there is a bot()'),
      bot,
    }),
    [],
  ).rules
const asked = (bot: (state: { n: number }) => { n: number } | null) => botMove(secret(bot), { n: 7, over: false }, 0, 2, 'high', 1, 0, [])

test('a robot plays what bot() chooses, listed by moves() or not', () => assert.deepEqual(asked(() => ({ n: 4 })), { n: 4 }))
test('a choice the rules turn down, or none, is any legal move', () => {
  assert.deepEqual(asked(() => ({ n: 12 })), { n: 1 })
  assert.deepEqual(asked(() => null), { n: 1 })
})
