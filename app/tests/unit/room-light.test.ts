import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import rules from '../../src/shared/maker/roomLightRules.json'
import { roomImage } from '../../src/shared/maker/roomGround'
import { roomOutsideFloor } from '../../src/shared/maker/roomLight'

const addon = readFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), 'utf8')
const constant = (name: string) => Number(addon.match(new RegExp(`^const ${name} := ([0-9.]+)$`, 'm'))?.[1])

it('keeps the copied Godot addon on the shared room light constants', () => {
  expect(constant('OUTSIDE_FLOOR')).toBe(rules.outsideFloor)
})

it('fills only the empty corners of a quarter room with its darker floor', () => {
  const ground = roomImage(4, 2)
  ground.data.set([200, 100, 50, 255], 0)
  const map = { view: 'quarter', size: [1, 1], tileSize: 4 }
  const stage = roomOutsideFloor(ground, map)
  expect([...stage.data.subarray(0, 4)]).toEqual([200, 100, 50, 255])
  // The copy one room to the lower right starts at (2, 1).
  expect([...stage.data.subarray((1 * 4 + 2) * 4, (1 * 4 + 2) * 4 + 4)]).toEqual([84, 42, 21, 255])
  expect(roomOutsideFloor(ground, { ...map, view: 'side' })).toBe(ground)
})
