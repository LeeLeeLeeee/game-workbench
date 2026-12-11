import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ensureGodotImported } from '../../src/main/infra/godotRunner'
import { adoptRoomMainScene } from '../../src/main/maker/roomMainScene'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'

it.skipIf(!existsSync(godot))('runs a new game\'s first tried room from Godot\'s main scene without gym parse errors', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-first-play-'))
  try {
    // A new game as 「게임 폴더 추가」 leaves it: the gym add-on copied and enabled, Godot never opened (no .godot).
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="first"\n\n[rendering]\n' +
      'renderer/rendering_method="gl_compatibility"\n\n[autoload]\nGym="*res://addons/gym/gym.gd"\n\n[editor_plugins]\n' +
      'enabled=PackedStringArray("res://addons/gym/plugin.cfg")\n')
    cpSync(join(__dirname, '../../../godot/addons/gym'), join(game, 'addons/gym'), { recursive: true })
    mkdirSync(join(game, 'generated/rooms/lake/1'), { recursive: true })
    writeFileSync(join(game, 'generated/rooms/lake/1/room.tscn'), '[gd_scene format=3]\n\n[node name="Room" type="Node2D"]\n')

    expect(adoptRoomMainScene(game, 'res://generated/rooms/lake/1/room.tscn')).toBe(true)
    await ensureGodotImported(godot, game)
    const run = spawnSync(godot, ['--headless', '--path', game, '--quit-after', '5'], { encoding: 'utf8', timeout: 60_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toContain('no main scene')
    expect(output).not.toContain('SCRIPT ERROR')
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
