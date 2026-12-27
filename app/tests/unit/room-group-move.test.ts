import { expect, it } from 'vitest'
import { dragged } from '../../src/renderer/assets/maker/roomEdits'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import type { CameraView } from '../../src/shared/maker/kinds'
import { mapCellAt } from '../../src/shared/maker/map'
import type { Point } from '../../src/shared/maker/projection'
import type { QuarterTurn } from '../../src/shared/maker/quarterBoxWalls'
import { roomCellFoot, roomPropFoot, type RoomPlacement } from '../../src/shared/maker/room'
import { turnedRoom } from '../../src/shared/maker/roomTurn'

const footprints: Record<string, Point> = { crate: [1, 1] }
const group = [{ kind: 'prop' as const, index: 0 }, { kind: 'prop' as const, index: 1 }, { kind: 'item' as const, index: 0 }]
function room(view: CameraView, props: RoomPlacement['props']): RoomPlacement {
  const map = blankRoom({ view, tileSize: 16, size: [20, 12] }, {}, null) as RoomPlacement
  return { ...map, props, items: [{ asset: 'gear', at: roomCellFoot(map, [9, 6]), order: 9 }] }
}
/** Where the group's feet are on the board turned by `r`. */
function feet(map: RoomPlacement, r: QuarterTurn): Point[] {
  const board = turnedRoom(map, r, {}, {})
  return [...board.props.map((prop): Point => {
    const [x, y] = roomPropFoot(board, [prop.x, prop.y], [1, 1])
    return [x + (prop.offset?.[0] ?? 0), y + (prop.offset?.[1] ?? 0)]
  }), ...board.items!.map(({ at }) => at)]
}
function pull(map: RoomPlacement, by: Point, r: QuarterTurn = 0): RoomPlacement {
  const [x, y] = feet(map, r)[0]
  return dragged(map, [x + by[0], y + by[1]], { item: group[0], offset: [0, 0], group }, { r, raised: false, snap: false, footprints,
    stageHit: (at) => { const cell = mapCellAt(map, ...at); return cell && { cell, ground: at } } })
}

it.each([0, 1, 2, 3] as const)('keeps props and items apart as they were when dragged off the grid on a board turned %s times', (r) => {
  const map = room('quarter', [{ name: 'crate', x: 6, y: 5, order: 0 }, { name: 'crate', x: 11, y: 7, order: 1, offset: [5, 2] }])
  const before = feet(map, r)
  expect(feet(pull(map, [6, 4], r), r)).toEqual(before.map(([x, y]) => [x + 6, y + 4]))
})

it('moves a prop on the lowest row of a side room with the others', () => {
  const map = room('side', [{ name: 'crate', x: 5, y: 5, order: 0 }, { name: 'crate', x: 8, y: 11, order: 1 }])
  expect(pull(map, [5, 0]).props).toMatchObject([{ x: 5, y: 5, offset: [5, 0] }, { x: 8, y: 11, offset: [5, 0] }])
})

it('counts a prop to the cell its picture stands on', () => {
  const map = room('top-down', [{ name: 'crate', x: 5, y: 5, order: 0 }, { name: 'crate', x: 8, y: 8, order: 1, offset: [6, 0] }])
  expect(pull(map, [7, 0]).props).toMatchObject([{ x: 5, offset: [7, 0] }, { x: 9, offset: [-3, 0] }])
})
