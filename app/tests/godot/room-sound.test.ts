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

/** Seconds of each sound, by which the script tells them apart. */
const SOUNDS = { pick: 0.4, full: 0.6, tick: 0.8, rain: 1, song: 1.2, other: 1.4 }

function play(): { result: Record<string, unknown>; output: string } {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-sound-'))
  const { write, png } = projectFiles(root)
  try {
    write('project.godot', '[application]\nconfig/name="Room sound test"\n[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n[workbench_pixel_screen]\nenabled=true\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    writeInstalledRoomRuntime(root, addon, installedRoomRuntime)
    cpSync(join(__dirname, '../fixtures/room-sound.gd'), join(root, 'test.gd'))
    png('assets/hero/hero.png', 12, 12)
    for (const name of ['gear', 'coin']) {
      png(`assets/${name}/${name}.png`, 12, 12)
      write(`assets/${name}/item.json`, JSON.stringify({ size: 12, grip: null }))
    }
    for (const [id, seconds] of Object.entries(SOUNDS)) {
      write(`assets/sounds/${id}/source.wav`, wav(seconds))
      write(`assets/sounds/${id}/sound.json`, JSON.stringify({ version: 1, id, name: id, file: 'source.wav', loop: id === 'pick' }))
    }
    write('assets/sounds/pick/source.wav.import', '[remap]\n\nimporter="wav"\ntype="AudioStreamWAV"\n\n[deps]\n\nsource_file="res://assets/sounds/pick/source.wav"\n\n[params]\n\nedit/loop_mode=2\n')
    // Registered, but its file is gone.
    write('assets/sounds/lost/sound.json', JSON.stringify({ version: 1, id: 'lost', name: 'lost', file: 'source.wav', loop: false }))
    write('names.json', JSON.stringify(Object.fromEntries(Object.entries(SOUNDS).map(([id, seconds]) => [seconds.toFixed(1), id]))))

    const [columns, rows, tile] = [26, 6, 16]
    const at = (x: number): [number, number] => [x * tile + 8, 56]
    const spots = { away: at(2), decor: at(4), gear1: at(6), gear2: at(8), gear3: at(10), key: at(12), twins: at(14), coin: at(17), inside: at(22), clock: at(24) }
    write('spots.json', JSON.stringify(spots))
    png('assets/ground.png', columns * tile, rows * tile)
    const item = (spot: keyof typeof spots, order: number, more = {}) => ({ asset: 'gear', at: spots[spot], order, ...more })
    const base = {
      version: 2, size: [columns, rows], view: 'top-down', tileSize: tile, pass: Array(rows).fill('.'.repeat(columns)),
      ground: { file: 'ground.png', size: [columns * tile, rows * tile] }, assetRoot: 'res://assets',
      actors: [{ asset: 'hero', at: spots.away, scale: 1, tag: 'player', order: 0 }],
      actorAssets: { hero: { file: 'res://assets/hero/hero.png', size: [12, 12], anchor: [6, 12] } },
      itemAssets: Object.fromEntries(['gear', 'coin'].map((name) => [name, { file: `res://assets/${name}/${name}.png`, anchor: [6, 12] }])),
      props: [], exits: []
    }
    const two = [item('gear1', 100), item('gear2', 101)]
    const near = [item('gear1', 100), item('inside', 101)]
    const goal = { item: 'gear', count: 2, area: [21, 2, 5, 2] }
    const pickupSound = { sound: 'pick', volume: 50 }, collectedSound = { sound: 'full', volume: 80 }, lost = { sound: 'lost', volume: 50 }
    const rain = { sound: 'rain', volume: 30 }
    const rooms: Record<string, object> = {
      plain: { ...base, items: [...two, item('gear3', 102)] },
      rain_song: { ...base, music: { sound: 'song', volume: 40 }, ambience: rain },
      rain_other: { ...base, music: { sound: 'other', volume: 60 }, ambience: rain },
      song_only: { ...base, music: { sound: 'other', volume: 60 } },
      rain_missing: { ...base, items: two, music: { sound: 'other', volume: 60 }, ambience: lost },
      a: { ...base, pickupSound, goal: { ...goal, sound: 'tick', collectedSound },
        items: [...two, item('gear3', 102), item('key', 103, { role: 'key' }), item('decor', 104, { pickup: false }),
          item('twins', 105), item('twins', 106), { ...item('coin', 107), asset: 'coin' }] },
      inside: { ...base, pickupSound, items: near, goal: { ...goal, sound: 'tick', collectedSound } },
      inside_quiet: { ...base, pickupSound, items: near, goal: { ...goal, collectedSound } },
      inside_lost: { ...base, pickupSound, items: near, goal: { ...goal, sound: 'lost', collectedSound } },
      no_collected: { ...base, pickupSound, items: two, goal },
      lost_collected: { ...base, pickupSound, items: two, goal: { ...goal, collectedSound: lost } },
      only_collected: { ...base, items: two, goal: { ...goal, collectedSound } },
      all_lost: { ...base, pickupSound: { sound: 'gone', volume: 50 }, items: two, goal: { ...goal, collectedSound: lost } }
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
    const line = output.split('\n').find((text) => text.startsWith('ROOM_SOUND '))
    expect(line, output).toBeDefined()
    return { result: JSON.parse(line!.slice('ROOM_SOUND '.length)) as Record<string, unknown>, output }
  } finally { rmSync(root, { recursive: true, force: true }) }
}

// W215: ambience, pickupSound and goal.collectedSound.
it('repeats the ambience beside the music and plays one sound for what is picked up', () => {
  const { result, output } = play()
  const pick = ['pick', 0.5, 1], full = ['full', 0.8, 1]
  const rain = ['rain', true, true, 0.3], other = ['other', true, true, 0.6]
  expect(result).toEqual({
    plain: [[], [[], []], false, 3],
    both: [['song', true, true, 0.4], rain], other_music: [other, rain, true], while_paused: true,
    ambience_gone: [other, []], rain_missing: [[other, []], 1],
    start: [],
    // Two at the same place are heard once.
    gathered: [[pick, pick, full, pick, pick], 6], once: [],
    reached: [['pick'], [], true, true], again: [[], 0],
    inside: [[], [], true, true, true], inside_quiet: [[full], ['pick', 'full'], true, true, false], inside_lost: [[full], ['pick', 'full'], true, true, false],
    no_collected: [[pick, pick], 2, true], lost_collected: [[pick, pick], 2, true], only_collected: [[full], 2, true], all_lost: [[], 2, true]
  })
  for (const id of ['lost', 'gone']) expect(output).toContain(`소리 없음 · ${id}`)
})
