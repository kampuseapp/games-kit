// What runs a game's own code on the machine of whoever checks it: a process that may read one folder and write none, with no other
// programs, workers, add-ons or code made from text, none of the machine's settings, and a limit on time and memory. cli/check.ts
// starts it (`sealed`) on modules built beforehand; this file is what runs inside.
//
// It is one more wall and not a promise: on this version of Node the network is only taken away by name. That is why the code is read
// first, why the check on a pull request also runs with no network at all, and why nobody runs a stranger's game on their own computer.
import { still } from '../host/still'
import type { Guide } from '../src/guide'
import { fuzz, notPlain, rulesOf, status, viewOf, type FuzzReport, type Note } from '../src/judge'

export type RulesReport = { error?: string; notes?: Note[]; has?: { moves: boolean; timeout: boolean; leave: boolean }; scores?: boolean; runs?: { players: number; games: number; ended: number; wins: number[]; draws: number; problems: FuzzReport['problems'] }[]; said?: string[] }

const [mode, file, mark, ...counts] = process.argv.slice(2)
const print = process.stdout.write.bind(process.stdout)
for (const name of ['process', 'fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest', 'navigator', 'Worker', 'BroadcastChannel', 'localStorage', 'sessionStorage', 'require', 'module', 'Buffer'])
  try {
    Object.defineProperty(globalThis, name, { value: undefined, writable: false, configurable: false })
  } catch {
    // Not there in this version.
  }

if (mode === 'tests') await import(file)
else if (mode === 'guide') {
  // Every step of guide.ts: a state the rules know, which they can show. (Its taps are pressed on the screen, so only there.)
  let report: RulesReport = {}
  try {
    const { default: guide } = (await import(file)) as { default: Guide }
    // A game played alone has no rules: its states are its screen's own.
    const rules = guide.rules === null ? null : rulesOf(guide.rules, []).rules
    if (guide.steps.length !== Number(counts[1])) throw new Error(`guide.ts has ${guide.steps.length} steps, and "how" in game.json ${counts[1]}: one for each.`)
    guide.steps.forEach((step, i) => {
      try {
        if (!step.play.length) throw new Error('nothing happens in it.')
        if (step.state === undefined) {
          if (!rules) throw new Error('it has no state to begin with.')
          return
        }
        const odd = notPlain(step.state, 'state')
        if (odd) throw new Error(`${odd}.`)
        if (!rules) return
        status(rules, step.state, Number(counts[0]), [])
        viewOf(rules, step.state, 0, [])
      } catch (e) {
        throw new Error(`step ${i + 1}: ${e instanceof Error ? e.message : String(e)}`)
      }
    })
  } catch (e) {
    report = { error: e instanceof Error ? e.message : String(e) }
  }
  print(`\n${mark}${JSON.stringify(report)}\n`)
} else {
  let report: RulesReport
  try {
    const notes: Note[] = []
    // As in Kampüse: the room is nailed down before the rules are set up in it.
    const { make } = (await import(file)) as { make: () => unknown }
    still()
    const { rules, has } = rulesOf(make(), notes)
    // Every text the rules say in English, met along the way: each must have its Turkish.
    const said = new Set<string>()
    const hear = (line: unknown) => {
      const text = typeof line === 'string' ? line : (line as { text?: unknown } | null)?.text
      if (typeof text === 'string' && text && said.size < 300) said.add(text)
    }
    const { say } = rules
    const heard = say ? { ...rules, say: (state: unknown, side: number | null) => { const line = say(state, side); hear(line); return line } } : rules
    report = {
      has,
      notes,
      scores: !!rules.scores,
      runs: has.moves
        ? counts.map(Number).map((players) => {
            const r = fuzz(heard, { games: 300, players, seed: 7 + players, fresh: () => rulesOf(make(), []).rules })
            return { players, games: r.games, ended: r.ended, wins: r.wins, draws: r.draws, problems: r.problems }
          })
        : [],
      said: [...said],
    }
  } catch (e) {
    report = { error: e instanceof Error ? e.message : String(e) }
  }
  // Marked with a word made up for this run, so that nothing the rules print can pass for the report.
  print(`\n${mark}${JSON.stringify(report)}\n`)
}
