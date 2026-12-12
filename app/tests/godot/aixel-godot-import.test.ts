import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { applyImport, planImport } from '../../src/main/aixel/importApi'
import { reimportGodot, runGodotHeadless } from '../../src/main/infra/godotRunner'
import { aixelTorchFixture } from '../fixtures/aixel-torch'

it('loads the new 16×48 imported torch when Godot runs headless after installation', async () => {
  const godot = process.env.GODOT_BIN
  if (!godot) throw new Error('Set GODOT_BIN to the isolated Godot executable.')
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-godot-'))
  const onGodotFailure = vi.fn()
  try {
    const { game, bundle, publish } = aixelTorchFixture(root)
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), join(game, 'map.gd'))
    writeFileSync(join(game, 'probe.gd'), `extends SceneTree

func _initialize() -> void:
	var path := OS.get_cmdline_user_args()[0]
	var room: Node2D = load("res://map.gd").new()
	if not ResourceLoader.exists(path, "Texture2D"):
		room.free()
		quit(1)
		return
	var texture: Texture2D = room._texture(path)
	print("TORCH_SIZE=%dx%d" % [texture.get_width(), texture.get_height()])
	room.free()
	quit(0)
`)
    function install(executable: string | null) {
      return applyImport(game, { bundle, planHash: planImport(bundle, game).planHash, answers: {} },
        { godot: executable, onGodotFailure })
    }
    publish(1, 32)
    const first = install(null)
    if (first.status !== 'installed') throw new Error(JSON.stringify(first))
    const imported = await reimportGodot(godot, game)
    expect(imported.code, imported.combinedTail).toBe(0)
    const png = `res://${first.dir}/${basename(first.dir)}.png`
    const size = async () => {
      const result = await runGodotHeadless({
        executable: godot, args: ['--headless', '--path', game, '--script', 'res://probe.gd', '--', png],
        ensureImportGamePath: game, timeoutMs: 15_000
      })
      expect(result.code, result.combinedTail).toBe(0)
      expect(result.stderr).not.toContain('SCRIPT ERROR')
      return result.stdout.match(/^TORCH_SIZE=(.+)$/m)?.[1]
    }
    expect(await size()).toBe('16x32')

    publish(2, 48)
    expect(install(godot)).toMatchObject({ status: 'updated', dir: first.dir })
    expect(await size()).toBe('16x48')
    expect(onGodotFailure).not.toHaveBeenCalled()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
