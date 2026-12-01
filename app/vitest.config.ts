import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Registration fixtures copy game trees, and several tests start Python or a fake agent.
    maxWorkers: 3,
    include: ['tests/unit/**/*.test.ts'],
    exclude: ['tests/godot/**', 'tests/e2e/**', 'node_modules/**']
  }
})
