// The simulator's games: your `games/` folder (and, in the kit itself, the examples), each built into the sealed page that ships
// (cli/build-game.ts). While you work they are built as they are asked for; `npm run build` writes them out, with catalog.json.
import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'
import { KIT, buildGame, readGame } from './build-game'

const ID = 'virtual:kampuse-games'

const foldersIn = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).sort().map((name) => join(dir, name)).filter((p) => lstatSync(p).isDirectory() && existsSync(join(p, 'game.json'))) : []

export function kampuseGames(o: { games: string; examples: boolean; commit: string }): Plugin {
  const folders = () => [...foldersIn(o.games), ...(o.examples ? foldersIn(join(KIT, 'examples')) : [])]
  const nameOf = (dir: string) => dir.split(sep).pop()!
  const isExample = (dir: string) => dir.startsWith(join(KIT, 'examples') + sep)
  let building = false
  /** The list of games made anew, and the simulator loaded again with it. */
  const relist = (server: ViteDevServer) => {
    const mod = server.moduleGraph.getModuleById(`\0${ID}`)
    if (mod) server.moduleGraph.invalidateModule(mod)
    server.ws.send({ type: 'full-reload' })
  }

  const list = async () => {
    const games = await Promise.all(
      folders().map(async (dir) => {
        const { manifest, problems, tr } = readGame(dir)
        let hash = ''
        if (building) hash = (await buildGame(dir)).hash
        return { ...manifest, folder: nameOf(dir), example: isExample(dir), problems, tr, hash }
      }),
    )
    return games
  }

  return {
    name: 'kampuse-games',
    configResolved(config) {
      building = config.command === 'build'
    },
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    async load(id) {
      if (id !== `\0${ID}`) return
      return `export const GAMES = ${JSON.stringify(await list())}\nexport const COMMIT = ${JSON.stringify(o.commit)}`
    },

    configureServer(server: ViteDevServer) {
      for (const dir of new Set([o.games, join(KIT, 'examples')])) if (existsSync(dir)) server.watcher.add(dir)
      // A game made or taken away, or given a guide, while the simulator is open.
      for (const event of ['add', 'unlink'] as const)
        server.watcher.on(event, (file) => {
          if (/[\\/](?:game\.json|guide\.ts)$/.test(file) && [o.games, join(KIT, 'examples')].some((dir) => resolve(file).startsWith(dir + sep))) relist(server)
        })
      server.middlewares.use((req, res, next) => {
        const asked = /^\/g\/([a-z0-9-]+)\/(screen\.html|rules\.js)(?:\?|$)/.exec(req.url ?? '')
        if (!asked) return next()
        const dir = folders().find((d) => nameOf(d) === asked[1])
        if (!dir) return next()
        buildGame(dir).then(
          (built) => {
            res.setHeader('Cache-Control', 'no-store')
            if (asked[2] === 'rules.js') {
              res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
              return res.end(built.rules ?? '')
            }
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.setHeader('Content-Security-Policy', `${built.csp}; sandbox allow-scripts`)
            res.end(built.html)
          },
          (e: unknown) => {
            // What is wrong, where the maker will see it: in the game's own frame, and in the terminal.
            const why = e instanceof Error ? e.message : String(e)
            server.config.logger.error(`games/${asked[1]}: ${why}`)
            res.statusCode = 500
            res.setHeader('Content-Type', asked[2] === 'rules.js' ? 'text/javascript; charset=utf-8' : 'text/plain; charset=utf-8')
            res.end(asked[2] === 'rules.js' ? `throw new Error(${JSON.stringify(why)})` : why)
          },
        )
      })
    },

    /** Saving a game's files: its rules start a new game; its screen reloads and the game goes on; its game.json or tr.json reload the simulator. */
    handleHotUpdate({ file, server }) {
      const path = resolve(file)
      const dir = folders().find((d) => path.startsWith(d + sep))
      if (!dir) return
      const name = path.slice(dir.length + 1).split(sep).join('/')
      if (name.endsWith('.test.ts') || name.endsWith('.md')) return []
      if (name === 'game.json' || name === 'tr.json') relist(server)
      else server.ws.send({ type: 'custom', event: /(^|\/)(?:screen|guide)\.|\.(css|html|svg|png|jpe?g|webp|gif|mp3|ogg|wav|m4a|woff2)$/.test(name) ? 'kit:screen' : 'kit:rules', data: { id: nameOf(dir) } })
      return []
    },

    async generateBundle() {
      const catalog = []
      for (const dir of folders()) {
        const built = await buildGame(dir)
        const id = built.manifest.id
        this.emitFile({ type: 'asset', fileName: `g/${id}/screen.html`, source: built.html })
        if (built.rules !== null) this.emitFile({ type: 'asset', fileName: `g/${id}/rules.js`, source: built.rules })
        catalog.push({ id, hash: built.hash, kit: built.manifest.kit, name: built.manifest.name, example: isExample(dir) })
      }
      // What this preview is of, for the check on a pull request: the same game, at the same version.
      this.emitFile({ type: 'asset', fileName: 'catalog.json', source: `${JSON.stringify({ commit: o.commit, games: catalog }, null, 2)}\n` })
    },
  }
}
