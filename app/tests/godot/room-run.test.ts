import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { installedRoomRuntime, legacyInstalledRoomRuntime, writeInstalledRoomRuntime } from '../../src/main/maker/roomRuntime'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

function project(view: 'side' | 'top-down' | 'quarter', fire: boolean, screen?: 'hud' | 'menu' | 'start'): string {
  const hud = screen === 'hud'
  const root = mkdtempSync(join(tmpdir(), 'wb-room-run-'))
  const { write, png } = projectFiles(root)
  write('project.godot', '[application]\nconfig/name="Room run test"\n[display]\nwindow/size/viewport_width=320\nwindow/size/viewport_height=180\n[workbench_pixel_screen]\nenabled=true\n')
  cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
  writeInstalledRoomRuntime(root, addon, installedRoomRuntime)
  for (const name of ['hero', 'bat', 'coin', 'gem']) png(`assets/${name}/${name}.png`, 12, 12)
  png('assets/ground.png', 192, 96)
  const sound = { sound: 'test', volume: 50 }
  if (screen === 'start') {
    write('assets/sounds/test/sound.json', JSON.stringify({ file: 'sample.tres' }))
    write('assets/sounds/test/sample.tres', '[gd_resource type="AudioStreamWAV" format=3]\n[resource]\nloop_end = 3\ndata = PackedByteArray(0, 0, 0)\n')
  }
  const side = view === 'side'
  // The same spots in both views: in side rooms row 3 is the floor the hero walks on.
  const base = {
    version: 2, size: [12, 6], view, tileSize: 16, pass: side ? [...Array(4).fill('.'.repeat(12)), ...Array(2).fill('#'.repeat(12))] : Array(6).fill('.'.repeat(12)),
    ground: { file: 'ground.png', size: [192, 96] }, assetRoot: 'res://assets', actors: [],
    actorAssets: Object.fromEntries(['hero', 'bat'].map((name) => [name, { file: `res://assets/${name}/${name}.png`, size: [12, 12], anchor: [6, 12] }])),
    itemAssets: Object.fromEntries(['coin', 'gem'].map((name) => [name, { file: `res://assets/${name}/${name}.png`, anchor: [6, 12] }]))
  }
  const floor = side ? 64 : 56
  const enemy = { asset: 'bat', at: [136, floor], scale: 1, tag: 'enemy', order: 1 }
  const enemies = hud ? [
    { ...enemy, tag: 'boss', override: { hp: 5 } },
    { ...enemy, tag: 'boss', at: [160, floor], order: 2, override: { hp: 8 } },
  ] : [enemy]
  const speakers = screen === 'menu' || screen === 'start' ? [{ asset: 'bat', at: [54, floor], scale: 1, tag: 'npc', order: 2, talk: { lines: ['반가워요.'] } }] : []
  const rooms: Record<string, object> = {
    a: { ...base, ...(screen === 'start' && { music: sound, ambience: sound }), actors: [{ asset: 'hero', at: [40, floor], scale: 1, tag: 'player', order: 0 }, ...enemies, ...speakers],
      items: [{ asset: 'coin', at: [72, floor], order: 2 }],
      exits: [
        { id: 'east', cell: [11, 3], link: { room: 'b', exit: 'west' }, reward: { asset: 'gem' } },
        { id: 'south', cell: [6, 3], moreLinks: [{ room: 'gone', exit: 'west' }, { room: 'b', exit: 'nowhere' }, { room: 'c', exit: 'west' }, { room: 'd', exit: 'west' }] },
        { id: 'lost', cell: [0, 3], link: { room: 'gone', exit: 'west' } }
      ] },
    b: { ...base, ...(fire ? { rest: [104, floor] } : {}), exits: [{ id: 'west', cell: [0, 3], link: { room: 'a', exit: 'east' } }] },
    c: { ...base, exits: [{ id: 'west', cell: [0, 3], link: { room: 'a', exit: 'east' }, moreLinks: [{ room: 'a', exit: 'south' }] }] },
    d: { ...base, exits: [{ id: 'west', cell: [0, 3], link: { room: 'a', exit: 'east' }, moreLinks: [{ room: 'a', exit: 'south' }] }] }
  }
  for (const [id, data] of Object.entries(rooms)) {
    write(`generated/rooms/${id}/published.tscn`, ['[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${installedRoomRuntime}/room_preview.gd" id="1"]`,
      '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', 'map_folder = "res://assets"', `map_json = ${JSON.stringify(JSON.stringify({ ...data, roomId: id }))}`, ''].join('\n'))
  }
  if (hud) {
    write('workbench-rooms.json', JSON.stringify({ version: 1, rooms: { a: [0, 0], b: [260, 0], c: [260, 150] } }))
    write('workbench-screen.json', JSON.stringify({
      version: 1, health: { at: { left: 8, top: 8 }, style: 'hearts', image: 'assets/missing.png' },
      coin: { at: { right: 8, top: 30 } }, minimap: { at: { right: 8, bottom: 8 }, width: 84 }, damageNumbers: true,
    }))
  }
  cpSync(join(__dirname, hud ? '../fixtures/game-screen.gd' : '../fixtures/room-run.gd'), join(root, 'test.gd'))
  return root
}

const roots: Record<string, string> = {}
const play = (root: string, seed: number | string, prefix = 'ROOM_RUN ') => new Promise<Record<string, unknown>>((done, fail) => {
  const child = spawn(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--quit-after', '3000', '--script', 'res://test.gd', '--', String(seed)])
  let output = ''
  child.stdout.on('data', (text) => { output += text })
  child.stderr.on('data', (text) => { output += text })
  child.on('close', () => {
    const line = output.split('\n').find((text) => text.startsWith(prefix))
    if (!line || /SCRIPT ERROR|Parse Error/.test(output)) fail(new Error(output))
    else done(JSON.parse(line.slice(prefix.length)))
  })
})
beforeAll(() => { for (const view of ['side', 'top-down'] as const) for (const fire of [true, false]) roots[`${view} ${fire}`] = project(view, fire) })
afterAll(() => { for (const root of Object.values(roots)) rmSync(root, { recursive: true, force: true }) })

describe.each(['side', 'top-down'] as const)('one run in %s rooms', (view) => {
  const floor = view === 'side' ? 64 : 56
  const start = { room: 'a', at: [40, floor], enemies: 1, coin: true, hp: 5, reward: true }

  it('with a campfire', async () => {
    const run = await play(roots[`${view} true`], 1)
    expect(run).toMatchObject({
      start,
      // The fire was not passed yet: back where the run began, and the coin stays picked.
      fell_first: { ...start, coin: false },
      b: { room: 'b', at: [24, floor], enemies: 0, hp: 5 }, gift: [56, floor], fire_before: false,
      fire_text: expect.stringContaining('쓰러지면 여기서 다시 시작합니다'),
      back: { room: 'a', enemies: 0, coin: false, reward: false }, counts: { coin: 1, gem: 1 }, second_gift: false,
      fell_after: { room: 'b', at: [104, floor], hp: 5 },
      after_fire: { room: 'a', enemies: 1, coin: false, reward: false }, lost: true
    })
    expect(run.fell_first_text).toContain('처음 자리에서 다시 시작합니다')
    expect(run.fell_after_text).toContain('모닥불에서 다시 시작합니다')
  }, 60_000)

  it('without a campfire', async () => {
    const run = await play(roots[`${view} false`], 1)
    expect(run).toMatchObject({
      start, fell_first: start, fire_before: null,
      back: { room: 'a', enemies: 1, coin: true, reward: false }, second_gift: false,
      fell_after: { room: 'a', at: [168, floor], enemies: 1, coin: true, hp: 5, reward: true }, lost: true
    })
    expect(run.fell_after_text).toContain('방 처음에서 다시 시작합니다')
  }, 60_000)
})

it('keeps one valid way a run and goes back the way it came', async () => {
  const runs = await Promise.all([1, 2, 3, 4].map((seed) => play(roots['top-down true'], seed)))
  for (const { ways, returns } of runs) {
    expect(new Set(ways as string[]).size).toBe(1)
    expect(returns).toEqual(Array(3).fill(['a', 104])) // On the south door, not the east one (168).
  }
  expect(new Set(runs.flatMap(({ ways }) => ways as string[]))).toEqual(new Set(['c', 'd']))
}, 60_000)

it('shows configured bosses in engagement order and carries the minimap and counts into the next room', async () => {
  const game = project('side', false, 'hud')
  try {
    const result = await play(game, 1, 'SCREEN_HUD ')
    expect(result).toEqual({
      center: [200, 280], invalid: true, attached: true, missing_icon: true,
      bosses_before: 0, legacy_hidden: true, first_shown: true, next_shown: true, bosses_after: 0,
      overkill: 5, stable: true, damage: [2, 2, 3], visited_first: ['a'], rooms: ['a', 'b', 'c', 'd'],
      coin: 1, gem: 1, visited_next: ['a', 'b'], chosen: 'b',
    })
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}, 60_000)

it.each(['side', 'top-down', 'quarter'] as const)('hides automatic counters but still takes damage and counts items in %s', async view => {
  const game = project(view, false, 'hud')
  try {
    for (const placed of [false, true]) {
      writeFileSync(join(game, 'workbench-screen.json'), JSON.stringify({
        version: 1, hidden: { health: true, ammo: true, collection: true, boss: true },
        ...(placed && { health: { at: { left: 8, top: 8 }, style: 'bar' }, ammo: { at: { right: 8, top: 8 } } })
      }))
      const result = await play(game, 1, 'SCREEN_HUD ')
      expect(result).toEqual({ attached: true, placed: false, damage: 3, count: 1, line: '', short: '동전 2개가 더 필요합니다' })
    }
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}, 60_000)

it('pauses a published room, changes the game settings, and restarts through the room', async () => {
  const root = project('side', false, 'menu')
  try {
    // Keep this run's user:// settings apart from the other rooms and the player's games.
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Workbench pause test"\n[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n[workbench_pixel_screen]\nenabled=true\n')
    cpSync(join(__dirname, '../fixtures/screen-menu.gd'), join(root, 'test.gd'))
    writeInstalledRoomRuntime(root, addon, legacyInstalledRoomRuntime)
    mkdirSync(join(root, 'generated/rooms/old_runtime'))
    writeFileSync(join(root, 'generated/rooms/old_runtime/published.tscn'),
      readFileSync(join(root, 'generated/rooms/a/published.tscn'), 'utf8').replace(installedRoomRuntime, legacyInstalledRoomRuntime))
    expect(await play(root, 1, 'MENU ')).toEqual({
      old: true, reserved: true, busy: true, down: true, ending: true,
      frozen: true, mouse: true, mute: true, saved: true, master: true,
      back: true, resumed: true, restarted: true, restored: true, waits: true, goes_on: true, focus: true, two_copies: true, talking: true, arrival: true
    })
  } finally { rmSync(root, { recursive: true, force: true }) }
})

it.each(['side', 'top-down', 'quarter'] as const)('holds the start room until play, and returns only on request in %s', async view => {
  const game = project(view, true, 'start')
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Workbench start test"\nrun/main_scene="res://generated/rooms/a/published.tscn"\n[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n[workbench_pixel_screen]\nenabled=true\n')
    cpSync(join(__dirname, '../fixtures/start-screen.gd'), join(game, 'test.gd'))
    const start = { title: '등불 항구', play: '첫 번째 방에서 시작하기' }
    const write = (enabled: boolean) => writeFileSync(join(game, 'workbench-screen.json'), JSON.stringify({
      version: 1, pause: true, start: enabled ? start : { ...start, disabled: true }
    }))
    write(true)
    expect(await play(game, '--workbench-live', 'START ')).toEqual({ skipped: true })
    expect(await play(game, 1, 'START ')).toEqual({
      held: true, settings: true, playing: true, fell: true, door: true, returned: true, held_up: true, fresh: true, again: true,
    })
    write(false)
    expect(await play(game, '--workbench-start', 'START ')).toEqual({ off: true })
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Workbench start test"\n')
    writeFileSync(join(game, 'workbench-screen.json'), JSON.stringify({ version: 1, start }))
    expect(await play(game, '--workbench-start', 'START ')).toEqual({ forced: true })
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}, 60_000)
