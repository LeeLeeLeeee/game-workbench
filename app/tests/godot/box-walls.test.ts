import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const godot = process.env.GODOT_BIN ?? (process.platform === 'darwin' ? '/Applications/Godot_mono.app/Contents/MacOS/Godot' : 'godot')
const runner = join(__dirname, '../../../godot/tests/box_walls.mjs')

it.skipIf(!existsSync(godot) && spawnSync(godot, ['--version']).status !== 0)(
  'loads and draws box walls, shades and doors in Godot', () => {
    const result = spawnSync(process.execPath, [runner], { encoding: 'utf8', timeout: 90_000 })
    const output = result.stdout + result.stderr
    expect(result.error, output).toBeUndefined()
    expect(result.status, output).toBe(0)
    expect(output).toContain('BOX_WALLS_OK (headless and rendered pixels)')
  }
)
