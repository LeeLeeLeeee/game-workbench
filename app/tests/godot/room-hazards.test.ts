import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const repo = join(__dirname, '../../..')
const addon = join(repo, 'godot/addons/workbench_play')

const skill = (id: string, character: string) => ({
  version: 2, id, name: id, description: '', character, motion: 'attack', activeStart: 1, activeEnd: 3, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 3, group: 1, box: { x: 4, y: -40, width: 30, height: 36 } }]
})

// W60g: a side room with a hazard cell, a tall blocking door, an enemy placed in the air and the hero's skill, then a
// room seen from above with a hazard cell and an exit that leads into another installed room.
it('sends the player back from hazards, blocks tall doors, drops enemies and links rooms seen from above', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-hazards-'))
  const { write, png } = projectFiles(root)
  const scene = (script: string, extra: string[] = []) => [
    '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="${script}" id="1"]`,
    '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ...extra, ''
  ].join('\n')
  try {
    write('project.godot', '[application]\nconfig/name="Room hazards test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    const characters = join(repo, 'examples/sprite-lab/assets/characters')
    for (const name of ['knight', 'slime_lava']) cpSync(join(characters, name), join(root, 'assets/characters', name), { recursive: true })
    png('assets/characters/knight/기준그림.png', 80, 64)
    for (const [id, character] of [['skill-1', 'knight'], ['skill-2', 'slime_lava']]) write(`assets/skills/${id}/skill.json`, JSON.stringify(skill(id, character)))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    copyFileSync(join(__dirname, '../fixtures/room-hazards.gd'), join(root, 'test.gd'))
    for (const frame of ['closed', 'open']) {
      png(`assets/${frame}/${frame}.png`, 16, 16)
      write(`assets/${frame}/prop.json`, '{"anchor":[8,16]}')
    }
    // A door one cell wide and three tall: one cell of footprint and two of 「위쪽 여유」.
    png('assets/door/door.png', 16, 48)
    write('assets/door/prop.json', JSON.stringify({ anchor: [8, 48], footprint: [1, 1] }))
    // A post two cells tall, placed at 「배치 배율」 2: four cells of picture, so three above its footprint (walk check G1).
    png('assets/post/post.png', 16, 32)
    write('assets/post/prop.json', JSON.stringify({ anchor: [8, 32], footprint: [1, 1] }))
    const actorAssets = {
      knight: { file: 'res://assets/characters/knight/기준그림.png', size: [80, 64], anchor: [40, 64] },
      slime_lava: { file: 'res://assets/characters/slime_lava/기준그림.png', size: [72, 64], anchor: [36, 64] }
    }
    write('assets/closed/prop.json', JSON.stringify({ anchor: [8, 16], footprint: [1, 1], states: { broken: true } }))
    png('assets/closed/states/broken.png', 16, 16)
    const frames = { frame: 'closed', openFrame: 'open' }
    for (const folder of ['side', 'top']) for (const file of previewScripts) write(`rooms/${folder}/${file}`, readFileSync(join(addon, file)))

    png('rooms/side/map-ground.png', 384, 96)
    write('rooms/side/room.tscn', scene('res://rooms/side/room_preview.gd'))
    const row3 = [...'.'.repeat(24)]
    row3[10] = '!'
    row3[20] = '#'
    row3[22] = '#'
    write('rooms/side/map.json', JSON.stringify({
      version: 2, size: [24, 6], view: 'side', tileSize: 16, assetRoot: 'res://assets',
      pass: [...Array(3).fill('.'.repeat(24)), row3.join(''), ...Array(2).fill('#'.repeat(24))],
      ground: { file: 'map-ground.png', size: [384, 96] },
      // W60e: the door faces left, drawn mirrored about its anchor.
      props: [{ name: 'door', x: 20, y: 3, pass: 'block', facing: 'left' }, { name: 'post', x: 22, y: 3, pass: 'block', scale: 2 }],
      actors: [{ asset: 'knight', at: [40, 64], tag: 'player', scale: 1, order: 0 }, { asset: 'slime_lava', at: [200, 16], tag: 'enemy', scale: 1, order: 1 }],
      actorAssets, exits: []
    }))

    // Rooms seen from above: walls round the edge, a hazard at (2, 4) and an exit north into the installed 「hall」.
    const walls = (hazard: boolean, exit: number) => Array.from({ length: 6 }, (_, y) => [...Array(8)].map((_, x) =>
      x === 4 && y === exit ? '.' : x === 0 || x === 7 || y === 0 || y === 5 ? '#' : hazard && x === 2 && y === 4 ? '!' : '.').join(''))
    const top = { version: 2, size: [8, 6], view: 'top-down', tileSize: 16, ground: { file: 'map-ground.png', size: [128, 96] }, assetRoot: 'res://assets' }
    png('rooms/top/map-ground.png', 128, 96)
    write('rooms/top/room.tscn', scene('res://rooms/top/room_preview.gd'))
    write('rooms/top/map.json', JSON.stringify({
      ...top, pass: walls(true, 0), actors: [{ asset: 'knight', at: [72, 72], tag: 'player', scale: 1, order: 0 }], actorAssets,
      props: [3, 5, 6].map(x => ({ name: 'closed', x, y: 3, pass: 'walk', timedChange: { to: 'broken', seconds: 2, pass: x === 6 ? 'block' : 'hazard' } })),
      terrains: [{ id: 'ice', pass: 'walk', slip: 100 }], terrain: Array(6).fill(Array(8).fill('ice')),
      exits: [{ ...frames, id: 'north', cell: [4, 0], link: { room: 'hall', exit: 'south' } }]
    }))
    // R1e: the same lamp as room-versions.test.ts, its anchor and light off centre, placed at 「배치 배율」 2
    // facing left in a quarter room: foot (128, 64), picture from x 100 to 140 and y 40, light at (108, 48). The picture is
    // red on its left half and blue on its right, so facing left it starts blue.
    const lamp = new PNG({ width: 20, height: 12, fill: true })
    for (let i = 0; i < 20 * 12; i++) lamp.data.set(i % 20 < 10 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4)
    write('assets/lamp/lamp.png', PNG.sync.write(lamp))
    write('assets/lamp/prop.json', JSON.stringify({ anchor: [6, 12], footprint: [1, 1], light: { at: [16, 4], color: '#ffcc66', radius: 40 } }))
    for (const file of previewScripts) write(`rooms/quarter/${file}`, readFileSync(join(addon, file)))
    png('rooms/quarter/map-ground.png', 256, 128)
    write('rooms/quarter/room.tscn', scene('res://rooms/quarter/room_preview.gd'))
    write('rooms/quarter/map.json', JSON.stringify({
      version: 2, size: [8, 8], view: 'quarter', tileSize: 32, assetRoot: 'res://assets', pass: Array(8).fill('.'.repeat(8)),
      ground: { file: 'map-ground.png', size: [256, 128] }, props: [{ name: 'lamp', x: 3, y: 3, pass: 'block', scale: 2, facing: 'left' }],
      actors: [], actorAssets: {}, exits: []
    }))
    for (const file of previewScripts) write(`generated/rooms/_runtime/${file}`, readFileSync(join(addon, file)))
    png('assets/hall/map-ground.png', 128, 96)
    write('generated/rooms/hall/published.tscn', scene('res://generated/rooms/_runtime/room_preview.gd', [
      'map_folder = "res://assets/hall"',
      'map_json = ' + JSON.stringify(JSON.stringify({ ...top, pass: walls(false, 5), actors: [], actorAssets: {}, exits: [{ ...frames, id: 'south', cell: [4, 5] }] }))
    ]))

    const play = (env: Record<string, string> = {}) => {
      const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'],
        { encoding: 'utf8', timeout: 90_000, env: { ...process.env, ...env } })
      const output = run.stdout + run.stderr
      expect(run.status, output).toBe(0)
      expect(run.stderr, output).not.toContain('SCRIPT ERROR')
      const result = /ROOM_HAZARDS (\{.*\})/.exec(output)
      expect(result, output).not.toBeNull()
      return JSON.parse(result![1])
    }
    expect(play()).toEqual({
      hazard_walk: true, door: ['walk', 'block', 'block', 'block'], post: ['block', 'block', 'block', 'block'], side_back: [40, 64], enemy_feet: 64,
      shot_in_wall: true, shot_in_air: false, shot_on_floor: false, fight_ready: true, side_safe: [152, 64],
      hazard_crossing: true, pursuit: [24, 56], pushed: [56, 72],
      warned: true, clock_stopped: true, changed: true, waited: 'walk', closed: 'block',
      top_safe_start: [72, 72], top_safe_near: [40, 56], door_mirrored: true, waiting_notice: '「종탑」에 도착할 출구를 아직 고르지 않았습니다',
      top_back: [72, 72], coast: true, stopped: true, arrived_still: true, arrived: true, arrived_cell: [4, 4], lamp: { foot: [128, 64], picture: [100, 140, 40], light: [108, 48], drawn: ['0000ff', 'ff0000'] }
    })

    // W60g review 1: a game whose installed combat add-on predates shot_test still fights (shots pass walls as before).
    const installed = join(root, 'addons/workbench_play/workbench_play.gd')
    writeFileSync(installed, readFileSync(installed, 'utf8').split('\n').filter((line) => !line.includes('shot_test')).join('\n'))
    expect(play({ ROOM_HAZARDS_SIDE_ONLY: '1' })).toMatchObject({ fight_ready: true, shot_in_wall: false })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
