import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, expect, it } from 'vitest'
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
