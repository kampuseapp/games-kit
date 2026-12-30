// The kit's commands (cli/kampuse.mjs starts this file):
//
//   kampuse dev                  the simulator, with your games in it
//   kampuse new <id> [--solo]    a new game in games/<id>
//   kampuse check <id>           what a game must pass; --preview <address> also checks the live one, --out <dir> writes what was built
//   kampuse pack <id> --out <dir> reads and builds it as check does, runs nothing of it, and writes what Kampüse puts up
//   kampuse build                a preview of your games in dist/, to put on any web host
import { cpSync, existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build, createServer } from 'vite'
import { GAME_ID } from '../src/manifest'
import { KIT } from './build-game'
import { check } from './check'
import { simulator } from './config'

const home = resolve(process.env.KAMPUSE_HOME ?? process.cwd())
/** In the kit's own repository the examples are the games; anywhere else they are examples. */
const inKit = home === KIT
const [command, ...args] = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i < 0 ? undefined : args[i + 1]
}
const names = args.filter((a, i) => !a.startsWith('--') && !['--preview', '--out'].includes(args[i - 1]))

/** `my-game`, `games/my-game` or a path to one. */
const dirOf = (name: string) => [resolve(home, name), join(home, 'games', name), join(KIT, 'examples', name)].find((d) => existsSync(join(d, 'game.json')) || (existsSync(d) && lstatSync(d).isDirectory())) ?? resolve(home, name)
const all = () => [join(home, 'games'), ...(inKit ? [join(KIT, 'examples')] : [])].flatMap((dir) => (existsSync(dir) ? readdirSync(dir).filter((n) => existsSync(join(dir, n, 'game.json'))).map((n) => join(dir, n)) : []))

async function main(): Promise<number> {
  switch (command) {
    case 'dev': {
      const server = await createServer(simulator({ home, examples: true }))
      await server.listen()
      server.printUrls()
      return -1
    }
    case 'build': {
      await build(simulator({ home, examples: inKit || process.env.KAMPUSE_EXAMPLES === '1' }))
      return 0
    }
    case 'check': {
      const dirs = names.length ? names.map(dirOf) : args.includes('--all') ? all() : []
      if (!dirs.length) {
        console.error('Which game? npm run check -- my-game')
        return 2
      }
      let ok = true
      for (const dir of dirs) ok = (await check(dir, { preview: flag('preview'), out: flag('out'), old: args.includes('--old') })) && ok
      return ok ? 0 : 1
    }
    case 'pack': {
      const out = flag('out')
      if (names.length !== 1 || !out) {
        console.error('kampuse pack <id> --out <dir>')
        return 2
      }
      return (await check(dirOf(names[0]), { pack: true, out, old: true })) ? 0 : 1
    }
    case 'new': {
      const id = names[0]
      if (!id || !GAME_ID.test(id)) {
        console.error('npm run new -- my-game [--solo]: 2 to 24 lowercase letters, digits or dashes.')
        return 2
      }
      const to = join(home, 'games', id)
      if (existsSync(to)) {
        console.error(`games/${id} is there already.`)
        return 1
      }
      const solo = args.includes('--solo')
      cpSync(join(KIT, 'examples', solo ? 'ari' : 'xox'), to, { recursive: true })
      const name = id.replace(/(^|-)([a-z])/g, (_, dash: string, c: string) => (dash ? ' ' : '') + c.toUpperCase())
      const file = join(to, 'game.json')
      const { by: _, ...meta } = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      writeFileSync(file, `${JSON.stringify({ ...meta, id, name, by: '' }, null, 2)}\n`)
      console.log(`games/${id} is there, copied from the ${solo ? 'bee hunt' : 'XOX'} example:
  game.json   its name, players, clock and how to play, and your Kampüse username ("by")
  screen.ts   the board, as players see it${solo ? '' : '\n  rules.ts    what the game allows, and rules.test.ts, its tests'}
  tr.json     the Turkish for every text
Now: npm run dev`)
      return 0
    }
    default:
      console.log('kampuse dev | new <id> [--solo] | check <id> [--preview <address>] | build')
      return command ? 2 : 0
  }
}

const code = await main()
if (code >= 0) process.exit(code)
