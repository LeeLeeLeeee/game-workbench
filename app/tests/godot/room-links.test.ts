import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('opens a gate after clearing enemies and enters the installed room in Godot and in the export', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'wb-room-links-'))
  const project = join(scratch, 'game')
  const { write } = projectFiles(project)
  const png = (path: string, width: number, height: number, shade = 255) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(shade)
    for (let index = 3; index < image.data.length; index += 4) image.data[index] = 255
    write(path, PNG.sync.write(image))
  }
  const scene = [
    '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://room_preview.gd" id="1"]',
    '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ''
  ].join('\n')
  const map = {
    version: 2, size: [6, 4], view: 'side', tileSize: 16,
    pass: ['......', '......', '......', '######'],
    ground: { file: 'map-ground.png', size: [96, 64] },
    assetRoot: 'res://assets',
    actors: [{ asset: 'hero', at: [56, 48], tag: 'player', scale: 1, order: 0 }],
    actorAssets: { hero: { file: 'res://hero.png', size: [16, 16], anchor: [8, 16] } }
  }
  const run = (path: string, ...args: string[]) => {
    const result = spawnSync(godot, ['--headless', '--path', path, ...args], { encoding: 'utf8', timeout: 20_000 })
    const output = result.stdout + result.stderr
    expect(result.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    return output
  }

  try {
    write('project.godot', '[application]\nconfig/name="Room links test"\n[display]\nwindow/size/viewport_width=320\nwindow/size/viewport_height=240\n')
    const addon = join(__dirname, '../../../godot/addons/workbench_play')
    for (const file of previewScripts) {
      if (existsSync(join(addon, file))) copyFileSync(join(addon, file), join(project, file))
    }
    copyFileSync(join(__dirname, '../fixtures/room-links.gd'), join(project, 'test.gd'))
    png('hero.png', 16, 16)
    for (const [frame, shade] of [['closed', 0], ['open', 255]] as const) {
      png(`assets/${frame}/${frame}.png`, 16, 16, shade)
      write(`assets/${frame}/prop.json`, '{"anchor":[8,16]}')
    }
    const frames = { frame: 'closed', openFrame: 'open' }
    write('source/preview.tscn', scene)
    png('source/map-ground.png', 96, 64)
    write('source/map.json', JSON.stringify({ ...map, exits: [
      { ...frames, id: 'gate', cell: [5, 2], opens: 'enemy-clear', link: { room: 'bell', exit: 'west' } },
      { ...frames, id: 'missing', cell: [1, 2], link: { room: 'unfinished', exit: 'west', roomTitle: '큰 종 아래' } },
      { id: 'very_long_key_door_'.repeat(8), cell: [0, 2], opens: 'key' }
    ] }))
    write('quarter/preview.tscn', scene)
    png('quarter/map-ground.png', 80, 40)
    write('quarter/map.json', JSON.stringify({ ...map, view: 'quarter', pass: Array(4).fill('......'),
      ground: { ...map.ground, size: [80, 40] }, actors: [{ ...map.actors[0], at: [36, 22] }],
      exits: [{ id: 'exit_1', cell: [0, 2], opens: 'enemy-clear' }]
    }))
    png('assets/bell/map-ground.png', 96, 64)
    const installed = { ...map, actors: [], actorAssets: {}, exits: [{ id: 'west', cell: [0, 2], link: { room: 'home', exit: 'east' } }] }
    write('generated/rooms/bell/published.tscn', scene +
      'map_folder = "res://assets/bell"\nmap_json = ' + JSON.stringify(JSON.stringify(installed)) + '\n')
    write('generated/rooms/bell/2/room.tscn', scene)

    const wide = { ...installed, exits: [installed.exits[0], installed.exits[0]].map((exit, x) => ({ ...exit, id: ['outer', 'inner'][x], cell: [x, 2] })) }
    write('generated/rooms/wide/published.tscn', scene +
      'map_folder = "res://assets/bell"\nmap_json = ' + JSON.stringify(JSON.stringify(wide)) + '\n')

    const home = { ...map, exits: [{ id: 'east', cell: [5, 2] }] }
    write('generated/rooms/home/published.tscn', scene +
      'map_folder = "res://assets/bell"\nmap_json = ' + JSON.stringify(JSON.stringify(home)) + '\n')

    const checks = ['WIDE_DOOR_STAYS', 'WIDE_DOOR_GUARDED', 'RETURNS_AFTER_STOP', 'HELD_LEFT_STAYS', 'CAN_RETURN', 'CLOSED', 'OPEN_FRAME', 'MISSING', 'LOCKED_NOTICE', 'COUNT_NOTICE', 'STAYED', 'OPENED', 'ARRIVED',
      'QUARTER_OUT_OF_RANGE', 'QUARTER_LOCKED', 'QUARTER_OPEN', 'QUARTER_OPEN_NOTICE_EXPIRED',
      'LEGACY_KEYS_MERGED', 'LEGACY_DOORS_MERGED', 'LEGACY_KEYS_REOPEN',
      'LOCK_WITH_LINK_ERROR', 'LONG_LABEL_FITS', 'INFO_RETURNS_AFTER_WRAP', 'OPEN_WITH_LINK_ERROR', 'LOCK_RETURNS_AFTER_OPEN', 'DOWN_CLEARS_LOCK', 'DOWN_CLEARS_OPEN_TIMER']
    const args = ['--fixed-fps', '60', '--script', 'res://test.gd']
    const source = run(project, ...args)
    for (const check of checks) expect.soft(source).toContain(check + ' true')

    write('export_presets.cfg', [
      '[preset.0]', 'name="macOS"', 'platform="macOS"', 'runnable=true',
      'export_filter="all_resources"', 'include_filter="*.json"', 'exclude_filter=""',
      '', '[preset.0.options]', ''
    ].join('\n'))
    write('override.cfg', '[editor]\nimport/use_multiple_threads=false\n')
    run(project, '--import')
    rmSync(join(project, 'override.cfg'))
    const pack = join(scratch, 'rooms.pck')
    run(project, '--export-pack', 'macOS', pack)
    const exported = run(scratch, '--main-pack', pack, ...args)
    for (const check of checks) expect(exported).toContain(check + ' true')
  } finally {
    rmSync(scratch, { force: true, recursive: true })
  }
})
