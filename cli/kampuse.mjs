#!/usr/bin/env node
// Starts the kit's commands. They are TypeScript, bundled here as they are asked for, so there is nothing to build or keep in step.
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'

const kit = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'))
process.env.KAMPUSE_KIT = kit

// A version is the hash of what was built, so it is built with the kit's own tools or not at all: others give the same game another name.
if (['check', 'build', 'pack'].includes(process.argv[2])) {
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
  for (const [name, pinned] of Object.entries(read(join(kit, 'package.json')).dependencies)) {
    let at = kit
    while (!existsSync(join(at, 'node_modules', name, 'package.json')) && dirname(at) !== at) at = dirname(at)
    const found = existsSync(join(at, 'node_modules', name, 'package.json')) ? read(join(at, 'node_modules', name, 'package.json')).version : 'none'
    if (found !== pinned) {
      console.error(`The kit builds with ${name} ${pinned}, and there is ${found} here. In ${kit}: npm ci --ignore-scripts`)
      process.exit(1)
    }
  }
}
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
