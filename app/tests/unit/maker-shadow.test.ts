import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { shadeGround, shadowStamp } from '../../src/shared/maker/shadow'
import rules from '../../src/shared/maker/shadowRules.json'

const repo = join(__dirname, '../../..')

it('generates identical shadow masks and offsets in TypeScript and Python', () => {
  const cases: Parameters<typeof shadowStamp>[] = [[32, [1, 1]], [22, [2, 3]], [8, [1, 1]], [16, [1, 4]]]
  const python = execFileSync('python3', ['-B', '-c', `
import json
import sys
from shadow import shadow_stamp

def serialize(stamp):
    return [stamp[0], stamp[1], stamp[2].hex()]

print(json.dumps([serialize(shadow_stamp(*case)) for case in json.load(sys.stdin)]))
`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(repo, 'tools/make'), input: JSON.stringify(cases), encoding: 'utf8' })
  const stamps = cases.map((args) => shadowStamp(...args))
  expect(stamps.map(({ width, height, offset, mask }) =>
    [[width, height], offset, Buffer.from(mask).toString('hex')])).toEqual(JSON.parse(python))
  const first = stamps[0]
  expect([first.width, first.height, first.offset]).toEqual([24, 8, [-12, -4]])
  expect([first.mask[0], first.mask[12]]).toEqual([0, 1])
})

it('uses the same darker palette colors as Python on clipped and overlapping stamps', () => {
  const width = 28, height = 9
  const pixels = [[130, 142, 160, 255], [80, 70, 45, 255], [160, 120, 90, 255], [0, 0, 0, 0],
    [80, 70, 45, 100], [8, 10, 12, 255]]
  const data = Uint8Array.from(Array.from({ length: width * height }, (_, i) => pixels[i % pixels.length]).flat())
  const palette = ['#080a0c', '#50462d', '#5a645f', '#70583d', '#828ea0', '#a0785a', '#bad']
  const placements = [{ at: [2, 2], footprint: [1, 1] }, { at: [10, 4], footprint: [1, 2] },
    { at: [10, 4], footprint: [1, 2] }] as const satisfies Parameters<typeof shadeGround>[3]
  const python = execFileSync('python3', ['-B', '-c', `
import json
import sys
from PIL import Image
from shadow import shade_ground, shadow_stamp

w, h, data, palette, placements = json.load(sys.stdin)
ground = Image.frombytes("RGBA", (w, h), bytes.fromhex(data))
stamps = []
for item in placements:
    size, (x, y), mask = shadow_stamp(16, item["footprint"])
    stamps.append((size, mask, item["at"][0] + x, item["at"][1] + y))
print(shade_ground(ground, stamps, palette).tobytes().hex())
`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(repo, 'tools/make'), input: JSON.stringify([width, height, Buffer.from(data).toString('hex'), palette, placements]),
    encoding: 'utf8' }).trim()
  const shaded = shadeGround({ width, height, data }, 16, palette, placements)
  expect(Buffer.from(shaded.data).toString('hex')).toBe(python)
  expect(shaded.data).not.toEqual(data)
  expect(shadeGround({ width, height, data }, 16, palette, placements.slice(0, 2)).data).toEqual(shaded.data)
})

it('keeps the copied Godot addon on the shared shadow constants', () => {
  const addon = readFileSync(join(repo, 'godot/addons/workbench_play/map.gd'), 'utf8')
  const number = (name: string): number => Number(addon.match(new RegExp(`^const SHADOW_${name} := ([0-9.]+)$`, 'm'))?.[1])
  const luma = addon.match(/^const SHADOW_LUMA := Vector3i\(([^)]+)\)$/m)?.[1].split(',').map(Number)
  expect({
    strength: number('STRENGTH'), widthRatio: number('WIDTH_RATIO'), heightRatio: number('HEIGHT_RATIO'), luma
  }).toEqual(rules)
})
