// `npm test`: the kit's own tests, bundled as they are run (as cli/kampuse.mjs does with the commands).
import { mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'

const kit = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'))
process.env.KAMPUSE_KIT = kit
const dir = join(kit, '.cache')
mkdirSync(dir, { recursive: true })
for (const name of readdirSync(join(kit, 'test')).filter((n) => n.endsWith('.test.ts'))) {
  const build = await rolldown({ input: join(kit, 'test', name), cwd: kit, platform: 'node', tsconfig: false, logLevel: 'silent', external: (id) => !id.startsWith('.') && !id.startsWith('/') && !/^[A-Za-z]:/.test(id) })
  const { output } = await build.generate({ format: 'es', codeSplitting: false })
  await build.close()
  const file = join(dir, name.replace('.ts', `-${process.pid}.mjs`))
  writeFileSync(file, output[0].code)
  process.on('exit', () => rmSync(file, { force: true }))
  await import(pathToFileURL(file).href)
}
