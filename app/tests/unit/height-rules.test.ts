import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import rules from '../../src/shared/maker/heightRules.json'
import { readMapOutput, type MapV3 } from '../../src/shared/maker/map'
import { roomHeightProblem } from '../../src/shared/maker/roomHeight'
import source from '../fixtures/height-room/map.json'

it('keeps the copied Godot addon on the shared height rules', () => {
  const addon = readFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), 'utf8')
  const constant = (name: string) => Number(addon.match(new RegExp(`^const ${name} := ([0-9.]+)$`, 'm'))?.[1])
  expect({
    maxLevel: constant('HEIGHT_MAX_LEVEL'), stepRatio: constant('HEIGHT_STEP_RATIO'), treads: constant('HEIGHT_TREADS'),
    sortHeightRatio: constant('HEIGHT_SORT_RATIO')
  }).toEqual({ maxLevel: rules.maxLevel, stepRatio: rules.stepRatio, treads: rules.treads, sortHeightRatio: rules.sortHeightRatio })
  const up = addon.match(/^const STAIR_UP := \{(.+)\}$/m)?.[1] ?? ''
  expect([...up.matchAll(/"([NSEW])"/g)].map((match) => match[1])).toEqual(rules.stairDirections)
})

it('checks the wall role beside a platform even before the draft piece indices are baked', () => {
  const heightFixture = readMapOutput(source, {
    size: [source.size[0], source.size[1]], view: 'quarter', tileSize: 32, props: [], tilesets: [], description: ''
  })
  if (heightFixture?.version !== 3) throw new Error('Height fixture must open as map version 3')
  const walls = Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) =>
    x >= 1 && x <= 6 && y >= 1 && y <= 6 && (x === 1 || x === 6 || y === 1 || y === 6) ? 'stone_box' : null))
  const wallSets = { stone_box: { height: 48, lowHeight: 4, shape: 'box' as const },
    cliff: { height: 64, lowHeight: 16 } }
  const map: MapV3 = {
    ...heightFixture, size: [8, 8], view: 'quarter', tileSize: 32, version: 3,
    walls, wallSets: [{ name: 'stone_box', ...wallSets.stone_box }],
    wallPieces: walls.map((row) => row.map(() => -1)),
    props: [], actors: [], exits: [], stairs: [], heightStep: 16, heightFaces: 'cliff',
    lowFrontWalls: true, heights: Array.from({ length: 8 }, (_, y) => y === 5 ? '00000100' : '00000000')
  }
  expect(roomHeightProblem(map, {}, wallSets)).toBeUndefined()
  expect(roomHeightProblem({ ...map, lowFrontWalls: false }, {}, wallSets)).toMatch(/\(6, 5\).*\(5, 5\)/)
  const behind = { ...map, heights: map.heights.map((_, y) => y === 3 ? '10000000' : '00000000') }
  expect(roomHeightProblem(behind, {}, wallSets)).toMatch(/\(1, 3\).*\(0, 3\)/)
  const transition = { ...map, heights: map.heights.map((_, y) => y === 0 ? '00000010' : '00000000') }
  expect(roomHeightProblem(transition, {}, wallSets)).toMatch(/\(6, 1\).*\(6, 0\)/)
})
