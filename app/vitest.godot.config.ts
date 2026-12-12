import { defineConfig } from 'vitest/config'
import { quietGodotEnv } from './src/main/infra/quietGodot'

// W57a2: a Godot with a window that a check starts never takes the person's focus (see quietGodot.ts).
process.env.QUIET_WINDOW = '1'
Object.assign(process.env, quietGodotEnv(process.env))

export default defineConfig({
  test: {
    include: ['tests/godot/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    passWithNoTests: true
  }
})
