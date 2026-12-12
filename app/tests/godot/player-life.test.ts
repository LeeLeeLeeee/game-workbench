import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const repo = join(__dirname, '../../..')
const addon = join(repo, 'godot/addons/workbench_play')
const scripts = ['map.gd', 'room_preview.gd', 'side_body.gd', 'side_fight.gd', 'top_fight.gd', 'room_links.gd', 'room_objects.gd', 'player_life.gd']

const skill = (id: string, character: string, knockback = 0) => ({
  version: 2, id, name: id, description: '', character, motion: 'attack', activeStart: 1, activeEnd: 3, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 90, knockback, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 3, group: 1, box: { x: 4, y: -40, width: 30, height: 36 } }]
})

// W62a: in 「해 보기」 the hero loses health to enemy hits, is safe for a moment after each, falls at 0 and the room
// starts again as the hero first came in: at the start spot (R) or the arrival door (by itself after a while).
// Review 2: a hit that fells the hero next to an open door pushes no further and the hero leaves by no door.
// Review 3: exact arrival spots through a chain of real doors, and R with the timer starts the room once.
it.skipIf(!existsSync(godot))('takes health on hits, falls at 0 and starts the room again', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-player-life-'))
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
    write('project.godot', '[application]\nconfig/name="Player life test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    const characters = join(repo, 'examples/sprite-lab/assets/characters')
    for (const name of ['knight', 'slime_lava', 'lava_shaman']) cpSync(join(characters, name), join(root, 'assets/characters', name), { recursive: true })
    // The knight as aixel sends a hero: a one-frame placed picture, and a 「쓰러짐」 sheet of four cuts.
    const knight = join(root, 'assets/characters/knight')
    png('assets/characters/knight/기준그림.png', 80, 64)
    copyFileSync(join(knight, 'idle.png'), join(knight, '쓰러짐.png'))
    const asset = JSON.parse(readFileSync(join(knight, 'asset.json'), 'utf8'))
    asset.motions.쓰러짐 = { frameWidth: 80, frameHeight: 64, frameCount: 4, durations: [100, 100, 100, 100], loop: false }
    write('assets/characters/knight/asset.json', JSON.stringify(asset))
    for (const [id, character, knockback] of [['skill-1', 'knight', 0], ['skill-2', 'slime_lava', 0], ['skill-3', 'lava_shaman', 64]] as const) {
      write(`assets/skills/${id}/skill.json`, JSON.stringify(skill(id, character, knockback)))
    }
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    png('assets/gem.png', 8, 8)
    copyFileSync(join(__dirname, '../fixtures/player-life.gd'), join(root, 'test.gd'))
    const scene = (script: string, extra: string[] = []) => [
      '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="${script}" id="1"]`,
      '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ...extra, ''
    ].join('\n')
    const room = {
      version: 2, size: [24, 6], view: 'side', tileSize: 16, pass: [...Array(4).fill('.'.repeat(24)), ...Array(2).fill('#'.repeat(24))],
      ground: { file: 'map-ground.png', size: [384, 96] }, assetRoot: 'res://assets'
    }
    const enemy = { asset: 'slime_lava', at: [124, 64], tag: 'enemy', scale: 1, order: 1 }
    const slime = { file: 'res://assets/characters/slime_lava/기준그림.png', size: [72, 64], anchor: [36, 64] }
    // The start room: the hero, an enemy next to it and a gem to pick up.
    for (const file of scripts) write(`rooms/source/${file}`, readFileSync(join(addon, file)))
    png('rooms/source/map-ground.png', 384, 96)
    write('rooms/source/room.tscn', scene('res://rooms/source/room_preview.gd'))
    write('rooms/source/map.json', JSON.stringify({
      ...room,
      actors: [{ asset: 'knight', at: [100, 64], tag: 'player', scale: 1, order: 0 }, enemy],
      actorAssets: { knight: { file: 'res://assets/characters/knight/기준그림.png', size: [80, 64], anchor: [40, 64] }, slime_lava: slime },
      items: [{ asset: 'gem', at: [300, 64], order: 5 }], itemAssets: { gem: { file: 'res://assets/gem.png', anchor: [4, 8] } }
    }))
    // Two installed rooms joined by doors: the bell's east door leads to the yard's west door and back. In the yard a
    // shaman stands by the door and pushes hard.
    for (const file of scripts) write(`generated/rooms/_runtime/${file}`, readFileSync(join(addon, file)))
    const installed = (id: string, actors: object[], actorAssets: object, exits: object[]) => {
      png(`assets/${id}/map-ground.png`, 384, 96)
      write(`generated/rooms/${id}/published.tscn`, scene('res://generated/rooms/_runtime/room_preview.gd', [
        `map_folder = "res://assets/${id}"`, 'map_json = ' + JSON.stringify(JSON.stringify({ ...room, actors, actorAssets, exits }))
      ]))
    }
    installed('bell', [{ ...enemy, at: [300, 64] }], { slime_lava: slime }, [
      { id: 'west', cell: [0, 3] }, { id: 'east', cell: [23, 3], link: { room: 'yard', exit: 'west' } }
    ])
    installed('yard', [{ asset: 'lava_shaman', at: [60, 64], tag: 'enemy', scale: 1, order: 1 }],
      { lava_shaman: { file: 'res://assets/characters/lava_shaman/기준그림.png', size: [72, 64], anchor: [36, 64] } },
      [{ id: 'west', cell: [0, 3], link: { room: 'bell', exit: 'east' } }])
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(run.stderr, output).not.toContain('SCRIPT ERROR')
    const result = /PLAYER_LIFE (\{.*\})/.exec(output)
    expect(result, output).not.toBeNull()
    expect(JSON.parse(result![1])).toEqual({
      full: [5, 5], enemy_hit: 4, safe: [false, 4], later_hit: 3, picked: '주운 것 1/1',
      fell: [true, 1, 0], fell_text: true, still: true, fall_frame: 240, waited: true,
      restarted: true, start: true, enemies: [1, 3], health: [5, false], pickups: '주운 것 0/1',
      arrived: [24, 64], door_restart: true, door_start: [24, 64],
      yard: [true, [24, 64], false], pushed_down: [true, 0], after_fall: [true, true, 0], yard_again: [24, 64],
      bell_east: [true, [360, 64], false], once: [1, true, [360, 64], false]
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
