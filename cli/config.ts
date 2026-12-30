// The simulator as Vite runs it: for `dev`, and for `build`, which writes a preview anyone can open. Nothing of the games' folder is
// read as settings (no vite.config, no .env, no postcss.config): a game is only ever its own files.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { InlineConfig } from 'vite'
import { KIT } from './build-game'
import { kampuseGames } from './plugin'

export type Home = { /** Where games/ is. */ home: string; examples: boolean }

export const simulator = ({ home, examples }: Home): InlineConfig => ({
  root: KIT,
  configFile: false,
  envDir: false,
  publicDir: false,
  css: { postcss: { plugins: [] } },
  cacheDir: join(existsSync(join(home, 'node_modules')) ? join(home, 'node_modules') : home, '.vite-kampuse'),
  // On this machine only.
  server: { host: '127.0.0.1', port: Number(process.env.KAMPUSE_PORT) || 5390, strictPort: true, fs: { allow: [KIT, home] } },
  base: './',
  build: { outDir: join(home, 'dist'), emptyOutDir: true, target: 'es2022', reportCompressedSize: false },
  worker: { format: 'es' },
  plugins: [
    kampuseGames({ games: join(home, 'games'), examples, commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.COMMIT_REF || process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || '' }),
  ],
})
