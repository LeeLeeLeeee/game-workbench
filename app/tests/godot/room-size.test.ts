import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

const GODOT = requirePrereqs('godot').godot ?? ''

it.skipIf(!existsSync(GODOT))('distinguishes missing, malformed and invalid-size maps while keeping the current room', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-size-'))
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Room size test"\n')
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), join(root, 'map.gd'))
    const sizes = [[3, 2], null, {}, '3,2', [3], [3, 2, 1], [3, 0], [-3, 2], [3, 2.5], ['3', 2], [true, 2], [6, 5]]
    for (const [i, size] of sizes.entries()) {
      const room = join(root, String(i))
      mkdirSync(room)
      writeFileSync(join(room, 'map.json'), JSON.stringify({ size, version: 1, tileSize: 16, view: 'side' }))
    }
    mkdirSync(join(root, 'missing'))
    mkdirSync(join(root, 'malformed'))
    writeFileSync(join(root, 'malformed', 'map.json'), '{')
    mkdirSync(join(root, 'array'))
    writeFileSync(join(root, 'array', 'map.json'), '[]')
    const roomsToOpen = ['0', 'missing', 'malformed', 'array', ...sizes.slice(1).map((_, i) => String(i + 1))]
    writeFileSync(join(root, 'test.gd'), `extends SceneTree

func _initialize():
	var room = preload("res://map.gd").new()
	root.add_child(room)
	for i in ${JSON.stringify(roomsToOpen)}:
		var opened = room.open("res://%s" % i)
		print("ROOM:", JSON.stringify([opened, [room.size.x, room.size.y], room.problems]))
	quit()
`)
    const result = spawnSync(GODOT, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 30_000 })
    expect(result.status, result.stderr).toBe(0)
    const rooms = result.stdout.split('\n').filter((line) => line.startsWith('ROOM:')).map((line) => JSON.parse(line.slice(5)))
    expect(rooms).toEqual([
      [true, [3, 2], []],
      [false, [3, 2], [expect.stringMatching(/map\.json.*없/)]],
      [false, [3, 2], [expect.stringMatching(/map\.json.*JSON/)]],
      [false, [3, 2], [expect.stringMatching(/map\.json.*JSON/)]],
      ...sizes.slice(1, -1).map(() => [false, [3, 2], [expect.stringMatching(/map\.json.*size/)]]),
      [true, [6, 5], []]
    ])
    expect(result.stderr).not.toContain('SCRIPT ERROR')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
