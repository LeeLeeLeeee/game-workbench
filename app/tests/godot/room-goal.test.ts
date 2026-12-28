import { bakeEffect } from '../../src/main/assets/effectBake'
import { newEffectLayer } from '../../src/shared/playAssets'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { installedRoomRuntime, writeInstalledRoomRuntime } from '../../src/main/maker/roomRuntime'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { wav } from '../fixtures/wav'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

type View = 'side' | 'top-down' | 'quarter'
interface Show { ms: number; sound_ms: number; cuts: number[]; moved: boolean; shown: boolean; paused: boolean; problems: string[]; told: boolean }

function play(view: View): Record<string, unknown> & Record<'show' | 'long_sound' | 'motion' | 'sound' | 'neither' | 'missing' | 'repeats' | 'layers', Show> {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-goal-'))
  const { write, png } = projectFiles(root)
  try {
    write('project.godot', '[application]\nconfig/name="Room goal test"\n[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n[workbench_pixel_screen]\nenabled=true\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    writeInstalledRoomRuntime(root, addon, installedRoomRuntime)
    cpSync(join(__dirname, '../fixtures/room-goal.gd'), join(root, 'test.gd'))

    // Items and props are registered side by side, as the app does.
    const animation = (name: string, loop: boolean, durations: number[]) => ({ sheet: `${name}.animation.png`, frameCount: durations.length, durations, loop })
    png('assets/hero/hero.png', 12, 12)
    for (const [name, title] of [['gear', '태엽'], ['coin', '동전'], ['flame', '화로']]) {
      png(`assets/${name}/${name}.png`, 12, 12)
      png(`assets/${name}/${name}.animation.png`, 36, 12)
      write(`assets/${name}/item.json`, JSON.stringify({ size: 12, grip: null, animation: animation(name, true, [80, 80, 80]) }))
      write(`assets/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'item', displayName: title }))
    }
    const prop = (name: string, more: object) => {
      png(`assets/${name}/${name}.png`, 20, 30)
      write(`assets/${name}/prop.json`, JSON.stringify({ anchor: [10, 30], footprint: [1, 1], ...more }))
    }
    prop('clock', { states: { open: { file: 'states/open.png' } }, animation: animation('clock', false, [100, 200, 300]) })
    png('assets/clock/clock.animation.png', 60, 30)
    prop('lunch', { animation: animation('lunch', false, [100, 100, 100, 100]) })
    png('assets/lunch/lunch.animation.png', 80, 30)
    png('assets/clock/states/open.png', 20, 30)
    png('assets/effects/burst/layers/star.png', 32, 16)
    const layer = newEffectLayer('star', { style: 'sheet', sheet: { file: 'layers/star.png', frameWidth: 16, frameHeight: 16,
      frameCount: 2, durations: [400, 400], loop: false, anchor: { x: 8, y: 8 } } })
    write('assets/effects/burst/effect.json', JSON.stringify({ version: 2, id: 'burst', name: '별', layers: [{ ...layer, lasts: 'once' }] }))
    expect(bakeEffect(root, { effectId: 'burst', seed: 1, sampleMs: 20 })).toMatchObject({ ok: true })
    prop('repeats', { animation: animation('repeats', true, [100, 100]) })
    png('assets/repeats/repeats.animation.png', 40, 30)
    // A prop drawn in layers moves all the time by them.
    prop('layers', { layers: 1, animation: animation('layers', false, [100, 100]) })
    png('assets/layers/layers.animation.png', 40, 30)
    png('assets/layers/layers/all.png', 20, 30)
    write('assets/layers/layers/layers.json', JSON.stringify({ version: 1, canvas: { width: 20, height: 30 },
      layers: [{ id: 'all', file: 'layers/all.png', order: 0, x: 0, y: 0, cellWidth: 20, cellHeight: 30, frameCount: 1, columns: 1, durations: [100], blend: 'normal' }] }))
    prop('wall_clock', {})
    // 「tick」 was imported to repeat.
    for (const [id, seconds] of [['tick', 0.3], ['long', 1.2], ['reel', 0.1]] as const) {
      write(`assets/sounds/${id}/source.wav`, wav(seconds))
      write(`assets/sounds/${id}/sound.json`, JSON.stringify({ version: 1, id, name: id, file: 'source.wav', loop: id === 'tick' }))
    }
    write('assets/sounds/tick/source.wav.import', '[remap]\n\nimporter="wav"\ntype="AudioStreamWAV"\n\n[deps]\n\nsource_file="res://assets/sounds/tick/source.wav"\n\n[params]\n\nedit/loop_mode=2\n')

    const [columns, rows, tile] = [24, 6, 16]
    const at = (x: number): [number, number] => view === 'quarter' ? [(x - 3 + rows) * 8, (x + 3 + 1) * 4] : [x * tile + 8, view === 'side' ? 64 : 56]
    const spots = { away: at(2), decor: at(4), flame: at(5), near: at(6), gear1: at(7), gear2: at(9), key: at(11), coin: at(13), gear3: at(15), inside: at(20), clock: at(22) }
    write('spots.json', JSON.stringify(spots))
    const ground = view === 'quarter' ? [(columns + rows) * 8, (columns + rows) * 4] : [columns * tile, rows * tile]
    png('assets/ground.png', ground[0], ground[1])
    const gear = (spot: keyof typeof spots, order: number, more = {}) => ({ asset: 'gear', at: spots[spot], order, ...more })
    const gears = [gear('gear1', 100), gear('gear2', 101)]
    const base = {
      version: 2, size: [columns, rows], view, tileSize: tile,
      pass: view === 'side' ? [...Array(4).fill('.'.repeat(columns)), ...Array(2).fill('#'.repeat(columns))] : Array(rows).fill('.'.repeat(columns)),
      ground: { file: 'ground.png', size: ground }, assetRoot: 'res://assets',
      actors: [{ asset: 'hero', at: spots.away, scale: 1, tag: 'player', order: 0 }],
      actorAssets: { hero: { file: 'res://assets/hero/hero.png', size: [12, 12], anchor: [6, 12] } },
      itemAssets: Object.fromEntries(['gear', 'coin', 'flame'].map((name) => [name, { file: `res://assets/${name}/${name}.png`, anchor: [6, 12] }])),
      props: [{ name: 'wall_clock', x: 18, y: 1, order: 3 }, { name: 'clock', x: 23, y: 3, order: 7 }], exits: []
    }
    const area = [19, 2, 5, 2]
    const goal = { item: 'gear', count: 1, area }
    const arrival = { prop: 7, state: 'open', hide: true, sound: 'tick', effect: 'burst' }
    const rooms: Record<string, object> = {
      splash: { ...base, pass: base.pass.map((row, y) => y === 3 ? row.slice(0, 6) + '!' + row.slice(7) : row), hazard: { hero: 1, enemy: 'fall', sound: 'tick', effect: 'burst' } },
      tones: { ...base, props: [], pickupSound: { sound: 'tick', volume: 60, rising: true },
        items: Array.from({ length: 9 }, (_, i) => ({ asset: 'gear', at: at(4 + 2 * i), order: 100 + i })) },
      thread: { ...base, pass: base.pass.map((row, y) => y === 3 ? row : '#'.repeat(columns)), exits: [{ id: "gate", cell: [12, 3], opens: "key" }], items: [...gears, gear('key', 103, { role: 'key' })], goal: { ...goal, showMs: 500 } },
      timed: { ...base, props: [{ name: 'lunch', x: 23, y: 3, order: 7 }],
        goal: { item: null, count: 0, area, prop: 7, hide: true, hideMs: 200 } },
      long_hide: { ...base, goal: { item: null, count: 0, area, prop: 7, hide: true, hideMs: 600 } },
      arrive: { ...base, goal: { item: null, count: 0, area, ...arrival } },
      depart: { ...base, exits: [{ id: 'out', cell: [20, 3], link: { room: 'next', exit: 'gate' }, markerEffect: 'burst', arrival }] },
      next: { ...base, actors: [], exits: [{ id: 'gate', cell: [4, 3] }] },
      a: { ...base, items: [...gears, gear('gear3', 102), gear('key', 103, { role: 'key' }), { asset: 'coin', at: spots.coin, order: 104 },
        gear('decor', 105, { pickup: false, still: true }), { asset: 'flame', at: spots.flame, order: 106, pickup: false }],
      goal: { item: 'gear', count: 3, area, prop: 7, sound: 'tick' } },
      b: { ...base, items: [...gears, gear('inside', 102)], goal: { item: 'gear', count: 3, area, prop: 7, sound: 'long' } },
      motion: { ...base, props: [{ name: 'wall_clock', x: 18, y: 1 }, { name: 'clock', x: 23, y: 3 }, { name: 'clock', x: 21, y: 3, order: 7 }], items: gears, goal: { ...goal, prop: 1 } },
      sound: { ...base, items: gears, goal: { ...goal, sound: 'tick' } },
      neither: { ...base, items: gears, goal },
      missing: { ...base, items: gears, goal: { ...goal, prop: 99, sound: 'gone' } },
      ...Object.fromEntries(['repeats', 'layers'].map((name) => [name, { ...base, props: [{ name, x: 23, y: 3, order: 7 }], items: gears, goal: { ...goal, prop: 7 } }])),
      // The next animation cut would replace the transparent test icon during the pickup check.
      plain: { ...base, items: [gear('gear1', 100, { still: true }), gears[1], gear('gear3', 102)] }
    }
    for (const [id, data] of Object.entries(rooms)) {
      write(`generated/rooms/${id}/published.tscn`, ['[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${installedRoomRuntime}/room_preview.gd" id="1"]`,
        '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', 'map_folder = "res://assets"', `map_json = ${JSON.stringify(JSON.stringify({ ...data, roomId: id }))}`, ''].join('\n'))
    }
    const imported = spawnSync(godot, ['--headless', '--path', root, '--import'], { encoding: 'utf8', timeout: 90_000 })
    expect(imported.status, imported.stdout + imported.stderr).toBe(0)
    const run = spawnSync(godot, ['--headless', '--path', root, '--max-fps', '120', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|leaked/)
    const line = output.split('\n').find((text) => text.startsWith('ROOM_GOAL '))
    expect(line, output).toBeDefined()
    return JSON.parse(line!.slice('ROOM_GOAL '.length))
  } finally { rmSync(root, { recursive: true, force: true }) }
}

it.each(['side', 'top-down', 'quarter'] as const)('ends a %s room once enough is gathered and the hero stands there', (view) => {
  const result = play(view)
  expect(result.path).toEqual({ stamp: true, stopped: true, points: 5, rewind: true, turn: true, bend: true, again: true, outside: true, jump: true, short: true, gone: true })
  expect(result.tones).toMatchObject({ hits: [1, 2, 2], reel: [true, true, true, true], steps: [0, 2, 0, 2, 4, 5, 7, 9, 11, 12, 12] })
  expect(result.thread).toEqual([2, 1, 0, 1, 1, 0, 1, 0, true, false, true, 1])
  expect(result.timing).toEqual([[0, true], [1, true], [2, false], [3, false]])
  expect(result.long_hide).toEqual([true, false])
  if (view === 'quarter') expect(result).toMatchObject({ closed: '주운 것 0/3', margin: '주운 것 0/3' })
  expect(result.near).toBe(view === 'quarter' ? '주운 것 1/3' : '주운 것 0/3')
  expect(result).toMatchObject({ arrival: [[], true, true, true, true, false, true, false, true], marker: [true, true, true], depart: [true, true, true, false, true] })
  if (view === 'side') expect(result).toMatchObject({ in_air: false, landed: 64 })
  expect(result).toMatchObject({
    splash: [2, true, true, true, true], sink: [true, false, true, true, true, true, true],
    start: ['태엽 0/3\n주운 것 0/5', -1, [], false],
    moves: [false, true, true], same_place: [true, true],
    paused_items: [100, 101, 102],
    decorations: ['태엽 0/3\n주운 것 0/5', [100, 101, 102, 103, 104, 105, 106]],
    none: [false, '태엽 0/3\n태엽 3개가 더 필요합니다\n주운 것 0/5'],
    two: [false, '태엽 2/3\n태엽 1개가 더 필요합니다\n주운 것 4/5'],
    left: '태엽 2/3\n주운 것 4/5', away: [false, '태엽 3/3\n주운 것 5/5', -1],
    reached: [true, true, false, true, false, 1], lying: [105, 106], once: [2, false],
    again: ['태엽 0/3\n주운 것 0/5', -1, false, false, [100, 101, 102, 103, 104, 105, 106]],
    fell: '태엽 0/3', inside: [false, true], gone: [],
    plain: ['주운 것 0/3', '주운 것 3/3', false]
  })
  const still = { moved: false, shown: true, paused: true }
  expect(result.show).toMatchObject({ ...still, cuts: [0, 1, 2] })
  expect(result.long_sound).toMatchObject({ ...still, cuts: [0, 1, 2] })
  expect(result.motion).toMatchObject({ ...still, cuts: [-1], problems: [], sound_ms: 0 })
  expect(result.sound).toMatchObject({ ...still, cuts: [-1], problems: [] })
  expect(result.neither).toMatchObject({ ...still, cuts: [], problems: [] })
  expect(result.missing).toMatchObject({ ...still, cuts: [], told: true,
    problems: ['성공 연출의 소품 동작을 읽지 못해 빼고 진행합니다', '성공 연출의 소리를 읽지 못해 빼고 진행합니다'] })
  for (const show of [result.repeats, result.layers]) expect(show).toMatchObject({ ...still, cuts: [], told: true, problems: ['성공 연출의 소품 동작을 읽지 못해 빼고 진행합니다'] })
  expect(result.motion.ms).toBeGreaterThan(400) // The clock that is second in the list, not the one with order 7.
  // Both start together and the screen waits for the longer one: the 600 ms motion, then the 1200 ms sound.
  for (const [show, sound, whole] of [[result.show, 300, 600], [result.long_sound, 1200, 1200]] as const) {
    expect(show.sound_ms).toBeGreaterThan(sound - 200)
    expect(show.sound_ms).toBeLessThan(sound + 200)
    expect(show.ms).toBeGreaterThan(whole - 200)
    expect(show.ms).toBeLessThan(whole + 250)
  }
})
