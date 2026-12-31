// A game at a table, kept as Kampüse keeps one: the seats, whose turn it is, the turn's clock, who left,
// and the state the rules return, with every step recorded so the game can be replayed at the end. Seats
// can be played by bots, which pick at random from the rules' moves().

import type { Answer } from '../host/verify'
import { clocks, isEarly, endWithoutLeave, hostRefusal, stepSeed, type BotLevel, type Said, type Shown, type Step } from '../src/judge'
import { LIMITS, fill, jsonBytes, type HostMsg, type Player, type Result } from '../src/protocol'
import type { GameMeta } from './games'
import { RulesRunner } from './rules-client'

/** A side, or the one watching. */
export type Who = number | 'w'

export type Level = 'info' | 'warn' | 'error'

export type TableOut = {
  /** Sends a message to a player's screen (or the watcher's). */
  send(who: Who, msg: HostMsg): void
  /** A move was turned down: shown by the frame round the game. */
  refused(who: Who, why: Said): void
  log(level: Level, who: string, text: string, data?: unknown): void
  /** Something on the table changed: draw it again. */
  changed(): void
}

/** How long a bot thinks before it moves (ms). */
const BOT_MS = 700

export class Table {
  state: unknown = null
  shown: Shown | null = null
  seq = 0
  turn: number[] = []
  over: Result | null = null
  /** When the next clock runs out (ms), or null: each side has its own, from when it came to be waited for, as in Kampüse. */
  ends: number | null = null
  private since: number[]
  /** Every step the rules took, to replay. */
  steps: Step[] = []
  /** Whether the game, replayed from its steps in fresh rules, came out the same. */
  replay: 'checking' | 'same' | 'different' | null = null
  /** The rules failed and the game cannot go on. */
  broken: string | null = null
  /** The sides a bot plays. */
  readonly bots = new Map<number, BotLevel>()
  private idle: number[]
  private recent: number[][]
  private seed = (Math.random() * 2 ** 32) >>> 0
  private queue: Promise<void> = Promise.resolve()
  private botTimer = 0
  private closed = false

  constructor(
    readonly meta: GameMeta,
    readonly seats: Player[],
    readonly runner: RulesRunner,
    private clock: boolean,
    private out: TableOut,
  ) {
    this.idle = seats.map(() => 0)
    this.since = seats.map(() => 0)
    this.recent = seats.map(() => [])
  }

  /** One thing at a time, in order, as messages come. */
  private run(fn: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(fn).catch((e: unknown) => {
      this.broken = e instanceof Error ? e.message : String(e)
      this.out.log('error', 'rules', this.broken)
      this.out.changed()
    })
    return this.queue
  }

  private name = (side: number) => this.seats[side]?.name ?? `side ${side}`
  private seedFor = () => stepSeed(this.seed, this.steps.length)
  private seatsIn = () => this.seats.map((s) => s.in)

  start(): Promise<void> {
    return this.run(async () => {
      await this.step({ op: 'start', seed: this.seedFor(), now: Date.now() }, null)
    })
  }

  /** The table is gone (a new game): no more bot moves or clocks. */
  close() {
    this.closed = true
    clearTimeout(this.botTimer)
  }

  /** A move from a screen (or a bot): passed to the rules if it is that side's turn and within the limits. */
  move(who: Who, move: unknown, by: 'screen' | 'bot' = 'screen'): Promise<void> {
    return this.run(async () => {
      if (who === 'w') return this.refuse(who, 'You are watching.')
      if (this.broken) return this.refuse(who, 'The game hit a problem.')
      const why = hostRefusal({ turn: this.turn, over: this.over, in: this.seatsIn() }, who)
      if (why) return this.refuse(who, why)
      let bytes: number
      try {
        bytes = jsonBytes(move)
      } catch {
        this.out.log('warn', this.name(who), 'The move is not JSON (a loop inside it?).')
        return this.refuse(who, 'That move cannot be sent.')
      }
      if (bytes > LIMITS.moveBytes) {
        this.out.log('warn', this.name(who), `The move is ${bytes} bytes. The limit is ${LIMITS.moveBytes}.`)
        return this.refuse(who, 'That move is too big.')
      }
      const now = Date.now()
      this.recent[who] = this.recent[who].filter((at) => now - at < 1000)
      if (this.recent[who].length >= LIMITS.movesPerSecond) {
        this.out.log('warn', this.name(who), `More than ${LIMITS.movesPerSecond} moves in a second: refused.`)
        return this.refuse(who, 'Not so fast.')
      }
      this.recent[who].push(now)
      if (by === 'bot') this.out.log('info', `🤖 ${this.name(who)}`, 'move', move)
      if (await this.step({ op: 'move', side: who, move, seed: this.seedFor(), now }, who)) this.idle[who] = 0
    })
  }

  /** A player left the table. */
  leave(side: number): Promise<void> {
    return this.run(() => this.gone(side, 'left the table.'))
  }

  /** Turns the clock on or off. */
  setClock(on: boolean) {
    this.clock = on
    for (const side of this.turn) this.since[side] = Date.now()
    this.restartClock()
    this.broadcast()
  }

  /** A bot takes a seat, or gives it back. */
  setBot(side: number, level: BotLevel | null) {
    if (level) this.bots.set(side, level)
    else this.bots.delete(side)
    this.out.log('info', this.name(side), level ? `is played by a robot (${level}).` : 'is played by hand again.')
    this.nextBot()
    this.out.changed()
  }

  /** Called a few times a second: the clock running out for whoever's turn it is. */
  tick() {
    if (this.ends === null || Date.now() < this.ends || this.over || this.broken) return
    const due = this.turn.filter((side) => this.since[side] + this.meta.turnSeconds * 1000 <= Date.now())
    this.ends = null
    void this.run(async () => {
      for (const side of due) {
        if (this.over || !this.turn.includes(side)) continue
        // Waited for though they left: their turn runs out all the same.
        if (!this.seats[side]?.in) {
          await this.step({ op: 'timeout', side, seed: this.seedFor(), now: Date.now() }, null)
          continue
        }
        this.idle[side]++
        if (this.idle[side] >= LIMITS.idleTurns) {
          await this.gone(side, `let the clock run out ${LIMITS.idleTurns} turns in a row, which counts as leaving.`)
          continue
        }
        const has = this.runner.has
        if (has?.timeout || has?.moves) {
          this.out.log('info', this.name(side), has.timeout ? 'ran out of time (rules.timeout).' : 'ran out of time: a random move from rules.moves is played.')
          await this.step({ op: 'timeout', side, seed: this.seedFor(), now: Date.now() }, null)
        } else await this.gone(side, 'ran out of time, which counts as leaving (the rules have no timeout() or moves()).')
      }
    })
  }

  /** What a screen is told about the game now, or null before the first view. */
  viewFor(who: Who): HostMsg | null {
    if (!this.shown) return null
    const view = who === 'w' ? this.shown.watcher : this.shown.views[who]
    return { t: 'view', view, turn: this.turn, ends: this.ends, now: Date.now(), seq: this.seq, over: this.over }
  }

  private refuse(who: Who, why: string | Said) {
    const said = typeof why === 'string' ? { text: why } : why
    this.out.send(who, { t: 'refused', reason: fill(said.text, said.vars, this.seats.map((s) => s.name)) })
    this.out.refused(who, said)
  }

  private async gone(side: number, why: string) {
    const seat = this.seats[side]
    if (!seat?.in || this.over) return
    seat.in = false
    this.bots.delete(side)
    this.out.log('info', seat.name, why)
    for (const who of this.everyone()) this.out.send(who, { t: 'players', players: this.seats })
    if (this.runner.has?.leave) {
      await this.step({ op: 'leave', side, seed: this.seedFor(), now: Date.now() }, null)
      return
    }
    this.over = endWithoutLeave(this.seatsIn())
    this.turn = []
    this.seq++
    this.restartClock()
    this.out.log('info', 'kit', 'The game ended: everyone still in wins (the rules have no leave()).')
    this.broadcast()
  }

  /** Asks the rules to take a step; true when they took it. */
  private async step(step: Step, from: number | null): Promise<boolean> {
    let res: Answer
    try {
      res = await this.runner.ask({ op: 'step', step, state: this.state, players: this.seats.length }, this.seats.length)
    } catch (e) {
      // Stuck (stopped by the time limit), broken, or answering nonsense: the step is dropped and the state stays as it was.
      const why = e instanceof Error ? e.message : String(e)
      // A new game was started meanwhile: no fault of the rules.
      if (this.closed) return false
      this.out.log('error', 'rules', why)
      if (from !== null) this.refuse(from, 'The game hit a problem.')
      if (step.op !== 'move') {
        this.broken = why
        this.out.changed()
      }
      return false
    }
    if ('refused' in res) {
      const bot = from !== null && this.bots.has(from)
      const why = fill(res.refused.text, res.refused.vars)
      this.out.log(bot ? 'error' : 'info', this.name(from ?? 0), bot ? `rules.moves listed a move that rules.move turned down: ${why}` : `move turned down: ${why}`, step.op === 'move' ? step.move : undefined)
      if (from !== null) this.refuse(from, res.refused)
      return false
    }
    if (!('shown' in res)) return false
    this.state = res.state
    this.shown = res.shown
    this.steps.push(step)
    this.seq++
    this.since = clocks(this.turn, this.since, this.shown.turn, step.op === 'start' ? null : step.side, Date.now(), isEarly(this.steps.length, this.seats.length))
    this.turn = this.shown.turn
    this.over = this.shown.over
    for (const side of this.turn)
      if (!this.seats[side]?.in) this.out.log('warn', 'rules', `rules.turn lists side ${side}, who has left. Skip them in leave(), or the clock will run out on them.`)
    this.restartClock()
    this.broadcast()
    if (this.over) void this.checkReplay()
    return true
  }

  private restartClock() {
    this.ends = this.clock && this.turn.length && !this.over ? Math.min(...this.turn.map((side) => this.since[side])) + this.meta.turnSeconds * 1000 : null
  }

  private everyone(): Who[] {
    return [...this.seats.map((s) => s.side), 'w']
  }

  private broadcast() {
    for (const who of this.everyone()) {
      const msg = this.viewFor(who)
      if (msg) this.out.send(who, msg)
    }
    this.nextBot()
    this.out.changed()
  }

  /** When it is a robot's turn: it thinks a moment, then plays (src/judge.ts botMove). */
  private nextBot() {
    clearTimeout(this.botTimer)
    const side = this.turn.find((s) => this.bots.has(s) && this.seats[s]?.in)
    if (side === undefined || this.over || this.broken || this.closed || !this.runner.has?.moves) return
    const seq = this.seq
    this.botTimer = window.setTimeout(async () => {
      if (this.closed || this.seq !== seq) return
      try {
        const res = await this.runner.ask({ op: 'bot', state: this.state, side, players: this.seats.length, level: this.bots.get(side) ?? 'mid', seed: this.seedFor(), now: Date.now() }, this.seats.length)
        if (this.closed || this.seq !== seq || !('move' in res)) return
        if (res.move === null) return this.out.log('error', 'rules', `It is ${this.name(side)}'s turn, but rules.moves lists nothing for them.`)
        void this.move(side, res.move, 'bot')
      } catch (e) {
        if (!this.closed) this.out.log('error', 'rules', e instanceof Error ? e.message : String(e))
      }
    }, BOT_MS)
  }

  /** The finished game played again from its steps, in rules loaded afresh: it must end the same. */
  private async checkReplay() {
    this.replay = 'checking'
    this.out.changed()
    const fresh = new RulesRunner(this.runner.url)
    try {
      const res = await fresh.run({ op: 'replay', steps: this.steps, players: this.seats.length }, 10_000)
      if (res.final === JSON.stringify(this.state)) {
        this.replay = 'same'
        this.out.log('info', 'kit', `Replay check: the game played again from its ${this.steps.length} steps ends the same. ✓`)
      } else {
        this.replay = 'different'
        this.out.log(
          'error',
          'kit',
          'Replay check: played again from its steps, the game ends differently. The rules depend on something besides the state and ctx (Math.random, Date.now, or a variable kept outside the state).',
        )
      }
    } catch (e) {
      this.replay = 'different'
      this.out.log('error', 'kit', `Replay check failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      fresh.terminate()
      this.out.changed()
    }
  }
}
