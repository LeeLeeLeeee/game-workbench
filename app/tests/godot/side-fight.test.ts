import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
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

// W59c: in a side room's 「해 보기」, Z swings the hero's skill and enemies patrol, chase and strike back.
it('lets the hero strike with Z and enemies patrol and fight back in a side room', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-side-fight-'))
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Side fight test"\n')
    mkdirSync(join(root, 'addons'))
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    for (const [name, source] of [['knight', 'knight'], ['slime_lava', 'slime_lava'], ['slime_rig', 'slime_lava']]) {
      cpSync(join(repo, 'examples/sprite-lab/assets/characters', source), join(root, 'assets/characters', name), { recursive: true })
    }
    const slimePath = join(root, 'assets/characters/slime_lava/asset.json')
    const slime = JSON.parse(readFileSync(slimePath, 'utf8'))
    slime.motions.attack.directionGroundY = 58
    slime.motions.기준그림.directionGroundY = 58
    slime.motions.idle.hurtboxes = [{ id: 'body', from: 0, to: 7, box: { x: -8, y: -32, width: 16, height: 32 } }]
    writeFileSync(slimePath, JSON.stringify(slime))
    const rig = structuredClone(slime)
    rig.motions.기준그림.anchor = [36, 58]
    rig.motions.기준그림.partRig = { groundY: 58 }
    rig.motions.attack.partRig = { groundY: 58 }
    rig.motions.attack.directionGroundY = 52
    writeFileSync(join(root, 'assets/characters/slime_rig/asset.json'), JSON.stringify(rig))
    for (const [id, character] of [['skill-1', 'knight'], ['skill-2', 'slime_lava'], ['skill-3', 'slime_rig']]) {
      mkdirSync(join(root, 'assets/skills', id), { recursive: true })
      writeFileSync(join(root, 'assets/skills', id, 'skill.json'), JSON.stringify(skill(id, character)))
    }
    writeFileSync(join(root, 'workbench-skills.json'), JSON.stringify({ version: 1, skills: {} }))
    copyFileSync(join(__dirname, '../fixtures/side-fight.gd'), join(root, 'test.gd'))
    const ground = new PNG({ width: 384, height: 96, fill: true })
    ground.data.fill(255)
    // Rooms as the app writes them: the preview scripts copied beside each map.json.
    for (const [room, hero, enemy] of [['fight', 100, 124], ['chase', 100, 170], ['far', 30, 300],
      ['rig', 30, 300], ['tagged', 30, 300], ['scaled', 30, 300]] as const) {
      const folder = join(root, 'rooms', room)
      const actor = room === 'rig' ? 'slime_rig' : 'slime_lava'
      mkdirSync(folder, { recursive: true })
      for (const file of previewScripts) copyFileSync(join(addon, file), join(folder, file))
      writeFileSync(join(folder, 'ground.png'), PNG.sync.write(ground))
      writeFileSync(join(folder, 'room.tscn'), [
        '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://rooms/${room}/room_preview.gd" id="1"]`,
        '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
      ].join('\n'))
      writeFileSync(join(folder, 'map.json'), JSON.stringify({
        version: 2, size: [24, 6], view: 'side', tileSize: 16, pass: [...Array(4).fill('.'.repeat(24)), ...Array(2).fill('#'.repeat(24))],
        ground: { file: 'ground.png', size: [384, 96] },
        actors: [{ asset: 'knight', at: [hero, 64], tag: 'player', scale: 1, order: 0 }, { asset: actor, at: [enemy, 64], tag: 'enemy', scale: room === 'scaled' ? 0.5 : 1, order: 1 }],
        ...(room === 'far' ? { feet: { slime_lava: [36, 61] } } : {}),
        actorAssets: {
          knight: { file: 'res://assets/characters/knight/idle.png', size: [80, 64], anchor: [40, 64] },
          [actor]: { file: `res://assets/characters/${actor}/기준그림.png`, size: [72, 64], anchor: [36, room === 'rig' || room === 'scaled' ? 58 : 64] }
        }
      }))
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(run.stderr, output).not.toContain('SCRIPT ERROR')
    expect(output).toContain('PICK ["b-2","b-10","","c-3","c-9","d-2",""]')
    expect(output).toContain('HINT true')
    expect(output).toContain('ENEMY_GROUND -58 -58')
    expect(output).toContain('SMOOTH_ATTACK 72 true 2 true')
    expect(output).toContain('SMOOTH_SETTLED true')
    expect(output).toContain('ENEMY_ROOM_FEET -61')
    expect(output).toContain('SIDE_HURT_Y -26')
    expect(output).toContain('SIDE_ATTACK_Y -34')
    expect(output).toContain('SIDE_OVERRIDE_ATTACK_Y -40')
    expect(output).toContain('RIG_BOXES -40 -32')
    expect(output).toContain('TAGGED_BOXES -34 -26')
    expect(output).toContain('SCALED_BOXES -37 -29')
    expect(output).toContain('FIGHT_HP 3 2')
    expect(output).toContain('FIGHT_DEFEATED true')
    expect(output).toContain('CHASE true true')
    expect(output).toContain('PATROL true true')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
