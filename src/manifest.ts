// A game's game.json: what it must say. Checked the same way by the simulator, by `npm run check-game`, and by
// Kampüse when it takes a game in.

import type { GameKind } from './protocol'

/** A game's id: 2 to 24 lowercase letters, digits or dashes. It is also its folder's name, and never changes. */
export const GAME_ID = /^[a-z0-9-]{2,24}$/

/** Text in both languages. */
export type Both = { tr: string; en: string }

/** The table's colour behind the board, by name; each has its shade for the night. */
export const TABLES = ['navy', 'green', 'plum', 'teal', 'brick', 'paper'] as const
export type TableColor = (typeof TABLES)[number]

export type Manifest = {
  id: string
  /** Which kit the game is written for: 2, or 1 for one that still draws its own header (see README, "From kit 1"). */
  kit: 1 | 2
  name: Both
  emoji: string
  kind: GameKind
  players: { min: number; max: number }
  /** Seconds a turn may take before the clock runs out (table games). */
  turnSeconds: number
  about: Both
  /** How to play, a step a line: Kampüse shows it the first time, and whenever it is asked for. */
  how: Both[]
  /** The maker's Kampüse username: "Yapan: @username". Empty for none. */
  by: string
  table: TableColor
  /** Whether each player's colour and mark (var(--p0)…, .k-mark) stand by their name, for a game whose pieces have them; 'xo': their marks are X and O. */
  colors: boolean | 'xo'
  /** Whether it has a guide.ts, which plays "How to play" on the game's own board. Set by the kit. */
  guide: boolean
}

/** Files that would change how a game is built rather than what it is: never in a game's folder. */
export const NOT_IN_A_GAME = /^(?:tsconfig.*\.json|jsconfig\.json|(?:postcss|tailwind|vite|vitest|rollup|rolldown|babel|webpack|svelte|next|eslint|prettier)\.config\.\w+|vercel\.json|netlify\.toml|wrangler\..+)$/i

/** A game.json read and checked: the manifest (with defaults where it is wrong) and what is wrong with it. */
export function checkManifest(raw: unknown, folder: string): { manifest: Manifest; problems: string[] } {
  const problems: string[] = []
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  if (r !== raw) problems.push('game.json must be an object.')
  const kit = r.kit === 2 ? 2 : 1
  if (r.kit !== undefined && r.kit !== 1 && r.kit !== 2) problems.push('"kit" must be 2.')

  /** A text in both languages, or one text for both (a name that is the same in both). */
  const both = (v: unknown, key: string, fallback: string, max: number, needed: boolean): Both => {
    const cut = (t: string, where: string) => {
      if (t.trim().length > max) problems.push(`${where} is longer than ${max} characters.`)
      return t.trim().slice(0, max)
    }
    if (typeof v === 'string' && v.trim()) {
      const text = cut(v, `"${key}"`)
      return { tr: text, en: text }
    }
    const o = v as { tr?: unknown; en?: unknown } | null | undefined
    if (o && typeof o === 'object' && typeof o.tr === 'string' && typeof o.en === 'string' && o.tr.trim() && o.en.trim()) return { tr: cut(o.tr, `"${key}.tr"`), en: cut(o.en, `"${key}.en"`) }
    if (v !== undefined && v !== '') problems.push(`"${key}" must be { "tr": "…", "en": "…" }.`)
    else if (needed) problems.push(`"${key}" is missing.`)
    return { tr: fallback, en: fallback }
  }

  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : folder
  if (r.id === undefined) problems.push('"id" is missing.')
  if (!GAME_ID.test(id)) problems.push('"id" must be 2 to 24 lowercase letters, digits or dashes.')
  else if (id !== folder) problems.push(`"id" is "${id}", but the folder is "${folder}": they must be the same.`)
  const name = both(r.name, 'name', id, 40, true)
  const kind: GameKind = r.kind === 'solo' ? 'solo' : 'table'
  if (r.kind !== 'solo' && r.kind !== 'table') problems.push('"kind" must be "table" or "solo".')
  const p = (r.players && typeof r.players === 'object' ? r.players : {}) as { min?: unknown; max?: unknown }
  let min = Number.isInteger(p.min) ? (p.min as number) : kind === 'solo' ? 1 : 2
  let max = Number.isInteger(p.max) ? (p.max as number) : min
  if (kind === 'table' && (min < 2 || max > 4 || min > max)) {
    problems.push('"players" must be { "min": 2…4, "max": min…4 } for a table game.')
    min = Math.min(4, Math.max(2, min))
    max = Math.min(4, Math.max(min, max))
  }
  if (kind === 'solo') min = max = 1
  const t = r.turnSeconds
  const turnSeconds = Number.isInteger(t) && (t as number) >= 5 && (t as number) <= 300 ? (t as number) : 30
  if (t !== undefined && turnSeconds !== t) problems.push('"turnSeconds" must be a whole number from 5 to 300.')
  const emoji = typeof r.emoji === 'string' && r.emoji && r.emoji.length <= 8 ? r.emoji : '🎲'
  if (r.emoji !== undefined && emoji !== r.emoji) problems.push('"emoji" must be one emoji.')
  const about = both(r.about, 'about', '', 200, kit === 2)
  const how: Both[] = []
  if (Array.isArray(r.how) && r.how.length >= 1 && r.how.length <= 6) r.how.forEach((step, i) => how.push(both(step, `how[${i}]`, '', 140, true)))
  else if (kit === 2) problems.push('"how" must list 1 to 6 steps, each { "tr": "…", "en": "…" }: Kampüse shows them as How to play.')
  // As Kampüse keeps it: in small letters.
  const by = typeof r.by === 'string' ? r.by.replace(/^@/, '').toLowerCase() : ''
  if (by && !/^[a-z0-9._]{2,30}$/.test(by)) problems.push('"by" must be your Kampüse username.')
  const table = (TABLES as readonly unknown[]).includes(r.table) ? (r.table as TableColor) : 'navy'
  if (r.table !== undefined && table !== r.table) problems.push(`"table" must be one of ${TABLES.join(', ')}.`)
  const known = new Set(['id', 'kit', 'name', 'emoji', 'kind', 'players', 'turnSeconds', 'about', 'how', 'by', 'table', 'colors'])
  const colors = r.colors === true || r.colors === 'xo' ? r.colors : false
  if (r.colors !== undefined && colors !== r.colors) problems.push('"colors" must be true, false or "xo".')
  if (colors === 'xo' && max !== 2) problems.push('"colors": "xo" is for a game of two.')
  for (const key of Object.keys(r)) if (!known.has(key)) problems.push(`"${key}" is not a game.json field.`)
  return { manifest: { id, kit, name, emoji, kind, players: { min, max }, turnSeconds, about, how, by, table, colors, guide: false }, problems }
}
