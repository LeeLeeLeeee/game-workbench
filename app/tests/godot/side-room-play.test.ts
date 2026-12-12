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

const skill = (id: string, character: string) => ({
  version: 2, id, name: id, description: '', character, motion: 'attack', activeStart: 1, activeEnd: 3, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 3, group: 1, box: { x: 4, y: -40, width: 30, height: 36 } }]
})

// W59 together: the hero walks (side_body), clears the room with Z (side_fight) and walks out through the
// 「적을 다 잡으면」 exit into the installed linked room (room_links), where it still moves and falls back to the door.
it.skipIf(!existsSync(godot))('clears a side room with the player and walks out into the linked room', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-side-room-play-'))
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
    write('project.godot', '[application]\nconfig/name="Side room play test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    const characters = join(repo, 'examples/sprite-lab/assets/characters')
    for (const name of ['knight', 'slime_lava']) cpSync(join(characters, name), join(root, 'assets/characters', name), { recursive: true })
    // The knight as aixel sends a hero: a one-frame placed picture and a 「대기」 sheet beside asset.json.
    const knight = join(root, 'assets/characters/knight')
    png('assets/characters/knight/기준그림.png', 80, 64)
    copyFileSync(join(knight, 'idle.png'), join(knight, '대기.png'))
    const asset = JSON.parse(readFileSync(join(knight, 'asset.json'), 'utf8'))
    asset.motions.대기 = { frameWidth: 80, frameHeight: 64, frameCount: 4, durations: [100, 100, 100, 100], loop: true }
    write('assets/characters/knight/asset.json', JSON.stringify(asset))
    for (const [id, character] of [['skill-1', 'knight'], ['skill-2', 'slime_lava']]) write(`assets/skills/${id}/skill.json`, JSON.stringify(skill(id, character)))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    copyFileSync(join(__dirname, '../fixtures/side-room-play.gd'), join(root, 'test.gd'))
    for (const frame of ['closed', 'open']) {
      png(`assets/${frame}/${frame}.png`, 16, 16)
      write(`assets/${frame}/prop.json`, '{"anchor":[8,16]}')
    }
    const scene = (script: string, extra: string[] = []) => [
      '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="${script}" id="1"]`,
      '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ...extra, ''
    ].join('\n')
    const room = {
      version: 2, size: [24, 6], view: 'side', tileSize: 16, pass: [...Array(4).fill('.'.repeat(24)), ...Array(2).fill('#'.repeat(24))],
      ground: { file: 'map-ground.png', size: [384, 96] }, assetRoot: 'res://assets'
    }
    const frames = { frame: 'closed', openFrame: 'open' }
    // The room being tried, in a scene folder as the app writes it.
    for (const file of scripts) write(`rooms/source/${file}`, readFileSync(join(addon, file)))
    png('rooms/source/map-ground.png', 384, 96)
    write('rooms/source/room.tscn', scene('res://rooms/source/room_preview.gd'))
    write('rooms/source/map.json', JSON.stringify({
      ...room,
      actors: [{ asset: 'knight', at: [100, 64], tag: 'player', scale: 1, order: 0 }, { asset: 'slime_lava', at: [124, 64], tag: 'enemy', scale: 1, order: 1 }],
      actorAssets: {
        knight: { file: 'res://assets/characters/knight/기준그림.png', size: [80, 64], anchor: [40, 64] },
        slime_lava: { file: 'res://assets/characters/slime_lava/기준그림.png', size: [72, 64], anchor: [36, 64] }
      },
      exits: [{ ...frames, id: 'gate', cell: [23, 3], opens: 'enemy-clear', link: { room: 'bell', exit: 'west' } }]
    }))
    // The linked room as 「게임에 넣기」 installs it: the shared scripts in _runtime and no hero of its own.
    for (const file of scripts) write(`generated/rooms/_runtime/${file}`, readFileSync(join(addon, file)))
    png('assets/bell/map-ground.png', 384, 96)
    write('generated/rooms/bell/published.tscn', scene('res://generated/rooms/_runtime/room_preview.gd', [
      'map_folder = "res://assets/bell"',
      'map_json = ' + JSON.stringify(JSON.stringify({ ...room, actors: [], actorAssets: {}, exits: [{ ...frames, id: 'west', cell: [0, 3] }] }))
    ]))
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(run.stderr, output).not.toContain('SCRIPT ERROR')
    const result = /SIDE_ROOM_PLAY (\{.*\})/.exec(output)
    expect(result, output).not.toBeNull()
    expect(JSON.parse(result![1])).toEqual({
      hint: '← → 이동 · Space 점프 · Z 공격', fights: 1, turned_in_swing: true, picture_after_swing: true,
      cleared: true, opened: true, arrived: true, arrived_hint: '← → 이동 · Space 점프 · Z 공격', arrived_fights: 1,
      start: [24, 64], moves: true, fell_back: [24, 64]
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
