#!/usr/bin/env node
// Starts the kit's commands. They are TypeScript, bundled here as they are asked for, so there is nothing to build or keep in step.
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'

const kit = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'))
process.env.KAMPUSE_KIT = kit
const build = await rolldown({ input: join(kit, 'cli/main.ts'), cwd: kit, platform: 'node', tsconfig: false, logLevel: 'silent', external: (id) => !id.startsWith('.') && !id.startsWith('/') && !/^[A-Za-z]:/.test(id) })
const { output } = await build.generate({ format: 'es', codeSplitting: false })
await build.close()
const dir = join(kit, '.cache')
const file = join(dir, `main-${process.pid}.mjs`)
mkdirSync(dir, { recursive: true })
writeFileSync(file, output[0].code)
try {
  await import(pathToFileURL(file).href)
} finally {
  rmSync(file, { force: true })
}
