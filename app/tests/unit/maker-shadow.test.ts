import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { shadowStamp } from '../../src/shared/maker/shadow'
import rules from '../../src/shared/maker/shadowRules.json'

const repo = join(__dirname, '../../..')

it('generates identical shadow pixels and offsets in TypeScript and Python', () => {
  const cases: Parameters<typeof shadowStamp>[] = [
    [32, [1, 1], ['#ff0000', '#0000ff', '#008000']],
    [22, [2, 3], ['#bad', '#abcdef', '#123456']],
    [8, [1, 1], ['#111111']],
    [32, [1, 1], ['invalid']],
    [32, [1, 1], []]
  ]
  const python = execFileSync('python3', ['-B', '-c', `
import json
import sys
from shadow import shadow_stamp

def serialize(stamp):
    return [stamp[0], stamp[1], stamp[2].hex()] if stamp else None

print(json.dumps([serialize(shadow_stamp(*case)) for case in json.load(sys.stdin)]))
`], { cwd: join(repo, 'tools/make'), input: JSON.stringify(cases), encoding: 'utf8' })
  const stamps = cases.map((args) => shadowStamp(...args))
  expect(stamps.map((stamp) => stamp && [
    [stamp.width, stamp.height], stamp.offset, Buffer.from(stamp.rgba).toString('hex')
  ])).toEqual(JSON.parse(python))
  const first = stamps[0]!
  expect([first.width, first.height, first.offset]).toEqual([24, 8, [-12, -4]])
  expect([...first.rgba.slice(0, 4)]).toEqual([0, 0, 0, 0])
  expect([...first.rgba.slice(48, 52)]).toEqual([0, 0, 255, 96])
})

it('keeps the copied Godot addon on the shared shadow constants', () => {
  const addon = readFileSync(join(repo, 'godot/addons/workbench_play/map.gd'), 'utf8')
  const number = (name: string): number => Number(addon.match(new RegExp(`^const SHADOW_${name} := ([0-9.]+)$`, 'm'))?.[1])
  const luma = addon.match(/^const SHADOW_LUMA := Vector3i\(([^)]+)\)$/m)?.[1].split(',').map(Number)
  expect({
    alpha: number('ALPHA'), widthRatio: number('WIDTH_RATIO'), heightRatio: number('HEIGHT_RATIO'), luma
  }).toEqual(rules)
})
