import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const repo = join(__dirname, '../../..')
const addon = join(repo, 'godot/addons/workbench_play')
const scripts = ['map.gd', 'room_preview.gd', 'side_body.gd', 'side_fight.gd', 'top_fight.gd', 'room_links.gd', 'room_objects.gd', 'player_life.gd']

// The 녹슨 종탑 kit's skills as aixel sent them, made for side rooms: 「추 내려치기」 (skill-4) strikes a box above the
// feet, 「울림 탄」 (skill-5) is a shot. Only the character, its attack motion's name and the effects (not in this test
// game) differ. The shot here starts its hit on the fifth frame, a long wind-up the hero can walk through.
const kitStaging = { hitstop: 70, flash: 90, knockback: 8, shake: 2, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 }
const kitCombat = {
  dashDistance: 48, dashMs: 180, hitstopTarget: 'both', stunMs: 320, recoveryMs: 180, knockMs: 220, knockEase: 'out',
  knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55
}
const strike = (id: string, character: string) => ({
  version: 2, id, name: '추 내려치기', description: '', character, motion: 'attack', activeStart: 1, activeEnd: 1, hitFrame: 1,
  damage: 1, cooldownMs: 600, staging: kitStaging, effects: [], combat: { ...kitCombat, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'legacy', from: 1, to: 1, group: 1, box: { x: 8, y: -40, width: 24, height: 28 } }]
})
const shot = (id: string, character: string) => ({
  version: 2, id, name: '울림 탄', description: '', character, motion: 'attack', activeStart: 4, activeEnd: 4, hitFrame: 4,
  damage: 1, cooldownMs: 600, staging: kitStaging, effects: [],
  combat: { ...kitCombat, delivery: { kind: 'projectile', speed: 160, radius: 6, lifetimeMs: 1600, pierce: false } }, hitboxes: []
})

// Feet of the hero and the enemy for each room, per view; the enemy stands 24 px right of the hero.
const rooms = {
  top: { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], gate: [15, 5], hero: [72, 88], enemy: [96, 88] },
  quarter: { view: 'quarter', size: [10, 10], tileSize: 32, ground: [320, 160], gate: [9, 5], hero: [160, 72], enemy: [184, 72] }
} as const

const actorAssets = {
  knight: { file: 'res://assets/characters/knight/idle.png', size: [80, 64], anchor: [40, 64] },
  slime_lava: { file: 'res://assets/characters/slime_lava/기준그림.png', size: [72, 64], anchor: [36, 64] },
  lava_shaman: { file: 'res://assets/characters/lava_shaman/기준그림.png', size: [72, 64], anchor: [36, 64] }
}

// W62b review: in rooms seen from above and quarter-view rooms, side-made kit skills hit straight ahead both ways, the
// hero loses health, falls and starts the room again (W62a), a shot cast while walking flies the way the hero faced, and
// a hero without an attack is told so.
it.skipIf(!existsSync(godot))('fights with side-made kit skills from above, falls and starts again', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-top-fight-kit-'))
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
    write('project.godot', '[application]\nconfig/name="Top fight kit test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    for (const name of Object.keys(actorAssets)) cpSync(join(repo, 'examples/sprite-lab/assets/characters', name), join(root, 'assets/characters', name), { recursive: true })
    write('assets/skills/skill-1/skill.json', JSON.stringify(strike('skill-1', 'knight')))
    write('assets/skills/skill-2/skill.json', JSON.stringify(strike('skill-2', 'slime_lava')))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    write('test.gd', readFileSync(join(__dirname, '../fixtures/top-fight-kit.gd')))
    for (const frame of ['closed', 'open']) {
      png(`assets/${frame}/${frame}.png`, 16, 16)
      write(`assets/${frame}/prop.json`, '{"anchor":[8,16]}')
    }
    // The shot room's hero is a shaman whose only skill is the shot; the bare room's hero is a knight copy with none.
    write('assets/skills/skill-3/skill.json', JSON.stringify(shot('skill-3', 'lava_shaman')))
    for (const [name, room] of Object.entries(rooms)) {
      const heroes = { kit: 'knight', shot: 'lava_shaman', bare: 'bare_knight' }
      for (const [check, hero] of Object.entries(heroes)) {
        const folder = `rooms/${name}_${check}`
        for (const file of scripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
        png(`${folder}/ground.png`, room.ground[0], room.ground[1])
        write(`${folder}/room.tscn`, [
          '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
          '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
        ].join('\n'))
        write(`${folder}/map.json`, JSON.stringify({
          version: 2, size: room.size, view: room.view, tileSize: room.tileSize, assetRoot: 'res://assets',
          pass: Array(room.size[1]).fill('.'.repeat(room.size[0])),
          ground: { file: 'ground.png', size: room.ground },
          actors: [
            { asset: hero, at: room.hero, tag: 'player', scale: 1, order: 0 },
            ...(check === 'shot' ? [] : [{ asset: 'slime_lava', at: room.enemy, tag: 'enemy', scale: 1, order: 1 }])
          ],
          actorAssets: { ...actorAssets, bare_knight: { ...actorAssets.knight, file: 'res://assets/characters/bare_knight/idle.png' } },
          exits: [{ id: 'gate', cell: room.gate, frame: 'closed', openFrame: 'open', opens: 'enemy-clear' }]
        }))
      }
    }
    cpSync(join(root, 'assets/characters/knight'), join(root, 'assets/characters/bare_knight'), { recursive: true })
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd', '--', 'top', 'quarter'],
      { encoding: 'utf8', timeout: 180_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    for (const view of Object.keys(rooms)) {
      expect(output).toContain(`HERO_HIT ${view} true`)
      expect(output).toContain(`ENEMY_HIT ${view} 3 2`)
      expect(output).toContain(`KIT_DEFEATED ${view} true true`)
      expect(output).toContain(`FELL ${view} true`)
      expect(output).toContain(`RESTART ${view} true 5 false true 1`)
      expect(output).toContain(`SHOT ${view} true true`)
      expect(output).toContain(`BARE ${view} true`)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
