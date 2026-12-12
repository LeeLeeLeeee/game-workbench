import { defineConfig } from 'vitest/config'
import { requireTestPython } from './tests/fixtures/test-python'

export default defineConfig({
  test: {
    // Registration fixtures copy game trees, and several tests start Python or a fake agent.
    maxWorkers: 3,
    // Fail while loading config so Vitest can report a missing Python before starting the suite.
    env: { WB_TEST_PYTHON: requireTestPython() },
    globalSetup: ['tests/fixtures/python-setup.ts'],
    setupFiles: ['tests/fixtures/unit-setup.ts'],
    include: ['tests/unit/**/*.test.ts'],
    exclude: ['tests/godot/**', 'tests/e2e/**', 'node_modules/**']
  }
})
