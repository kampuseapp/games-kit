// The room a game's rules run in, nailed down before they are let in, so that nothing they do in it lasts. One room serves every table of
// a game, and between two questions there must be nothing left to find: a hand seen at one table is not to be told at another.
//
// The rules themselves are set up anew for each question (`make()`, cli/build-game.ts), so what they keep in variables of their own is
// gone with it. What is left is what all code in a room shares: the global names, and the language's own objects. All but the language is
// taken out, and the rest is frozen.
const LANGUAGE = new Set(
  ('Object Function Array String Number Boolean Symbol BigInt Math JSON Date RegExp Map Set WeakMap WeakSet Promise Proxy Reflect Iterator Intl ' +
    'Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError SuppressedError ArrayBuffer DataView Int8Array Uint8Array ' +
    'Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float16Array Float32Array Float64Array BigInt64Array BigUint64Array ' +
    'isFinite isNaN parseFloat parseInt encodeURI encodeURIComponent decodeURI decodeURIComponent escape unescape undefined NaN Infinity globalThis ' +
    // What the judge uses (src/judge.ts).
    'structuredClone performance TextEncoder').split(' '),
)

type Key = string | symbol
const isObject = (x: unknown): x is object => (typeof x === 'object' && x !== null) || typeof x === 'function'

/** Nails the room down. What it returns puts back the two functions the judge swaps for its own: to be called before each question. */
export function still(): () => void {
  const { random } = Math
  const { now } = Date
  const { defineProperty, freeze, getOwnPropertyDescriptor, getPrototypeOf, preventExtensions } = Object
  const { ownKeys, deleteProperty } = Reflect

  for (let at: object | null = globalThis; at && at !== Object.prototype; at = getPrototypeOf(at) as object | null)
    for (const key of ownKeys(at)) {
      if (typeof key === 'symbol' || LANGUAGE.has(key) || key === 'constructor') continue
      if (!deleteProperty(at, key))
        try {
          defineProperty(at, key, { value: undefined, writable: false })
        } catch {
          // Fixed by the machine itself: what it holds is frozen below.
        }
    }
  // Some machines make a name only as it is first used, which a room nailed down would not let them do: made now, and kept as it is.
  for (const key of LANGUAGE) {
    const was = getOwnPropertyDescriptor(globalThis, key)
    if (was?.get && was.configurable) defineProperty(globalThis, key, { value: (globalThis as Record<string, unknown>)[key], writable: true, enumerable: false, configurable: true })
  }
  // The last match of any expression is kept here for all to read.
  for (const key of ownKeys(RegExp)) if (typeof key === 'string' && /^(?:input|last|left|right|\$)/.test(key)) deleteProperty(RegExp, key)

  // An object may have a toString of its own, and an error a name, though what they come from is frozen.
  const errors = [Error, AggregateError, EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError].map((e) => e.prototype as object)
  for (const proto of [Object.prototype, ...errors])
    for (const key of ownKeys(proto)) {
      const was = getOwnPropertyDescriptor(proto, key)!
      if (!('value' in was) || !was.configurable) continue
      const { value } = was
      defineProperty(proto, key, {
        get: () => value,
        set(this: unknown, to: unknown) {
          if (!isObject(this) || this === proto) throw new TypeError(`${String(key)} cannot be changed for everyone.`)
          defineProperty(this, key, { value: to, writable: true, enumerable: true, configurable: true })
        },
        enumerable: false,
        configurable: false,
      })
    }

  // Everything there is, from the global names and from what only syntax reaches.
  const found: object[] = [
    globalThis, function* () {}, async () => {}, async function* () {}, [][Symbol.iterator](), new Map()[Symbol.iterator](), new Set()[Symbol.iterator](),
    ''[Symbol.iterator](), ''.matchAll(/x/g), (function* () {})(), (async function* () {})(),
  ]
  const seen = new Set<object>(found)
  const meet = (x: unknown) => {
    if (!isObject(x) || seen.has(x)) return
    seen.add(x)
    found.push(x)
  }
  for (let i = 0; i < found.length; i++) {
    const it = found[i]
    meet(getPrototypeOf(it))
    for (const key of ownKeys(it) as Key[]) {
      const p = getOwnPropertyDescriptor(it, key)
      if (!p) continue
      meet(p.value)
      meet(p.get)
      meet(p.set)
    }
  }
  for (const it of found) {
    const swapped = it === Math ? 'random' : it === Date ? 'now' : null
    if (!swapped && it !== globalThis) {
      freeze(it)
      continue
    }
    for (const key of ownKeys(it)) if (key !== swapped) defineProperty(it, key, 'value' in getOwnPropertyDescriptor(it, key)! ? { writable: false, configurable: false } : { configurable: false })
    if (swapped) defineProperty(it, swapped, { writable: true, configurable: false })
    preventExtensions(it)
  }
  return () => {
    Math.random = random
    Date.now = now
  }
}
