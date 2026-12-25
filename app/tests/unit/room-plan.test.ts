import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editGameMap, readGameMap } from '../../src/main/maker/gameMap'
import { editRoomPlan, readRoomPlan } from '../../src/main/maker/plannedDrafts'
import { makePlannedRooms, sortPlannedRooms } from '../../src/main/maker/plannedRooms'
import { blankRoomLayout, editMapRoom, mapRooms } from '../../src/main/maker/roomEditor'
import { writeMapOutput } from '../../src/shared/maker/map'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { applyPlanDoor, applySketch, moveExits, nextSketchUse, planGoalState, sketchArea, sketchKey, sketchUse, type RoomPlan } from '../../src/shared/maker/roomPlan'
import { newRoomsProblem, type NewRoomsRequest, type PlannedDoor, type PlannedGoal, type PlannedSketch } from '../../src/shared/openRequest'
import type { GameEntry } from '../../src/shared/types'

vi.mock('electron', () => ({ app: { getPath: vi.fn(), getAppPath: () => '.' } }))

let game = ''
let entry: GameEntry
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-room-plan-'))
  entry = { id: 'g', path: game, name: '시계방', godotPath: null }
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\n\n[display]\nwindow/size/viewport_width=960\nwindow/size/viewport_height=540\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

const goal: PlannedGoal = { item: 'spring', name: '뛰는 태엽', count: 3, destination: '괘종시계 앞', action: '시계추가 흔들린다' }
// A floor along the bottom, a thin ledge and a thick block against the wall.
const sketch: PlannedSketch = { size: [96, 54], blocks: [[0, 48, 96, 6], [30, 30, 20, 3], [80, 20, 16, 28]] }
const drafts = join('.workbench', 'planned-drafts.json')
const ask = (rooms: NewRoomsRequest['rooms'], doors: PlannedDoor[] = []): NewRoomsRequest => ({ screen: 'new-rooms', folder: game, plan: { id: 'plan-1' }, rooms, doors })
const clock = (change: object = {}) => ({ piece: 'a', name: '시계방', goal, sketch, ...change })
const make = (request: NewRoomsRequest) => {
  const result = makePlannedRooms(entry, request)
  if ('problem' in result) throw new Error(result.problem)
  return result
}
const layout = (name: string) => mapRooms(game).find((room) => room.name === name)!.layout!
const blank = (view: 'side' | 'top-down' = 'side') => blankRoomLayout(game, { view, tileSize: 32, size: [30, 17] }, null)
const plan = (change: Partial<RoomPlan> = {}): RoomPlan => ({ piece: 'a', sketch, uses: {}, doors: [], items: {}, suggested: {}, ...change })
const apply = (map: RoomPlacement, from: RoomPlan) => {
  const result = applySketch(map, from, {})
  return { ...result, map: writeMapOutput(result.next, {}) as RoomPlacement }
}

describe('receiving', () => {
  it('keeps the goal and the sketch by the plan ids, and leaves the room blank until they are applied', () => {
    expect(make(ask([clock()]))).toEqual({ made: 1, doors: 0, notes: [] })
    expect(readRoomPlan(game, 'room')).toEqual({ piece: 'a', goal, sketch, uses: {}, doors: [], items: {}, suggested: {} })
    expect(layout('room').pass).toEqual(blank().pass)
    expect(JSON.parse(readFileSync(join(game, '.workbench/planned.json'), 'utf8'))).toEqual({ version: 1, plan: 'plan-1', rooms: { a: 'room' } })
    expect(readRoomPlan(game, 'other')).toBeNull()
  })

  it('writes nothing new for a plan without goals, sketches or conditions', () => {
    make(ask([{ piece: 'a', name: '하나' }, { piece: 'b', name: '둘' }], [{ a: 'a', b: 'b' }]))
    expect(existsSync(join(game, drafts))).toBe(false)
  })

  it('offers the item made from the aixel asset of the plan until one is tied', () => {
    const asset = '11111111-1111-4111-8111-111111111111'
    for (const name of ['coin', 'spring_gold']) {
      const dir = join(game, 'assets/characters', name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'item' }))
      writeFileSync(join(dir, `${name}.png`), '')
      if (name !== 'coin') writeFileSync(join(dir, '.workbench-registration'), JSON.stringify({ version: 1, source: { type: 'asset-tool', assetId: asset } }))
    }
    make(ask([clock({ goal: { ...goal, asset } })]))
    expect(readRoomPlan(game, 'room')).toMatchObject({ items: {}, suggested: { spring: 'spring_gold' } })
    expect(editRoomPlan(game, 'room', { item: { id: 'spring', asset: 'coin' } })).toMatchObject({ items: { spring: 'coin' }, suggested: {} })
    expect(editRoomPlan(game, 'room', { item: { id: 'spring', asset: null } })).toMatchObject({ items: {}, suggested: { spring: 'spring_gold' } })
  })

  it('sent again, compares only what changed and touches no room', () => {
    make(ask([clock()]))
    expect(sortPlannedRooms(entry, ask([clock()]))).toEqual({ problem: expect.stringContaining('지난번에 받은 것과 같습니다') })
    editMapRoom(game, 'room', (placement) => { placement.passEdits.push({ x: 4, y: 4, pass: 'block' }) })
    editRoomPlan(game, 'room', { item: { id: 'spring', asset: 'spring_gold' }, uses: { [sketchKey([30, 30, 20, 3])]: 'decor', [sketchKey([80, 20, 16, 28])]: 'platform' } })
    const files = () => ['placement.json', 'workbench-rooms.json'].map((name) => mapRooms(game).length && [join(game, 'art/make/room/05-map', name), join(game, name)].filter(existsSync).map((file) => readFileSync(file, 'utf8')))
    const before = [layout('room'), files(), readGameMap(game, [960, 540]).canUndo]
    const four = { ...goal, count: 4 }
    const moved: PlannedSketch = { ...sketch, blocks: [sketch.blocks[0], sketch.blocks[1]] }
    const again = ask([clock({ goal: four, sketch: moved })])
    expect(sortPlannedRooms(entry, again)).toMatchObject({ make: [], doors: [], changes: [
      { kind: 'goal', name: '시계방', before: { count: 3 }, after: { count: 4 } }, { kind: 'sketch', before: sketch, after: moved }] })
    expect(make(again)).toEqual({ made: 0, doors: 0, notes: [expect.stringContaining('방은 그대로입니다')] })
    expect([layout('room'), files(), readGameMap(game, [960, 540]).canUndo]).toEqual(before)
    // The link and the use of a shape that is still there stay.
    expect(readRoomPlan(game, 'room')).toMatchObject({ goal: four, sketch: moved, items: { spring: 'spring_gold' }, uses: { '30,30,20,3': 'decor' } })
    expect(readRoomPlan(game, 'room')!.uses).toEqual({ '30,30,20,3': 'decor' })
  })

  it('says when the plan took a goal back, and forgets it', () => {
    make(ask([clock()]))
    const without = ask([{ piece: 'a', name: '시계방' }])
    expect(sortPlannedRooms(entry, without)).toMatchObject({ changes: [{ kind: 'goal', before: goal, after: undefined }, { kind: 'sketch', after: undefined }] })
    make(without)
    expect(readRoomPlan(game, 'room')).toBeNull()
  })

  it('keeps a file it cannot read, and refuses another plan', () => {
    make(ask([clock()]))
    expect(sortPlannedRooms(entry, { ...ask([clock()]), plan: { id: 'other' } })).toEqual({ problem: expect.stringContaining('다른 기획') })
    writeFileSync(join(game, drafts), '{"version":2}')
    expect(makePlannedRooms(entry, ask([clock({ goal: undefined })]))).toEqual({ problem: expect.stringContaining('planned-drafts.json') })
    expect(readFileSync(join(game, drafts), 'utf8')).toBe('{"version":2}')
  })
})

describe('doors', () => {
  const rooms = [{ piece: 'a', name: '입구' }, { piece: 'b', name: '복도' }, { piece: 'c', name: '종탑' }]
  const need = { id: 'k', name: '녹슨 열쇠' }

  it('a new door takes its rule on the side it is entered from; a switch waits for its prop', () => {
    make(ask(rooms, [{ a: 'a', b: 'b', opens: 'key', need }, { a: 'b', b: 'c', opens: 'switch' }]))
    const opens = (name: string) => layout(name).exits.map((exit) => exit.opens)
    expect([opens('room'), opens('room_2'), opens('room_3')]).toEqual([['key'], [undefined, undefined], [undefined]])
    expect(readRoomPlan(game, 'room')).toMatchObject({ doors: [{ room: 'room_2', title: '복도', need, opens: 'key' }] })
    const entered = readRoomPlan(game, 'room_2')!
    expect(entered.doors).toEqual([{ room: 'room_3', title: '종탑', opens: 'switch' }])
    expect(readRoomPlan(game, 'room_3')).toBeNull()
    const next = applyPlanDoor(layout('room_2'), entered.doors[0])
    expect(next.exits.map((exit) => exit.opens)).toEqual([undefined, 'switch'])
    expect(applyPlanDoor(next, entered.doors[0])).toBe(next)
    // One step takes back the doors with their rules.
    expect(editGameMap(game, { kind: 'undo' }, [960, 540])).toMatchObject({ ok: true })
    expect(opens('room')).toEqual([])
  })

  it('a door that is there keeps the rule the person gave it', () => {
    make(ask(rooms, [{ a: 'a', b: 'b' }]))
    editGameMap(game, { kind: 'opens', room: 'room', exit: 'exit_1', opens: 'enemy-clear' }, [960, 540])
    const keyed = ask(rooms, [{ a: 'a', b: 'b', opens: 'key' }])
    expect(sortPlannedRooms(entry, keyed)).toMatchObject({ doors: [], joined: 1, changes: [{ kind: 'door', name: '입구', to: '복도', after: { opens: 'key' } }] })
    make(keyed)
    expect(layout('room').exits[0].opens).toBe('enemy-clear')
    expect(sortPlannedRooms(entry, ask(rooms, [{ a: 'a', b: 'b' }]))).toMatchObject({ changes: [{ kind: 'door', before: { opens: 'key' }, after: { a: 'a' } }] })
    expect(sortPlannedRooms(entry, ask(rooms, [{ a: 'b', b: 'a', opens: 'key' }]))).toMatchObject({ changes: [{ kind: 'door', name: '복도', to: '입구' }] })
  })
})

describe('the sketch in the room', () => {
  it('is stretched over the room, a thin shape in the air being a ledge', () => {
    const map = blank()
    expect(sketch.blocks.map((block) => sketchArea(map, sketch, block))).toEqual([[0, 15, 30, 2], [9, 9, 7, 1], [25, 6, 5, 9]])
    expect(sketch.blocks.map((block) => sketchUse(map, sketch, block, {}))).toEqual(['block', 'platform', 'block'])
    expect(sketchUse(blank('top-down'), sketch, sketch.blocks[1], { '30,30,20,3': 'platform' })).toBe('block')
    expect([nextSketchUse(map, 'block'), nextSketchUse(map, 'platform'), nextSketchUse(map, 'decor'), nextSketchUse(blank('top-down'), 'block')]).toEqual(['platform', 'decor', 'block', 'decor'])
  })

  it('paints the floor so it shows, with ledges to jump through', () => {
    const { map, changed, kept } = apply(blank(), plan())
    expect([changed, kept]).toEqual([7 + 45, 0])
    expect(map.pass[9]).toBe('.........=======.........#####')
    expect(map.pass[14]).toBe('.........................#####')
    expect(map.pass[15]).toBe('#'.repeat(30))
    expect(map.terrain[9][9]).toBe(map.terrain[16][0])
    expect(map.passEdits).toHaveLength(7)
  })

  it('leaves a decoration open and what the person changed or placed alone', () => {
    const map = blank()
    map.passEdits.push({ x: 9, y: 9, pass: 'walk' })
    map.exits.push({ id: 'exit_1', cell: [10, 9] })
    map.items = [{ asset: 'spring', at: [11 * 32 + 16, 10 * 32], order: 0 }]
    const result = apply(writeMapOutput(map, {}) as RoomPlacement, plan({ uses: { '80,20,16,28': 'decor' } }))
    expect([result.changed, result.kept]).toEqual([4, 3])
    expect(result.map.pass[9]).toBe('............====..............')
  })

  it('a newer sketch moves only the cells the older one made', () => {
    const first = apply(blank(), plan())
    const byHand = { ...first.map, passEdits: first.map.passEdits.map((edit) => edit.x === 9 ? { ...edit, pass: 'walk' as const } : edit) }
    const edited = writeMapOutput(byHand, {}) as RoomPlacement
    const higher: PlannedSketch = { ...sketch, blocks: [sketch.blocks[0], [30, 20, 20, 3]] }
    const second = apply(edited, plan({ sketch: higher, applied: first.applied }))
    expect(second.map.pass[6]).toBe('.........=======..............')
    expect(second.map.pass[9]).toBe('.'.repeat(30))
    expect(second.map.pass.slice(15)).toEqual(blank().pass.slice(15))
    // The whole sketch taken back leaves the room as it was made.
    const gone = apply(second.map, plan({ sketch: undefined, applied: second.applied }))
    expect(gone.map.pass).toEqual(blank().pass)
    // Drawn again, it leaves out the one cell the person opened by hand.
    expect(apply(gone.map, plan({ applied: gone.applied })).map.pass[9]).toBe('..........======.........#####')
  })

  it('only blocks the way in a room seen from above', () => {
    const map = blank('top-down')
    const result = apply(map, plan())
    expect(result.map.terrain).toEqual(map.terrain)
    expect(result.map.pass[9]).toBe('.........#######.........#####')
  })
})

describe('exits the sketch leaves off the floor', () => {
  // 기획판's own starter floor, higher than the ground of a blank room.
  const floor = (top: number, ...more: PlannedSketch['blocks']): PlannedSketch => ({ size: [96, 54], blocks: [[0, top, 96, 54 - top], ...more] })
  const rooms = [{ piece: 'a', name: '입구', sketch: floor(44) }, { piece: 'b', name: '복도' }]
  const moved = (map: RoomPlacement, from: RoomPlan) => {
    const { strays } = applySketch(map, from, {})
    return { ...apply(moveExits(map, strays), from), strays }
  }
  const withExits = (exits: RoomPlacement['exits'], map = blank()) => writeMapOutput({ ...map, exits }, {}) as RoomPlacement
  /** Stood on, and walked to from the side. */
  const usable = ({ pass, exits }: RoomPlacement) => exits.map(({ cell: [x, y] }) => pass[y + 1][x] === '#' && (pass[y][x - 1] === '.' || pass[y][x + 1] === '.'))

  it('offers the door made with the room the cell on the new floor, and keeps where it leads and how it opens', () => {
    make(ask(rooms, [{ a: 'a', b: 'b', opens: 'key' }]))
    const map = layout('room')
    const from = readRoomPlan(game, 'room')!
    expect(applySketch(map, from, {}).strays).toEqual([{ id: 'exit_1', cell: [29, 14], why: 'buried', to: [29, 13] }])
    // Left as it is unless the person asks.
    const left = apply(map, from)
    expect([left.map.exits, usable(left.map)]).toEqual([map.exits, [false]])
    const result = moved(map, from)
    expect(result.map.exits).toEqual([{ ...map.exits[0], cell: [29, 13] }])
    expect(map.exits[0]).toMatchObject({ cell: [29, 14], tall: true, opens: 'key', link: { room: 'room_2', exit: 'exit_1' } })
    expect(usable(result.map)).toEqual([true])
    expect(result.map.pass.slice(13)).toEqual(['.'.repeat(30), ...Array(3).fill('#'.repeat(30))])
    // Applied again there is nothing left; a room applied before without moving is still offered it.
    expect(apply(result.map, { ...from, applied: result.applied })).toMatchObject({ changed: 0, strays: [] })
    expect(moved(left.map, { ...from, applied: left.applied }).map).toEqual(result.map)
    // The room taken back is offered the same again.
    expect(moved(map, { ...from, applied: result.applied }).map).toEqual(result.map)
  })

  it('follows a floor that a newer plan raises, lowers or takes away', () => {
    const first = moved(withExits([{ id: 'exit_1', cell: [29, 14], tall: true }]), plan({ sketch: floor(44) }))
    const higher = moved(first.map, plan({ sketch: floor(30), applied: first.applied }))
    expect([higher.strays[0].why, higher.map.exits[0].cell, usable(higher.map)]).toEqual(['buried', [29, 8], [true]])
    const lower = moved(higher.map, plan({ sketch: floor(44), applied: higher.applied }))
    expect(lower.strays[0].why).toBe('hanging')
    expect([lower.map.exits, lower.map.pass, lower.map.terrain]).toEqual([first.map.exits, first.map.pass, first.map.terrain])
    const gone = moved(lower.map, plan({ sketch: undefined, applied: lower.applied }))
    expect([gone.map.exits[0].cell, gone.map.pass]).toEqual([[29, 14], blank().pass])
  })

  it('leaves alone an exit that can still be used, and rooms not seen from the side', () => {
    const strays = (map: RoomPlacement, from = plan()) => applySketch(map, from, {}).strays
    // On the floor, in a one-cell wall with the way open beside it, and reached by a way the person opened.
    expect(strays(withExits([{ id: 'exit_1', cell: [0, 14] }]))).toEqual([])
    expect(strays(withExits([{ id: 'exit_1', cell: [29, 14] }]), plan({ sketch: { size: [96, 54], blocks: [[93, 20, 3, 28]] } }))).toEqual([])
    const opened = blank()
    opened.passEdits.push({ x: 28, y: 14, pass: 'walk' })
    expect(strays(withExits([{ id: 'exit_1', cell: [29, 14] }], opened))).toEqual([])
    expect(strays({ ...blank('top-down'), exits: [{ id: 'exit_1', cell: [29, 14] }] })).toEqual([])
  })

  it('finds no cell where another exit, an item or a prop is, or none is open', () => {
    const to = (map: RoomPlacement, sketch = floor(44)) => applySketch(map, plan({ sketch }), {}).strays.map((stray) => stray.to)
    const door = { id: 'exit_1', cell: [29, 14] as [number, number] }
    expect(to(withExits([door, { id: 'exit_2', cell: [29, 13] }]))).toEqual([null])
    expect(to({ ...withExits([door]), items: [{ asset: 'spring', at: [29 * 32 + 16, 14 * 32], order: 0 }] })).toEqual([null])
    expect(to({ ...withExits([door]), props: [{ name: 'box', x: 29, y: 13 }] } as RoomPlacement)).toEqual([null])
    expect(to(withExits([door]), floor(0))).toEqual([null])
  })
})

it('tells a goal of the room from the plan', () => {
  const area: [number, number, number, number] = [0, 0, 1, 1]
  expect([planGoalState(undefined, goal, undefined), planGoalState({ item: 'x', count: 3, area }, goal, undefined), planGoalState({ item: 'x', count: 3, area }, goal, 'y'), planGoalState({ item: 'x', count: 2, area }, goal, 'x')])
    .toEqual(['missing', 'same', 'different', 'different'])
})

it.each([
  [{ rooms: [clock({ goal: { ...goal, count: 0 } })] }, '목표'],
  [{ rooms: [clock({ goal: { ...goal, destination: 1 } })] }, '목표'],
  [{ rooms: [clock({ sketch: { size: [96, 54], blocks: [] } })] }, '방 그림'],
  [{ rooms: [clock({ sketch: { size: [96, 54], blocks: [[90, 0, 10, 1]] } })] }, '방 그림'],
  [{ rooms: [clock({ sketch: { size: [96, 54], blocks: [[0, 0, 0.5, 1]] } })] }, '방 그림'],
  [{ rooms: [clock(), { piece: 'b', name: '나' }], doors: [{ a: 'a', b: 'b', opens: 'magic' }] }, '조건'],
  [{ rooms: [clock(), { piece: 'b', name: '나' }], doors: [{ a: 'a', b: 'b', need: { id: '' } }] }, '조건']
])('refuses a goal, sketch or condition it cannot read: %j', (change, reason) => {
  expect(newRoomsProblem({ ...ask([clock({ goal: { ...goal, destination: '', action: '', asset: 'aixel-1' } })]) })).toBeNull()
  expect(newRoomsProblem({ ...ask([clock()]), ...change })).toContain(reason)
})
