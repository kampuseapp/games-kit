// `npm run check -- <id>`: what a game must pass before Kampüse takes it. The games repository runs exactly this on every pull
// request, so run it first.
//
// 1. Its files: only a game's own kinds, small, each what its name says it is, no links, nothing hidden.
// 2. game.json, and Turkish for every text.
// 3. The code, read without running it (cli/code.ts).
// 4. Only if all of that passes: the page is built, and the rules are played three hundred times for each number of players and its
//    tests run, in a process of their own that can reach nothing (cli/sealed.ts).
// 5. With --preview <address>: the game that is live there is this one, to the byte.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'
import { NOT_IN_A_GAME, type Manifest } from '../src/manifest'
import { KIT, buildGame, buildGuide, buildRunner, buildTest, readGame, type Built } from './build-game'
import { hiddenIn, readCode, type Found } from './code'
import type { RulesReport } from './sealed'

const FILES = { bytes: 1_000_000, total: 5_000_000, count: 200, page: 4_000_000 }
const TEXT = new Set(['.ts', '.html', '.css', '.json', '.md', '.txt', '.svg'])
/** How each kind of file begins. A picture that is not one has something else to say. */
const BEGINS: Record<string, (b: Buffer) => boolean> = {
  '.png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  '.jpg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.gif': (b) => /^GIF8[79]a/.test(b.toString('latin1', 0, 6)),
  '.webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  '.wav': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE',
  '.ogg': (b) => b.toString('latin1', 0, 4) === 'OggS',
  '.mp3': (b) => b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  '.m4a': (b) => b.toString('latin1', 4, 8) === 'ftyp',
  '.woff2': (b) => b.toString('latin1', 0, 4) === 'wOF2',
}

const IN_HTML: [RegExp, string][] = [
  [/<\s*(?:iframe|frame|object|embed|applet|portal|base|form|template)\b/i, 'Frames, embeds, <base>, <template> and forms are not for a game.'],
  [/<\s*meta\b[^>]*\bhttp-equiv\b/i, '<meta http-equiv> is not for a game: Kampüse writes the page\'s policy.'],
  [/<\s*link\b(?![^>]*\brel\s*=\s*["']?stylesheet["'\s>])/i, 'Only a stylesheet may be linked.'],
  [/<\s*a\b/i, 'Links are not for a game: it goes nowhere.'],
  [/<\s*script\b(?![^>]*\bsrc\s*=)/i, 'A script written in the page: put it in screen.ts.'],
  [/<[^>]*\son[a-z]+\s*=/i, 'An on…= handler: listen with a function in screen.ts.'],
]
const IN_SVG: [RegExp, string][] = [
  [/<\s*(?:script|foreignObject|iframe|a)\b/i, 'An SVG may hold only drawing.'],
  [/\son[a-z]+\s*=/i, 'An SVG with an on…= handler.'],
  [/<!(?:DOCTYPE|ENTITY)/i, 'An SVG with a DOCTYPE or an entity.'],
  [/\bhref\s*=\s*["'](?!#|data:image\/(?:png|jpeg|webp);)/i, 'An SVG that points at something outside itself.'],
]
const OUTSIDE: [RegExp, string] = [/(?:\b(?:https?|wss?|ftp):|["'(=]\s*)\/\/(?!www\.w3\.org\/(?:2000\/svg|1999\/xlink|1999\/xhtml)\b)[\w[]/i, 'An outside address: everything a game uses is in its folder.']

function scan(file: string, text: string, rules: [RegExp, string][]): Found[] {
  return rules.flatMap(([pattern, message]) => [...text.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))].map((m) => ({ file, line: text.slice(0, m.index).split('\n').length, text: message })))
}

/** Every file of the game, and what is wrong with them as files. */
function readFiles(gameDir: string): { files: string[]; total: number; problems: Found[] } {
  const problems: Found[] = []
  const files: string[] = []
  let total = 0
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name)
      const file = relative(gameDir, path)
      const stat = lstatSync(path)
      const no = (text: string) => void problems.push({ file, text })
      if (stat.isSymbolicLink()) no('Links (symlinks) are not allowed.')
      else if (name.startsWith('.')) no('Hidden files are not allowed.')
      else if (!/^[A-Za-z0-9._-]+$/.test(name)) no('File names may use only letters, digits, dots, dashes and underscores.')
      else if (/^(?:package(?:-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|node_modules)$/.test(name)) no('A game has no dependencies of its own: it uses only the kit.')
      else if (NOT_IN_A_GAME.test(name)) no('A game has no settings for how it is built: the kit builds it.')
      else if (stat.isDirectory()) walk(path)
      else if (!stat.isFile()) no('Only files and folders are allowed.')
      else {
        files.push(path)
        total += stat.size
        const ext = extname(name).toLowerCase()
        if (!TEXT.has(ext) && !BEGINS[ext]) no(/^\.[mc]?[jt]sx?$/.test(ext) ? 'Code is TypeScript, in .ts files.' : `"${ext || name}" files are not allowed in a game.`)
        else if (stat.size > FILES.bytes) no(`${Math.round(stat.size / 1000)} KB: a file may be at most ${FILES.bytes / 1_000_000} MB.`)
        else if (stat.mode & 0o111 && process.platform !== 'win32') no('The file is marked as a program: chmod -x it.')
        else if (BEGINS[ext] && !BEGINS[ext](readFileSync(path))) no(`It is called ${ext}, but it is not one inside.`)
        else if (TEXT.has(ext)) {
          const text = readFileSync(path, 'utf8')
          problems.push(...hiddenIn(file, text))
          if (ext === '.html') problems.push(...scan(file, text, [...IN_HTML, OUTSIDE]))
          if (ext === '.svg') problems.push(...scan(file, text, [...IN_SVG, OUTSIDE]))
          if (ext === '.css') problems.push(...scan(file, text, [[/@import\b/i, 'An @import: import the file from screen.ts.'], OUTSIDE]))
          if (ext === '.ts') for (const [i, line] of text.split('\n').entries()) if (line.length > 1_000) problems.push({ file, line: i + 1, text: `A line of ${line.length} characters: code is written to be read.` })
        }
      }
    }
  }
  walk(gameDir)
  if (files.length > FILES.count) problems.push({ file: '.', text: `${files.length} files: a game may have at most ${FILES.count}.` })
  if (total > FILES.total) problems.push({ file: '.', text: `${(total / 1_000_000).toFixed(1)} MB in all: a game may be at most ${FILES.total / 1_000_000} MB.` })
  return { files, total, problems }
}

/** Runs built modules in a process that can read only the folder they are in. */
async function sealed(mode: 'rules' | 'tests' | 'guide', code: string, args: string[], seconds: number) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kampuse-')))
  try {
    const build = await rolldown({ input: join(KIT, 'cli/sealed.ts'), cwd: KIT, platform: 'node', tsconfig: false, logLevel: 'silent' })
    writeFileSync(join(dir, 'sealed.mjs'), (await build.generate({ format: 'es', codeSplitting: false })).output[0].code)
    await build.close()
    writeFileSync(join(dir, 'game.mjs'), code)
    const mark = `kampuse-report-${randomUUID()}:`
    const node = ['--permission', `--allow-fs-read=${dir}`, '--disallow-code-generation-from-strings', '--disable-proto=throw', '--max-old-space-size=512', '--no-warnings', join(dir, 'sealed.mjs'), mode, pathToFileURL(join(dir, 'game.mjs')).href, mark, ...args]
    // On a machine that can (the check on a pull request), with no network at all.
    const alone = process.env.KAMPUSE_NO_NETWORK === '1' ? ['sudo', '-n', 'unshare', '--net', '--', 'setpriv', `--reuid=${process.getuid?.()}`, `--regid=${process.getgid?.()}`, '--clear-groups', '--no-new-privs'] : []
    const [program, ...rest] = [...alone, process.execPath, ...node]
    const res = spawnSync(program, rest, { cwd: dir, env: { NODE_ENV: 'test', NO_COLOR: '1' }, encoding: 'utf8', timeout: seconds * 1000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 })
    const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
    const line = (res.stdout ?? '').split('\n').find((l) => l.startsWith(mark))
    return { ok: res.status === 0 && !res.error, out, report: line ? (JSON.parse(line.slice(mark.length)) as RulesReport) : null, timedOut: (res.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT' }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A game's test file, run sealed. */
export const runTest = async (gameDir: string, file: string) => sealed('tests', await buildTest(gameDir, file), [], 120)

/** The preview is live, open to anyone, and holds this very game. */
async function checkPreview(address: string, built: Built): Promise<string | null> {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return `"${address}" is not an address.`
  }
  if (url.protocol !== 'https:' || url.username || url.port || /^[\d.]+$|^\[|\.local$|^localhost$/.test(url.hostname) || !url.hostname.includes('.')) return 'The preview must be an https:// address anyone can open.'
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  const at = new URL('catalog.json', new URL(url.pathname, url.origin))
  // A host takes a moment to put the last push up: on a pull request it is asked again for a few minutes.
  for (let left = Number(process.env.KAMPUSE_PREVIEW_TRIES) || 1; ; left--) {
    const wrong = await askPreview(at, built)
    if (!wrong || left <= 1) return wrong
    await new Promise((ok) => setTimeout(ok, 20_000))
  }
}

async function askPreview(at: URL, built: Built): Promise<string | null> {
  try {
    const res = await fetch(at, { signal: AbortSignal.timeout(20_000), redirect: 'manual', cache: 'no-store' })
    if (res.status >= 300 && res.status < 400) return `${at.hostname} sends visitors elsewhere (to sign in?). On Vercel give the project's own address, under "Domains", not that of a single deployment.`
    if (!res.ok) return `${at.href} answers ${res.status}. On Vercel give the project's own address, under "Domains": a single deployment's asks strangers to sign in.`
    const text = await res.text()
    if (text.length > 200_000) return `${at.href} is not a preview made with this kit.`
    const found = (JSON.parse(text) as { games?: { id: string; hash: string }[] }).games?.find((g) => g.id === built.manifest.id)
    if (!found) return `${at.hostname} has no game called "${built.manifest.id}".`
    return found.hash === built.hash ? null : `${at.hostname} has another version of this game (${String(found.hash).slice(0, 12)}, not ${built.hash.slice(0, 12)}): is the last push live, and is the kit the one this repository uses (npm ci)?`
  } catch (e) {
    return `${at.href} could not be read: ${e instanceof Error ? e.message : String(e)}`
  }
}

export type Options = { /** Read and build it, and run nothing of it (the tests were run where it was checked). */ pack?: boolean; preview?: string; /** Take a game written for kit 1 (those already in). */ old?: boolean; out?: string }

export async function check(dir: string, o: Options): Promise<boolean> {
  const gameDir = resolve(dir)
  if (!existsSync(gameDir) || !lstatSync(gameDir).isDirectory()) {
    console.error(`No game at ${dir}.`)
    return false
  }
  let failed = 0
  const say = (ok: boolean, text: string, list: Found[] = []) => {
    if (!ok) failed++
    console.log(`${ok ? '✓' : '✗'} ${text}`)
    for (const p of list.slice(0, 40)) console.log(`    ${p.file}${p.line ? `:${p.line}` : ''}: ${p.text}`)
    if (list.length > 40) console.log(`    … and ${list.length - 40} more.`)
  }
  const { manifest, problems: json, tr } = readGame(gameDir)
  console.log(`${manifest.emoji} ${manifest.name.tr} (${basename(gameDir)}, ${manifest.kind === 'table' ? `a table game for ${manifest.players.min === manifest.players.max ? manifest.players.min : `${manifest.players.min} to ${manifest.players.max}`}` : 'a solo game'})\n`)
  if (manifest.kit === 1 && !o.old) json.push('"kit": 2 is missing. Kampüse draws the players, the clock, the messages and the guide now, and a game only its board (README, "From kit 1 to kit 2").')

  const { files, total, problems } = readFiles(gameDir)
  if (!existsSync(join(gameDir, 'screen.ts'))) problems.push({ file: 'screen.ts', text: 'Missing: what the players see.' })
  if (manifest.kind === 'table' && !existsSync(join(gameDir, 'rules.ts'))) problems.push({ file: 'rules.ts', text: 'Missing: a table game needs its rules.' })
  say(!problems.length, `files: ${files.length}, ${Math.max(1, Math.round(total / 1000))} KB`, problems)
  say(!json.length, 'game.json', json.map((text) => ({ file: 'game.json', text: text.replace(/^(?:game|tr)\.json: /, '') })))

  const code = readCode(gameDir, files, manifest.kit === 2)
  say(!code.problems.length, 'code, read: no connections, nothing kept, nothing hidden, rules on their own', code.problems)
  const untold = manifest.kit === 2 ? [...code.said.values()].filter((f) => !Object.hasOwn(tr, f.text) && /\p{L}{2}/u.test(f.text.replace(/\{\w+\}/g, ''))) : []
  if (manifest.kit === 2) say(!untold.length, 'Turkish for every text (tr.json)', untold.map((f) => ({ ...f, text: `"${f.text}" is not in tr.json.` })))
  if (failed) {
    console.log(`\nNot yet: ${failed} thing${failed > 1 ? 's' : ''} above. Nothing of the game was run.`)
    return false
  }

  let built: Built
  try {
    built = await buildGame(gameDir)
  } catch (e) {
    say(false, `page: ${e instanceof Error ? e.message : String(e)}`)
    return false
  }
  say(built.html.length <= FILES.page, `page: ${Math.round(built.html.length / 1000)} KB in one file${built.html.length > FILES.page ? ` (at most ${FILES.page / 1_000_000} MB)` : ''}`)

  if (built.rules !== null && !o.pack) await checkRules(manifest, built.rules, tr, say)
  if (manifest.guide && !o.pack) {
    const run = await sealed('guide', await buildGuide(gameDir), [String(manifest.players.min), String(manifest.how.length)], 60)
    const wrong = run.report ? run.report.error : `it could not run\n${run.out.trim().slice(-800)}`
    say(!wrong, `how to play: ${wrong ?? `${manifest.how.length} steps, played on the board`}`)
  } else if (manifest.kit === 2 && !o.pack) console.log(`· no guide.ts: with one, "How to play" is played on your own board (see examples/${manifest.kind === 'solo' ? 'ari' : 'xox'})`)
  const tests = o.pack ? [] : files.filter((f) => f.endsWith('.test.ts'))
  for (const file of tests) {
    const run = await runTest(gameDir, file)
    const count = (what: string) => new RegExp(`^(?:# |ℹ )${what} (\\d+)`, 'm').exec(run.out)?.[1] ?? '0'
    const ok = run.ok && count('fail') === '0' && count('pass') !== '0'
    say(ok, `tests: ${run.timedOut ? 'not done after two minutes' : `${count('pass')} passed${ok ? '' : `, ${count('fail')} failed`}`}`)
    if (!ok) console.log(run.out.split('\n').filter((l) => /^\s*(?:not ok|✖)|(?:error|expected|actual):|Error/.test(l)).slice(0, 20).map((l) => `    ${l.trim()}`).join('\n'))
  }
  if (!tests.length && !o.pack && manifest.kind === 'table') console.log('· no tests: a rules.test.ts is worth writing (see examples/xox)')

  if (o.preview) {
    const wrong = await checkPreview(o.preview, built)
    say(!wrong, wrong ? `preview: ${wrong}` : `preview: ${o.preview} has this very version`)
  }
  if (code.notes.length) {
    console.log('\nFor whoever reviews it (not wrong by itself):')
    for (const n of code.notes.slice(0, 40)) console.log(`    ${n.file}${n.line ? `:${n.line}` : ''}: ${n.text}`)
  }
  if (o.out && !failed) {
    mkdirSync(o.out, { recursive: true })
    writeFileSync(join(o.out, 'screen.html'), built.html)
    if (built.rules !== null) {
      writeFileSync(join(o.out, 'rules.js'), built.rules)
      writeFileSync(join(o.out, 'runner.js'), await buildRunner())
    }
    writeFileSync(join(o.out, 'game.json'), `${JSON.stringify({ ...manifest, tr, hash: built.hash }, null, 2)}\n`)
  }
  console.log(failed ? `\nNot yet: ${failed} thing${failed > 1 ? 's' : ''} above.` : `\nReady. Version ${built.hash.slice(0, 12)}.`)
  return !failed
}

async function checkRules(manifest: Manifest, code: string, tr: Record<string, string>, say: (ok: boolean, text: string, list?: Found[]) => void) {
  const counts = Array.from({ length: manifest.players.max - manifest.players.min + 1 }, (_, i) => manifest.players.min + i)
  const run = await sealed('rules', code, counts.map(String), 180)
  const r = run.report
  if (!r) return say(false, run.timedOut ? 'rules: not done after three minutes (a loop that never ends?)' : `rules: they could not run\n${run.out.trim().slice(-1_500)}`)
  if (r.error) return say(false, `rules: ${r.error}`)
  if (!r.has?.moves) return say(false, 'rules: moves() is missing. Kampüse needs it for robots, and to try your rules.')
  for (const p of r.runs ?? [])
    say(!p.problems.length && p.ended === p.games, `rules: ${p.games} games for ${p.players} played by robots, ${p.ended} came to an end${p.problems.length ? '' : ', and all of them play again the same'}`, p.problems.map((x) => ({ file: 'rules.ts', text: `${x.text} (game ${x.game + 1}, step ${x.step}${x.times > 1 ? `, ${x.times} times` : ''})${x.example ? ` move: ${x.example}` : ''}` })))
  if (manifest.kit === 2) {
    const untold = (r.said ?? []).filter((t) => !Object.hasOwn(tr, t) && /\p{L}{2}/u.test(t.replace(/\{\w+\}/g, '')))
    if (untold.length) say(false, 'Turkish for what the rules say', untold.map((t) => ({ file: 'rules.ts', text: `"${t}" is not in tr.json.` })))
  }
}
