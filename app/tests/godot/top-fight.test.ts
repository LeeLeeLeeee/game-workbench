import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const repo = join(__dirname, '../../..')
const addon = join(repo, 'godot/addons/workbench_play')

// A skill made for a game seen from above: its hit box lies ahead of the feet, centred across the facing.
const skill = (id: string, character: string) => ({
  version: 2, id, name: id, description: '', character, motion: 'attack', activeStart: 1, activeEnd: 3, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 3, group: 1, box: { x: 0, y: -12, width: 30, height: 24 } }]
})

// Room points (feet) for each check, per view. Quarter cells are 32×16 diamonds: cell (x, y) of a 10×10 room centres at
// ((x - y + 10) × 16, (x + y + 1) × 8).
const rooms = {
  top: {
    view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], gate: [15, 5],
    fight: [[72, 88], [96, 88]], chase: [[40, 40], [88, 88]], aim: [[72, 88], [72, 56]]
  },
  quarter: {
    view: 'quarter', size: [10, 10], tileSize: 32, ground: [320, 160], gate: [9, 5],
    fight: [[160, 72], [184, 72]], chase: [[112, 64], [112, 112]], aim: [[160, 72], [160, 40]]
  }
} as const

// W62b: rooms seen from above and quarter-view rooms fight in 「해 보기」 as side rooms do (side-fight.test.ts).
it.skipIf(!existsSync(godot))('fights in a room seen from above and in a quarter-view room, then opens the gate', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-top-fight-'))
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
    write('project.godot', '[application]\nconfig/name="Top fight test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    for (const name of ['knight', 'slime_lava']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', name), join(root, 'assets/characters', name), { recursive: true })
    for (const [id, direction, set, base] of [['slime_north', 'n', 'top-down', 'e'], ['slime_quarter', 'ne', 'quarter', 'se']]) {
      const path = 'assets/characters/' + id
      cpSync(join(root, 'assets/characters/slime_lava'), join(root, path), { recursive: true })
      const meta = JSON.parse(readFileSync(join(root, path, 'asset.json'), 'utf8'))
      meta.directions = { set, base, drawn: [base, direction], flip: set === 'quarter' ? { nw: 'ne' } : {} }
      meta.motions.attack.directionGroundY = 58
      meta.motions['attack-' + direction] = { ...meta.motions.attack, of: 'attack', dir: direction, directionGroundY: 49 }
      write(path + '/asset.json', JSON.stringify(meta))
      write(path + '/attack-' + direction + '.png', readFileSync(join(root, path, 'attack.png')))
    }
    for (const [id, character] of [['skill-1', 'knight'], ['skill-2', 'slime_lava'], ['skill-3', 'slime_north'], ['skill-4', 'slime_quarter']]) write(`assets/skills/${id}/skill.json`, JSON.stringify(skill(id, character)))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    write('test.gd', readFileSync(join(__dirname, '../fixtures/top-fight.gd')))
    for (const frame of ['closed', 'open']) {
      png(`assets/${frame}/${frame}.png`, 16, 16)
      write(`assets/${frame}/prop.json`, '{"anchor":[8,16]}')
    }
    for (const [name, room] of Object.entries(rooms)) {
      for (const check of ['fight', 'chase', 'aim'] as const) {
        const folder = `rooms/${name}_${check}`
        for (const file of previewScripts.filter((file) => existsSync(join(addon, file)))) write(`${folder}/${file}`, readFileSync(join(addon, file)))
        png(`${folder}/ground.png`, room.ground[0], room.ground[1])
        write(`${folder}/room.tscn`, [
          '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
          '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
        ].join('\n'))
        const [hero, enemy] = room[check]
        const enemyAsset = check === 'aim' ? (name === 'quarter' ? 'slime_quarter' : 'slime_north') : 'slime_lava'
        write(`${folder}/map.json`, JSON.stringify({
          version: 2, size: room.size, view: room.view, tileSize: room.tileSize, assetRoot: 'res://assets',
          pass: Array(room.size[1]).fill('.'.repeat(room.size[0])),
          ground: { file: 'ground.png', size: room.ground },
          actors: [{ asset: 'knight', at: hero, tag: 'player', scale: 1, order: 0 }, { asset: enemyAsset, at: enemy, tag: 'enemy', scale: 1, order: 1 }],
          actorAssets: {
            knight: { file: 'res://assets/characters/knight/idle.png', size: [80, 64], anchor: [40, 64] },
            [enemyAsset]: { file: `res://assets/characters/${enemyAsset}/기준그림.png`, size: [72, 64], anchor: [36, 64] }
          },
          exits: [{ id: 'gate', cell: room.gate, frame: 'closed', openFrame: 'open', opens: 'enemy-clear' }]
        }))
      }
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd', '--', 'top', 'quarter'],
      { encoding: 'utf8', timeout: 120_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    for (const view of Object.keys(rooms)) {
      expect(output).toContain(`HINT ${view} true`)
      expect(output).toContain(`GATE_CLOSED ${view} true`)
      expect(output).toContain(`FIGHT_HP ${view} 3 2`)
      expect(output).toContain(`FIGHT_DEFEATED ${view} true`)
      expect(output).toContain(`GATE_OPEN ${view} true`)
      expect(output).toContain(`CHASE ${view} true true`)
      expect(output).toContain(`AIM ${view} 3 3 2`)
      expect(output).toContain(view === 'top' ? 'ATTACK_DIRECTION top attack-n -49 false' : 'ATTACK_DIRECTION quarter attack-ne -49 true')
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
