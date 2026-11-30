import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import rules from '../../src/shared/maker/roomLightRules.json'
import { roomImage } from '../../src/shared/maker/roomGround'
import { isPropFix, isPropSettings, propFixProblem, propLight } from '../../src/shared/maker/prop'
import { ROOM_LIGHT_API, lightRoomImage, roomLights, roomOutsideFloor } from '../../src/shared/maker/roomLight'

const addon = readFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), 'utf8')
const constant = (name: string) => Number(addon.match(new RegExp(`^const ${name} := ([0-9.]+)$`, 'm'))?.[1])

it('keeps the copied Godot addon on the shared room light constants', () => {
  expect(constant('OUTSIDE_FLOOR')).toBe(rules.outsideFloor)
  expect(constant('LIGHT_ENERGY')).toBe(rules.lightEnergy)
  expect(constant('LIGHT_FLATTEN')).toBe(rules.lightFlatten)
  expect(constant('LIGHT_API')).toBe(ROOM_LIGHT_API)
})

it('dims a room and lights a flat ellipse around a light prop', () => {
  const floor = roomImage(64, 8)
  for (let i = 0; i < floor.data.length; i += 4) floor.data.set([200, 100, 40, 255], i)
  expect(lightRoomImage(floor, 0, 0, [], 100)).toBe(floor)
  const dim = lightRoomImage(floor, 0, 0, [], 50)
  expect([...dim.data.subarray(0, 4)]).toEqual([100, 50, 20, 255])
  const sprite = { kind: 'prop', x: 0, y: 0, width: 4, prop: { image: roomImage(4, 4), light: propLight({ color: 'white', range: 'small' }, [2, 2]) } }
  expect(roomLights([{ ...sprite, kind: 'exit' }])).toEqual([])
  const [light] = roomLights([sprite])
  expect(light).toMatchObject({ x: 2, y: 2, radius: 64 })
  const lit = lightRoomImage(floor, 0, 0, [light], 50)
  // At the light the floor gets 0.5 + 1.1 × 251/255 ≈ 1.583 times its color: 200 clamps to 255, 100 → 158, 40 → 63.
  expect([...lit.data.subarray((2 * 64 + 2) * 4, (2 * 64 + 2) * 4 + 4)]).toEqual([255, 158, 63, 255])
  // 62 px away it is still dimmer than near the light but brighter than the dim room.
  const far = lit.data[(2 * 64 + 63) * 4]
  expect(far).toBeGreaterThan(100)
  expect(far).toBeLessThan(255)
})

it('accepts a light only on props that give off light, inside the picture', () => {
  const settings = { footprint: [1, 1] as [number, number], tileSize: 16, heightAllowance: 2, shadow: false, view: 'quarter' as const }
  const lit = { ...settings, light: { color: 'warm' as const, range: 'large' as const } }
  expect(isPropSettings(lit)).toBe(true)
  expect(isPropSettings({ ...settings, light: { color: 'blue', range: 'large' } })).toBe(false)
  expect(isPropFix({ light: [8, 4] })).toBe(true)
  expect(propFixProblem(settings, { light: [8, 4] })).toMatch('빛을 내는 프롭만')
  expect(propFixProblem(lit, { light: [8, 4] })).toBeNull()
  expect(propFixProblem(lit, { light: [99, 4] })).toMatch('그림 안')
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
