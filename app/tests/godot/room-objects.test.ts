import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const repo = join(__dirname, '../../..')
const addon = join(repo, 'godot/addons/workbench_play')

// W60f: a dark side room lights its torch, the hero picks up a 「보물」 character and an item placed from the 아이템 tab,
// and a 「스위치를 누르면」 exit opens with Z at its lever; an exit whose switch is gone stays open with a note.
it.skipIf(!existsSync(godot))('lights a side room, picks things up and opens an exit with its switch', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-objects-'))
  const write = (path: string, content: string | Buffer) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const png = (path: string, width: number, height: number) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(255)
    write(path, PNG.sync.write(image))
  }
  try {
    write('project.godot', '[application]\nconfig/name="Room objects test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    const characters = join(repo, 'examples/sprite-lab/assets/characters')
    for (const name of ['knight', 'slime_lava']) cpSync(join(characters, name), join(root, 'assets/characters', name), { recursive: true })
    png('assets/characters/knight/기준그림.png', 80, 64)
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    copyFileSync(join(__dirname, '../fixtures/room-objects.gd'), join(root, 'test.gd'))
    for (const frame of ['closed', 'open']) {
      png(`assets/${frame}/${frame}.png`, 16, 16)
      write(`assets/${frame}/prop.json`, '{"anchor":[8,16]}')
    }
    png('assets/torch/torch.png', 16, 32)
    write('assets/torch/prop.json', JSON.stringify({ anchor: [8, 32], footprint: [1, 1], light: { color: '#ffc773', radius: 48, at: [8, 6] } }))
    png('assets/lever/lever.png', 16, 16)
    write('assets/lever/prop.json', JSON.stringify({ anchor: [8, 16], footprint: [1, 1] }))
    png('assets/items/coin/coin.png', 8, 8)
    for (const file of previewScripts) write(`rooms/source/${file}`, readFileSync(join(addon, file)))
    png('rooms/source/map-ground.png', 384, 96)
    write('rooms/source/room.tscn', ['[gd_scene load_steps=2 format=3]', '',
      '[ext_resource type="Script" path="res://rooms/source/room_preview.gd" id="1"]', '',
      '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
    const frames = { frame: 'closed', openFrame: 'open' }
    write('rooms/source/map.json', JSON.stringify({
      version: 2, size: [24, 6], view: 'side', tileSize: 16, brightness: 40,
      pass: [...Array(4).fill('.'.repeat(24)), ...Array(2).fill('#'.repeat(24))],
      ground: { file: 'map-ground.png', size: [384, 96] }, assetRoot: 'res://assets',
      props: [{ name: 'torch', x: 4, y: 2, order: 2 }, { name: 'lever', x: 12, y: 3, order: 7 }],
      actors: [{ asset: 'knight', at: [40, 64], tag: 'player', scale: 1, order: 0 }, { asset: 'slime_lava', at: [120, 64], tag: 'treasure', scale: 1, order: 1 }],
      actorAssets: {
        knight: { file: 'res://assets/characters/knight/기준그림.png', size: [80, 64], anchor: [40, 64] },
        slime_lava: { file: 'res://assets/characters/slime_lava/기준그림.png', size: [72, 64], anchor: [36, 64] }
      },
      items: [{ asset: 'coin', at: [300, 64], order: 5 }],
      itemAssets: { coin: { file: 'res://assets/items/coin/coin.png', size: [8, 8], anchor: [4, 8] } },
      // W60f review 8: exit_1 is a name the editor gave, so play text calls it 「문」; 「back」 was named.
      exits: [{ ...frames, id: 'exit_1', cell: [23, 3], opens: 'switch', switch: 7 }, { ...frames, id: 'back', cell: [0, 3], opens: 'switch', switch: 99 }]
    }))
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(run.stderr, output).not.toContain('SCRIPT ERROR')
    const result = /ROOM_OBJECTS (\{.*\})/.exec(output)
    expect(result, output).not.toBeNull()
    expect(JSON.parse(result![1])).toEqual({
      hint: '← → 이동 · Space 점프 · 스위치 앞에서 ↑ 또는 Z', problem: true,
      lights: [[1, 1]], brightness: 0.4, back_open: true,
      count: '주운 것 0/2', first: '주운 것 1/2', both: '주운 것 2/2',
      closed_far: true, opened: true, notice: '스위치로 문을 열었습니다'
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it.skipIf(!existsSync(godot)).each([['top-down', 0], ['side', 0], ['quarter', 0], ['quarter', 8]] as const)(
  'uses a half-tile pickup radius in a %s room with height step %i regardless of picture size', (view, step) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-pickup-radius-'))
  const write = (path: string, content: string | Buffer) => writeFileSync(join(root, path), content)
  const png = (path: string, width: number, height: number, ink: [number, number, number, number]) => {
    const image = new PNG({ width, height })
    const [x, y, w, h] = ink
    for (let row = y; row < y + h; row++) {
      image.data.fill(255, (row * width + x) * 4, (row * width + x + w) * 4)
    }
    write(path, PNG.sync.write(image))
  }
  try {
    write('project.godot', '[application]\nconfig/name="Pickup radius test"\n')
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, file))
    copyFileSync(join(__dirname, '../fixtures/pickup-radius.gd'), join(root, 'test.gd'))
    write('room.tscn', ['[gd_scene load_steps=2 format=3]', '',
      '[ext_resource type="Script" path="res://room_preview.gd" id="1"]', '',
      '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ''].join('\n'))
    const quarter = view === 'quarter'
    const ground: [number, number] = quarter ? [256, 128] : [256, 256]
    png('map-ground.png', ...ground, [0, 0, ...ground])
    png('hero.png', 56, 40, [24, 16, 8, 12])
    png('padded.png', 66, 64, [31, 28, 4, 4])
    png('small.png', 4, 4, [0, 0, 4, 4])
    const side = view === 'side'
    const padded = side ? [80, 128] : [144, 64]
    const small = side ? [200, 128] : [208, 64]
    const start = quarter ? [176, 80] : [144, 128]
    write('map.json', JSON.stringify({
      version: step ? 3 : 2, size: [8, 8], view, tileSize: 32,
      ...(step ? { heightStep: step, heights: ['00000000', '00000010', '00000000', '00002000', ...Array(4).fill('00000000')],
        stairs: [], heightFaces: '' } : {}),
      pass: side ? [...Array(4).fill('........'), ...Array(4).fill('########')] : Array(8).fill('........'),
      ground: { file: 'map-ground.png', size: ground },
      actors: [{ asset: 'hero', at: start, tag: 'player', scale: 1, order: 0 }],
      actorAssets: { hero: { file: 'res://hero.png', size: [56, 40], anchor: [28, 28] } },
      items: [{ asset: 'padded', at: padded, order: 1 }, { asset: 'small', at: small, order: 2 }],
      itemAssets: {
        padded: { file: 'res://padded.png', anchor: [33, 30] },
        small: { file: 'res://small.png', anchor: [2, 2] }
      }
    }))
    const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--quit-after', '150',
      '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 15_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    const anchors = /PICKUP_ANCHORS (\[.*\])/.exec(output)
    expect(anchors, output).not.toBeNull()
    expect(JSON.parse(anchors![1])).toEqual([[...padded, padded[1] - 2 * step], [...small, small[1] - step]])
    const result = /PICKUP_RADIUS (\[.*\])/.exec(output)
    expect(result, output).not.toBeNull()
    expect(JSON.parse(result![1])).toEqual(view === 'side' ? [0, 0, 0, 0, 1, 1, 2] : [0, 0, 0, 1, 1, 2])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
