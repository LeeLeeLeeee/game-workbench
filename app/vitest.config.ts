import { defineConfig } from 'vitest/config'
import { useTestPython } from './tests/fixtures/test-python.mjs'
import { startTestRun } from './tests/fixtures/test-run'

// Python is a prerequisite like the others: files that use it declare it (tests/fixtures/test-prereqs.ts).
useTestPython()
startTestRun()

export default defineConfig({
  test: {
    // Registration fixtures copy game trees, and several tests start Python or a fake agent.
    maxWorkers: 3,
    // prereq-setup: what the chosen files declare with requirePrereqs, checked before any test starts; prereq-runner
    // skips a file whose missing prerequisite the run allows.
    globalSetup: ['tests/fixtures/python-setup.ts', 'tests/fixtures/prereq-setup.ts'],
    runner: './tests/fixtures/prereq-runner.ts',
    setupFiles: ['tests/fixtures/unit-setup.ts'],
    include: ['tests/unit/**/*.test.ts'],
    exclude: ['tests/godot/**', 'tests/e2e/**', 'node_modules/**']
  }
})
