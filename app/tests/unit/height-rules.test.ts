import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import rules from '../../src/shared/maker/heightRules.json'
import { readMapOutput, type MapV3 } from '../../src/shared/maker/map'
import { heightFacesWhy, readMapHeight, roomHeightProblem } from '../../src/shared/maker/roomHeight'
import source from '../fixtures/height-room/map.json'

it('keeps the copied Godot addon on the shared height rules', () => {
  const addon = readFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), 'utf8')
  const constant = (name: string) => Number(addon.match(new RegExp(`^const ${name} := ([0-9.]+)$`, 'm'))?.[1])
  expect({
    maxLevel: constant('HEIGHT_MAX_LEVEL'), treads: constant('HEIGHT_TREADS'),
    sortHeightRatio: constant('HEIGHT_SORT_RATIO')
  }).toEqual({ maxLevel: rules.maxLevel, treads: rules.treads, sortHeightRatio: rules.sortHeightRatio })
  // W99 g3 B14: one level is the side-face wall set's low piece, not a fixed share of the cell.
  expect(addon).not.toMatch(/HEIGHT_STEP_RATIO/)
  expect(rules).not.toHaveProperty('stepRatio')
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
  const partition = walls.map((row, y) => row.map((_, x) => x === 4 && y >= 3 && y <= 5 ? 'stone_box' : null))
  const besideEnd = { ...map, walls: partition, heights: map.heights.map((_, y) => y === 3 ? '00010000' : '00000000') }
  expect(roomHeightProblem(besideEnd, {}, wallSets)).toMatch(/\(4, 3\).*\(3, 3\)/)
  const transition = { ...map, heights: map.heights.map((_, y) => y === 0 ? '00000010' : '00000000') }
  expect(roomHeightProblem(transition, {}, wallSets)).toMatch(/\(6, 1\).*\(6, 0\)/)
})

// W99 g3 B14: the height brush reads one level from the side-face wall set's lowHeight (wall.json), not 16px at 32px.
it('W99 g3: a level is the side-face set\'s low piece height, from one px per tread to one cell', () => {
  const settings = { size: [2, 1] as [number, number], view: 'quarter' as const, tileSize: 32 }
  const height = { heights: ['10'], stairs: [], heightFaces: 'root_wall' }
  expect(readMapHeight({ ...height, heightStep: 8 }, settings)).toMatchObject({ heightStep: 8 })
  expect(readMapHeight({ ...height, heightStep: 16 }, settings)).toMatchObject({ heightStep: 16 })
  expect(readMapHeight({ ...height, heightStep: 0 }, settings)).toBeNull()
  // W99 g3 review 2: below one px per tread a stair tread would sit flat on the ground (band -1 in map.gd).
  expect(readMapHeight({ ...height, heightStep: 4 }, settings)).toMatchObject({ heightStep: 4 })
  for (const heightStep of [1, 2, 3]) expect(readMapHeight({ ...height, heightStep }, settings)).toBeNull()
  expect(readMapHeight({ ...height, heightStep: 33 }, settings)).toBeNull()
})

it('uses the tall inner corner of a quarter box wall and the low piece of a classic wall', () => {
  expect(heightFacesWhy({ height: 48, lowHeight: 4, box: {} }, 32)).toBeNull()
  expect(heightFacesWhy({ height: 48, lowHeight: 4, shape: 'box' }, 32)).toBeNull()
  expect(heightFacesWhy({ height: 48, lowHeight: 8 }, 32)).toBeNull()
  expect(heightFacesWhy({ height: 48, lowHeight: 40 }, 32)).toBe('낮은 조각 40px · 한 칸보다 높아 못 씀')
  expect(heightFacesWhy(undefined, 32)).toBe('파일 없음')
  expect(heightFacesWhy({ height: 48, lowHeight: 2 }, 32)).toBe('낮은 조각 2px · 4px보다 낮아 계단 못 그림')
  const map = {
    ...readMapOutput(source, { size: [source.size[0], source.size[1]], view: 'quarter', tileSize: 32, props: [], tilesets: [], description: '' }) as MapV3,
    heightStep: 8, heightFaces: 'root_wall'
  }
  expect(roomHeightProblem(map, {}, { root_wall: { height: 48, lowHeight: 8 } })).toBeUndefined()
  const box = { root_wall: { height: 48, lowHeight: 4, shape: 'box' as const } }
  expect(roomHeightProblem(map, {}, box)).toContain('한 단이 8px')
  expect(roomHeightProblem({ ...map, heightStep: 16 }, {}, box)).toBeUndefined()
  expect(roomHeightProblem({ ...map, heightFaces: '' }, {}, {})).toBeUndefined()
  expect(heightFacesWhy({ height: 48, lowHeight: 4, box: {}, view: 'top-down' }, 32)).toBe('쿼터뷰 벽 세트 필요')
  expect(roomHeightProblem(map, {}, { root_wall: { height: 48, lowHeight: 16 } })).toBe('한 단이 8px인 벽 세트를 단과 계단의 옆면으로 고르세요.')
})

it('W99 g3: the import list says per wall set whether it can draw the height sides, and one level\'s height', async () => {
  const { wallHeightFacesLine } = await import('../../src/shared/maker/roomHeight')
  const { wall } = await import('../fixtures/quarter-box-wall.json')
  const { wallFiles } = await import('../fixtures/aixel-tiles')
  const quarter = JSON.parse(wallFiles()['wall.json'].toString('utf8')) as { low: object }
  expect(wallHeightFacesLine(quarter)).toBe('높이 옆면 가능 · 한 단 8px')
  // W99 g3 review 3: a low piece the bundle contract (tileSize / 2) refuses is not usable, whatever its height.
  expect(wallHeightFacesLine({ ...quarter, low: { ...quarter.low, height: 4 } })).toBe('높이 옆면 못 씀 · wall.json 규격 아님')
  expect(wallHeightFacesLine(wall)).toBe('높이 옆면 가능 · 한 단 16px')
  expect(wallHeightFacesLine({ version: 2, view: 'top-down', tileSize: 16 })).toBeNull()
})
