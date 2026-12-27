import { expect, it } from 'vitest'
import { checkTileFiles, wallPictures } from '../../src/main/assets/aixelTileBundle'
import { quarterBoxPositions, readMapOutput, writeMapOutput, type MapSettings } from '../../src/shared/maker/map'
import {
  quarterBoxAtlas, quarterBoxFrame, quarterBoxGeometry, quarterBoxWallPieces, quarterMapCell, quarterViewCell,
  type QuarterSide, type QuarterTurn
} from '../../src/shared/maker/quarterBoxWalls'
import { roomSceneLayout, roomWallAddonMissing, type RoomPlacement } from '../../src/shared/maker/room'
import { exitSideFrames, quarterBoxExitFrames } from '../../src/shared/maker/roomWalls'
import { wallAddonNeeds } from '../../src/shared/maker/topWalls'
import {
  quarterBoxWallPictureSizes, readBoxWallOutput, readQuarterBoxWallOutput, readTopWallOutput, wallFormat, wallOutputSizes
} from '../../src/shared/maker/wall'
import { BOX_WALL_SET, boxRoomFixture } from '../fixtures/box-wall'
import { quarterBoxWallFiles } from '../fixtures/quarter-box-wall'
import { cases, positions, wall } from '../fixtures/quarter-box-wall.json'
import { fixturePng } from '../fixtures/png'

const sets = { [BOX_WALL_SET]: { shape: 'box' } } as const
const turns = [0, 1, 2, 3] as const

it('reads both W96 wall banks and validates the legacy shade when declared', () => {
  expect(wallFormat(wall)).toBe('quarter-box')
  expect(readBoxWallOutput(wall)).toBeNull()
  expect(readTopWallOutput(wall)).toBeNull()
  expect(wallOutputSizes(wall, { view: 'quarter', tileSize: 32, height: 2, layout: 6 })).toBeNull()
  expect(quarterBoxWallPictureSizes(readQuarterBoxWallOutput(wall)!)).toEqual({
    walls: { width: 384, height: 512 }, shade: { width: 128, height: 16 }
  })
  expect(quarterBoxGeometry(10)).toMatchObject({ anchor: [5, 18], lowHeight: 1 })
  expect(quarterBoxGeometry(12).lowHeight).toBe(2)
  for (const patch of [{ version: 1 }, { shape: undefined }, { view: 'top-down' }, { tileSize: 9, ...quarterBoxGeometry(9) },
    { tileWidth: 31 }, { tileHeight: 32 }, { highHeight: 32 }, { lowHeight: 8 }, { anchor: [16, 48] }, { columns: 11 },
    { variants: { count: 5, pick: 'cell-sum' } }, { fallback: 0 }, { shade: { ...wall.shade, pieces: [] } },
    { pieces: wall.pieces.map(piece => ({ ...piece, flipX: false })) }, { pieces: wall.pieces.slice().reverse() }]) {
    expect(readQuarterBoxWallOutput({ ...wall, ...patch })).toBeNull()
  }
  expect(wallPictures(wall)).toEqual(['walls.png', 'shade.png'])
  const files = quarterBoxWallFiles()
  expect(checkTileFiles('wall', files, null).motions.walls.frameHeight).toBe(512)
  const missing = new Map(files)
  missing.delete('shade.png')
  expect(() => checkTileFiles('wall', missing, null)).toThrow()
  const { shade, ...currentWall } = wall
  expect(readQuarterBoxWallOutput(currentWall)?.shade).toBeNull()
  expect(wallPictures(currentWall)).toEqual(['walls.png'])
  missing.set('wall.json', Buffer.from(JSON.stringify(currentWall)))
  expect(checkTileFiles('wall', missing, null).motions).toEqual({ walls: { frameWidth: 384, frameHeight: 512, frameCount: 1 } })
  expect(() => checkTileFiles('wall', new Map(missing).set(shade.file, files.get(shade.file)!), null)).toThrow(shade.file)
  for (const [name, png] of [['walls.png', fixturePng(384, 256, () => {})], ['shade.png', fixturePng(128, 32, () => {})]] as const) {
    expect(() => checkTileFiles('wall', new Map(files).set(name, png), null)).toThrow(name)
  }
})

it('aligns frames and walls on the rounded floor when the quarter step is a half pixel', () => {
  for (const { tileSize, rows, u, v, expected } of positions) {
    expect(quarterBoxPositions({ size: [3, rows], tileSize }, u, v)).toEqual(expected)
  }
})

for (const { name, rows, picks } of cases) {
  it(`matches aixel for ${name}, all four turns and both front heights`, () => {
    const { grid } = boxRoomFixture(rows)
    expect(picks.map(p => [p.r, p.lowFrontWalls])).toEqual(turns.flatMap(r => [[r, false], [r, true]]))
    for (const pick of picks) {
      const r = pick.r as QuarterTurn
      const { pieces, size, unfit, unclosed } = quarterBoxWallPieces(grid, sets, r)
      expect(size).toEqual([pick.table[0].length / 2, pick.table.length])
      expect(unfit).toEqual(pick.unfit)
      expect(unclosed).toEqual(pick.unclosed)
      const table = pieces.map((line, v) => line.map((index, u) => {
        const at = quarterMapCell([u, v], grid.size, r)
        expect(quarterViewCell(at, grid.size, r)).toEqual([u, v])
        if (grid.exit(...at)) return 'DD'
        if (index === -1) return '--'
        const [col, row] = quarterBoxAtlas(index, [u, v], wall.variants.count, pick.lowFrontWalls)
        return col.toString(16) + row
      }))
      expect(table.map(line => line.join(''))).toEqual(pick.table.map(line => line.replace(/s[0-3]/g, "--")))
    }
  })
}

it('keeps both free ends of a quarter partition aligned with its middle in all four views', () => {
  const { grid } = boxRoomFixture(['#######', '#.....#', '#..#..#', '#..#..#', '#..#..#', '#.....#', '#######'])
  for (const r of turns) {
    const { pieces } = quarterBoxWallPieces(grid, sets, r)
    const middle = pieces[3][3]
    expect(middle).toBe(r % 2 ? 0 : 2)
    for (const row of [2, 4]) {
      const [x, y] = quarterViewCell([3, row], grid.size, r)
      expect(pieces[y][x]).toBe(middle)
    }
  }
})

it('uses four independent frames and lowers only the two sides now facing the viewer', () => {
  const sides: QuarterSide[] = ['top', 'right', 'bottom', 'left']
  const front = [['right', 'bottom'], ['top', 'right'], ['top', 'left'], ['bottom', 'left']]
  for (const r of turns) {
    for (const [index, side] of sides.entries()) {
      const expected = { side: ['up', 'side-right', 'down', 'side'][(index + r) % 4], flip: false }
      expect(quarterBoxFrame(side, r)).toEqual({ ...expected, height: 'high' })
      expect(quarterBoxFrame(side, r, true)).toEqual({ ...expected, height: front[r].includes(side) ? 'low' : 'high' })
    }
  }
  expect(quarterBoxFrame('right', 0, true, true).height).toBe('high')
  expect(quarterBoxAtlas(1, [3, 2], 3)).toEqual([1, 2])
  expect(quarterBoxAtlas(1, [3, 2], 3, true)).toEqual([1, 5])
})

it('selects all states from the same set, direction and height, falling back only as a group', () => {
  const door = { exitSet: 'oak', exitSide: 'side-right', exitState: 'closed' } as const
  const high = { ...door, exitWallHeight: 'high' } as const
  const low = { ...door, exitWallHeight: 'low' } as const
  const legacy = { ...door, exitSide: 'down' } as const
  const props = {
    high, highOpen: { ...high, exitState: 'open' }, highLocked: { ...high, exitState: 'locked' },
    other: { ...low, exitSet: 'pine' }, otherOpen: { ...low, exitState: 'open', exitSet: 'pine' },
    wrongSide: { ...low, exitSide: 'up', exitState: 'locked' },
    legacy, legacyOpen: { ...legacy, exitState: 'open' }
  } as const
  const front = quarterBoxFrame('top', 1, true)
  expect(quarterBoxExitFrames({ ...props, low }, 'oak', front)).toEqual({ frame: 'low', lockedFrame: 'low' })
  expect(quarterBoxExitFrames({ ...props, low }, 'oak', quarterBoxFrame('top', 1)))
    .toEqual({ frame: 'high', openFrame: 'highOpen', lockedFrame: 'highLocked' })
  expect(quarterBoxExitFrames({ ...props, lowOpen: { ...low, exitState: 'open' } }, 'oak', front))
    .toEqual({ frame: 'legacy', openFrame: 'legacyOpen', lockedFrame: 'legacy', frameFlip: true })
  expect(quarterBoxExitFrames({ high }, 'oak', front)).toBeNull()
  expect(exitSideFrames({ high, low }, 'oak', 'side-right')).toBeNull()
})

it('keeps v1 pieces independent and accepts room height only for the new contract', () => {
  const settings: MapSettings = { size: [3, 3], tileSize: 32, view: 'quarter', tilesets: [], props: [], description: '' }
  const base = writeMapOutput({
    version: 1, size: settings.size, tileSize: 32, view: 'quarter', props: [], missingTilesets: [], junctions: 0,
    terrain: Array.from({ length: 3 }, () => ['floor', 'floor', 'floor']),
    terrains: [{ id: 'floor', name: 'floor', color: '#000000' }], preview: { size: [96, 96], origin: [0, 0] }
  }, {})
  const box = { name: BOX_WALL_SET, height: 48, lowHeight: 4, shape: 'box' as const }
  const room: RoomPlacement = { ...base, wallSets: [box, { name: 'old', height: 64, lowHeight: 16 }],
    walls: [[BOX_WALL_SET, 'old:low', null], ...base.walls.slice(1)], wallPieces: [[4, 2, -1], ...base.wallPieces.slice(1)],
    wallPieceOverrides: [[1, 0]] }
  expect(readMapOutput(room, settings)).toEqual(room)
  expect(readMapOutput({ ...room, lowFrontWalls: true }, settings)).toMatchObject({ lowFrontWalls: true })
  for (const patch of [{ lowFrontWalls: 1 }, { wallSets: [{ ...box, lowHeight: 16 }, room.wallSets[1]] },
    { walls: [[BOX_WALL_SET + ':low', null, null], ...room.walls.slice(1)] }, { wallPieceOverrides: [[0, 0]] },
    { wallPieces: [[12, 2, -1], ...room.wallPieces.slice(1)] }]) {
    expect(readMapOutput({ ...room, ...patch }, settings)).toBeNull()
  }
  const raised = { ...room, version: 3, heightStep: 16, heights: ['000', '010', '000'], stairs: [], heightFaces: 'old' }
  expect(readMapOutput({ ...raised, wallShades: [{ set: "old" }] }, settings)).toEqual(raised)
  for (const heightFaces of [BOX_WALL_SET, '']) {
    expect(readMapOutput({ ...raised, heightFaces }, settings)).toEqual({ ...raised, heightFaces })
  }
  expect(readMapOutput({ ...room, wallSets: [...room.wallSets, { ...box, shape: undefined }] }, settings)).toBeNull()
  expect(roomSceneLayout({ ...room, lowFrontWalls: false })).toEqual(roomSceneLayout(room))
  expect(roomSceneLayout({ ...room, lowFrontWalls: true })).not.toEqual(roomSceneLayout(room))
  expect(roomWallAddonMissing({ TOP_WALL_API: 1, BOX_WALL_API: 1 }, room, {}, {}))
    .toContainEqual({ subject: '상자 벽', particle: '을' })
  const boxes = new Set([BOX_WALL_SET])
  expect(wallAddonNeeds(room, boxes, new Set())).toEqual({ TOP_WALL_API: 0, BOX_WALL_API: 2 })
  expect(wallAddonNeeds({ ...room, walls: base.walls }, boxes, new Set()).BOX_WALL_API).toBe(0)
  expect(wallAddonNeeds({ ...base, walls: [['old:low']] }, boxes, new Set()).BOX_WALL_API).toBe(0)
})
