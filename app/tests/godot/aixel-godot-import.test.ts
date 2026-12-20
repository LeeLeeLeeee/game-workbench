import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { applyImport, planImport } from '../../src/main/aixel/importApi'
import { reimportGodot, runGodotHeadless } from '../../src/main/infra/godotRunner'
import motionNames from '../../src/shared/motionNames.json'
import { publishIdleCharacter } from '../fixtures/aixel-idle'
import { fixturePng } from '../fixtures/png'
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

it('shows the imported standing frame or the saved base picture in top-down and side rooms', async () => {
  const godot = process.env.GODOT_BIN
  if (!godot) throw new Error('Set GODOT_BIN to the isolated Godot executable.')
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-idle-'))
  try {
    const game = join(root, 'game')
    mkdirSync(game)
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    writeFileSync(join(game, 'ground.png'), fixturePng(128, 128, data => data.fill(255)))
    const rooms = [true, false].flatMap((standing) => {
      const bundle = publishIdleCharacter(join(root, 'library'), 'idle-test', standing)
      const plan = planImport(bundle, game)
      const result = applyImport(game, { bundle, planHash: plan.planHash, answers: {}, gameValues: plan.suggested ?? undefined })
      if (result.status !== 'installed') throw new Error(JSON.stringify(result))
      const file = join(game, result.dir, 'asset.json')
      const layout = JSON.parse(readFileSync(file, 'utf8'))
      layout.motions.기준그림.anchor = [6, 13]
      if (standing) {
        layout.motions = { idle: layout.motions.기준그림, ...layout.motions }
        layout.motions['서 있기'].anchor = [7, 11]
        layout.motions['서 있기'].directionGroundY = 10
      }
      writeFileSync(file, JSON.stringify(layout))
      return ['top-down', 'side'].map((view) => ({
        version: 2, size: [8, 8], view, tileSize: 16,
        pass: [...Array(7).fill('........'), view === 'side' ? '########' : '........'],
        ground: { file: 'ground.png', size: [128, 128] },
        actors: [{ asset: 'hero', at: [64, view === 'side' ? 112 : 64], tag: 'player', scale: 1, order: 0 }],
        actorAssets: { hero: { file: 'res://' + result.dir + (standing && view === 'side' ? '/서 있기.png' : '/기준그림.png'), size: [16, 16], anchor: [8, 16] } }
      }))
    })
    writeFileSync(join(game, 'rooms.json'), JSON.stringify(rooms))
    writeFileSync(join(game, 'check.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")
const Preview = preload("res://addons/workbench_play/room_preview.gd")
func _initialize():
	run.call_deferred()

func run():
	print("NAMES ", JSON.stringify(Play.IDLE_NAMES))
	print("FALLBACK ", Play.idle_motion({"공격": {}, "기준그림": {}}), " ", Play.idle_motion({"공격": {}}))
	for data in JSON.parse_string(FileAccess.get_file_as_string("res://rooms.json")):
		var preview := Preview.new()
		preview.map_folder = "res://"
		preview.map_json = JSON.stringify(data)
		root.add_child(preview)
		await process_frame
		await process_frame
		var sprite := preview.player as Sprite2D
		print("FRAME ", data.view, " ", sprite.texture.get_image().get_pixel(0, 0).to_html(false))
		print("ANCHOR ", Vector2i(sprite.offset))
		if data.view == "side":
			print("BOX ", int(preview.fight._hurt_box_y({}, preview.fight.player)), " ", int(preview.fight._hurt_box_y({"groundY": 12}, preview.fight.player)))
		preview.free()
	quit()
`)
    const run = await runGodotHeadless({ executable: godot, args: ['--headless', '--path', game, '--script', 'res://check.gd'],
      ensureImportGamePath: game, timeoutMs: 15_000 })
    expect(run.code, run.combinedTail).toBe(0)
    expect(run.stderr).not.toContain('SCRIPT ERROR')
    expect(run.stdout).toContain('NAMES ' + JSON.stringify(motionNames.idle))
    expect(run.stdout).toContain('FALLBACK 기준그림 공격')
    expect(run.stdout.match(/^ANCHOR .+$/gm)).toEqual([
      'ANCHOR (-7, -10)', 'ANCHOR (-7, -10)', 'ANCHOR (-6, -13)', 'ANCHOR (-6, -13)'
    ])
    expect(run.stdout.match(/^BOX .+$/gm)).toEqual(['BOX 3 2', 'BOX 0 -1'])
    expect(run.stdout.match(/^FRAME .+$/gm)).toEqual([
      'FRAME top-down 00ff00', 'FRAME side 00ff00', 'FRAME top-down ffffff', 'FRAME side ffffff'
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
