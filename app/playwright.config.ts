import { defineConfig } from '@playwright/test'
import { quietGodotEnv } from './src/main/infra/quietGodot'
import { prependTestPython } from './tests/fixtures/python-setup'
import { useTestPython } from './tests/fixtures/test-python.mjs'
import { runResults } from './tests/fixtures/test-run'

// W57a: every app a window check starts opens quietly (no Dock icon, never takes the person's focus).
process.env.QUIET_WINDOW = '1'
// W57a2: so does every Godot a check starts, from the test itself or from the app.
Object.assign(process.env, quietGodotEnv(process.env))
// Python is a prerequisite like the others: the checks that start it, and the app they open, use the one found here
// (workers inherit it). Files that need it declare it.
useTestPython()
if (process.env.WB_TEST_PYTHON && process.env.TEST_WORKER_INDEX === undefined) prependTestPython(process.env.WB_TEST_PYTHON)
// Each run keeps its own pictures (test-results/<run> and every capture folder's <run>).
const outputDir = runResults()

// Electron smoke test (tests/e2e). `npm run test:e2e` builds the app first.
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 3,
  // prereq-reporter stops the run before it starts when a chosen check's prerequisite is missing (fixtures/test-prereqs).
  reporter: [['list'], ['./tests/fixtures/prereq-reporter.ts']]
})
