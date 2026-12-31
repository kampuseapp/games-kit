// Where a game's guide (guide.ts, made with defineGuide) and its screen (connect) meet. A game with no guide has nothing here.
import type { Result } from './protocol'

export type Guiding = {
  /** Whose eyes the guide is seen with. */
  side: number
  players: number
  /** Shows the board so; `still`: at once, with nothing moving, as a step begins. */
  show(turn: { view: unknown; turn: number[]; over: Result | null }, still: boolean): void
  /** The same for a game played alone: its screen is given what the step begins with. */
  set(state: unknown): void
  /** The step has been played. */
  done(): void
}
export const guiding: { run: ((step: number, on: Guiding) => void) | null; move: ((move: unknown) => void) | null } = { run: null, move: null }
