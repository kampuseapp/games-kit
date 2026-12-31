# Kampüse Games Kit

Make games for [Kampüse](https://kampuse.com). You write the board and its rules. Kampüse brings the rest: the players and their
faces, whose turn it is, the clock, messages, how to play, who won, robots, invites, day and night, and the students.

To make a game, start in **[kampuseapp/games](https://github.com/kampuseapp/games)**: it has this kit in it. This page is how a game is
written.

## A game is a folder

| File | |
|---|---|
| `game.json` | its name, players, clock, how to play, and your username |
| `screen.ts` | the board, as one player sees it |
| `rules.ts` | what the game allows (games at a table) |
| `tr.json` | the Turkish for every text |
| `guide.ts` | "How to play", played on your own board (about ten lines) |
| `style.css` | your own style, if you need any: it is in the page by itself |
| pictures, sounds | if you need them: import them from `screen.ts` |
| `rules.test.ts` | your tests, if you like |

`examples/xox` is a whole game at a table, `examples/ari` one played alone. Both are short: read them first.

## game.json

```json
{
  "id": "my-game",
  "kit": 2,
  "name": { "tr": "Oyunum", "en": "My Game" },
  "emoji": "🎲",
  "kind": "table",
  "players": { "min": 2, "max": 4 },
  "turnSeconds": 30,
  "about": { "tr": "Tek satırda ne olduğu.", "en": "What it is, in a line." },
  "how": [{ "tr": "Sıran gelince bir kareye dokun.", "en": "On your turn, tap a square." }],
  "by": "your-kampuse-username",
  "table": "green"
}
```

`id` is the folder's name and never changes. `kind` is `table`, or `solo` for a game played alone for a score. `how` is one to six short
steps. `by` can be left out if you have no account yet. `table` is the colour behind the board: navy, green, plum, teal, brick or paper.
If your pieces are in the players' colours, add `"colors": true` and Kampüse shows each player's colour and mark by their name (`"xo"` if
the marks are X and O).

## The screen

```ts
import { connect } from '@kampuse/games-kit'

const kampuse = await connect<View>()

kampuse.on('view', ({ view, over }) => draw(view))   // after every change, and at once
kampuse.on('refused', () => shake())                 // Kampüse has said why
button.onclick = () => kampuse.move({ cell: 4 })     // for the rules to judge

kampuse.myTurn                    // whether it is your move
kampuse.me, kampuse.players       // { side, name, in }; side -1 is someone watching
kampuse.t('Pick a card')          // text in the player's language, from tr.json
kampuse.sound('place')            // tap, place, take, flip, dice, pop, good, bad
kampuse.buzz()
kampuse.score(120, true)          // solo games: the score, and whether the round is over
kampuse.on('pause', …), kampuse.on('resume', …), kampuse.on('time', …)
```

Draw the board into `<main id="app">`, and only the board. A screen decides nothing: it draws the view, and sends moves. Its
frame is a phone's, about 360 by 480 for you; some are wider, none much narrower.

### Looking like Kampüse

The theme is in every page already, and follows the time of day. Use it, and there is little left to style.

| | |
|---|---|
| `.k-board` with `--cols`, `--rows` | a board that fits every phone; `--room: 66px` keeps that much height for keys under it |
| `.k-cell`, with `.can` `.picked` `.last` `.won` | its squares: playable, chosen, last played, winning |
| `.k-disc`, `.k-tile` (`.picked`, `.back`) | pieces, tiles and cards |
| `data-side="0"` to `"3"` | a player's colour |
| `.k-mark` with `data-side` | a player's mark, for eyes that cannot tell the colours apart: put it in a piece, `font-size` is its size |
| `.k-btn` (`-honey`, `-small`), `.k-chip`, `.k-card`, `.k-title`, `.k-num` | buttons, labels, panels, words, numbers |
| `.k-drop` `.k-pop` `.k-shake` `.k-glow` | motion |
| `--text` `--ink` `--card` `--surface` `--honey` `--mint` `--alert` … | the colours: [theme/colors.css](theme/colors.css) |

Ink outlines, flat shadows with no blur, honey for what can be pressed. Put a mark in the pieces too, not only a colour.

## The rules

```ts
import { defineRules, refuse } from '@kampuse/games-kit/rules'

export default defineRules<State, Move, View>({
  setup: (ctx) => …,                  // the game as it starts; ctx.players, ctx.random(), ctx.now
  turn: (state) => [state.next],      // whose move it is: usually one side, or several at once
  move(state, side, move, ctx) {      // change the state and return it, or turn the move down
    if (!fits(move)) return refuse('{word} is not in the list.', { word })
    return state
  },
  view: (state, side) => …,           // what a side may see (null: someone watching)
  result: (state) => …,               // { winners: [sides] } once it is over, else null
  moves: (state, side) => […],        // every move they could make

  scores: (state) => […],             // a number for each side, shown by their names
  say: (state, side) => …,            // a line under the board, while it is played
  good: (state, side) => …,           // how good it looks for them: with it, robots play well
  bot: (state, side, level, ctx) => …, // or what a robot plays, where something is hidden and it must not peek
  timeout: (state, side, ctx) => …,   // the clock ran out; without it, a move is made for them
  leave: (state, side, ctx) => …,     // someone left; without it, the game ends for everyone
})
```

The last six are yours to leave out.

- The state is plain JSON, and all there is: the rules are set up anew for every move, so nothing kept outside it is there for the next.
- Chance is `ctx.random()` and time is `ctx.now`, so that a game can be played again the same.
- A move comes from a phone: check everything in it.
- Show nobody what they may not see. Anything in a view can be read by the one it is sent to.
- Level at the top? List everyone who is: they share the win. An empty list is a draw.
- `{p0}` to `{p3}` in a text become the players' names.

## How to play

Kampüse shows the steps in `how`. With a `guide.ts` it shows them on your own board: a finger presses your screen, your rules judge it, and
your screen draws it, in a loop.

```ts
import { defineGuide } from '@kampuse/games-kit/guide'
import rules from './rules'

export default defineGuide(rules, [          // one for each line of "how"
  {
    state: { cells: […], next: 0 },          // the game as this step begins; you are side 0
    play: [
      { tap: '[data-cell="4"]' },            // the finger: anything on your screen
      { side: 1, move: { cell: 0 } },        // somebody else's move
    ],
  },
])
```

`{ drag: '[data-piece="2"]', to: '[data-cell="12"]' }` carries something, and `{ wait: 700 }` waits. Let the board tell it: a few words in `how`
are enough beside it.

A game played alone has no rules to ask. Its steps are `defineSoloGuide([{ state, play }])`, and its screen shows each one with
`kampuse.on('guide', (state) => …)` (see [examples/ari](examples/ari)).

## Trying it

`npm run dev` opens the **workbench**: every player's phone side by side, with a log, the state, and what each player is sent. 🤖 lets a
robot take a seat, 🎲 plays two hundred games to find what breaks. **Play** shows it as a student will see it.

`npm run check -- my-game` is what every game must pass: its files, its Turkish, its code (read by a list of what a game may use), three
hundred games for each number of players, and your tests.

```ts
import { fuzz, startGame } from '@kampuse/games-kit/testing'

const game = startGame(rules, { players: 2, seed: 7 })
game.move(game.turn[0], { cell: 0 })        // { ok: true } or { refused: '…' }
assert.deepEqual(fuzz(rules, { games: 500, players: 2 }).problems, [])
```

Limits: a move 1,500 bytes, a view 16 KB, the state 64 KB; 50 ms for the rules to answer; ten moves a second.

## How a game is kept in its box

`npm run build` makes each game one page with everything in it, whose policy names its one script and allows no connection. It is shown in
a sandboxed frame with an origin of its own, and speaks over one private line, in the few shapes of
[src/protocol.ts](src/protocol.ts). Its rules run apart, where there is nothing to reach. The simulator does the same, so what works here
works in Kampüse, and the same game always comes out the same to the byte: a version is its hash.

So there is no `fetch`, no storage, no `Date.now()` in the rules, and no package but this one. If a game needs something it cannot have,
open an issue and tell us what for.

## From kit 1 to kit 2

A game written for the first kit still runs, and draws its own players and clock. To bring one over:

1. In `game.json`: `"kit": 2`, `name` and `about` in both languages, `how`, `by`.
2. Take the header, clock, messages, leave button, guide and end card out of the screen. Kampüse draws them.
3. `connect('my-game')` becomes `connect()`. `avatar`, `username` and `leave()` are gone.
4. Texts go through `kampuse.t()`, with their Turkish in `tr.json`; scores into `scores()`, notices into `say()`.
5. Colours and buttons become the theme's.

`npm run check-game -- games/my-game`, the first kit's check, still works, and takes a game that has not been brought over.

## Contributing

`npm ci --ignore-scripts`, `npm test`, `npm run types`. Issues and pull requests are welcome; games go to
[kampuseapp/games](https://github.com/kampuseapp/games). Security problems: privately, on the Security tab. MIT, see [LICENSE](LICENSE);
it covers this kit, not the games made with it.
