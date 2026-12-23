import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { installedRoomRuntime, writeInstalledRoomRuntime } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

function play(view: 'side' | 'top-down' | 'quarter', fire: boolean): Record<string, unknown> {
  const root = mkdtempSync(join(tmpdir(), 'wb-game-end-'))
  const write = (path: string, content: string | Buffer) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const png = (path: string, width: number, height: number) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(255)
    write(path, PNG.sync.write(image))
  }
  try {
    write('project.godot', '[application]\nconfig/name="Game end test"\n[display]\nwindow/size/viewport_width=320\nwindow/size/viewport_height=180\n[workbench_pixel_screen]\nenabled=true\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    writeInstalledRoomRuntime(root, addon, installedRoomRuntime)
    // golem: falls for 1.2 seconds.
    const cut = (frameCount: number) => ({ frameWidth: 12, frameHeight: 12, frameCount, durations: Array(frameCount).fill(200), loop: false })
    write('assets/golem/asset.json', JSON.stringify({ version: 1, kind: 'character', role: 'enemy', motions: { 기준그림: cut(1), 쓰러지기: cut(6) } }))
    png('assets/golem/기준그림.png', 12, 12)
    png('assets/golem/쓰러지기.png', 72, 12)
    for (const name of ['hero', 'bat', 'coin']) png(`assets/${name}/${name}.png`, 12, 12)
    const side = view === 'side'
    const ground = view === 'quarter' ? [288, 144] : [192, 96]
    png('assets/ground.png', ground[0], ground[1])
    const base = {
      version: 2, size: [12, 6], view, tileSize: 16, pass: side ? [...Array(4).fill('.'.repeat(12)), ...Array(2).fill('#'.repeat(12))] : Array(6).fill('.'.repeat(12)),
      ground: { file: 'ground.png', size: ground }, assetRoot: 'res://assets',
      actorAssets: Object.fromEntries(['hero', 'bat', 'golem'].map((name) => [name, { file: `res://assets/${name}/${name === 'golem' ? '기준그림' : name}.png`, size: [12, 12], anchor: [6, 12] }])),
      itemAssets: { coin: { file: 'res://assets/coin/coin.png', anchor: [6, 12] } }
    }
    const floor = side ? 64 : 56
    const hero = { asset: 'hero', at: view === 'quarter' ? [96, 60] : [40, floor], scale: 1, tag: 'player', order: 0 }
    const bat = { asset: 'bat', at: view === 'quarter' ? [150, 80] : [150, floor], scale: 1, tag: 'enemy', order: 1 }
    const rooms: Record<string, object> = {
      a: { ...base, actors: [hero, bat], items: [{ asset: 'coin', at: view === 'quarter' ? [120, 70] : [72, floor], order: 2 }],
        exits: [{ id: 'east', cell: [11, 3], link: { room: 'b', exit: 'west' } }] },
      b: { ...base, actors: [{ ...bat, tag: 'boss', end: true }], ...(fire ? { rest: [104, floor] } : {}), exits: [{ id: 'west', cell: [0, 3], link: { room: 'a', exit: 'east' } }] },
      c: { ...base, actors: [hero, { ...bat, end: true }], exits: [] },
      e: { ...base, actors: [hero, { ...bat, asset: 'golem', tag: 'boss', end: true }], exits: [] },
      d: { ...base, actors: [hero, bat], exits: [{ id: 'end', cell: [11, 3], opens: 'enemy-clear', end: true }, { id: 'both', cell: [0, 3], end: true, link: { room: 'a', exit: 'east' } }] }
    }
    for (const [id, data] of Object.entries(rooms)) {
      write(`generated/rooms/${id}/published.tscn`, ['[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${installedRoomRuntime}/room_preview.gd" id="1"]`,
        '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', 'map_folder = "res://assets"', `map_json = ${JSON.stringify(JSON.stringify({ ...data, roomId: id }))}`, ''].join('\n'))
    }
    if (fire) write('workbench-screen.json', JSON.stringify({ version: 1, end: { text: '마을에 평화가 왔습니다' } }))
    cpSync(join(__dirname, '../fixtures/game-end.gd'), join(root, 'test.gd'))
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--quit-after', '6000', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    const line = output.split('\n').find((text) => text.startsWith('GAME_END '))
    expect(line, output).toBeDefined()
    return JSON.parse(line!.slice('GAME_END '.length))
  } finally { rmSync(root, { recursive: true, force: true }) }
}

it.each([['side', true], ['side', false], ['top-down', true], ['quarter', true]] as const)('ends the game and starts it over in %s rooms (campfire: %s)', (view, fire) => {
  const result = play(view, fire)
  expect(result).toMatchObject({
    start: { room: 'a', hp: 5, enemies: 1, coin: true, run: {}, rested: false, paused: false },
    before: { room: 'b', hp: 3, rested: fire, ...(fire ? { run: { coin: 1 } } : {}) },
    won: [true, false, false], stays: [true, false], waited: true,
    still: [true, true, false, 1, fire ? '마을에 평화가 왔습니다' : '끝까지 왔습니다'],
    held: true, over: true, known: true,
    fell_first: [false, true], together: [true, true], no_restart: true, together_over: ['c', 5],
    shut: false, not_boss: false, door: true, own: true, own_over: ['d', false], link_wins: ['a', false], falls_first: true, mouse: [true, true, true]
  })
})
