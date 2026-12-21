import { defineConfig } from 'vitest/config'
import { quietGodotEnv } from './src/main/infra/quietGodot'
import { useTestPython } from './tests/fixtures/test-python.mjs'
import { startTestRun } from './tests/fixtures/test-run'

// W57a2: a Godot with a window that a check starts never takes the person's focus (see quietGodot.ts).
process.env.QUIET_WINDOW = '1'
Object.assign(process.env, quietGodotEnv(process.env))
useTestPython()
startTestRun()

export default defineConfig({
  test: {
    include: ['tests/godot/**/*.test.ts'],
    // What the chosen files declare with requirePrereqs, checked before any test starts.
    globalSetup: ['tests/fixtures/python-setup.ts', 'tests/fixtures/prereq-setup.ts'],
    runner: './tests/fixtures/prereq-runner.ts',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    passWithNoTests: true
  }
})
