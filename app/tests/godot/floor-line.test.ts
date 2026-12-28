import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { alignPicture, floorHeight, standingLine } from '../../src/renderer/assets/maker/floorLine'
import { mapPictureFile, type MapPicture } from '../../src/shared/maker/map'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const repo = join(__dirname, '../../..')
const addon = join(repo, 'godot/addons/workbench_play')

it('맞춘 그림의 서는 선이 걷는 주인공의 발과 1px 안에서 만난다', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-floor-line-'))
  const { write, png } = projectFiles(root)
  try {
    write('project.godot', '[application]\nconfig/name="Floor line test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    cpSync(join(repo, 'examples/sprite-lab/assets/characters/knight'), join(root, 'assets/characters/knight'), { recursive: true })
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    write('test.gd', readFileSync(join(__dirname, '../fixtures/floor-line.gd')))
    const pass = [...Array(20).fill('.'.repeat(80)), ...Array(4).fill('#'.repeat(80))]
    const room = { version: 2, size: [80, 24], view: 'side', tileSize: 16, pass }
    const picture = (id: string, rest: Partial<MapPicture>): MapPicture => ({ id, file: mapPictureFile(id), layer: 'back', order: 0, at: [0, 7], ...rest })
    const pictures = [
      picture('dot', {}),
      picture('dot-strip', { repeat: 'x', crop: [0, 20, 200, 180] }),
      picture('smooth', { display: 'smooth', resolution: 2.37 }),
      picture('smooth-strip', { display: 'smooth', resolution: 1.5, repeat: 'x', crop: [0, 31, 200, 160] })
    ]
    const standingY = 121
    let placed = { ...room, pictures } as unknown as RoomPlacement
    const floor = floorHeight(placed)!
    expect(floor).toBe(320)
    for (const row of pictures) placed = alignPicture(placed, row, floor - standingLine(row, 200, standingY)!)
    for (const file of previewScripts) write(`rooms/source/${file}`, readFileSync(join(addon, file)))
    png('rooms/source/map-ground.png', 1280, 384)
    for (const { file } of pictures) png(`rooms/source/${file}`, 200, 200)
    write('lines.json', JSON.stringify(Object.fromEntries(pictures.map(row => [row.id, standingY - (row.crop?.[1] ?? 0)]))))
    write('rooms/source/room.tscn', ['[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://rooms/source/room_preview.gd" id="1"]',
      '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
    write('rooms/source/map.json', JSON.stringify({ ...room, pictures: placed.pictures, ground: { file: 'map-ground.png', size: [1280, 384] }, assetRoot: 'res://assets',
      actors: [{ asset: 'knight', at: [40, floor], tag: 'player', scale: 1, order: 0 }],
      actorAssets: { knight: { file: 'res://assets/characters/knight/idle.png', size: [80, 64], anchor: [40, 64] } }, exits: [] }))
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 60_000 })
    const output = run.stdout + run.stderr
    expect(run.stderr, output).not.toContain('SCRIPT ERROR')
    const result = /FLOOR_LINE (\[.*\])/.exec(output)
    expect(result, output).not.toBeNull()
    const rows: Record<string, number>[] = JSON.parse(result![1])
    expect(rows.at(-1)!.camera, output).toBeGreaterThan(rows[0].camera + 100)
    for (const { camera: _, feet, ...lines } of rows) {
      expect(feet).toBeCloseTo(floor, 1)
      for (const [id, y] of Object.entries(lines)) expect(Math.abs(y - feet), id).toBeLessThan(1)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
