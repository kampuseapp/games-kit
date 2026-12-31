// A game's folder made into what ships: one page with everything in it (screen.html), and its rules as one module (rules.js). The
// simulator, a preview, `check-game` and Kampüse all use what this makes, so what a maker plays is what students get.
//
// Nothing of the game runs here, and nothing outside its folder can get in: every file the bundler asks for comes through `inside`
// below, which reads only the game's own folder and the kit. (A bundler left to itself reads whatever a path names: `../../.ssh/…?raw`
// in a stranger's game would put that file in a public page.)
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown, type Plugin } from 'rolldown'
import { checkManifest, type Manifest } from '../src/manifest'

/** Where the kit is: cli/kampuse.mjs says, since it runs these files bundled from another place. */
export const KIT = realpathSync(process.env.KAMPUSE_KIT ?? resolve(dirname(fileURLToPath(import.meta.url)), '..'))

const MIME: Record<string, string> = {
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.woff2': 'font/woff2',
}

export type Built = {
  manifest: Manifest
  problems: string[]
  /** The sealed page. */
  html: string
  /** The page's Content-Security-Policy, for the header it is served with (it is in the page as well). */
  csp: string
  /** The rules as one module, whose make() sets them up; null for a solo game. */
  rules: string | null
  /** sha256 of the page, the rules and the manifest: a version of a game is this, and nothing else. */
  hash: string
}

/** What a game's test may use of Node. */
const TEST_NODE = new Set(['node:test', 'node:assert', 'node:assert/strict'])

const isFile = (p: string) => existsSync(p) && lstatSync(p).isFile()
const within = (dir: string, path: string) => path === dir || path.startsWith(dir + sep)

/**
 * The policy a game's page lives under: its own one script and what is written in it, and no connection to anywhere. Tried with a page
 * that does everything it can to get a word out (2026-12-31): nothing does. One thing no policy covers: when a browser extension
 * measures the page, Chrome counts what is loaded then as the extension's. So a game is told nothing worth sending: a name, a side.
 */
export const pageCsp = (scriptHash: string) =>
  [
    "default-src 'none'", `script-src 'sha256-${scriptHash}'`, "style-src 'unsafe-inline'", 'img-src data: blob:', 'media-src data: blob:', 'font-src data:',
    "connect-src 'none'", "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "webrtc 'block'",
  ].join('; ')

/**
 * Reads files for the bundler: the game's own and the kit's, and nothing else. `css` gathers the styles, in the order they are imported (not the order they happen to be
 * read in: the same game must always come out the same, to the byte). */
function inside(gameDir: string, tr: Record<string, string>, kit: 1 | 2, css: string[], forRules: boolean, forTests = false): Plugin {
  const kitModule: Record<string, string> = {
    '@kampuse/games-kit': join(KIT, 'src/index.ts'),
    '@kampuse/games-kit/rules': join(KIT, 'src/rules.ts'),
    '@kampuse/games-kit/guide': join(KIT, 'src/guide.ts'),
  }
  const dataUrl = (file: string) => `data:${MIME[extname(file).toLowerCase()]};base64,${readFileSync(file).toString('base64')}`
  /** A file named from another, if it is the game's own (or the kit's, from the kit). */
  const own = (spec: string, from: string): string => {
    const home = within(gameDir, from) ? gameDir : KIT
    const path = resolve(dirname(from), spec)
    if (!within(home, path)) throw new Error(`${basename(from)} asks for "${spec}", which is outside the game's folder.`)
    if (!isFile(path)) throw new Error(`${basename(from)} asks for "${spec}", which is not there.`)
    if (!within(realpathSync(home), realpathSync(path))) throw new Error(`"${spec}" leads outside the game's folder.`)
    return path
  }
  const styles = (file: string) =>
    readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@import\b[^;]*;?/gi, () => {
        throw new Error(`${basename(file)} has an @import: import the file from screen.ts instead.`)
      })
      .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (whole, _q, url: string) => {
        if (/^(?:data:|#)/i.test(url)) return whole
        if (/^[a-z][\w+.-]*:|^\/\//i.test(url)) throw new Error(`${basename(file)} loads "${url}" from outside.`)
        return `url("${dataUrl(own(url, file))}")`
      })
  const sheets = new Map<string, string>()
  return {
    name: 'kampuse-inside',
    resolveId(spec, from) {
      if (!from) return spec
      if (kitModule[spec]) return kitModule[spec]
      if (forTests && spec === '@kampuse/games-kit/testing') return join(KIT, 'src/testing.ts')
      if (forTests && TEST_NODE.has(spec)) return { id: spec, external: true }
      if (!spec.startsWith('.')) throw new Error(`${basename(from)} imports "${spec}": a game imports only the kit and its own files.`)
      if (/[?#]/.test(spec)) throw new Error(`${basename(from)} imports "${spec}": a plain path, please.`)
      const base = resolve(dirname(from), spec)
      const path = [base, `${base}.ts`, `${base}.js`, join(base, 'index.ts')].find(isFile)
      return own(path ?? spec, from)
    },
    load(id) {
      if (id.startsWith('\0')) return
      const ext = extname(id).toLowerCase()
      if (!within(gameDir, id) && !within(KIT, id)) throw new Error(`"${id}" is outside the game's folder.`)
      if (ext === '.css') {
        sheets.set(id, forRules ? '' : styles(id))
        return { code: 'export {}', moduleType: 'js' }
      }
      if (MIME[ext]) return { code: `export default ${JSON.stringify(dataUrl(id))}`, moduleType: 'js' }
      if (ext === '.json') return { code: `export default ${JSON.stringify(JSON.parse(readFileSync(id, 'utf8')))}`, moduleType: 'js' }
      if (ext === '.ts' || ext === '.js' || ext === '.mjs') {
        const code = readFileSync(id, 'utf8')
        if (id !== join(KIT, 'src/screen.ts')) return { code, moduleType: ext === '.ts' ? 'ts' : 'js' }
        // The game's Turkish, and the kit it is for, written into the kit's own module.
        return { code: `const __KAMPUSE_TR__ = ${JSON.stringify(tr)}, __KAMPUSE_KIT__ = ${kit}\n${code.replace(/^declare const __KAMPUSE_\w+__.*$/gm, '')}`, moduleType: 'ts' }
      }
      throw new Error(`"${basename(id)}" is not a kind of file a game can use.`)
    },
    buildEnd(error) {
      if (error) return
      const seen = new Set<string>()
      const walk = (id: string) => {
        if (seen.has(id)) return
        seen.add(id)
        for (const next of this.getModuleInfo(id)?.importedIds ?? []) walk(next)
        const sheet = sheets.get(id)
        if (sheet) css.push(sheet)
      }
      for (const id of this.getModuleIds()) if (this.getModuleInfo(id)?.isEntry) walk(id)
    },
  }
}

/** One module and everything it imports, as one text. */
async function bundle(entry: string, plugin: Plugin): Promise<string> {
  const build = await rolldown({ input: entry, cwd: KIT, plugins: [plugin], platform: 'browser', tsconfig: false, logLevel: 'silent', treeshake: true })
  try {
    const { output } = await build.generate({ format: 'es', minify: true, codeSplitting: false, sourcemap: false })
    if (output.length !== 1) throw new Error('A game is one page: it came out in several pieces.')
    return output[0].code
  } finally {
    await build.close()
  }
}

/**
 * The rules and everything they import, as one module with one function in it, `make()`, which sets them up: whoever asks them anything
 * has them made anew for it, so nothing they keep outside the state lasts (host/still.ts).
 */
async function bundleRules(entry: string, plugin: Plugin): Promise<string> {
  const build = await rolldown({ input: entry, cwd: KIT, plugins: [plugin], platform: 'browser', tsconfig: false, logLevel: 'silent', treeshake: true })
  try {
    const { output } = await build.generate({ format: 'iife', name: 'game', exports: 'named', minify: true, codeSplitting: false, sourcemap: false })
    if (output.length !== 1) throw new Error('The rules are one module: they came out in several pieces.')
    return `export const make = () => {\n${output[0].code}\nreturn game\n}\n`
  } finally {
    await build.close()
  }
}

/** What a game's index.html puts in its page: its body, without the tags that load its files (the build does). None: an empty #app. */
function bodyOf(gameDir: string): { body: string; css: string[]; scripts: string[] } {
  const file = join(gameDir, 'index.html')
  if (!isFile(file)) return { body: '<main id="app"></main>', css: isFile(join(gameDir, 'style.css')) ? ['./style.css'] : [], scripts: ['./screen.ts'] }
  const html = readFileSync(file, 'utf8')
  const css = [...html.matchAll(/<link\b[^>]*\brel=["']?stylesheet["']?[^>]*>/gi)].map((m) => /\bhref=["']([^"']+)["']/i.exec(m[0])?.[1] ?? '').filter(Boolean)
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi)].map((m) => m[1])
  const styles = [...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map((m) => m[0]).join('\n')
  const inner = /<body\b([^>]*)>([\s\S]*)<\/body>/i.exec(html)?.[2] ?? ''
  if (/<script\b(?![^>]*\bsrc=)/i.test(html)) throw new Error('index.html has a script written in it: put it in screen.ts.')
  return { body: `${styles}\n${inner.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '').trim()}`, css, scripts: scripts.length ? scripts : ['./screen.ts'] }
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export function readGame(dir: string): { manifest: Manifest; problems: string[]; tr: Record<string, string> } {
  const read = (name: string): unknown => JSON.parse(readFileSync(join(dir, name), 'utf8'))
  let raw: unknown = {}
  const problems: string[] = []
  try {
    raw = read('game.json')
  } catch (e) {
    problems.push(`game.json: ${e instanceof Error ? e.message : String(e)}`)
  }
  const checked = checkManifest(raw, basename(dir))
  problems.push(...checked.problems)
  const tr: Record<string, string> = {}
  if (isFile(join(dir, 'tr.json')))
    try {
      for (const [en, text] of Object.entries(read('tr.json') as Record<string, unknown>)) {
        if (typeof text === 'string') tr[en] = text
        else problems.push(`tr.json: "${en}" must be a text.`)
      }
    } catch (e) {
      problems.push(`tr.json: ${e instanceof Error ? e.message : String(e)}`)
    }
  return { manifest: { ...checked.manifest, guide: checked.manifest.kind === 'table' && isFile(join(dir, 'guide.ts')) }, problems, tr }
}

export async function buildGame(dir: string): Promise<Built> {
  const gameDir = realpathSync(resolve(dir))
  const { manifest, problems, tr } = readGame(gameDir)
  const css: string[] = []
  const page = bodyOf(gameDir)
  // The kit's seal, then Kampüse's theme, then the game: an entry of our own, so the order is ours.
  const entry = '\0kampuse-entry'
  const files = inside(gameDir, tr, manifest.kit, css, false)
  const screen = await bundle(entry, {
    ...files,
    resolveId(spec, from, extra) {
      if (spec === entry) return entry
      if (from === entry) return spec.startsWith(KIT + sep) ? spec : (files.resolveId as (s: string, f: string) => string)(spec, join(gameDir, 'index.html'))
      return (files.resolveId as (s: string, f: string | undefined, e: unknown) => string).call(this, spec, from, extra)
    },
    load(id) {
      if (id !== entry) return (files.load as (id: string) => { code: string }).call(this, id)
      const order = [join(KIT, 'src/seal.ts'), ...(manifest.kit === 2 ? [join(KIT, 'theme/colors.css'), join(KIT, 'theme/kampuse.css')] : []), ...page.css, ...(manifest.guide ? ['./guide.ts'] : []), ...page.scripts]
      return { code: order.map((f) => `import ${JSON.stringify(f)}`).join('\n'), moduleType: 'js' }
    },
  } as Plugin)
  // Nothing in a script or a style may end its tag.
  const js = screen.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--').trim()
  const csp = pageCsp(createHash('sha256').update(js).digest('base64'))
  const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta http-equiv="x-dns-prefetch-control" content="off">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${escapeHtml(manifest.name.tr)}</title>
<style>${css.join('\n').replace(/<\/(style)/gi, '<\\/$1')}</style>
</head>
<body>
${page.body}
<script type="module">${js}</script>
</body>
</html>
`
  const rules = manifest.kind === 'table' ? await bundleRules(join(gameDir, 'rules.ts'), inside(gameDir, tr, manifest.kit, [], true)) : null
  const hash = createHash('sha256').update(html).update('\0').update(rules ?? '').update('\0').update(JSON.stringify(manifest)).digest('hex')
  return { manifest, problems, html, csp, rules, hash }
}

/** A game's test file as one module, to be run in a sealed process (cli/check.ts). Building it runs nothing of it. */
export const buildTest = (gameDir: string, file: string) => bundle(file, inside(realpathSync(gameDir), {}, 2, [], true, true))

/** A game's guide.ts as one module, to be looked through in a sealed process (cli/check.ts). */
export const buildGuide = (gameDir: string) => bundle(join(realpathSync(gameDir), 'guide.ts'), inside(realpathSync(gameDir), {}, 2, [], true))

/** The runner that sits beside the rules on Kampüse's side (host/runner.ts), as one module that imports './rules.js'. */
export async function buildRunner(): Promise<string> {
  const build = await rolldown({ input: join(KIT, 'host/runner.ts'), cwd: KIT, external: ['./rules.js'], platform: 'browser', tsconfig: false, logLevel: 'silent' })
  try {
    return (await build.generate({ format: 'es', minify: true, codeSplitting: false })).output[0].code
  } finally {
    await build.close()
  }
}
