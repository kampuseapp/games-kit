// The games the simulator can open (cli/plugin.ts reads their folders).
import { COMMIT, GAMES as FOUND } from 'virtual:kampuse-games'
import type { Manifest } from '../src/manifest'

export type GameMeta = Manifest & {
  folder: string
  example: boolean
  /** What is wrong with the game, if anything. */
  problems: string[]
  /** Its Turkish, by the English it stands for. */
  tr: Record<string, string>
  /** Which version it is, in a build. */
  hash: string
}

/** Your games first, then the examples. */
export const GAMES: GameMeta[] = [...FOUND].sort((a, b) => Number(a.example) - Number(b.example) || a.name.tr.localeCompare(b.name.tr, 'tr'))
export { COMMIT }

export const screenUrl = (g: GameMeta) => new URL(`g/${g.folder}/screen.html`, document.baseURI).href
export const rulesUrl = (g: GameMeta) => new URL(`g/${g.folder}/rules.js`, document.baseURI).href
