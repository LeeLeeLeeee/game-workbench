import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { installedRoomRuntime, legacyInstalledRoomRuntime, previewScripts, refreshInstalledRoomRuntime, runtimeForRoomPublication, writeInstalledRoomRuntime } from '../../src/main/maker/roomRuntime'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const version = spawnSync(godot, ['--version'], { encoding: 'utf8', timeout: 5_000 })
const missingGodot = version.error !== undefined && 'code' in version.error && version.error.code === 'ENOENT'

it.skipIf(missingGodot)('keeps the right-wall key notice visible and carries keys between rooms', () => {
  expect(version.status, version.error?.message ?? version.stderr).toBe(0)
  const project = mkdtempSync(join(tmpdir(), 'wb-key-doors-'))
  const write = (path: string, content: string | Buffer) => {
    const file = join(project, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  const png = (path: string, width: number, height: number, shade = 255) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(shade)
    for (let index = 3; index < image.data.length; index += 4) image.data[index] = 255
    write(path, PNG.sync.write(image))
  }
  const scene = [
    '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://room_preview.gd" id="1"]',
    '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ''
  ].join('\n')
  const map = {
    version: 2, size: [6, 4], view: 'top-down', tileSize: 16, pass: Array(4).fill('......'),
    ground: { file: 'map-ground.png', size: [96, 64] }, assetRoot: 'res://assets',
    actors: [{ asset: 'hero', at: [40, 40], tag: 'player', scale: 1, order: 0 }],
    actorAssets: { hero: { file: 'res://hero.png', size: [14, 14], anchor: [7, 7] } },
    itemAssets: { key: { file: 'res://key.png', anchor: [6, 6] } }
  }
  const key = (at: [number, number], order: number) => ({ asset: 'key', at, order, role: 'key' })
  const frames = { frame: 'closed', openFrame: 'open', opens: 'key' }
  const source = { ...map, roomId: 'source', items: [key([24, 24], 5), key([24, 40], 5), key([56, 40], 6)], exits: [
    { ...frames, id: 'gate', cell: [5, 2], lockedFrame: 'locked', link: { room: 'other', exit: 'gate' } },
    { ...frames, id: 'spare', cell: [2, 0] },
    { id: 'switch', cell: [5, 3], opens: 'switch', switch: 7 }
  ], props: [{ name: 'closed', x: 4, y: 2, order: 7 }] }
  const other = { ...map, roomId: 'other', items: [key([40, 40], 5)], exits: [
    { ...frames, id: 'gate', cell: [0, 2], link: { room: 'source', exit: 'gate' } }
  ] }
  const installed = (id: string, data: typeof source | typeof other) => {
    write(`generated/rooms/${id}/published.tscn`, scene +
      'map_folder = "res://source"\nmap_json = ' + JSON.stringify(JSON.stringify(data)) + '\n')
  }
  try {
    write('project.godot', [
      '[application]', 'config/name="Key doors test"', '', '[display]',
      'window/size/viewport_width=96', 'window/size/viewport_height=64',
      'window/stretch/mode="canvas_items"', ''
    ].join('\n'))
    const addon = join(__dirname, '../../../godot/addons/workbench_play')
    for (const file of previewScripts) {
      copyFileSync(join(addon, file), join(project, file))
    }
    copyFileSync(join(__dirname, '../fixtures/key-doors.gd'), join(project, 'test.gd'))
    png('hero.png', 14, 14)
    png('key.png', 12, 12)
    for (const [frame, shade] of [['closed', 0], ['open', 255], ['locked', 128]] as const) {
      png(`assets/${frame}/${frame}.png`, 16, 16, shade)
      write(`assets/${frame}/prop.json`, '{"anchor":[8,8]}')
    }
    png('source/map-ground.png', 96, 64)
    write('source/preview.tscn', scene)
    write('source/map.json', JSON.stringify(source))
    installed('source', { ...source, items: [...source.items].reverse() })
    const runtime = runtimeForRoomPublication(project, 'other', undefined)
    expect(runtime).toBe(installedRoomRuntime)
    writeInstalledRoomRuntime(project, addon, runtime)
    const otherScene = 'generated/rooms/other/published.tscn'
    // An old Workbench republished this room and referenced its shared runtime.
    const downgraded = scene.replace('res://room_preview.gd', `res://${legacyInstalledRoomRuntime}/room_preview.gd`)
    write(otherScene, downgraded + 'map_folder = "res://source"\nmap_json = ' + JSON.stringify(JSON.stringify(other)) + '\n')
    refreshInstalledRoomRuntime(project, addon)
    expect(readFileSync(join(project, otherScene), 'utf8')).toContain(`res://${installedRoomRuntime}/room_preview.gd`)
    // The current room stays runnable even if the old app overwrites its shared scripts again.
    write(`${legacyInstalledRoomRuntime}/room_preview.gd`, 'extends NonexistentPreview\n')
    installed('side', { ...other, roomId: 'side', view: 'side' })
    png('source/quarter.png', 80, 40)
    installed('quarter', { ...other, roomId: 'quarter', view: 'quarter', ground: { file: 'quarter.png', size: [80, 40] } })
    const result = spawnSync(godot, ['--headless', '--path', project, '--fixed-fps', '60', '--quit-after', '240', '--script', 'res://test.gd'],
      { encoding: 'utf8', timeout: 15_000 })
    const output = result.stdout + result.stderr
    expect(result.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    expect(output).toContain('KEY_DOORS_OK')
  } finally {
    rmSync(project, { force: true, recursive: true })
  }
})
