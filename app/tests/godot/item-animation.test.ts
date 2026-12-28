import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { propLayerFrame } from '../../src/shared/maker/propLayers'
import { fixtureEffect } from '../fixtures/action-effect'
import { fixturePng } from '../fixtures/png'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

it.each(['side', 'top-down', 'quarter'])('plays the cuts of items placed in a %s room as the room editor does', (view) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-item-animation-'))
  const write = (path: string, content: string | Buffer) => writeFileSync(join(root, path), content)
  const png = (path: string, width: number, height: number) => write(path, fixturePng(width, height, pixels => { pixels.fill(255) }))
  try {
    write('project.godot', '[application]\nconfig/name="Item animation test"\n')
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, file))
    copyFileSync(join(__dirname, '../fixtures/item-animation.gd'), join(root, 'test.gd'))
    write('room.tscn', ['[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://room_preview.gd" id="1"]', '',
      '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
    const ground: [number, number] = view === 'quarter' ? [256, 128] : [256, 256]
    png('map-ground.png', ...ground)
    png('hero.png', 16, 16)
    const durations = [50, 100, 30]
    const animation = (name: string, loop: boolean) => ({ sheet: `${name}.animation.png`, frameCount: 3, durations, loop })
    const values: Record<string, unknown> = { loop: animation('loop', true), once: animation('once', false), still: undefined,
      broken: { ...animation('broken', true), frameCount: 4 } }
    const names = [...Object.keys(values), 'smooth']
    for (const name of names) {
      mkdirSync(join(root, name))
      write(`${name}/item.json`, JSON.stringify({ size: 16, grip: null, animation: name === 'smooth' ? animation(name, true) : values[name], display: name === 'smooth' ? 'smooth' : undefined }))
      png(`${name}/${name}.png`, 16, 16)
      if (name === 'loop') write(`${name}/${name}.animation.png`, fixturePng(48, 16, pixels => {
        pixels.fill(0)
        for (const [cut, top] of [6, 1, 4].entries()) {
          for (let y = top; y < top + 6; y++) {
            const start = (y * 48 + cut * 16 + 2) * 4
            pixels.fill(255, start, start + 8 * 4)
          }
        }
      }))
      else if (name !== 'still') png(`${name}/${name}.animation.png`, 48, 16)
    }
    fixtureEffect(root)
    write('workbench-characters.json', JSON.stringify({ version: 1, characters: { hero: { landEffect: 'burst' } },
      pickupEffects: { '@default': 'burst', once: null, still: 'burst' } }))
    write('map.json', JSON.stringify({
      version: 2, size: [8, 8], view, tileSize: 32,
      pass: view === 'side' ? [...Array(4).fill('........'), ...Array(4).fill('########')] : Array(8).fill('........'),
      ground: { file: 'map-ground.png', size: ground },
      actors: [{ asset: 'hero', at: view === 'quarter' ? [128, 112] : [16, 128], tag: 'player', scale: 1, order: 0 }],
      actorAssets: { hero: { file: 'res://hero.png', size: [16, 16], anchor: [8, 16] } },
      items: names.map((asset, order) => ({ asset, at: asset === 'smooth' ? [128, 64] : view === 'quarter' ? [80 + order * 32, 64] : [80 + order * 40, 128], order: order + 1 })),
      itemAssets: Object.fromEntries(names.map(name => [name, { file: `res://${name}/${name}.png`, anchor: [8, 16] }]))
    }))
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 30_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    expect(output).toContain('Cannot play item animation: res://broken')
    const line = /ITEM_ANIMATION (\{.*\})/.exec(output)
    expect(line, output).not.toBeNull()
    const same = { size: [16, 16], offset: [-8, -16] }
    const cuts = (once: boolean) => Array.from({ length: 40 }, (_, step) => propLayerFrame([50, 150, 180], step * 10, once))
    expect(JSON.parse(line![1])).toEqual({
      loop: { ...same, plays: true, cuts: cuts(false) }, once: { ...same, plays: true, cuts: cuts(true) },
      still: { ...same, plays: false, cuts: [] }, broken: { ...same, plays: false, cuts: [] },
      smooth: [true, true, true, true], runs: 3, stays: 32, taken: 1,
      flashes: [1, 1, 2, 0], atItem: true, smoothCenter: true, mirrored: true,
      ...view === 'side' ? { landings: [0, 1], atFeet: true, reaches: [false, true, false, false, false, true, false, false], landed: [true, 1, 0] } : { behind: [true, false] }
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
