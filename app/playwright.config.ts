import { defineConfig } from '@playwright/test'

// Electron smoke test (tests/e2e). `npm run test:e2e` builds the app first.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 3,
  reporter: 'list'
})
