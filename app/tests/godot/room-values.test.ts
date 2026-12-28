import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { installFont } from '../../src/main/maker/screenLook'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
let root = ''
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'wb-room-values-')) })
afterAll(() => rmSync(root, { recursive: true, force: true }))

function write(path: string, content: string | Buffer): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), content)
}

function png(path: string, width: number, height: number, color = [255, 255, 255, 255]): void {
  const image = new PNG({ width, height })
  for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i)
  write(path, PNG.sync.write(image))
}

/** A 20×10 side room of 16px cells with its floor on the last row. */
function room(name: string, extra: object): void {
  png(`${name}/map-ground.png`, 320, 160)
  write(`${name}/map.json`, JSON.stringify({
    version: 2, size: [20, 10], view: 'side', tileSize: 16, pass: [...Array<string>(9).fill('.'.repeat(20)), '#'.repeat(20)],
    ground: { file: 'map-ground.png', size: [320, 160] }, assetRoot: 'res://assets',
    actors: [{ asset: 'hero', at: [40, 144], tag: 'player', scale: 1, order: 0 }],
    actorAssets: { hero: { file: 'res://assets/hero/기준그림.png', size: [16, 16], anchor: [8, 16] } }, ...extra
  }))
  write(`${name}/room.tscn`, '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]\n' +
    '[node name="Room" type="Node2D"]\nscript = ExtResource("1")\n')
}

/** Runs one part of room-values.gd and returns what it reported. */
function run(part: string): Record<string, unknown> {
  write('project.godot', '[application]\nconfig/name="Room values"\n')
  cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(root, 'addons/workbench_play'), { recursive: true })
  cpSync(join(__dirname, '../fixtures/room-values.gd'), join(root, 'test.gd'))
  png('assets/hero/기준그림.png', 16, 16)
  const result = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd', '--', part], { encoding: 'utf8', timeout: 40_000 })
  const output = result.stdout + result.stderr
  expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
  const report = /^VALUES (\{.*\})$/m.exec(output)
  expect(report, output).not.toBeNull()
  return JSON.parse(report![1]) as Record<string, unknown>
}

it('W159 E5: a closed tall door cannot be jumped over, and an old one still can', () => {
  const door = { id: 'gate', cell: [10, 8], opens: 'key' }
  room('low', { exits: [door] })
  room('tall', { exits: [{ ...door, tall: true }] })
  // A ceiling block two cells over the door, and another door above it: the first one ends there.
  room('roofed', { exits: [{ ...door, tall: true }], pass: [...Array<string>(5).fill('.'.repeat(20)), `${'.'.repeat(10)}#${'.'.repeat(9)}`,
    ...Array<string>(3).fill('.'.repeat(20)), '#'.repeat(20)] })
  const seen = run('tall')
  expect(seen.low).toBeGreaterThan(190)
  expect(seen.tall).toBeLessThan(160)
  expect(seen.opened).toBeGreaterThan(190)
  expect(seen.cells).toEqual([6, 7, 8])
})

/** The example knight with a swing on Z. */
function swinger(): void {
  const knight = join(__dirname, '../../../examples/sprite-lab/assets/characters/knight')
  cpSync(knight, join(root, 'assets/characters/knight'), { recursive: true })
  write('assets/skills/skill-1/skill.json', JSON.stringify({
    version: 2, id: 'skill-1', name: 'swing', description: '', character: 'knight', motion: 'attack', activeStart: 1, activeEnd: 3, hitFrame: 1,
    damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 90, knockback: 30, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
    effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
      knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
    hitboxes: [{ id: 'front', from: 1, to: 3, group: 1, box: { x: 0, y: -20, width: 30, height: 18 } }]
  }))
}

it('W159 H1: opens a chest and breaks a jar for good, lets out what they hold and opens their door', () => {
  swinger()
  write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
  const [red, green] = [[200, 0, 0, 255], [0, 200, 0, 255]]
  for (const [name, state, width] of [['chest', 'open', 32], ['jar', 'broken', 16], ['bare', 'broken', 16]] as const) {
    png(`assets/${name}/${name}.png`, width, 16, red)
    if (name !== 'bare') png(`assets/${name}/states/${state}.png`, width, 16, green)
    write(`assets/${name}/prop.json`, JSON.stringify({ footprint: [width / 16, 1], tileSize: 16, anchor: [width / 2, 16],
      collision: { x: 0, y: 0, width, height: 16 }, ...(name !== 'bare' && { light: { at: [8, 4], color: '#ffbb55', radius: 48 }, states: { [state]: { file: `states/${state}.png` } } }) }))
  }
  for (const name of ['gem', 'key']) png(`assets/${name}/${name}.png`, 8, 8)
  const blocked = `${'.'.repeat(5)}##${'.'.repeat(5)}#...#...`
  for (const view of ['side', 'top-down', 'quarter'] as const) {
    const side = view === 'side'
    const open = '.'.repeat(20)
    room(`change-${view}`, {
      view, pass: side ? [...Array<string>(8).fill(open), blocked, '#'.repeat(20)] : [...Array<string>(8).fill(open), blocked, open],
      ...(view === 'quarter' && { tileSize: 32, ground: { file: 'map-ground.png', size: [480, 240] } }),
      terrain: Array.from({ length: 10 }, (_, y) => Array(20).fill(side && y === 9 ? 'rock' : 'air')),
      terrains: [{ id: 'air', name: '', color: '#000000' }, { id: 'rock', name: '', color: '#000000', pass: 'block' }],
      passEdits: [], walls: Array.from({ length: 10 }, () => Array(20).fill(null)),
      actors: [{ asset: 'knight', at: [40, 144], tag: 'player', scale: 1, order: 0 }],
      actorAssets: { knight: { file: 'res://assets/characters/knight/idle.png', size: [80, 64], anchor: [40, 64] } },
      itemAssets: Object.fromEntries(['gem', 'key'].map((name) => [name, { file: `res://assets/${name}/${name}.png`, anchor: [4, 8] }])),
      props: [
        { name: 'chest', x: 5, y: 8, order: 3, pass: 'block', change: { to: 'open', light: 'on', drop: { asset: 'gem' } } },
        { name: 'jar', x: 12, y: 8, order: 4, pass: 'block', change: { to: 'broken', light: 'off', hp: 2, drop: { asset: 'key', role: 'key' } } },
        { name: 'bare', x: 16, y: 8, order: 5, pass: 'block', change: { to: 'broken' } }
      ],
      exits: [{ id: 'gate', cell: [19, 8], opens: 'switch', switch: 3 }]
    })
    if (view === 'quarter') png(`change-${view}/map-ground.png`, 480, 240)
  }
  const seen = run('change')
  const expected = {
    before: { lights: [false, true], chest: 'red', chestPass: 'block', jar: 'red', gate: 'block' },
    opened: { lights: [true, true], chest: 'green', chestPass: 'block', gate: 'walk', drop: [4, 8], swung: false, waiting: 1 },
    gem: 1, hit: { lights: [true, true], jar: 'red', pass: 'block' }, broken: { lights: [true, false], jar: 'green', pass: 'walk', solid: false, drop: [12, 8] }, keys: 1,
    bare: { picture: 'red', pass: 'walk' },
    again: { lights: [true, false], chest: 'green', jar: 'green', jarPass: 'walk', gate: 'walk', waiting: 0 }, left: 2, fresh: [false, true]
  }
  for (const view of ['side', 'top-down', 'quarter']) expect.soft(seen[view], view).toEqual(expected)
})

it('W159 H1: a jar broken at a cliff leaves the same ways as a room that never had it', () => {
  const rows = (row: string) => Array<string>(10).fill(row)
  const raised = { version: 3, view: 'quarter', tileSize: 32, ground: { file: 'map-ground.png', size: [480, 240] }, heights: rows('00000000001111111111'), stairs: [], heightStep: 8, heightFaces: 'none',
    terrain: Array.from({ length: 10 }, () => Array(20).fill('air')), terrains: [{ id: 'air', name: '', color: '#000000' }],
    passEdits: [{ x: 11, y: 6, pass: 'block' }], walls: Array.from({ length: 10 }, () => Array(20).fill(null)), exits: [{ id: 'gate', cell: [10, 7], opens: 'key' }] }
  const open = '.'.repeat(20)
  const edited = `${'.'.repeat(11)}#${'.'.repeat(8)}`
  png('assets/crate/crate.png', 32, 32)
  write('assets/crate/prop.json', JSON.stringify({ footprint: [2, 2], tileSize: 32, anchor: [16, 32], collision: { x: 0, y: 0, width: 32, height: 32 } }))
  room('cliff-without', { ...raised, pass: [...Array<string>(6).fill(open), edited, ...Array<string>(3).fill(open)] })
  room('cliff', { ...raised, pass: [...Array<string>(5).fill(open), `${'.'.repeat(10)}##${'.'.repeat(8)}`, `${'.'.repeat(10)}##${'.'.repeat(8)}`, ...Array<string>(3).fill(open)],
    props: [{ name: 'crate', x: 10, y: 5, order: 1, change: { to: 'broken' } }] })
  for (const name of ['cliff', 'cliff-without']) png(`${name}/map-ground.png`, 480, 240)
  const seen = run('cliff')
  expect(seen.before).not.toEqual(seen.without)
  expect(seen.after).toEqual(seen.without)
  expect(seen.gate).toBe('block')
})

it('W159 H2: brings enemies in one after another and keeps the door shut until the last one fell', () => {
  png('assets/bat/기준그림.png', 16, 16)
  const spot = { asset: 'bat', at: [200, 144], tag: 'spawn', scale: 2, order: 1, override: { hp: 7 }, spawn: { list: ['bat', 'gone', 'bat'], gapMs: 500 } }
  const extra = {
    actors: [{ asset: 'hero', at: [40, 144], tag: 'player', scale: 1, order: 0 }, spot],
    actorAssets: Object.fromEntries(['hero', 'bat'].map((name) => [name, { file: `res://assets/${name}/기준그림.png`, size: [16, 16], anchor: [8, 16] }])),
    exits: [{ id: 'gate', cell: [19, 8], opens: 'enemy-clear' }]
  }
  for (const view of ['side', 'top-down']) {
    const pass = view === 'side' ? {} : { pass: Array<string>(10).fill('.'.repeat(20)) }
    room(`spawn-${view}`, { view, ...pass, ...extra })
    room(`spawn-fire-${view}`, { view, ...pass, ...extra, rest: [80, 144] })
  }
  const seen = run('spawn')
  for (const view of ['side', 'top-down']) {
    expect.soft(seen[view], view).toEqual({
      start: { here: 0, left: 2, drawn: false, gate: 'block' }, first: { here: 1, left: 1, gate: 'block' }, scale: 2, hp: 7, role: 'enemy',
      felled: { here: 0, left: 1, gate: 'block' }, second: { here: 1, left: 0, gate: 'block' }, clear: { here: 0, left: 0, gate: 'walk' },
      again: 2, fire: ['#1'], back: 1
    })
  }
})

it('W159: draws the hero of a side room over enemies, also ones that come in later, and under what stands in front', () => {
  png('assets/bat/기준그림.png', 16, 16)
  png('assets/bush/bush.png', 16, 16)
  write('assets/bush/prop.json', JSON.stringify({ image: 'bush.png', tileSize: 16, footprint: [1, 1], anchor: [8, 16] }))
  const extra = {
    props: [{ name: 'bush', x: 2, y: 8, order: 0, front: true }, { name: 'bush', x: 4, y: 8, order: 1 }],
    actors: [{ asset: 'hero', at: [40, 144], tag: 'player', scale: 1, order: 2 }, { asset: 'bat', at: [44, 144], tag: 'boss', scale: 3, order: 3 },
      { asset: 'bat', at: [48, 144], tag: 'spawn', scale: 3, order: 4, spawn: { list: ['bat'], gapMs: 500 } }],
    actorAssets: Object.fromEntries(['hero', 'bat'].map((name) => [name, { file: `res://assets/${name}/기준그림.png`, size: [16, 16], anchor: [8, 16] }]))
  }
  room('order-side', { view: 'side', ...extra })
  room('order-top-down', { view: 'top-down', pass: Array<string>(10).fill('.'.repeat(20)), ...extra })
  expect(run('order')).toEqual({ side: ['bush', 'bat', 'bat', 'hero', 'bush'], 'top-down': ['bush', 'bush', 'hero', 'bat', 'bat'] })
})

it('W159 J3: talks beside a character while the game stands still, and the press does nothing else', () => {
  const extra = {
    props: [{ name: 'chest', x: 9, y: 8, order: 0, change: { to: 'open' } }],
    actors: [{ asset: 'knight', at: [40, 144], tag: 'player', scale: 1, order: 1 },
      { asset: 'bat', at: [160, 144], tag: 'npc', scale: 1, order: 2, talk: { lines: ['안녕하세요.', '문은 '.repeat(60).trim(), '조심하세요.'], face: 'bat' } },
      { asset: 'bat', at: [250, 144], tag: 'enemy', scale: 1, order: 3 }],
    actorAssets: { knight: { file: 'res://assets/characters/knight/idle.png', size: [80, 64], anchor: [40, 64] },
      bat: { file: 'res://assets/bat/기준그림.png', size: [16, 16], anchor: [8, 16] } }
  }
  png('assets/bat/기준그림.png', 16, 16)
  png('assets/chest/chest.png', 16, 16)
  swinger()
  write('assets/chest/prop.json', JSON.stringify({ image: 'chest.png', tileSize: 16, footprint: [1, 1], anchor: [8, 16] }))
  room('talk-side', { view: 'side', ...extra })
  room('talk-top-down', { view: 'top-down', pass: Array<string>(10).fill('.'.repeat(20)), ...extra })
  const plain = run('talk')
  // W247: the control hints are hidden during a talk with any font, and come back after it.
  installFont(root, join(__dirname, '../../resources/fonts'), 'neodgm')
  write('workbench-screen.json', JSON.stringify({ version: 1, font: { id: 'neodgm' } }))
  const dots = run('talk')
  rmSync(join(root, 'workbench-screen.json'))
  for (const [font, seen] of [['plain', plain], ['dots', dots]] as const) for (const view of ['side', 'top-down']) {
    expect.soft(seen[view], `${view} ${font}`).toEqual({
      hints: [0, 1],
      far: { line: '', swung: true }, first: '안녕하세요.', stopped: true, stood: true, clear: true, face: true, pages: true, last: '조심하세요.',
      held: { line: '', paused: true }, after: { paused: false, chest: false, swung: false }, again: '안녕하세요.', left: false
    })
  }
})

it('keeps the dialogue box clear of a tall speaker beside a short hero', () => {
  png('assets/tree.png', 16, 96)
  room('tall-speaker', {
    view: 'top-down',
    actors: [{ asset: 'hero', at: [140, 100], tag: 'player', scale: 1, order: 1 },
      { asset: 'tree', at: [160, 100], tag: 'npc', scale: 1, order: 2, talk: { lines: ['안녕하세요.'], face: 'hero' } }],
    actorAssets: { hero: { file: 'res://assets/hero/기준그림.png', size: [16, 16], anchor: [8, 16] },
      tree: { file: 'res://assets/tree.png', size: [16, 96], anchor: [8, 96] } }
  })
  expect(run('tall_talk')).toEqual({ line: '안녕하세요.', clear: true })
})

it('W171 H4: a fallen enemy leaves its items once, where the hero can get to them', () => {
  for (const name of ['bat', 'coin', 'pistol']) png(`assets/${name}/${name === 'bat' ? '기준그림' : name}.png`, 16, 16)
  for (const name of ['coin', 'pistol']) write(`assets/${name}/item.json`, '{ "version": 1 }')
  write('workbench-characters.json', JSON.stringify({ version: 1, characters: {
    hero: { drops: [{ item: 'coin' }] }, bat: { drops: [{ item: 'coin' }, { item: 'coin' }, { item: 'gone' }, { item: 'pistol', chance: 100 }] } } }))
  // Two pits in the floor, a spike between them, a platform, and a wall with a floor nobody can get to behind it.
  const air = `${'.'.repeat(17)}#..`
  const pass = [...Array<string>(5).fill(air), `${'.'.repeat(12)}==...#..`, air, air, `${'.'.repeat(10)}!${'.'.repeat(6)}#..`, '#####..########..###']
  const bat = (order: number) => ({ asset: 'bat', at: [136, 144], tag: order === 1 ? 'boss' : 'enemy', scale: 1, order })
  const extra = {
    actors: [{ asset: 'hero', at: [40, 140], tag: 'player', scale: 1, order: 0 }, ...[1, 2, 3, 4, 5, 6].map(bat)],
    actorAssets: Object.fromEntries(['hero', 'bat'].map((name) => [name, { file: `res://assets/${name}/기준그림.png`, size: [16, 16], anchor: [8, 16] }]))
  }
  for (const view of ['side', 'top-down']) {
    const seenFrom = { view, ...extra, pass: view === 'side' ? pass : pass.map((row) => row.replaceAll('=', '.')) }
    room(`fell-${view}`, seenFrom)
    room(`fell-fire-${view}`, { ...seenFrom, rest: [80, 144] })
  }
  const seen = run('fell')
  const rest = { counts: { coin: 1 }, heard: [['coin', 1]], kept: true, back: 17, revived: 0, forgotten: 0 }
  expect(seen).toEqual({
    // On the ground, on the platform, over its edge, above it, on the spike and in the pit beside the wall.
    side: { spots: [[8, 8], [12, 4], [13, 4], [12, 4], [9, 8], [14, 8]], each: 3, apart: 3, assets: ['coin', 'coin', 'pistol'], ...rest },
    'top-down': { spots: [[8, 8], [12, 7], [16, 6]], each: 3, apart: 3, assets: ['coin', 'coin', 'pistol'], ...rest, back: 8 },
    chances: [0, expect.closeTo(300, -2), 1000]
  })
})

it('W281: a blocked fire revives beside it, with safe starts, entrances and hazard returns', () => {
  for (const view of ['side', 'top-down', 'quarter', 'raised']) {
    const quarter = view === 'quarter' || view === 'raised'
    const foot = (x: number) => quarter ? [(x + 2) * 16, (x + 9) * 8] : [16 * x + 8, view === 'side' ? 144 : 136]
    const pass = Array<string>(10).fill('.'.repeat(20))
    pass[8] = '.!#.....#...........'
    if (view === 'side') pass[9] = '#'.repeat(20)
    const name = 'fire-' + view
    room(name, {
      view: quarter ? 'quarter' : view, pass, rest: foot(8), exits: [{ id: 'gate', cell: [0, 8] }],
      actors: [{ asset: 'hero', at: foot(2), tag: 'player', scale: 1, order: 0 }],
      ...(quarter && { tileSize: 32, ground: { file: 'map-ground.png', size: [480, 240] } }),
      ...(view === 'raised' && { version: 3, heights: Array<string>(10).fill('00000000111111111111'), stairs: [], heightStep: 8, heightFaces: 'none' })
    })
    if (quarter) png(name + '/map-ground.png', 480, 240)
  }
  const result = run('fire')
  for (const view of ['side', 'top-down', 'quarter', 'raised']) {
    expect.soft(result[view], view).toEqual({
      start: true, gate: true, back: true, cell: [9, 8], level: view === 'raised' ? 8 : 0, intact: true, previous: true
    })
  }
})

it('W281: a start that has to move goes into the room, no farther than it needs, and an emptied room keeps the door', () => {
  const pass = [...Array<string>(9).fill('.#' + '.'.repeat(18)), '#'.repeat(20)]
  pass[8] = '.'.repeat(20)
  const hero = (at: number[]) => ({ asset: 'hero', at, tag: 'player', scale: 1, order: 0 })
  const foe = { asset: 'hero', at: [280, 144], tag: 'enemy', scale: 1, order: 1 }
  const gate = { id: 'gate', cell: [1, 8], opens: 'enemy-clear' }
  room('place-side-door', { pass, exits: [gate], actors: [hero([24, 144]), foe] })
  room('place-top-door', { pass, view: 'top-down', exits: [gate], actors: [hero([24, 136]), foe] })
  room('place-side-edge', { pass: [...pass.slice(0, 8), '.#' + '.'.repeat(18), pass[9]], actors: [hero([35, 144])] })
  room('place-cleared', { exits: [{ ...gate, id: 'outer', cell: [0, 8] }, gate], actors: [hero([200, 144])] })
  expect(run('place')).toEqual({ 'side-door': [40, 144], 'top-door': [40, 136], 'side-edge': [36, 144], cleared: [8, 144] })
})

it('W281: land near the entrance when a fall would loop or a closed door has no inside cell', () => {
  const air = '.'.repeat(20)
  const floor = '#'.repeat(20)
  const gate = { id: 'gate', cell: [0, 6] }
  const drop = [...Array<string>(7).fill(air), '..#' + air.slice(3), '!!' + air.slice(2), floor]
  room('entry-drop', { pass: drop, exits: [gate] })
  room('entry-immediate', { pass: [...drop.slice(0, 7), '.!#' + air.slice(3), ...drop.slice(8)], exits: [gate] })
  room('entry-ledge', { pass: [...drop.slice(0, 8), '.=' + air.slice(2), '.!' + floor.slice(2)], exits: [gate] })
  room('entry-pit', { pass: [...drop.slice(0, 8), air, '..' + floor.slice(2)], exits: [gate] })
  const exits = ['gate', 'lock'].map((id, x) => ({ id, cell: [x, 8], opens: 'key' }))
  const pass = [...Array<string>(8).fill('##' + air.slice(2)), air, floor]
  const actors = [{ asset: 'hero', at: [200, 144], tag: 'player', scale: 1, order: 0 }]
  room('entry-locked', { exits, pass, actors })
  room('entry-top', { exits, pass, actors: [{ ...actors[0], at: [200, 136] }], view: 'top-down' })
  room('entry-none', { exits: [gate], pass: [...Array<string>(9).fill(air), '!'.repeat(20)], actors })
  expect(run('entry')).toEqual({
    drop: [40, 112, 112], immediate: [40, 112, 112], ledge: [24, 112, 128], pit: [40, 112, 112],
    locked: [40, 144, 144], top: [40, 136, 136], none: [200, 144]
  })
})
