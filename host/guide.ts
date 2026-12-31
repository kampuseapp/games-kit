// "How to play", played by the game itself: its sealed page once more, in a frame of its own, going through the steps of its guide.ts one
// after the other and round again. The simulator and Kampüse both show it with this. The page plays it alone: nothing of the game
// going on behind it is in here, and nothing said in here reaches that game.
import type { TimeOfDay } from '../src/protocol'
import { openFrame, type GameFrame } from './frame'

export type GuideOptions = {
  src: string
  title: string
  game: { id: string; players: { min: number }; how: unknown[]; /** Played alone. */ solo?: boolean }
  lang: 'tr' | 'en'
  time: TimeOfDay
  /** The step that is being shown, for its words. */
  at(step: number): void
  problem?(text: string, data?: unknown): void
}

/** How long a step's end is looked at, and how long a page may take over a step before the next comes anyway. */
const LOOK = 900
const LONGEST = 20_000
const NAMES = ['', 'Deniz', 'Ece', 'Mert']

export function openGuide(o: GuideOptions): GameFrame {
  let step = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const then = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      step = (step + 1) % o.game.how.length
      o.at(step)
      frame.send({ t: 'guide', step })
      then(LONGEST)
    }, ms)
  }
  const players = Array.from({ length: o.game.players.min }, (_, side) => ({ side, name: NAMES[side] || (o.lang === 'tr' ? 'Sen' : 'You'), in: true }))
  const frame = openFrame({
    src: o.src,
    title: o.title,
    greet: () => {
      then(LONGEST)
      return [{ t: 'welcome', game: o.game.id, kind: o.game.solo ? 'solo' : 'table', me: players[0], players, lang: o.lang, time: o.time, watching: false, guide: true }, { t: 'guide', step }]
    },
    heard: (msg) => {
      if (msg.t === 'guided') then(LOOK)
    },
    problem: o.problem,
  })
  frame.el.tabIndex = -1
  return { ...frame, get ready() { return frame.ready }, close() { clearTimeout(timer); frame.close() } }
}
