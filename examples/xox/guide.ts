// How to play, played on XOX's own board: a step for each line of "how" in game.json.
import { defineGuide } from '@kampuse/games-kit/guide'
import rules, { type State } from './rules'

const at = (cells: State['cells']): State => ({ cells, next: 0, line: null, winners: null, late: null })
const [X, O, _] = [0, 1, null] as const

export default defineGuide(rules, [
  { state: at([_, _, _, _, _, _, _, _, _]), play: [{ tap: '.k-cell:nth-child(5)' }, { side: 1, move: { cell: 0 } }] },
  { state: at([O, _, X, _, X, O, _, _, _]), play: [{ tap: '.k-cell:nth-child(7)' }] },
])
