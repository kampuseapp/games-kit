// A game's code, read without running it. TypeScript itself reads it, so what is checked is what the code means and not how it is
// spelled: `window['fe' + 'tch']`, `(0, fetch)()` and `const w = window` are all seen for what they are.
//
// It is a list of what a game MAY use, not of what it may not: a name that is not on it is a problem, whoever thought of it.
//
// This is a tripwire, not the wall. The wall is where games run: the screen in a sealed frame with no connections, the rules in a
// sealed space with none (README, "How a game is kept in its box"). What this finds beyond doubt is a problem; what only a person can
// judge is a note, for whoever reviews the game.
import { existsSync, lstatSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { KIT } from './build-game'

export type Found = { file: string; line?: number; text: string }
export type CodeReport = { problems: Found[]; notes: Found[]; /** Every text said in English, to be found in tr.json. */ said: Map<string, Found> }

const words = (s: string) => new Set(s.trim().split(/\s+/))

/** JavaScript's own, for rules and screens alike. */
const PLAIN = words(`undefined NaN Infinity isNaN isFinite parseInt parseFloat Object Array String Number Boolean BigInt Symbol Math JSON Map Set WeakMap WeakSet
  RegExp Error TypeError RangeError Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array ArrayBuffer DataView`)
/** What a screen may use of the browser besides: to draw, to hear taps, to time and to play its own sounds. */
const SCREEN = words(`window document console performance crypto Date Intl Promise setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame
  queueMicrotask structuredClone matchMedia getComputedStyle addEventListener removeEventListener innerWidth innerHeight devicePixelRatio visualViewport
  Image Audio AudioContext OfflineAudioContext Path2D ImageData OffscreenCanvas createImageBitmap DOMPoint DOMRect DOMMatrix CSS Animation KeyframeEffect
  ResizeObserver IntersectionObserver MutationObserver Event CustomEvent EventTarget UIEvent MouseEvent PointerEvent TouchEvent KeyboardEvent WheelEvent DragEvent AnimationEvent TransitionEvent
  Node Element DocumentFragment Text TextEncoder TextDecoder atob btoa`)
const SCREEN_KINDS = /^(?:HTML|SVG|Canvas|WebGL|Audio|Media|Gain|Oscillator|Biquad)\w*$/
const NOT_THOSE = words('HTMLIFrameElement HTMLFrameElement HTMLObjectElement HTMLEmbedElement HTMLFormElement HTMLScriptElement HTMLLinkElement HTMLBaseElement MediaStream MediaRecorder MediaDevices')
/** Named, so that the message says why. Everything else not on the lists gets the plain one. */
const WHY: Record<string, string> = Object.fromEntries(
  [
    ['fetch XMLHttpRequest WebSocket EventSource WebTransport RTCPeerConnection BroadcastChannel navigator', 'a game has no connection to anywhere, and nothing to know about the phone it is on'],
    ['localStorage sessionStorage indexedDB caches cookieStore', 'a game keeps nothing in the browser'],
    ['eval Function', 'code made from text'],
    ['Worker SharedWorker WebAssembly importScripts', 'a game runs in its page alone'],
    ['parent top opener frames postMessage location history navigation open', 'a game knows nothing of the page around it, and goes nowhere: use the kit'],
    ['globalThis self', 'use the names themselves'],
    ['process require Buffer global module exports', 'there is no machine to reach'],
    ['Reflect Proxy', 'not needed for a game, and they hide what code does'],
  ].flatMap(([names, why]) => names.split(' ').map((n) => [n, why])),
)
/** Used only as `Math.max`, `window.innerWidth`: never passed on under another name, where what is done with them is out of sight. */
const NO_ALIAS = words('window document Math Object console crypto')

/** Properties that lead out, whatever they are asked of. */
const NO_PROPERTY: Record<string, string> = Object.fromEntries(
  [
    ['constructor __proto__ prototype getPrototypeOf setPrototypeOf getOwnPropertyDescriptor getOwnPropertyDescriptors getOwnPropertyNames defineProperty defineProperties __defineGetter__ __defineSetter__ __lookupGetter__ caller callee', 'it reaches behind the object'],
    ['cookie domain referrer defaultView contentWindow contentDocument srcdoc sendBeacon serviceWorker', 'a game has nothing outside its board'],
    ['write writeln execCommand', 'it rewrites the page'],
  ].flatMap(([names, why]) => names.split(' ').map((n) => [n, why])),
)
/** Elements a board is not made of. */
const NO_ELEMENT = words('script iframe frame object embed applet portal base form link meta a template')
const HTML_IN = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'createContextualFragment', 'setHTMLUnsafe', 'parseFromString']
/** Where a text shows on the screen as it is written: it must come through kampuse.t. */
const SHOWS = words('textContent innerText title placeholder alt ariaLabel')

const ADDRESS = /(?:\bhttps?:|\bwss?:|^\s*)\/\/(?!www\.w3\.org\/(?:2000\/svg|1999\/xlink|1999\/xhtml|1998\/Math)\b)[\w[]/i
/** Characters that do not show, or that turn the reading order around: code that is not what it looks like. */
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff0-\ufffb\u{e0000}-\u{e007f}]/u

const within = (dir: string, path: string) => path === dir || path.startsWith(dir + sep)
const isTest = (f: string) => f.endsWith('.test.ts')

/** Hidden characters in any text file. A zero width joiner inside an emoji (👩‍🎓) is what it is for. */
export function hiddenIn(file: string, text: string): Found[] {
  const plain = text.replace(/(\p{Extended_Pictographic}|\p{Emoji_Modifier}|\ufe0f)\u200d(?=\p{Extended_Pictographic})/gu, '$1')
  return plain.split('\n').flatMap((line, i) => {
    const m = HIDDEN.exec(line)
    return m ? [{ file, line: i + 1, text: `A character that does not show (U+${m[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}).` }] : []
  })
}

/** The files of the game that rules.ts is made of. */
function reach(program: ts.Program, from: string, gameDir: string): Set<string> {
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    const sf = program.getSourceFile(file)
    if (!sf) return
    seen.add(file)
    for (const s of sf.statements) {
      const spec = (ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? s.moduleSpecifier.text : null
      const path = spec?.startsWith('.') ? find(resolve(dirname(file), spec)) : null
      if (path && within(gameDir, path)) visit(path)
    }
  }
  visit(from)
  return seen
}
const find = (base: string) => [base, `${base}.ts`, join(base, 'index.ts')].find((p) => existsSync(p) && lstatSync(p).isFile()) ?? null

/** TypeScript's view of some files, which reads nothing but the game, the kit and its own library. */
function programOf(roots: string[], gameDir: string, dom: boolean): ts.Program {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleDetection: ts.ModuleDetectionKind.Force, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, noEmit: true, skipLibCheck: true, types: [],
    lib: dom ? ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'] : ['lib.es2022.d.ts'],
  }
  const host = ts.createCompilerHost(options)
  // (Resolved: TypeScript writes its paths with /, and Windows with \.)
  const lib = resolve(dirname(host.getDefaultLibFileName(options)))
  const mine = (f: string) => within(gameDir, resolve(f)) || within(join(KIT, 'src'), resolve(f)) || within(lib, resolve(f))
  const { fileExists, readFile, getSourceFile } = host
  host.fileExists = (f) => mine(f) && fileExists.call(host, f)
  host.readFile = (f) => (mine(f) ? readFile.call(host, f) : undefined)
  host.getSourceFile = (f, ...rest) => (mine(f) ? getSourceFile.call(host, f, ...rest) : undefined)
  const kit: Record<string, string> = { '@kampuse/games-kit': 'index.ts', '@kampuse/games-kit/rules': 'rules.ts', '@kampuse/games-kit/testing': 'testing.ts', '@kampuse/games-kit/guide': 'guide.ts' }
  host.resolveModuleNameLiterals = (names, from) =>
    names.map((n) => {
      const path = kit[n.text] ? join(KIT, 'src', kit[n.text]) : n.text.startsWith('.') ? find(resolve(dirname(from), n.text)) : null
      return { resolvedModule: path?.endsWith('.ts') && mine(path) ? { resolvedFileName: path.split(sep).join('/'), extension: ts.Extension.Ts, isExternalLibraryImport: false } : undefined }
    })
  return ts.createProgram([...roots, join(KIT, 'src/files.d.ts')], options, host)
}

export function readCode(gameDir: string, files: string[], strictTypes: boolean): CodeReport {
  const code = files.filter((f) => f.endsWith('.ts'))
  const report: CodeReport = { problems: [], notes: [], said: new Map() }
  const rulesTs = join(gameDir, 'rules.ts')
  const probe = programOf(code, gameDir, true)
  const rules = code.includes(rulesTs) ? reach(probe, rulesTs, gameDir) : new Set<string>()
  // The rules are read without a browser's names at all: there is no document there to be mistaken about.
  const plain = rules.size ? programOf([...rules], gameDir, false) : null
  for (const file of code) readFile(plain && rules.has(file) ? plain : probe, file, { gameDir, rules: rules.has(file), test: isTest(file), strictTypes }, report)
  return report
}

type Where = { gameDir: string; rules: boolean; test: boolean; strictTypes: boolean }

function readFile(program: ts.Program, path: string, where: Where, report: CodeReport) {
  const sf = program.getSourceFile(path)
  if (!sf) return
  const checker = program.getTypeChecker()
  const file = relative(where.gameDir, path)
  const at = (node: ts.Node): { file: string; line: number } => ({ file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 })
  const once = new Set<string>()
  const add = (list: Found[], node: ts.Node, text: string) => {
    const found = { ...at(node), text }
    const key = `${found.line}:${text}`
    if (!once.has(key)) list.push(found)
    once.add(key)
  }
  const bad = (node: ts.Node, text: string) => add(report.problems, node, text)
  const look = (node: ts.Node, text: string) => add(report.notes, node, text)

  if (sf.referencedFiles.length || sf.typeReferenceDirectives.length || sf.libReferenceDirectives.length) report.problems.push({ file, line: 1, text: '/// references are not allowed: import what you need.' })
  if (/@ts-(?:nocheck|ignore)\b/.test(sf.text)) report.notes.push({ file, text: '@ts-ignore or @ts-nocheck: what does it hide?' })
  if (where.strictTypes && !where.test)
    for (const d of [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf)])
      report.problems.push({ file, line: d.start === undefined ? undefined : sf.getLineAndCharacterOfPosition(d.start).line + 1, text: `TypeScript: ${ts.flattenDiagnosticMessageText(d.messageText, ' ').slice(0, 220)}` })

  const text = (n: ts.Node | undefined): string | null => (n && ts.isStringLiteralLike(n) ? n.text : null)
  const fromLibrary = (s: ts.Symbol | undefined) => !s?.declarations?.length || s.declarations.some((d) => program.isSourceFileDefaultLibrary(d.getSourceFile()))
  const allowed = (name: string) => PLAIN.has(name) || (!where.rules && (SCREEN.has(name) || (SCREEN_KINDS.test(name) && !NOT_THOSE.has(name))))
  const needsTurkish = (n: ts.Node, said: string) => {
    if (!report.said.has(said)) report.said.set(said, { ...at(n), text: said })
  }

  const property = (node: ts.Node, name: string, of: ts.Node | null) => {
    if (Object.hasOwn(NO_PROPERTY, name)) return bad(node, `.${name} is not for a game: ${NO_PROPERTY[name]}.`)
    if (!of || !ts.isIdentifier(of)) return
    const owner = checker.getSymbolAtLocation(of)
    if (!fromLibrary(owner)) return
    if (of.text === 'window' && !allowed(name)) bad(node, `window.${name} is not for a game${WHY[name] ? `: ${WHY[name]}` : ''}.`)
    if (of.text === 'document' && (name === 'location' || name === 'open')) bad(node, `document.${name} is not for a game: it goes nowhere.`)
    if (where.rules && of.text === 'Math' && name === 'random') bad(node, 'Math.random in the rules: use ctx.random, so that a game can be played again the same.')
  }

  const visit = (node: ts.Node): void => {
    // Types say nothing at run time.
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return

    if (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) bad(node, '`declare` hides where a name comes from: import it, or do without.')
    if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) bad(node, 'import.meta is not for a game.')

    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      const spec = text(node.moduleSpecifier) ?? ''
      const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword : node.isTypeOnly
      const kit = spec === '@kampuse/games-kit/rules' || (['@kampuse/games-kit', '@kampuse/games-kit/guide'].includes(spec) && (!where.rules || typeOnly)) || (where.test && ['@kampuse/games-kit/testing', 'node:test', 'node:assert', 'node:assert/strict'].includes(spec))
      if (!kit && !(spec.startsWith('.') && !/[?#]/.test(spec) && within(where.gameDir, resolve(dirname(path), spec))))
        bad(node, `Imports "${spec}": ${where.rules ? "rules import only '@kampuse/games-kit/rules'" : where.test ? 'tests import only the kit, node:test, node:assert' : 'a game imports only the kit'} and the game's own files.`)
      return
    }

    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) bad(node, 'import() is not for a game: import at the top.')
      const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : ts.isIdentifier(node.expression) ? node.expression.text : ''
      const first = node.arguments[0]
      if ((callee === 'setTimeout' || callee === 'setInterval') && first && checker.getTypeAtLocation(first).flags & ts.TypeFlags.StringLike) bad(node, `${callee} with code as text: pass a function.`)
      if (callee === 'createElement' || callee === 'createElementNS') {
        const arg = callee === 'createElement' ? first : node.arguments[1]
        const tag = text(arg)?.toLowerCase()
        if (tag && NO_ELEMENT.has(tag)) bad(node, `<${tag}> is not for a game.`)
        else if (!tag && !where.test) look(node, 'Makes an element whose kind is worked out: which ones?')
      }
      if (callee === 'refuse' || (callee === 't' && ts.isPropertyAccessExpression(node.expression))) {
        const branches = (n: ts.Expression | undefined): ts.Expression[] => (!n ? [] : ts.isConditionalExpression(n) ? [...branches(n.whenTrue), ...branches(n.whenFalse)] : ts.isParenthesizedExpression(n) ? branches(n.expression) : [n])
        for (const b of branches(first)) {
          const said = text(b)
          if (said !== null) needsTurkish(b, said)
          else if (callee === 'refuse' && ts.isTemplateExpression(b)) bad(b, "refuse() takes a plain text with {names} in it: refuse('{word} is not in the list.', { word }).")
        }
      }
      if (callee === 'setAttribute') {
        const name = text(first)?.toLowerCase()
        const value = text(node.arguments[1])
        if (name && (name.startsWith('on') || name === 'srcdoc')) bad(node, `setAttribute('${name}') is not for a game: listen with a function.`)
        if (name && ['aria-label', 'title', 'alt', 'placeholder'].includes(name) && value && /\p{L}{2}/u.test(value)) bad(node, `"${value}" shows as it is written: put it through kampuse.t().`)
      }
      if (HTML_IN.includes(callee) && !node.arguments.every((a) => text(a) !== null)) look(node, `${callee} with a text that is put together: can a player's name or a view's text get into it?`)
      if (['fromCharCode', 'fromCodePoint', 'atob', 'unescape', 'decodeURIComponent'].includes(callee)) look(node, `${callee}: what is the text?`)
    }

    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left)) {
      const name = node.left.name.text
      const value = text(node.right)
      if (HTML_IN.includes(name) && value === null) look(node, `${name} with a text that is put together: can a player's name or a view's text get into it?`)
      if (SHOWS.has(name) && value !== null && /\p{L}{2}/u.test(value)) bad(node, `"${value}" shows as it is written: put it through kampuse.t().`)
    }

    if (ts.isPropertyAccessExpression(node)) property(node.name, node.name.text, node.expression)
    if (ts.isElementAccessExpression(node)) {
      const key = node.argumentExpression
      const name = text(key)
      if (name !== null) property(key, name, node.expression)
      else {
        const type = checker.getTypeAtLocation(key)
        const parts = type.isUnion() ? type.types : [type]
        const known = parts.every((p) => p.isStringLiteral() || !!(p.flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.Undefined | ts.TypeFlags.Null)))
        for (const p of parts) if (p.isStringLiteral()) property(key, p.value, node.expression)
        const owner = checker.getTypeAtLocation(node.expression)
        if (!known && !checker.getIndexInfoOfType(owner, ts.IndexKind.String)) bad(node, 'A property whose name is worked out as the game runs: use a Map, or a Record<string, …>.')
        else if (!known && ts.isAsExpression(ts.isParenthesizedExpression(node.expression) ? node.expression.expression : node.expression)) look(node, 'A property whose name is worked out, on something cast to another type.')
      }
    }
    if (ts.isBindingElement(node)) {
      const name = node.propertyName ?? node.name
      if (ts.isObjectBindingPattern(node.parent) && (ts.isIdentifier(name) || ts.isStringLiteral(name))) property(name, name.text, null)
      if (node.propertyName && ts.isComputedPropertyName(node.propertyName)) bad(node, 'A property whose name is worked out as the game runs.')
    }

    if (ts.isIdentifier(node)) {
      const p = node.parent
      const named = (ts.isPropertyAccessExpression(p) && p.name === node) || ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p) || ts.isBindingElement(p)) && (p as { name?: ts.Node; propertyName?: ts.Node }).name === node && !ts.isBindingElement(p)) || (ts.isBindingElement(p) && p.propertyName === node) || ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)
      if (!named) {
        // eslint-disable-next-line no-control-regex
        if (/[^\x00-\x7f]/.test(node.text)) bad(node, `The name "${node.text}" has letters outside a to z: they can look like others.`)
        const symbol = ts.isShorthandPropertyAssignment(p) ? checker.getShorthandAssignmentValueSymbol(p) : checker.getSymbolAtLocation(node)
        const real = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
        // Imports are checked where they are; what the file declares is its own.
        const ours = !!symbol?.declarations?.some((d) => !program.isSourceFileDefaultLibrary(d.getSourceFile()))
        if (!ours && (!real || fromLibrary(real)) && !(where.test && node.text === 'console')) {
          if (!allowed(node.text)) bad(node, `${node.text} is not for ${where.rules ? 'the rules: they have their state, the move and ctx, and nothing else' : `a game${WHY[node.text] ? `: ${WHY[node.text]}` : ''}`}.`)
          else if (NO_ALIAS.has(node.text) && !((ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) && p.expression === node) && !(ts.isCallExpression(p) && p.expression === node)) bad(node, `${node.text} under another name: use it as ${node.text}.something.`)
          else if (NO_ALIAS.has(node.text) && ts.isElementAccessExpression(p) && p.expression === node && text(p.argumentExpression) === null) bad(node, `${node.text}[…] with a name that is worked out.`)
        }
      }
    }

    if (ts.isStringLiteralLike(node) || node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle || node.kind === ts.SyntaxKind.TemplateTail) {
      const s = (node as ts.LiteralLikeNode).text
      if (ADDRESS.test(s)) bad(node, `An outside address ("${s.slice(0, 60)}"): everything a game uses is in its folder.`)
      const tag = /<\s*(script|iframe|frame|object|embed|applet|portal|base|form|link|meta|foreignObject)\b/i.exec(s)
      if (tag) bad(node, `<${tag[1]}> is not for a game.`)
      if (/<[^>]*\son[a-z]+\s*=/i.test(s)) bad(node, 'An on…= handler in HTML: listen with a function.')
      if (s.length > 2_000) look(node, `A text of ${s.length} characters: what is it?`)
      else if (s.length > 120 && /^[A-Za-z0-9+/=_-]+$/.test(s)) look(node, `${s.length} characters with no spaces: what is it?`)
    }
    if (ts.isRegularExpressionLiteral(node) && /\([^)]*[+*][^)]*\)[+*{]/.test(node.text)) look(node, 'A regular expression that may take for ever on some texts.')

    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
}
