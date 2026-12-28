import { expect, it } from 'vitest'
import { compareFlips, faceProps, pendingFlips } from '../../src/renderer/assets/maker/propFlip'
import { propBlock } from '../../src/renderer/assets/maker/RoomPropBlocks'
import { shiftGroup } from '../../src/renderer/assets/maker/roomEdits'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { writeMapOutput, type MapProp } from '../../src/shared/maker/map'
import { quarterViewCell } from '../../src/shared/maker/quarterBoxWalls'
import { roomSprites, samePreviewProps, type RoomPropImage } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'
import { turnedRoom } from '../../src/shared/maker/roomTurn'

const bench: RoomPropImage = { image: roomImage(192, 169), anchor: [95, 157], footprint: [4, 1] }
const box: RoomPropImage = { ...bench, displayName: '빨간 상자', footprint: [1, 1] }
const room = { props: { bench, box }, wallSets: {} }
const sizes = { bench: bench.footprint, box: box.footprint }
const old: MapProp = { name: 'bench', x: 15, y: 17, facing: 'left' }
function layout(...props: MapProp[]) {
  const map = blankRoom({ view: 'quarter', tileSize: 64, size: [30, 30] }, {}, null)
  return writeMapOutput({ ...map, props }, sizes)
}

it('keeps the original passage until confirmed, and checks a kept placement again after moving', () => {
  const map = layout(old, { name: 'box', x: 16, y: 19 })
  expect(pendingFlips(map, room.props)).toEqual([0])
  const check = compareFlips(map, [0], room)
  expect(check.warning).toContain('빨간 상자')
  expect([...check.overlaps.values()]).toEqual([[16, 19]])
  expect(check.blocked).toBe(2)
  expect(map.pass[17].slice(15, 19)).toBe('####')
  const kept = layout({ ...old, swapFootprint: false })
  expect(pendingFlips(kept, room.props)).toEqual([])
  expect(kept.pass).toEqual(layout(old).pass)
  const moved = shiftGroup(kept, [{ kind: 'prop', index: 0 }], [1, 0])
  expect(pendingFlips(moved, room.props)).toEqual([0])
})

it('matches the picture, rotated guide and passage, and reversing the flip restores the origin', () => {
  const before = layout({ ...old, facing: 'right' })
  const next = faceProps(before, layout(old), room.props)!
  expect(next.props[0]).toEqual({ ...old, x: 16, y: 16, swapFootprint: true })
  expect(faceProps(next, { ...next, props: [{ ...next.props[0], facing: 'right' }] }, room.props)?.props).toEqual(before.props)
  const map = writeMapOutput(next, sizes)
  expect(roomSprites(map, room.props)[0]).toMatchObject({ x: 815, y: 435, at: [912, 592] })
  expect(pendingFlips(map, room.props)).toEqual([])
  for (const r of [0, 1, 2, 3] as const) {
    const view = turnedRoom(map, r, {}, room.props)
    const cells = propBlock(view, view.props[0], bench).cells
    const expected = [16, 17, 18, 19].map(y => quarterViewCell([16, y], map.size, r))
    expect(new Set(cells)).toEqual(new Set(expected))
    for (const [x, y] of cells) expect(view.pass[y][x]).toBe('#')
  }
})

it('warns only when previously reachable ground is cut off from a start or entrance', () => {
  const map = layout(old)
  map.exits = [{ id: 'west', cell: [1, 19] }, { id: 'east', cell: [27, 19] }]
  expect(compareFlips(map, [0], room).warning).toBe('')
  for (let y = 0; y < 30; y++) {
    if (y !== 19) map.passEdits.push({ x: 16, y, pass: 'block' })
  }
  const cut = writeMapOutput(map, sizes)
  expect(compareFlips(cut, [0], room).warning).toContain('출입구에서')
  cut.actors.push({ asset: '@hero', tag: 'player', at: [960, 80], scale: 1, order: 0 })
  expect(compareFlips(cut, [0], room).warning).toContain('주인공 시작점에서')
  cut.passEdits.push({ x: 16, y: 19, pass: 'walk' })
  expect(compareFlips(writeMapOutput(cut, sizes), [0], room).warning).toBe('')
})

it('refuses an overhang and leaves other views, squares and mirrored collision areas alone', () => {
  const edge = layout({ ...old, y: 0 })
  expect(compareFlips(edge, [0], room).problem).toContain('방 밖')
  expect(faceProps(layout({ ...old, y: 0, facing: 'right' }), edge, room.props)).toBeNull()
  const map = layout({ ...old, name: 'box' }, { ...old, blockBy: 'collision' })
  expect(pendingFlips(map, room.props)).toEqual([])
  for (const view of ['top-down', 'side'] as const) {
    const next = { ...layout(old), view }
    expect(faceProps(layout({ ...old, facing: 'right' }), next, room.props)).toBe(next)
    expect(pendingFlips(next, room.props)).toEqual([])
  }
})

it('does not reuse the picture of the original cells when the flip keeps the origin', () => {
  const two = { ...bench, footprint: [2, 1] as [number, number] }
  const before = layout({ ...old, facing: 'right' })
  const next = faceProps(before, layout(old), { bench: two })!
  expect(next.props[0]).toEqual({ ...old, swapFootprint: true })
  expect(samePreviewProps([old], next.props)).toBe(false)
  expect(samePreviewProps([old], [{ ...old, swapFootprint: false }])).toBe(true)
})

it('warns about a covered pickup but not about props that can be walked on', () => {
  const rug: MapProp = { name: 'box', x: 16, y: 17, pass: 'walk' }
  const map = layout(rug, old)
  expect(compareFlips(map, [1], room).warning).toBe('')
  map.items = [{ asset: 'key', at: [896, 560], order: 0 }]
  const covered = compareFlips(map, [1], room)
  expect(covered.next.props[1]).toMatchObject({ x: 16, y: 16 })
  expect(covered.warning).toBe('아이템과 겹칩니다.')
  expect([...covered.overlaps.values()]).toEqual([[16, 18]])
  map.items[0].pickup = false
  expect(compareFlips(map, [1], room).warning).toBe('')
  const flat = layout({ ...old, pass: 'walk' })
  flat.actors = [{ asset: '@hero', tag: 'player', at: [896, 560], scale: 1, order: 0 }]
  expect(compareFlips(flat, [0], room).warning).toBe('')
})
