// The frame Kampüse draws round a game: the players and their scores, whose turn it is, the clock, why a move was refused, how to play,
// who won, the way out, and who made it. In Kampüse it is Kampüse's own; this one looks and behaves like it, so a game is made and
// looked at as students will see it. The board in the middle is the game's sealed page (host/frame.ts).
import { openFrame, type GameFrame } from '../host/frame'
import { openGuide } from '../host/guide'
import type { Said } from '../src/judge'
import { fill, type HostMsg, type Player, type Result, type ScreenMsg, type Sound, type TimeOfDay } from '../src/protocol'
import { h } from './dom'
import { screenUrl, type GameMeta } from './games'
import { COLORS } from './people'
import type { Who } from './table'

export type Lang = 'tr' | 'en'
/** What is Kampüse's own to say. */
const TR: Record<string, string> = {
  'Your turn': 'Sıra sende', '{name} is thinking…': '{name} düşünüyor…', 'Everyone is playing': 'Herkes oynuyor', 'You won': 'Kazandın', '{name} won': '{name} kazandı', 'You share the win': 'Birinciliği paylaştın',
  '{names} share the win': '{names} birinciliği paylaştı', Draw: 'Berabere', You: 'Sen', Watching: 'İzliyorsun', 'How to play': 'Nasıl oynanır', 'Got it': 'Anladım', 'Made by {name}': 'Yapan: {name}',
  'Leave the table?': 'Masadan kalkıyor musun?', 'It counts as losing.': 'Oyunu kaybetmiş sayılırsın.', Stay: 'Kal', Leave: 'Kalk', 'Play again': 'Bir daha', Close: 'Kapat', 'Your score: {n}': 'Puanın: {n}', 'left the table': 'masadan kalktı',
  'Best: {n}': 'En iyi: {n}', 'Not your turn.': 'Sıra sende değil.', 'The game is over.': 'Oyun bitti.', 'You have left this game.': 'Bu oyundan ayrıldın.', 'Not so fast.': 'Biraz yavaş.', 'The game hit a problem.': 'Oyunda bir sorun çıktı.',
}
export const say = (lang: Lang, text: string, vars?: Record<string, string | number>) => fill(lang === 'tr' ? TR[text] ?? text : text, vars)

/** What the frame shows of a table game after each step. */
export type StageTurn = { turn: number[]; ends: number | null; over: Result | null; players: Player[]; scores: (number | string | null)[] | null; line: Said | null; bots: ReadonlySet<number> }

export type StageOptions = {
  game: GameMeta
  who: Who
  me: Player
  players: Player[]
  lang: Lang
  time: TimeOfDay
  /** What the screen is sent when it takes its line. */
  greet(): HostMsg[]
  heard(msg: ScreenMsg): void
  problem(text: string, data?: unknown): void
  leave(): void
  again(): void
  /** Show how to play as the game opens, as Kampüse does the first time. */
  guide: boolean
}

export class Stage {
  readonly el: HTMLElement
  readonly frame: GameFrame
  private readonly seats: HTMLElement
  private readonly bar: HTMLElement
  private readonly line: HTMLElement
  private readonly note: HTMLElement
  private readonly felt: HTMLElement
  private now: StageTurn | null = null
  private nope: { text: string; until: number } | null = null
  private best: number | null = null
  private closed = false
  private demo: GameFrame | null = null

  constructor(private o: StageOptions) {
    const { game } = o
    this.seats = h('div', { class: 'seats' })
    this.bar = h('i', {})
    this.line = h('span', { class: 'say-line' })
    this.note = h('span', { class: 'say-note' })
    this.felt = h('div', { class: `felt felt-${game.table}` })
    this.frame = openFrame({ src: screenUrl(game), title: game.name[o.lang], greet: () => o.greet(), heard: (m) => o.heard(m), problem: (t, d) => o.problem(t, d) })
    this.felt.append(this.frame.el)
    // A game written for kit 1 draws all of this itself: it gets the whole panel, and only the way out.
    const old = game.kit === 1
    this.el = h(
      'section',
      { class: `stage${old ? ' stage-old' : ''}`, 'data-time': o.time, 'aria-label': game.name[o.lang] },
      h('header', { class: 'stage-top' }, old ? h('b', { class: 'stage-name' }, `${game.emoji} ${game.name[o.lang]}`) : this.seats, h('button', { class: 'x', 'aria-label': this.t('Close'), onclick: () => this.askLeave() }, '✕')),
      h('div', { class: 'clock' }, this.bar),
      this.felt,
      old
        ? null
        : h(
            'footer',
            { class: 'stage-foot' },
            h('p', { class: 'say', 'aria-live': 'polite' }, this.note, this.line),
            h('p', { class: 'credit' }, h('button', { class: 'how', onclick: () => this.guide() }, this.t('How to play')), game.by ? h('span', {}, `· ${this.t('Made by {name}', { name: `@${game.by}` })}`) : null),
          ),
    )
    this.drawSeats()
    if (o.guide && !old && game.how.length) this.guide()
  }

  private t(text: string, vars?: Record<string, string | number>) {
    return say(this.o.lang, text, vars)
  }
  /** A line of the game's own, in the player's language. */
  private own(said: Said): string {
    const text = this.o.lang === 'tr' ? this.o.game.tr[said.text] ?? TR[said.text] ?? said.text : said.text
    return fill(text, said.vars, this.players.map((p) => p.name))
  }
  private get players() {
    return this.now?.players ?? this.o.players
  }

  time(time: TimeOfDay) {
    this.el.dataset.time = time
    this.o.time = time
    this.frame.send({ t: 'time', time })
  }

  turn(now: StageTurn) {
    this.now = now
    this.nope = null
    this.drawSeats()
    this.draw()
  }

  refused(why: Said) {
    this.nope = { text: this.own(why), until: Date.now() + 4_000 }
    this.draw()
  }

  /** A solo game's score, above the board. */
  score(score: number, final: boolean) {
    if (final) this.best = Math.max(this.best ?? score, score)
    this.line.textContent = this.t('Your score: {n}', { n: score })
    this.note.textContent = this.best === null ? '' : this.t('Best: {n}', { n: this.best })
  }

  /** Four times a second: the clock's bar, and a refusal that has been read. */
  tick(turnSeconds: number) {
    if (this.closed) return
    const n = this.now
    const mine = !!n && n.turn.includes(this.o.me.side)
    const left = n && !n.over && n.ends !== null ? Math.max(0, (n.ends - Date.now()) / 1000) : null
    this.bar.style.width = left === null ? '0' : `${Math.min(100, (left / turnSeconds) * 100)}%`
    this.bar.className = left !== null && left < 6 ? 'late' : mine ? 'mine' : ''
    if (this.nope && this.nope.until < Date.now()) {
      this.nope = null
      this.draw()
    }
  }

  private drawSeats() {
    const { game, me, lang } = this.o
    if (game.kind === 'solo') return this.seats.replaceChildren(h('b', { class: 'stage-name' }, `${game.emoji} ${game.name[lang]}`))
    const n = this.now
    // You first, then the others in the order they play.
    const from = Math.max(0, me.side)
    const all = this.players.map((_, i) => this.players[(from + i) % this.players.length])
    this.seats.className = `seats seats-${all.length}`
    this.seats.replaceChildren(
      ...all.map((p) => {
        const score = n?.scores?.[p.side]
        const won = !!n?.over?.winners.includes(p.side)
        return h(
          'div',
          { class: `seat${n && !n.over && n.turn.includes(p.side) ? ' on' : ''}${won ? ' won' : ''}${p.in ? '' : ' gone'}`, 'data-side': p.side, title: p.in ? p.name : `${p.name}: ${this.t('left the table')}` },
          h('span', { class: 'head' }, h('span', { class: 'face', style: `--c:${COLORS[p.side]}` }, n?.bots.has(p.side) ? '🤖' : [...p.name][0]), game.colors ? h('span', { class: 'colour', 'data-side': p.side }, h('i', { class: 'k-mark', 'data-side': game.colors === 'xo' ? 'xo'[p.side] : p.side })) : null),
          h('span', { class: 'who' }, h('b', {}, p.side === me.side ? this.t('You') : p.name), score === null || score === undefined ? null : h('small', {}, String(score))),
        )
      }),
    )
  }

  private draw() {
    const n = this.now
    if (!n) return
    const me = this.o.me.side
    const name = (side: number) => this.players[side]?.name ?? ''
    const others = (sides: number[]) => new Intl.ListFormat(this.o.lang, { type: 'conjunction' }).format(sides.map(name))
    const w = n.over?.winners
    const said = w
      ? !w.length
        ? this.t('Draw')
        : w.includes(me)
          ? this.t(w.length > 1 ? 'You share the win' : 'You won')
          : this.t(w.length > 1 ? '{names} share the win' : '{name} won', { name: name(w[0]), names: others(w) })
      : n.turn.includes(me)
        ? this.t('Your turn')
        : n.turn.length > 1
          ? this.t('Everyone is playing')
          : this.t('{name} is thinking…', { name: name(n.turn[0]) })
    const nope = this.nope && !n.over ? this.nope.text : null
    this.line.textContent = nope ?? said
    this.line.classList.toggle('nope', !!nope)
    this.note.textContent = nope ? '' : n.line ? this.own(n.line) : ''
    this.el.classList.toggle('over', !!n.over)
    this.el.querySelector('.end')?.remove()
    if (n.over && this.o.game.kit === 2) this.el.querySelector('.stage-foot')!.prepend(h('div', { class: 'end' }, h('button', { class: 'btn btn-honey', onclick: () => this.o.again() }, this.t('Play again'))))
  }

  private card(...kids: (Node | string)[]) {
    const shade = h('div', { class: 'shade' }, h('div', { class: 'card', role: 'dialog' }, ...kids))
    shade.addEventListener('click', (e) => e.target === shade && shade.remove())
    this.el.append(shade)
    shade.querySelector<HTMLElement>('.btn-honey')?.focus({ preventScroll: true })
    return shade
  }

  guide() {
    this.el.querySelector('.shade')?.remove()
    const { game, lang } = this.o
    const shade = this.card(
      h('div', { class: 'card-title' }, `${game.emoji} ${game.name[lang]}`),
      ...(game.guide ? this.playing() : [h('ol', { class: 'steps' }, ...game.how.map((s) => h('li', {}, s[lang])))]),
      h('button', { class: 'btn btn-honey', onclick: () => shade.remove() }, this.t('Got it')),
    )
    // The card gone (however it went), its board goes too.
    const gone = new MutationObserver(() => {
      if (shade.isConnected) return
      gone.disconnect()
      this.demo?.close()
      this.demo = null
    })
    gone.observe(this.el, { childList: true })
  }

  /** The game's own board, playing guide.ts, with the words of each step under it. */
  private playing(): HTMLElement[] {
    const { game, lang, time } = this.o
    const words = h('p', { class: 'guide-say' }, game.how[0][lang])
    const dots = game.how.map((_, i) => h('i', { class: i ? '' : 'on' }))
    this.demo?.close()
    this.demo = openGuide({
      src: screenUrl(game), title: this.t('How to play'), game: { ...game, solo: game.kind === 'solo' }, lang, time,
      at: (n) => {
        words.textContent = game.how[n][lang]
        dots.forEach((d, i) => (d.className = i === n ? 'on' : ''))
      },
      problem: (t, d) => this.o.problem(t, d),
    })
    return [h('div', { class: `guide felt felt-${game.table}${game.kind === 'solo' ? ' tall' : ''}` }, this.demo.el), words, h('div', { class: 'guide-dots', 'aria-hidden': 'true' }, ...dots)]
  }

  /** The way out: asked first while a game is going on. */
  askLeave() {
    if (this.o.game.kind === 'solo' || this.o.me.side < 0 || !this.now || this.now.over || !this.players[this.o.me.side]?.in) return this.o.leave()
    const shade = this.card(
      h('div', { class: 'card-title' }, this.t('Leave the table?')),
      h('p', { class: 'card-text' }, this.t('It counts as losing.')),
      h('div', { class: 'two' }, h('button', { class: 'btn', onclick: () => shade.remove() }, this.t('Stay')), h('button', { class: 'btn btn-alert', onclick: () => { shade.remove(); this.o.leave() } }, this.t('Leave'))),
    )
  }

  close() {
    this.closed = true
    this.demo?.close()
    this.frame.close()
    this.el.remove()
  }
}

// ---------- sounds ----------

let audio: AudioContext | null = null
const NOTES: Record<Sound, [number, number, OscillatorType][]> = {
  tap: [[520, 0.04, 'triangle']], place: [[300, 0.07, 'triangle']], take: [[240, 0.09, 'triangle']], flip: [[640, 0.05, 'triangle'], [480, 0.05, 'triangle']],
  dice: [[210, 0.04, 'square'], [260, 0.04, 'square'], [230, 0.05, 'square']], pop: [[760, 0.05, 'sine']], good: [[660, 0.09, 'triangle'], [880, 0.14, 'triangle']], bad: [[220, 0.12, 'triangle'], [170, 0.16, 'triangle']],
}
/** Stand-ins for Kampüse's sounds, by the same names. */
export function playSound(sound: Sound) {
  audio ??= new AudioContext()
  if (audio.state === 'suspended') void audio.resume()
  let at = audio.currentTime + 0.01
  for (const [hz, long, type] of NOTES[sound]) {
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = type
    osc.frequency.value = hz
    gain.gain.setValueAtTime(0.12, at)
    gain.gain.exponentialRampToValueAtTime(0.001, at + long)
    osc.connect(gain).connect(audio.destination)
    osc.start(at)
    osc.stop(at + long)
    at += long
  }
}
