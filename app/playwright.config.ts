import { defineConfig } from '@playwright/test'

// W57a: every app a window check starts opens quietly (no Dock icon, never takes the person's focus).
process.env.QUIET_WINDOW = '1'

// Electron smoke test (tests/e2e). `npm run test:e2e` builds the app first.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 3,
  reporter: 'list'
})
