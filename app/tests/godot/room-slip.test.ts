import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { STATUS_SAMPLES } from '../../src/shared/status/status'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')
const WIDTH = 32, HEIGHT = 48

const skill = (character: string, kind: string, combat = {}) => ({
  version: 2, id: `skill-${character}`, name: character, description: '', character, motion: '공격', activeStart: 1, activeEnd: 1, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 0, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 48, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind }, ...combat },
  hitboxes: [{ id: 'front', from: 1, to: 1, group: 1, box: { x: 0, y: -12, width: 20, height: 24 } }]
})

// Cells 0-9 are floor, 10-27 ice and 28-39 floor again. Water lies in the fifth row.
it.each(['top-down', 'quarter'] as const)('carries the hero over ice and into the water of a %s room', (view) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-slip-'))
  const { write } = projectFiles(root)
  const png = (path: string, width: number, height: number) => {
    const image = new PNG({ width, height })
    image.data.fill(255)
    write(path, PNG.sync.write(image))
  }
  try {
    write('project.godot', '[application]\nconfig/name="Room slip test"\n[workbench_movement]\nquarter_walk=true\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    cpSync(join(__dirname, '../fixtures/room-slip.gd'), join(root, 'test.gd'))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    const frame = { frameWidth: WIDTH, frameHeight: HEIGHT, frameCount: 3, durations: [100, 100, 100], loop: true }
    for (const id of ['hero', 'walker', 'foe']) {
      const motions = { 기준그림: { ...frame, frameCount: 1, durations: [100] }, 공격: { ...frame, loop: false }, 대기: frame,
        걷기: { ...frame, ...(id === 'walker' && { strides: [10, 10, 10] }) } }
      write(`assets/characters/${id}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions }))
      for (const [motion, entry] of Object.entries(motions)) png(`assets/characters/${id}/${motion}.png`, WIDTH * entry.frameCount, HEIGHT)
    }
    write('assets/skills/skill-hero/skill.json', JSON.stringify(skill('hero', 'dash')))
    write('assets/skills/skill-foe/skill.json', JSON.stringify(skill('foe', 'melee', { status: { ...STATUS_SAMPLES.poison, ms: 400 } })))
    const actor = (asset: string) => ({ file: `res://assets/characters/${asset}/기준그림.png`, size: [WIDTH, HEIGHT], anchor: [WIDTH / 2, HEIGHT] })
    const at = (x: number, y: number) => view === 'quarter' ? [(x - y + 10) * 16, (x + y + 1) * 8] : [x * 32 + 16, y * 32 + 16]
    const row = [...Array(10).fill('floor'), ...Array(18).fill('ice'), ...Array(12).fill('floor')]
    for (const [name, hero, goal] of [['room', 'hero', null], ['walk', 'walker', null], ['goal', 'hero', { item: null, count: 0, area: [12, 5, 4, 1] }]] as const) {
      const folder = `rooms/${name}`
      for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
      png(`${folder}/ground.png`, view === 'quarter' ? 800 : 1280, view === 'quarter' ? 400 : 320)
      write(`${folder}/room.tscn`, ['[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
        '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
      write(`${folder}/map.json`, JSON.stringify({
        version: 2, size: [40, 10], view, tileSize: 32,
        pass: Array.from({ length: 10 }, (_, y) => y === 5 ? '.'.repeat(12) + '!!!!' + '.'.repeat(24) : y === 0 ? '#'.repeat(40) : '.'.repeat(20) + (y === 7 ? '#' : '.') + '.'.repeat(19)),
        terrains: [{ id: 'floor', pass: 'walk' }, { id: 'ice', pass: 'walk', slip: 100 }], terrain: Array(10).fill(row),
        hazard: { hero: 1, enemy: 'fall' }, ...(goal && { goal }),
        ground: { file: 'ground.png', size: view === 'quarter' ? [800, 400] : [1280, 320] },
        actors: [{ asset: hero, at: at(3, 3), tag: 'player', scale: 1, order: 0 }, { asset: 'foe', at: at(38, 8), tag: 'enemy', scale: 1, order: 1 }],
        actorAssets: { [hero]: actor(hero), foe: actor('foe') }
      }))
    }
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    const line = output.split('\n').find((text) => text.startsWith('ROOM_SLIP '))
    expect(line, output).toBeDefined()
    const result = JSON.parse(line!.slice('ROOM_SLIP '.length))
    expect(result).toMatchObject({
      after_hit: 0, goal_won: false, dry: [false, true], last: [true, true, true],
      sinking: true, tinted: true, status_over: true, returned: true, material_before: true, material_after: true
    })
    expect(result.glide).toBeGreaterThan(0)
    // The slowest frame of a walk over the edge. One frame may end at the edge.
    for (const walk of [result.room, result.walk]) for (const edge of [walk.on, walk.off]) expect(edge).toBeGreaterThan(0.6)
    expect(result.walk.strides).toBe(true)
    expect(result.dash.ice.at(-1)).toBeGreaterThan(result.dash.floor.at(-1))
    expect(result.dash.ice_held.at(-1)).toBeGreaterThanOrEqual(result.dash.floor_held.at(-1))
  } finally { rmSync(root, { recursive: true, force: true }) }
})
