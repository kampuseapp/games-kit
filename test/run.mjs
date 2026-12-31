// `npm test`: the kit's own tests, each file bundled as it is run (as cli/kampuse.mjs does with the commands) and run in a process of its own.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const kit = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'))
const dir = join(kit, '.cache')
mkdirSync(dir, { recursive: true })
/** What a game imports of the kit, as an example that a test plays does: the source, which Node does not read by itself. */
const alias = Object.fromEntries(['rules', 'testing', 'guide'].map((n) => [`@kampuse/games-kit/${n}`, join(kit, 'src', `${n}.ts`)]))
const files = await Promise.all(
  readdirSync(join(kit, 'test')).filter((n) => n.endsWith('.test.ts')).map(async (name) => {
    const build = await rolldown({ input: join(kit, 'test', name), cwd: kit, platform: 'node', tsconfig: false, resolve: { alias }, logLevel: 'silent', external: (id) => !(id in alias) && !id.startsWith('.') && !id.startsWith('/') && !/^[A-Za-z]:/.test(id) })
    const { output } = await build.generate({ format: 'es', codeSplitting: false })
    await build.close()
    const file = join(dir, name.replace('.test.ts', `-${process.pid}.test.mjs`))
    writeFileSync(file, output[0].code)
    return file
  }),
)
const run = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit', env: { ...process.env, KAMPUSE_KIT: kit } })
for (const file of files) rmSync(file, { force: true })
process.exit(run.status ?? 1)
