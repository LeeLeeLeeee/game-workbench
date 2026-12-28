import { expect, it } from 'vitest'
import { roomJumps } from '../../src/renderer/assets/maker/roomJumps'
import { escapeWidth, roomPaths } from '../../src/renderer/assets/maker/roomPaths'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { writeMapOutput } from '../../src/shared/maker/map'
import { roomCellFoot, type RoomPlacement } from '../../src/shared/maker/room'
import { actorShadowWidth } from '../../src/shared/maker/roomFootShadow'
import { roomImage } from '../../src/shared/maker/roomGround'

function room(pass: string[], view: RoomPlacement['view'] = 'top-down') {
  const map = blankRoom({ view, tileSize: 16, size: [pass[0].length, pass.length] }, {}, null)
  map.pass = pass
  map.actors.push({ asset: 'hero', tag: 'player', at: roomCellFoot(map, [0, 0]), order: 0, scale: 1 })
  return map
}

it('routes around all eleven columns and measures the lane below the tenth row', () => {
  const map = room(Array(11).fill('.'.repeat(15)), 'quarter')
  map.props = [{ name: 'post', x: 2, y: 0, pass: 'block' }]
  map.exits = [{ id: 'east', cell: [14, 0] }]
  const { pass } = writeMapOutput(map, { post: [11, 10] })
  const paths = roomPaths({ ...map, pass }, 18)
  expect(paths?.lines[0]).toContainEqual([11, 10])
  expect(paths?.narrow).toContainEqual([11, 10])
  expect(paths?.narrow).not.toContainEqual([11, 9])
})

it('shares the trunk to a locked door and the first reachable part of a goal, then follows a blocked brush stroke', () => {
  const map = room(['.....', '##.##', '##..#'])
  map.exits = [{ id: 'east', cell: [4, 0], opens: 'key' }]
  map.goal = { item: null, count: 0, area: [1, 2, 3, 1] }
  const before = structuredClone(map)
  const walk = roomPaths(map, 18)!
  expect(map).toEqual(before)
  expect(walk.lines).toEqual([[[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], [[2, 0], [2, 1], [2, 2]]])
  expect(walk.targets[0]).toMatchObject({ key: true, blocked: false })
  expect(walk.narrow).toContainEqual([2, 1])
  expect(roomPaths(map, 16)?.narrow).toEqual([])
  map.pass[1] = '#####'
  expect(roomPaths(map, 18)?.targets.map(t => t.blocked)).toEqual([false, true])
})

it('keeps to a straight way off the walls and never leads over a hazard', () => {
  const map = room(Array(7).fill('.......'))
  map.pass[0] = '#####.#'
  map.actors[0].at = roomCellFoot(map, [1, 5])
  map.exits = [{ id: 'north', cell: [5, 0] }]
  const line = roomPaths(map, 12)!.lines[0]
  expect(line).toHaveLength(10)
  expect(line.slice(1, -1).filter(([, y]) => y === 1)).toEqual([[5, 1]])
  expect(line.slice(2).filter(([x, y], i) => x - line[i + 1][0] !== line[i + 1][0] - line[i][0] || y - line[i + 1][1] !== line[i + 1][1] - line[i][1])).toHaveLength(1)
  map.pass[3] = '!!!!!!!'
  expect(roomPaths(map, 12)?.targets[0].blocked).toBe(true)
})

it('jumps with the feet over the edge, late, low under a ceiling, and steps off onto a top below', () => {
  const far = room(['...........', '...........', '...........', '...........', '###.....###'], 'side')
  expect(roomJumps(far, {})?.ledges.at(-1)?.reached).toBe(false)
  expect(roomJumps(far, { jump: { lateMs: 200 } })?.ledges.at(-1)?.reached).toBe(true)
  const under = room(['.......', '..===..', '.......', '.......', '#######'], 'side')
  under.actors[0].at = [56, 16]
  expect(roomJumps(under, {})?.ledges.every(ledge => ledge.reached)).toBe(true)
})

it('takes the scaled shadow at the feet, leaving a wide hat out', () => {
  const image = roomImage(64, 32)
  image.data.fill(255, 0, 64 * 4)
  image.data.fill(255, -10 * 4)
  expect(actorShadowWidth(image, 1.5)).toBe(18)
})

it('uses an entrance without a hero, and only flat quarter rooms allow diagonal shortcuts', () => {
  const map = room(['.#', '#.'], 'quarter')
  map.actors = []
  expect(roomPaths(map, 16)).toBeNull()
  map.exits = [{ id: 'in', cell: [0, 0] }, { id: 'out', cell: [1, 1] }]
  expect(roomPaths(map, 16)?.targets[1].blocked).toBe(false)
  expect(roomPaths({ ...map, view: 'top-down' }, 16)?.targets[1].blocked).toBe(true)
})

it('respects the stair axis for paths and the wider escape side', () => {
  const map: RoomPlacement = { ...room(['.....'], 'quarter'), version: 3,
    heightStep: 8, heights: ['11000'], stairs: [], heightFaces: 'rock' }
  map.exits = [{ id: 'east', cell: [4, 0] }]
  const at = roomCellFoot(map, [1, 0])
  expect(roomPaths(map, 12)?.targets[0].blocked).toBe(true)
  expect(escapeWidth(map, at)).toMatchObject({ dir: -1, cells: 1.5 })
  map.stairs.push({ cell: [2, 0], up: 'W' })
  expect(roomPaths(map, 12)?.targets[0].blocked).toBe(false)
  expect(escapeWidth(map, at)).toMatchObject({ dir: 1, cells: 3.5 })
})

it('chains jumps from the intermediate step and keeps the higher one out of reach without it', () => {
  const map = room(['........', '......##', '......##', '...#####', '...#####', '########'], 'side')
  expect(roomJumps(map, {})?.arcs).toHaveLength(2)
  expect(roomJumps(map, { jump: { cells: 1 } })?.arcs).toHaveLength(0)
  map.pass[3] = map.pass[4] = '......##'
  expect(roomJumps(map, {})?.ledges[0].reached).toBe(false)
})

it('checks distance, one-way platforms and headroom with the current speed', () => {
  const map = room(['.......', '.......', '##...=='], 'side')
  expect(roomJumps(map, {})?.ledges[1].reached).toBe(true)
  expect(roomJumps(map, { speed: 32 })?.ledges[1].reached).toBe(false)
  map.pass[0] = '#######'
  map.actors[0].at = [8, 32]
  expect(roomJumps(map, {})?.ledges.at(-1)?.reached).toBe(false)
})

it('can walk down under a low ceiling and stops the ruler at a drop', () => {
  const map = room(['#####', '.....', '##...', '#####'], 'side')
  map.actors[0].at = [8, 32]
  expect(roomJumps(map, {})?.ledges.at(-1)?.reached).toBe(true)
  expect(escapeWidth(map, [12, 32])).toMatchObject({ dir: 1, cells: 1.25 })
})

it('jumps from beside a solid overhang instead of hitting the underside', () => {
  const map = room(['.......', '....###', '.....##', '#######'], 'side')
  expect(roomJumps(map, {})?.ledges[0].reached).toBe(true)
})
