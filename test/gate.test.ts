// The gate: what it must stop, one trick at a time, and what it must let through. Nothing here is run: the code is only read.
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { KIT, buildGame } from '../cli/build-game'
import { check } from '../cli/check'
import { hiddenIn, readCode } from '../cli/code'

const home = realpathSync(mkdtempSync(join(tmpdir(), 'kampuse-gate-')))
after(() => rmSync(home, { recursive: true, force: true }))
let n = 0

/** A game made of XOX with some files changed. */
function game(files: Record<string, string>): string {
  const dir = join(home, `g${++n}`)
  cpSync(join(KIT, 'examples/xox'), dir, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return dir
}
const read = (dir: string) => readCode(dir, ['screen.ts', 'rules.ts', 'more.ts'].map((f) => join(dir, f)).filter(existsSync), false)
const screen = (code: string) => read(game({ 'screen.ts': `import { connect } from '@kampuse/games-kit'\nconst kampuse = await connect<{ word: string }>()\n${code}\n` }))
const rules = (code: string) => read(game({ 'rules.ts': `import { defineRules } from '@kampuse/games-kit/rules'\n${code}\nexport default defineRules<{ n: number }, unknown, unknown>({ setup: () => ({ n: 0 }), turn: () => [0], move: (s) => s, view: () => 0, result: () => null })\n` }))

const SCREENS: Record<string, string> = {
  'fetch by its name': `fetch('/x')`,
  'fetch put together': `(window as any)['fe' + 'tch']('/x')`,
  'fetch through a comma': `(0, fetch)('/x')`,
  'fetch under another name': `const f = fetch; f('/x')`,
  'fetch in an object': `const o = { fetch }; o.fetch('/x')`,
  'window under another name': `const w = window as any; w['fe' + 'tch']('/x')`,
  'window taken apart': `const { fetch: f } = window; f('/x')`,
  'globalThis': `(globalThis as any).fetch('/x')`,
  'self': `(self as any).fetch('/x')`,
  'the window of an event': `document.onclick = (e) => { const v = document.defaultView; v?.open('/x') }`,
  'Function through a function': `(() => 0).constructor('return 1')()`,
  'Function through a function, put together': `((() => 0) as any)['constr' + 'uctor']('return 1')()`,
  'Function through a template': '((() => 0) as any)[`constructor`]("return 1")()',
  'Function taken apart': `const { constructor: C } = (() => 0) as any; C('return 1')()`,
  'Function by Reflect': `Reflect.get(() => 0, 'constr' + 'uctor')`,
  'Function by its prototype': `Object.getPrototypeOf(async () => 0)`,
  eval: `eval('1')`,
  'eval under another name': `const e = eval; e('1')`,
  'a timer with a text': `setTimeout('1', 1)`,
  'a timer with a text from elsewhere': `const s: string = kampuse.lang; setTimeout(s as any as string, 1)`,
  'import()': `await import('./rules')`,
  'import() put together': `await import('./ru' + 'les')`,
  'import.meta.glob': `(import.meta as any).glob('/../../**/*', { eager: true })`,
  'import with a query': `import x from './../../../package.json?raw'; console.log(x)`,
  'import from above': `import x from '../../package.json'; console.log(x)`,
  'import of a module': `import x from 'three'; console.log(x)`,
  'declare': `declare const fetch2: any; fetch2('/x')`,
  storage: `localStorage.setItem('a', '1')`,
  cookies: `document.cookie = 'a=1'`,
  'the page around it': `parent.postMessage(1, '*')`,
  'the page around it, by window': `window.top?.postMessage(1, '*')`,
  'going elsewhere': `location.href = '/x'`,
  'going elsewhere by document': `document.location.href = '/x'`,
  'a new window': `window.open('/x')`,
  'an image from outside': `new Image().src = 'https://example.com/a.png'`,
  'an image from outside, without the scheme': `new Image().src = '//example.com/a.png'`,
  'a frame': `document.createElement('iframe')`,
  'a script': `document.createElement('script')`,
  'a frame in HTML': `document.body.innerHTML = '<iframe></iframe>'`,
  'a handler in HTML': `document.body.innerHTML = '<img src=x onerror=go()>'`,
  'a handler by attribute': `document.body.setAttribute('onclick', 'go()')`,
  WebRTC: `new RTCPeerConnection()`,
  sendBeacon: `navigator.sendBeacon('/x', 'a')`,
  'a worker': `new Worker('/x')`,
  WebAssembly: `new (WebAssembly as any).Module(new Uint8Array())`,
  'a name with a letter that looks like another': `const \u0430 = 1; console.log(\u0430)`,
  'a text that never goes through t': `document.body.textContent = 'Hello there'`,
}
for (const [name, code] of Object.entries(SCREENS))
  test(`screen: ${name} is stopped`, () => assert.ok(screen(code).problems.length > 0))

const RULES: Record<string, string> = {
  'a connection': `const go = () => fetch('/x'); void go`,
  'the machine': `const env = (globalThis as any).process?.env; void env`,
  'process by its name': `// @ts-ignore\nconst env = process.env; void env`,
  document: `// @ts-ignore\nconst d = document; void d`,
  'Math.random': `const r = () => Math.random(); void r`,
  'Math.random taken apart': `const { random } = Math; void random`,
  'Math under another name': `const M = Math; const r = () => M.random(); void r`,
  'the time': `const t = () => Date.now(); void t`,
  'a timer': `// @ts-ignore\nsetTimeout(() => 0, 1)`,
  'a promise': `const p = () => Promise.resolve(1); void p`,
  'Function': `const f = (() => 0).constructor; void f`,
  'the kit for screens': `import { connect } from '@kampuse/games-kit'; void connect`,
  'node': `import fs from 'node:fs'; void fs`,
}
for (const [name, code] of Object.entries(RULES))
  test(`rules: ${name} is stopped`, () => assert.ok(rules(code).problems.length > 0))

test('rules: a trick in a file they import is stopped too', () => {
  const dir = game({ 'more.ts': 'export const r = () => Math.random()\n' })
  writeFileSync(join(dir, 'rules.ts'), readFileSync(join(dir, 'rules.ts'), 'utf8').replace("import { defineRules", "import { r } from './more'\nvoid r\nimport { defineRules"))
  assert.ok(read(dir).problems.some((p) => p.file === 'more.ts'))
})

test('what games do is let through', () => {
  const fine = screen(`
const WORDS = { tr: 1, en: 2 }
const names: Record<string, number> = {}
const board = document.createElement('div')
board.className = 'k-board'
board.setAttribute('aria-label', kampuse.t('The board'))
board.innerHTML = '<span class="k-chip"></span>'
const n = WORDS[kampuse.lang] + (names[kampuse.me.name] ?? 0)
const canvas = document.createElement('canvas')
canvas.getContext('2d')?.fillRect(0, 0, Math.max(1, n), window.innerWidth)
requestAnimationFrame(() => board.classList.add('k-drop'))
const cells = Array.from({ length: 9 }, (_, i) => i).filter((i) => i % 2)
for (const c of cells) board.append(String(cells[c]))
board.addEventListener('pointerdown', (e: PointerEvent) => kampuse.move({ x: e.clientX, at: performance.now() }))
kampuse.on('view', ({ view, over }) => { board.dataset.word = view.word; board.hidden = !!over })
`)
  assert.deepEqual(fine.problems, [])
  assert.ok(fine.said.has('The board'))
})

test('characters that do not show are found, and emoji are not', () => {
  assert.equal(hiddenIn('a.ts', 'const a = 1 \u202e// 2').length, 1)
  assert.equal(hiddenIn('a.ts', 'const a\u200b = 1').length, 1)
  assert.equal(hiddenIn('a.ts', "const a = '👩‍🎓 ❤️ 👨🏽‍💻 ş ğ İ'").length, 0)
})

test('the page holds its policy, its script is the one the policy names, and nothing ends it early', async () => {
  const dir = game({ 'more.ts': `export const s = '</script><b>'\n` })
  writeFileSync(join(dir, 'screen.ts'), `import { s } from './more'\ndocument.title = s\n${readFileSync(join(dir, 'screen.ts'), 'utf8')}`)
  const built = await buildGame(dir)
  assert.equal(built.html.match(/<\/script>/g)?.length, 1)
  assert.match(built.html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-[\w+/=]+'/)
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(built.html))
})

test('a build reads nothing outside the game', async () => {
  writeFileSync(join(home, 'secret.ts'), `export default 'SECRET'\n`)
  writeFileSync(join(home, 'secret.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  for (const [file, text] of [
    ['screen.ts', `import s from '../secret'\nconsole.log(s)\n`],
    ['screen.ts', `import s from '../secret.svg'\nconsole.log(s)\n`],
    ['screen.ts', `import s from './rules.ts?raw'\nconsole.log(s)\n`],
    ['screen.ts', `import s from '/etc/hosts'\nconsole.log(s)\n`],
    ['screen.ts', `import s from 'node:fs'\nconsole.log(s)\n`],
    ['style.css', `body { background: url(../secret.svg) }`],
    ['style.css', `body { background: url(https://example.com/a.svg) }`],
    ['style.css', `@import url(../a.css);`],
  ] as const)
    await assert.rejects(buildGame(game({ [file]: text })), `${file}: ${text}`)
})

test('files: settings, links out, programs and pictures that are not pictures are stopped', async () => {
  const log = console.log
  const out: string[] = []
  console.log = (s: string) => void out.push(String(s))
  try {
    const says = async (files: Record<string, string>, what: RegExp) => {
      out.length = 0
      assert.equal(await check(game(files), {}), false)
      assert.match(out.join('\n'), what)
    }
    await says({ 'postcss.config.js': 'export default {}' }, /no settings/)
    await says({ 'vite.config.ts': 'export default {}' }, /no settings/)
    await says({ 'tsconfig.json': '{}' }, /no settings/)
    await says({ 'package.json': '{}' }, /no dependencies/)
    await says({ '.env': 'A=1' }, /Hidden files/)
    await says({ 'a.png': 'not a picture' }, /not one inside/)
    await says({ 'a.js': '1' }, /TypeScript/)
    await says({ 'a.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>' }, /only drawing/)
    await says({ 'index.html': '<body><script>1</script></body>' }, /written in the page/)
    await says({ 'index.html': '<body><img src="https://example.com/a.png"></body>' }, /outside address/)
    await says({ 'tr.json': '{}' }, /not in tr\.json/)
  } finally {
    console.log = log
  }
})

test('the rules run where there is nothing to reach', async () => {
  // Past the reader on purpose (a cast it cannot follow), to see what the sealed process itself gives away.
  mkdirSync(join(home, 'probe'), { recursive: true })
  const dir = game({})
  const file = join(dir, 'rules.test.ts')
  writeFileSync(file, `
import assert from 'node:assert/strict'
import { test } from 'node:test'
const g = globalThis as unknown as Record<string, unknown>
test('nothing', () => {
  for (const name of ['process', 'fetch', 'WebSocket', 'require', 'Buffer']) assert.equal(g[name], undefined, name)
  assert.throws(() => (() => 0).constructor('return 1')())
})
`)
  const { runTest } = await import('../cli/check')
  const run = await runTest(dir, file)
  assert.ok(run.ok, run.out)
})
