// Arı Avı: a solo game. There are no rules to run: the screen plays the round and reports the score, which Kampüse shows above it.
// (A solo game's score is the phone's word, so Kampüse keeps solo boards friendly, not prized.)
import { connect } from '@kampuse/games-kit'

export type Bee = { x: number; y: number; gold?: boolean }

const ROUND_MS = 30_000
const kampuse = await connect()

const app = document.getElementById('app')!
app.innerHTML = '<div class="field"></div><span class="time k-chip k-num" hidden></span><button class="go k-btn k-btn-honey"></button>'
const field = app.querySelector<HTMLElement>('.field')!
const time = app.querySelector<HTMLElement>('.time')!
const go = app.querySelector<HTMLButtonElement>('.go')!

let score = 0
let left = 0
let paused = false

function tick() {
  if (paused) return
  left -= 100
  time.textContent = kampuse.t('{n} s', { n: Math.ceil(left / 1000) })
  if (Math.random() < 0.16) spawn()
  if (left > 0) return
  clearInterval(timer)
  field.replaceChildren()
  time.hidden = true
  go.hidden = false
  go.textContent = kampuse.t('Again')
  kampuse.score(score, true)
}

function spawn() {
  const gold = Math.random() < 0.08
  const bee = show({ x: 10 + Math.random() * 80, y: 15 + Math.random() * 75, gold })
  setTimeout(() => bee.remove(), gold ? 700 : 1200)
}

function show({ x, y, gold }: Bee) {
  const bee = document.createElement('button')
  bee.className = `bee${gold ? ' gold' : ''}`
  bee.textContent = '🐝'
  bee.setAttribute('aria-label', kampuse.t('Bee'))
  bee.style.left = `${x}%`
  bee.style.top = `${y}%`
  bee.onpointerdown = () => {
    score += gold ? 5 : 1
    kampuse.score(score)
    kampuse.sound(gold ? 'good' : 'pop')
    bee.remove()
  }
  field.append(bee)
  return bee
}

let timer = 0
go.textContent = kampuse.t('Play')
go.onclick = () => {
  score = 0
  left = ROUND_MS
  kampuse.score(0)
  go.hidden = true
  time.hidden = false
  clearInterval(timer)
  timer = window.setInterval(tick, 100)
}

// Put away for a moment (the phone app closed): the round waits.
kampuse.on('pause', () => (paused = true))
kampuse.on('resume', () => (paused = false))

// "How to play" (guide.ts): the bees a step begins with. These wait for the finger.
kampuse.on('guide', (bees) => {
  go.hidden = true
  field.replaceChildren()
  for (const bee of bees as Bee[]) show(bee)
})
