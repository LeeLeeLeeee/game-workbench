import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot

it.each([
  ['box_walls.mjs', 'BOX_WALLS_OK (headless and rendered pixels)'],
  ['quarter_box_walls.mjs', 'QUARTER_BOX_WALLS_OK']
])('loads and draws box walls and doors in Godot with %s', (script, marker) => {
  const runner = join(__dirname, '../../../godot/tests', script)
  const result = spawnSync(process.execPath, [runner], {
    encoding: 'utf8', timeout: 90_000, env: { ...process.env, GODOT_BIN: godot }
  })
  const output = result.stdout + result.stderr
  expect(result.error, output).toBeUndefined()
  expect(result.status, output).toBe(0)
  expect(output).toContain(marker)
})
