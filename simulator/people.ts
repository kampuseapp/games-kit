// The students the simulator seats at a table: made up. Their faces are drawn by the frame round the game, as Kampüse draws them: a
// game's screen is told a name and a side, and nothing else.
import type { Player } from '../src/protocol'

const NAMES = ['Ayşe', 'Mert', 'Zeynep', 'Can']
export const COLORS = ['#ffc233', '#2bb673', '#b9a4f5', '#ff8a8d']

/** The players for a game of `n`, by side. */
export const seatsFor = (n: number): Player[] => NAMES.slice(0, n).map((name, side) => ({ side, name, in: true }))
/** Someone watching. */
export const watcher = (): Player => ({ side: -1, name: 'Deniz', in: true })
