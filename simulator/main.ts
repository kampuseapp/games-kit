// The simulator: a game played at a pretend Kampüse table, in the frame Kampüse draws round it (stage.ts), in the sealed page it will
// live in. Two ways to look at it: Play, as a student does, against robots (this is what a preview opens with); and Workbench, with
// every player's screen side by side, a log of every message and problem, and the state the rules keep.
import '../theme/colors.css'
import './style.css'
import type { BotLevel, FuzzReport } from '../src/judge'
import { TIMES, type HostMsg, type Player, type ScreenMsg, type TimeOfDay } from '../src/protocol'
import { $, h } from './dom'
import { COMMIT, GAMES, rulesUrl, type GameMeta } from './games'
import { seatsFor, watcher } from './people'
import { RulesRunner } from './rules-client'
import { Stage, playSound, type Lang } from './stage'
import { Table, type Level, type Who } from './table'

type Mode = 'play' | 'bench'
const oneOf = <T extends string>(v: string | null, list: readonly T[], or: T): T => (list.includes(v as T) ? (v as T) : or)

// ---------- settings, kept in the address so a reload comes back to the same game ----------

const params = new URLSearchParams(location.search)
const settings = {
  game: params.get('game') ?? '',
  mode: oneOf<Mode>(params.get('mode'), ['play', 'bench'], import.meta.env.DEV ? 'bench' : 'play'),
  players: Number(params.get('players')) || 0,
  clock: params.get('clock') !== 'off',
  lang: oneOf<Lang>(params.get('lang'), ['tr', 'en'], 'tr'),
  time: oneOf<TimeOfDay>(params.get('time'), TIMES, 'day'),
  robots: oneOf<BotLevel>(params.get('robots'), ['low', 'mid', 'high'], 'mid'),
}
const remember = () => {
  const q = new URLSearchParams({ game: settings.game, mode: settings.mode, players: String(settings.players), clock: settings.clock ? 'on' : 'off', lang: settings.lang, time: settings.time, robots: settings.robots })
  history.replaceState(null, '', `?${q}`)
}

// ---------- the log ----------

type Entry = { at: number; level: Level; who: string; text: string; data?: unknown }
const entries: Entry[] = []
let problemsOnly = false

function log(level: Level, who: string, text: string, data?: unknown) {
  entries.push({ at: Date.now(), level, who, text, data })
  if (entries.length > 600) entries.splice(0, entries.length - 600)
  if (level !== 'info') console[level === 'error' ? 'error' : 'warn'](`[kit] ${who}: ${text}`)
  drawLog()
}

function drawLog() {
  if (settings.mode !== 'bench') return
  const list = $('log')
  const near = list.scrollHeight - list.scrollTop - list.clientHeight < 40
  const shown = problemsOnly ? entries.filter((e) => e.level !== 'info') : entries
  list.replaceChildren(
    ...shown.slice(-300).map((e) => {
      const time = new Date(e.at).toLocaleTimeString([], { hour12: false })
      const head = h('div', { class: 'entry-head' }, h('span', { class: 'entry-time' }, time), h('b', {}, e.who), h('span', {}, e.text))
      if (e.data === undefined) return h('div', { class: `entry ${e.level}` }, head)
      return h('details', { class: `entry ${e.level}` }, h('summary', {}, head), h('pre', {}, JSON.stringify(e.data, null, 2)))
    }),
  )
  const problems = entries.filter((e) => e.level !== 'info').length
  $('problems').textContent = problems ? String(problems) : ''
  if (near) list.scrollTop = list.scrollHeight
}

// ---------- the game ----------

type Screen = { who: Who; player: Player; stage: Stage; status: HTMLElement; robot: HTMLButtonElement | null; paused: boolean }
let game: GameMeta | undefined
let table: Table | null = null
let runner: RulesRunner | null = null
let screens: Screen[] = []
let fuzzed: FuzzReport | null = null
/** The games whose guide has been seen: as in Kampüse, it opens by itself the first time only. */
const guided = new Set<string>()
/** Solo games: each round's score. */
let scores: { score: number; final: boolean }[] = []

const nameOf = (who: Who) => (who === 'w' ? watcher().name : table?.seats[who]?.name ?? String(who))
const sent = (who: Who, msg: HostMsg) => log('info', `→ ${nameOf(who)}`, msg.t, msg)
const screenOf = (who: Who) => screens.find((s) => s.who === who)

function greet(who: Who, player: Player): HostMsg[] {
  const list: HostMsg[] = [{ t: 'welcome', game: game!.id, kind: game!.kind, me: player, players: table?.seats ?? [player], lang: settings.lang, time: settings.time, watching: who === 'w' }]
  const view = table?.viewFor(who)
  if (view) list.push(view)
  if (screenOf(who)?.paused) list.push({ t: 'pause' })
  for (const msg of list) sent(who, msg)
  // Its frame is up: from now on it hears of every change.
  queueMicrotask(draw)
  return list
}

function heard(who: Who, msg: ScreenMsg) {
  if (msg.t !== 'sound' && msg.t !== 'buzz') log('info', `← ${nameOf(who)}`, msg.t, msg)
  const stage = screenOf(who)?.stage
  switch (msg.t) {
    case 'move':
      if (game!.kind === 'solo') log('warn', nameOf(who), 'Solo games have no moves: report the score with score().')
      else void table?.move(who, msg.move)
      break
    case 'score': {
      if (game!.kind === 'table') return log('warn', nameOf(who), 'score() is for solo games. A table game ends when rules.result says so.')
      const open = scores.find((s) => !s.final)
      if (open) Object.assign(open, { score: msg.score, final: msg.final })
      else scores.push({ score: msg.score, final: msg.final })
      stage?.score(msg.score, msg.final)
      draw()
      break
    }
    case 'sound':
      if (settings.mode === 'play' || who === 0) playSound(msg.sound)
      break
    case 'buzz':
      navigator.vibrate?.(30)
      break
    case 'leave':
      stage?.askLeave()
      break
  }
}

function screenFor(who: Who, player: Player): Screen {
  const g = game!
  const stage = new Stage({
    game: g, who, me: player, players: table?.seats ?? [player], lang: settings.lang, time: settings.time,
    greet: () => greet(who, player),
    heard: (msg) => heard(who, msg),
    problem: (text, data) => log('warn', nameOf(who), text, data),
    leave: () => {
      if (settings.mode === 'play') void newGame()
      else if (table && who !== 'w') void table.leave(who)
    },
    again: () => void newGame(),
    guide: settings.mode === 'play' && !guided.has(g.id),
  })
  if (settings.mode === 'play') guided.add(g.id)
  const status = h('span', { class: 'phone-status' })
  const robot = who !== 'w' && g.kind === 'table' ? h('button', { class: 'btn btn-small', title: 'A robot plays this seat, as well as chosen above' }, '🤖') : null
  robot?.addEventListener('click', () => {
    if (!table || who === 'w') return
    if (!runner?.has?.moves) return log('warn', 'kit', 'Robots pick from rules.moves(): add moves() to the rules first.')
    table.setBot(who, table.bots.has(who) ? null : settings.robots)
    draw()
  })
  return { who, player, stage, status, robot, paused: false }
}

/** A screen on the workbench: a phone, with what the maker can do to it under it. */
function bench(s: Screen): HTMLElement {
  const pause = h('button', { class: 'btn btn-small', title: 'As if the student closed the phone app for a moment' }, '⏸')
  pause.addEventListener('click', () => {
    s.paused = !s.paused
    pause.textContent = s.paused ? '▶' : '⏸'
    const msg: HostMsg = { t: s.paused ? 'pause' : 'resume' }
    s.stage.frame.send(msg)
    sent(s.who, msg)
  })
  return h(
    'section',
    { class: 'phone' },
    h('header', { class: 'phone-top' }, h('b', {}, s.player.name), h('span', { class: 'chip' }, s.who === 'w' ? 'watching' : `side ${s.who}`), s.status, s.robot, pause, h('button', { class: 'btn btn-small', title: 'Reload this screen (the game goes on)', onclick: () => s.stage.frame.reload() }, '↻')),
    s.stage.el,
  )
}

async function newGame() {
  table?.close()
  runner?.terminate()
  for (const s of screens) s.stage.close()
  table = null
  runner = null
  fuzzed = null
  screens = []
  scores = []
  $('tables').replaceChildren()
  game = GAMES.find((g) => g.id === settings.game) ?? GAMES[0]
  document.body.dataset.mode = settings.mode
  document.documentElement.dataset.time = settings.time
  if (!game) {
    $('tables').append(h('p', { class: 'empty' }, 'No games yet. Start one with: npm run new -- my-game'))
    return draw()
  }
  const g = game
  settings.game = g.id
  const n = g.kind === 'solo' ? 1 : Math.min(g.players.max, Math.max(g.players.min, settings.players || g.players.min))
  settings.players = n
  remember()
  drawControls()
  log('info', 'kit', `New game: ${g.name.en}, ${n} player${n > 1 ? 's' : ''}.`)
  for (const problem of g.problems) log('warn', 'game.json', problem)

  const seats = seatsFor(n)
  if (g.kind === 'table') {
    const mine = (runner = new RulesRunner(rulesUrl(g), (note) => log(note.level, 'rules', note.text)))
    try {
      await mine.load()
    } catch (e) {
      if (runner !== mine) return
      const why = e instanceof Error ? e.message : String(e)
      log('error', 'rules', why)
      $('tables').append(h('p', { class: 'empty' }, `The rules did not load: ${why}`))
      return draw()
    }
    // Another game was asked for meanwhile.
    if (runner !== mine) return
    table = new Table(g, seats, mine, settings.clock, {
      send(who, msg) {
        const s = screenOf(who)
        if (!s?.stage.frame.ready) return
        s.stage.frame.send(msg)
        sent(who, msg)
      },
      refused: (who, why) => screenOf(who)?.stage.refused(why),
      log,
      changed: draw,
    })
    if (settings.mode === 'play' && mine.has?.moves) for (const s of seats.slice(1)) table.bots.set(s.side, settings.robots)
  }
  const shown: [Who, Player][] = settings.mode === 'play' ? [[0, seats[0]]] : seats.map((p) => [p.side, p])
  if (settings.mode === 'bench' && g.kind === 'table') shown.push(['w', watcher()])
  screens = shown.map(([who, player]) => screenFor(who, player))
  $('tables').replaceChildren(...screens.map((s) => (settings.mode === 'play' ? s.stage.el : bench(s))))
  await table?.start()
  draw()
}

// ---------- fuzzing ----------

/** Plays 200 random games in rules loaded afresh, picking from moves(), and logs what broke. */
async function runFuzz() {
  if (!game || game.kind !== 'table') return
  const button = $<HTMLButtonElement>('fuzz')
  button.disabled = true
  const players = settings.players
  const fresh = new RulesRunner(rulesUrl(game))
  try {
    const report = (await fresh.run({ op: 'fuzz', opts: { games: 200, players, seed: (Math.random() * 2 ** 32) >>> 0 } }, 60_000)).report!
    fuzzed = report
    const names = seatsFor(players).map((p) => p.name)
    log(
      report.problems.length ? 'warn' : 'info',
      'fuzz',
      `${report.games} random games, ${players} players: ${report.ended} ended (wins: ${report.wins.map((n, side) => `${names[side]} ${n}`).join(', ')}; draws ${report.draws}), ${report.steps} moves, ${report.ms} ms. ${report.problems.length ? `${report.problems.length} problem(s):` : 'No problems. ✓'}`,
    )
    for (const p of report.problems) log('error', 'fuzz', `${p.text} (first in game ${p.game + 1}, step ${p.step}${p.times > 1 ? `; ${p.times} times` : ''})`, p.example === undefined ? undefined : { move: p.example })
  } catch (e) {
    log('error', 'fuzz', e instanceof Error ? e.message : String(e))
  } finally {
    fresh.terminate()
    button.disabled = false
    draw()
  }
}

// ---------- drawing ----------

function drawControls() {
  const g = game
  $('title').textContent = settings.mode === 'play' && g ? g.name[settings.lang] : 'Kampüse Games Kit'
  document.title = `${g ? `${g.name[settings.lang]} · ` : ''}Kampüse Games Kit`
  $('game').replaceChildren(...GAMES.map((x) => h('option', { value: x.id, selected: x.id === g?.id }, `${x.emoji} ${x.name[settings.lang]}${x.example ? ' (example)' : ''}`)))
  $('game').hidden = GAMES.length < 2
  const players = $<HTMLSelectElement>('players')
  players.replaceChildren()
  if (g?.kind === 'table') for (let n = g.players.min; n <= g.players.max; n++) players.append(h('option', { value: n, selected: n === settings.players }, `👥 ${n}`))
  players.hidden = players.options.length < 2
  $('clock-wrap').hidden = $('robots').hidden = g?.kind !== 'table'
  $('fuzz').hidden = g?.kind !== 'table' || settings.mode === 'play'
  $<HTMLInputElement>('clock').checked = settings.clock
  for (const id of ['lang', 'time', 'robots'] as const) $<HTMLSelectElement>(id).value = settings[id]
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-mode]')) b.classList.toggle('on', b.dataset.mode === settings.mode)
  $('stamp').textContent = [COMMIT && `commit ${COMMIT.slice(0, 7)}`, g?.hash && `${g.id} ${g.hash.slice(0, 12)}`].filter(Boolean).join(' · ')
}

function statusOf(who: Who): string {
  if (!table) return ''
  if (who === 'w') return table.over ? 'over' : ''
  if (!table.seats[who].in) return 'left'
  if (table.over) return table.over.winners.includes(who) ? '🏆 won' : table.over.winners.length ? 'lost' : 'draw'
  if (!table.turn.includes(who)) return ''
  return table.ends === null ? '⏳' : `⏳ ${Math.max(0, Math.ceil((table.ends - Date.now()) / 1000))} s`
}

function draw() {
  if (table?.shown)
    for (const s of screens) {
      const line = table.shown.says[s.who === 'w' ? table.seats.length : s.who] ?? null
      s.stage.turn({ turn: table.turn, ends: table.ends, over: table.over, players: table.seats, scores: table.shown.scores, line, bots: new Set(table.bots.keys()) })
      s.robot?.classList.toggle('btn-honey', s.who !== 'w' && table.bots.has(s.who))
    }
  if (settings.mode === 'bench') drawState()
}

function drawState() {
  const pane = $('state')
  if (!game) return pane.replaceChildren()
  if (game.kind === 'solo') {
    const best = [...scores].sort((a, b) => b.score - a.score)
    return pane.replaceChildren(
      h('h3', {}, 'Scores'),
      best.length ? h('ol', { class: 'scores' }, ...best.map((s) => h('li', {}, h('b', {}, String(s.score)), s.final ? '' : ' (playing)'))) : h('p', { class: 'muted' }, 'No score yet. The screen sends them with score(n), and score(n, true) when a round ends.'),
    )
  }
  if (!table) return pane.replaceChildren(h('p', { class: 'muted' }, 'The rules did not load. See the log.'))
  const t = table
  const replay = { checking: '… checking', same: '✓ same end', different: '✗ different end', null: 'when the game ends' }[String(t.replay) as 'null']
  const fact = (k: string, v: string) => [h('dt', {}, k), h('dd', {}, v)]
  pane.replaceChildren(
    h(
      'dl',
      { class: 'facts' },
      ...fact('step', `${t.steps.length} (seq ${t.seq})`),
      ...fact('turn', t.turn.length ? t.turn.map((s) => `${nameOf(s)} (${s})`).join(', ') : '–'),
      ...fact('result', t.over ? (t.over.winners.length ? `won: ${t.over.winners.map(nameOf).join(', ')}` : 'draw') : '–'),
      ...fact('replay', replay),
      ...fact('rules', t.broken ? `✗ ${t.broken}` : (['moves', 'timeout', 'leave'] as const).map((k) => `${k}() ${runner?.has?.[k] ? '✓' : '–'}`).join(' · ')),
      ...fact('fuzz', fuzzed ? `${fuzzed.ended}/${fuzzed.games} ended · ${fuzzed.problems.length ? `✗ ${fuzzed.problems.length} problem(s), see the log` : '✓ no problems'}` : runner?.has?.moves ? 'not run (🎲 Fuzz)' : 'needs moves()'),
    ),
    h('h3', {}, 'State (what the rules keep)'),
    h('pre', {}, JSON.stringify(t.state, null, 2)),
    // Side by side, so anything one player may not see stands out in another's view.
    h('h3', {}, 'What each one sees'),
    h('div', { class: 'views' }, ...(t.shown ? [...t.shown.views.map((v, side): [string, unknown] => [`${nameOf(side)} (side ${side})`, v]), ['Watcher', t.shown.watcher] as [string, unknown]].map(([who, v]) => h('div', {}, h('b', {}, who), h('pre', {}, JSON.stringify(v, null, 2)))) : [h('p', { class: 'muted' }, 'Nothing yet.')])),
  )
}

// ---------- wiring ----------

const pick = (id: string, set: (value: string) => void) =>
  $(id).addEventListener('change', (e) => {
    set((e.target as HTMLSelectElement).value)
    void newGame()
  })
pick('game', (v) => { settings.game = v; settings.players = 0 })
pick('players', (v) => (settings.players = Number(v)))
pick('lang', (v) => (settings.lang = v as Lang))
pick('robots', (v) => (settings.robots = v as BotLevel))
$('time').addEventListener('change', (e) => {
  settings.time = (e.target as HTMLSelectElement).value as TimeOfDay
  document.documentElement.dataset.time = settings.time
  remember()
  for (const s of screens) s.stage.time(settings.time)
})
$('clock').addEventListener('change', (e) => {
  settings.clock = (e.target as HTMLInputElement).checked
  remember()
  table?.setClock(settings.clock)
})
$('new').addEventListener('click', () => void newGame())
$('fuzz').addEventListener('click', () => void runFuzz())
$('only-problems').addEventListener('change', (e) => {
  problemsOnly = (e.target as HTMLInputElement).checked
  drawLog()
})
$('clear').addEventListener('click', () => {
  entries.length = 0
  drawLog()
})
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-mode]'))
  b.addEventListener('click', () => {
    settings.mode = b.dataset.mode as Mode
    void newGame().then(drawLog)
  })
for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-tab]'))
  tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll<HTMLElement>('[data-tab]')) t.classList.toggle('on', t === tab)
    for (const pane of document.querySelectorAll<HTMLElement>('[data-pane]')) pane.hidden = pane.dataset.pane !== tab.dataset.tab
  })

setInterval(() => {
  table?.tick()
  for (const s of screens) {
    s.stage.tick(game?.turnSeconds ?? 30)
    s.status.textContent = statusOf(s.who)
  }
}, 250)

// A game's files saved (cli/plugin.ts): new rules start a new game; a new screen reloads the screens, and the game goes on.
import.meta.hot?.on('kit:rules', (data: { id: string }) => {
  if (game?.folder !== data.id) return
  log('info', 'kit', 'The rules changed: a new game.')
  void newGame()
})
import.meta.hot?.on('kit:screen', (data: { id: string }) => {
  if (game?.folder !== data.id) return
  log('info', 'kit', 'The screen changed: the screens reload, and the game goes on.')
  for (const s of screens) s.stage.frame.reload()
})

void newGame()
