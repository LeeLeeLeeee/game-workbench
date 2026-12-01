import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

describe('test:all stage deadline', () => {
  it('names the stalled stage, exits with failure and runs the next stage', () => {
    const runner = new URL('../run-all.mjs', import.meta.url).href
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { runSuite } from ${JSON.stringify(runner)}
      const stalled = await runSuite('단위', '', process.execPath,
        ['-e', 'setTimeout(() => {}, 1800)'], {}, '', () => [1, 0, 0], 250)
      const next = await runSuite('Godot', '', process.execPath,
        ['-e', 'console.log("next stage ran")'], {}, '', () => [1, 0, 0], 2000)
      console.table([stalled, next])
    `], { encoding: 'utf8', timeout: 4000, killSignal: 'SIGKILL' })

    expect(result.error).toBeUndefined()
    expect(result.stderr).toContain('단위 시험 시간 제한 초과 (250ms)')
    expect(result.stdout).toContain('next stage ran')
    expect(result.status).toBe(1)
  })
})
