import { defineConfig } from '@playwright/test'
import { quietGodotEnv } from './src/main/infra/quietGodot'

// W57a: every app a window check starts opens quietly (no Dock icon, never takes the person's focus).
process.env.QUIET_WINDOW = '1'
// W57a2: so does every Godot a check starts, from the test itself or from the app.
Object.assign(process.env, quietGodotEnv(process.env))

// Electron smoke test (tests/e2e). `npm run test:e2e` builds the app first.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 3,
  reporter: 'list'
})
