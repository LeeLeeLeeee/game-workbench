import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot
const runner = join(__dirname, '../../../godot/tests/box_walls.mjs')

it.skipIf(!godot)(
  'loads and draws box walls and doors in Godot', () => {
    const result = spawnSync(process.execPath, [runner], { encoding: 'utf8', timeout: 90_000 })
    const output = result.stdout + result.stderr
    expect(result.error, output).toBeUndefined()
    expect(result.status, output).toBe(0)
    expect(output).toContain('BOX_WALLS_OK (headless and rendered pixels)')
  }
)
