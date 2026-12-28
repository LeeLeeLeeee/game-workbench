// W214: a room's goal (gather and reach) and items placed as decorations.
import { describe, expect, it } from 'vitest'
import { mergeRoomDraft } from '../../src/main/maker/roomDraftMerge'
import { unmarkedExits } from '../../src/renderer/assets/maker/roomEdits'
import { blockedCampfire, blockedGoal, roomReach, unsafeEntries } from '../../src/renderer/assets/maker/roomReach'
import { pullRoom } from '../../src/renderer/assets/maker/RoomEdgePull'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { writeMapOutput, isRoomGoal, mapCellPosition, readMapOutput, roomItemNames, type RoomGoal } from '../../src/shared/maker/map'
import type { RoomPropLayer } from '../../src/shared/maker/propLayers'
import { roomSceneLayout, roomSprites, type RoomPlacement, type RoomSnapshot } from '../../src/shared/maker/room'
import { areaCorners, goalArea, goalItemCount, goalProblems, goalPropIndex, withItemUse, withRoomGoal } from '../../src/shared/maker/roomGoal'
import { turnedRoom } from '../../src/shared/maker/roomTurn'
import { roomChanges } from '../../src/shared/maker/roomVersions'

const goal: RoomGoal = { item: 'gear', count: 3, area: [14, 8, 3, 2] }
const gear = (x: number, order: number) => ({ asset: 'gear', at: [x, 160] as [number, number], order })
function room(extra: Partial<RoomPlacement> = {}, view: 'side' | 'quarter' = 'side'): RoomPlacement {
  return { ...blankRoom({ view, size: [20, 12], tileSize: 16 }, {}, 'right'), items: [gear(40, 0), gear(60, 1), gear(80, 2)], ...extra } as RoomPlacement
}
const picture = (width: number, height = 16) => ({ width, height, data: new Uint8Array(width * height * 4) })
const motion: RoomPropLayer = { sheet: picture(32), cellWidth: 16, cellHeight: 16, columns: 2, durations: [100, 100], x: 0, y: 0, blend: 'normal', once: true }
const pictures = {
  props: { clock: { image: picture(16), anchor: [8, 16], footprint: [1, 1], goalMotion: motion }, poster: { image: picture(16), anchor: [8, 16], footprint: [1, 1] } },
  items: { gear: { image: picture(16), anchor: [8, 16], layers: [motion] } }
} as unknown as Pick<RoomSnapshot, 'props' | 'items'>

it('only offers to open a prop if it gives access to the goal', () => {
  const footprints = { clock: [2, 1] as [number, number] }
  const at = { ...goal, area: [15, 8, 1, 1] as RoomGoal['area'] }
  const map = writeMapOutput(room({ goal: at, props: [{ name: 'clock', x: 14, y: 8, order: 5 }] }, 'quarter'), footprints)
  const check = (next: RoomPlacement) => blockedGoal(next, roomReach(next, null), footprints)
  expect(check(map)?.index).toBe(0)
  expect(map.pass[8][15]).toBe('#')
  expect(check({ ...map, goal })).toBeNull()
  const closed = writeMapOutput({ ...map, passEdits: [{ x: 15, y: 8, pass: 'block' }] }, footprints)
  expect(check(closed)?.index).toBe(-1)
  const cutOff = writeMapOutput({ ...map, props: [], exits: [{ id: 'start', cell: [0, 8] }],
    passEdits: Array.from({ length: 12 }, (_, y) => ({ x: 10, y, pass: 'block' as const })) }, footprints)
  expect(check(cutOff)?.index).toBe(-1)
})

describe('what map.json may hold', () => {
  it.each<[string, unknown, boolean]>([
    ['hold the finished room', { ...goal, showMs: 10000 }, true],
    ['too long', { ...goal, showMs: 10001 }, false],
    ['no wait omits showMs', { ...goal, showMs: 0 }, false],
    ['motion boundary', { ...goal, prop: 0, hide: true, hideMs: 200 }, true],
    ['without hiding', { ...goal, prop: 0, hideMs: 200 }, false],
    ['without a prop', { ...goal, hide: true, hideMs: 200 }, false],
    ['state picture', { ...goal, prop: 0, state: 'open', hide: true, hideMs: 200 }, false],
    ['zero duration', { ...goal, prop: 0, hide: true, hideMs: 0 }, false],
    ['fractional ms', { ...goal, prop: 0, hide: true, hideMs: 1.5 }, false],
    ['reach only', { ...goal, item: null, count: 0, prop: 0, state: 'flipped', hide: true, effect: 'star' }, true],
    ['no item but a count', { ...goal, item: null }, false],
    ['nothing to collect but a sound', { ...goal, item: null, count: 0, collectedSound: { sound: 'ok', volume: 80 } }, false],
    ['state without a prop', { ...goal, state: 'open' }, false],
    ['unsafe effect', { ...goal, effect: '../x' }, false],
    ['the least', goal, true], ['a prop and a sound', { ...goal, prop: 0, sound: 'sound-2' }, true],
    ['a sound for the last one', { ...goal, collectedSound: { sound: 'all-in', volume: 0 } }, true],
    ['a sound for the last one without a volume', { ...goal, collectedSound: { sound: 'all-in' } }, false],
    ['a sound for the last one by its name only', { ...goal, collectedSound: 'all-in' }, false],
    ['999', { ...goal, count: 999 }, true], ['the whole room', { ...goal, area: [0, 0, 20, 12] }, true],
    ['none', { ...goal, count: 0 }, false], ['1000', { ...goal, count: 1000 }, false], ['half', { ...goal, count: 1.5 }, false],
    ['past the edge', { ...goal, area: [18, 8, 3, 2] }, false], ['no width', { ...goal, area: [1, 1, 0, 1] }, false],
    ['no place', { item: 'gear', count: 3 }, false], ['an odd prop', { ...goal, prop: -1 }, false], ['an odd sound', { ...goal, sound: '../x' }, false],
    ['no item', { ...goal, item: undefined }, false]
  ])('%s', (_, value, ok) => expect(isRoomGoal(value, [20, 12])).toBe(ok))

  it('reads the goal and the item settings, and refuses any other value of them', () => {
    const { pass } = room()
    const read = (extra: object) => readMapOutput({ ...room(), pass, ground: { file: 'map-ground.png', size: [320, 192] }, ...extra },
      { size: [20, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' })
    expect(read({})).not.toBeNull()
    const exit = { id: 'out', cell: [11, 9], end: true, markerEffect: 'glow', arrival: { effect: 'star', hide: true } }
    expect(read({ exits: [exit] })).toMatchObject({ exits: [exit] })
    expect(read({ exits: [{ ...exit, markerEffect: '../x' }] })).toBeNull()
    expect(read({ exits: [{ ...exit, arrival: { hide: 'true' } }] })).toBeNull()
    expect(read({ goal, items: [{ ...gear(40, 0), pickup: false, still: true }] })).toMatchObject({ goal, items: [{ pickup: false, still: true }] })
    expect(read({ goal: { ...goal, count: 0 } })).toBeNull()
    expect(read({ items: [{ ...gear(40, 0), pickup: true }] })).toBeNull()
    expect(read({ items: [{ ...gear(40, 0), still: false }] })).toBeNull()
  })

  it('leaves a room without a goal as it was', () => {
    expect(roomSceneLayout(room())).not.toContain('goal')
    expect(roomSceneLayout(room({ goal }))).toContain('"goal"')
    expect([...roomItemNames({ goal: { ...goal, item: null, count: 0 } })]).toEqual([])
    expect([...roomItemNames({ goal })]).toEqual(['gear'])
  })
})

describe('the sounds of the room', () => {
  const sounds = { ambience: { sound: 'rain', volume: 30 }, pickupSound: { sound: 'coin', volume: 80 } }
  const collectedSound = { sound: 'all-in', volume: 70 }

  it.each(['ambience', 'pickupSound'] as const)('reads %s and refuses any other value of it', (field) => {
    const read = (value: unknown) => readMapOutput({ ...room(), ground: { file: 'map-ground.png', size: [320, 192] }, [field]: value },
      { size: [20, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' })
    expect(read(undefined)).not.toBeNull()
    for (const volume of [0, 100]) expect(read({ sound: 'rain', volume })).toMatchObject({ [field]: { sound: 'rain', volume } })
    for (const value of [null, 'rain', {}, { sound: 'rain' }, { sound: '../x', volume: 30 }, { sound: 'rain', volume: 101 }, { sound: 'rain', volume: 1.5 }]) {
      expect(read(value), JSON.stringify(value)).toBeNull()
    }
  })

  it('stay when the goal is set again, the edge is pulled and the room is turned', () => {
    const start = withRoomGoal(room(sounds, 'quarter'), { ...goal, collectedSound, showMs: 2000 })
    expect(start.goal?.showMs).toBe(2000)
    expect(withRoomGoal(start, goal).goal).not.toHaveProperty('showMs')
    expect(start).toMatchObject({ ...sounds, goal: { ...goal, collectedSound } })
    expect(withRoomGoal(start, goal).goal).not.toHaveProperty('collectedSound')
    expect(pullRoom(start, { side: 'right', cells: 2 }, {}, {}).placement).toMatchObject({ ...sounds, goal: { collectedSound } })
    expect(turnedRoom(start, 1, {}, {})).toMatchObject({ ...sounds, goal: { collectedSound } })
  })

  it('are among the changes of a version', () => {
    expect(roomChanges(room(), room(sounds))).toEqual([expect.objectContaining({ kind: '방 설정', count: 1 })])
    expect(roomChanges(room({ goal }), room({ goal: { ...goal, collectedSound } }))).toEqual([expect.objectContaining({ kind: '목표', count: 1 })])
  })

  it('are taken out by a kept draft, and asked about when both sides changed them', () => {
    const base = room({ ...sounds, goal: { ...goal, collectedSound } })
    const cleared = room({ goal })
    const { next, conflicts } = mergeRoomDraft(base, { ...base, seed: base.seed + 1 }, cleared, [], () => undefined)
    expect(conflicts).toEqual([])
    expect([next.ambience, next.pickupSound, next.goal]).toEqual([undefined, undefined, goal])

    const louder = { sound: 'rain', volume: 90 }
    const both = (choose: 'saved' | 'mine' | undefined) => mergeRoomDraft(base, { ...base, ambience: louder }, { ...base, ambience: undefined }, [], () => choose)
    expect(both(undefined).conflicts).toEqual([{ kind: 'placement', id: 'ambience', name: '환경음', saved: 'rain · 음량 90', mine: '빠짐' }])
    expect(both('saved').next.ambience).toEqual(louder)
    expect(both('mine').next).not.toHaveProperty('ambience')

    const pickupSound = { sound: 'coin', volume: 60 }
    expect(mergeRoomDraft(base, { ...base, pickupSound: { ...pickupSound, rising: true } }, { ...base, pickupSound }, [], () => undefined).conflicts)
      .toEqual([{ kind: 'placement', id: 'pickupSound', name: '줍는 소리', saved: 'coin · 음량 60 · 주울수록 음 높이기', mine: 'coin · 음량 60' }])
  })
})

describe('counting and notes', () => {
  it('counts what can be gathered: no key, no decoration, and what chests and doors give', () => {
    const items = [gear(1, 0), { ...gear(2, 1), role: 'key' as const }, { ...gear(3, 2), pickup: false as const }, { ...gear(4, 3), still: true as const }]
    const props = [{ name: 'box', x: 1, y: 1, change: { to: 'open' as const, drop: { asset: 'gear' } } }, { name: 'box', x: 2, y: 1, change: { to: 'open' as const, drop: { asset: 'gear', role: 'key' as const } } }]
    const exits = [{ id: 'exit_1', cell: [0, 9] as [number, number], reward: { asset: 'gear' } }]
    expect(goalItemCount({ items, props: [], exits: [] }, 'gear')).toBe(2)
    expect(goalItemCount({ items, props, exits: exits as RoomPlacement['exits'] }, 'gear')).toBe(4)
  })

  it('says what is missing in words', () => {
    const at = (extra: Partial<RoomPlacement>, more: Partial<RoomGoal> = {}, sounds?: string[]) =>
      goalProblems(room({ props: [{ name: 'clock', x: 3, y: 9 }, { name: 'poster', x: 5, y: 9 }], ...extra }), { ...goal, ...more }, pictures, sounds)
    expect(at({}, { prop: 0, sound: 'ding' }, ['ding'])).toEqual([])
    expect(at({ items: [gear(1, 0), gear(2, 1)] })).toEqual(['목표는 3개인데 방에는 2개만 있어요'])
    expect(at({}, { prop: 1 })).toEqual(['고른 소품에 재생할 동작이 없어요'])
    expect(at({}, { prop: 9 })).toEqual(['움직일 소품이 방에 없어요'])
    expect(at({}, { sound: 'ding' }, [])).toEqual(['고른 소리가 게임에 없어요'])
    expect(at({}, { collectedSound: { sound: 'all-in', volume: 70 } }, ['ding'])).toEqual(['다 모았을 때 낼 소리가 게임에 없어요'])
    expect(at({}, { collectedSound: { sound: 'ding', volume: 70 } }, ['ding'])).toEqual([])
    // Sounds not read yet are not missing.
    expect(at({}, { sound: 'ding' })).toEqual([])
    const pass = room().pass.map((row, y) => y >= 10 ? '#'.repeat(row.length) : row)
    expect(at({ pass }, { area: [2, 10, 3, 1] })[0]).toContain('모두 막힌 칸')
    expect(at({ pass }, { area: [2, 9, 3, 2] })).toEqual([])
  })

  it('takes an area from any two corners', () => {
    expect([goalArea([5, 6], [3, 9]), goalArea([4, 4], [4, 4])]).toEqual([[3, 6, 3, 4], [4, 4, 1, 1]])
  })
})

it.each(['side', 'top-down', 'quarter'] as const)('draws a %s area around the cells it holds', (view) => {
  const map = { view, size: [20, 12] as [number, number], tileSize: 16 }
  const [left, top] = mapCellPosition(map, 4, 5)
  expect(areaCorners(map, [4, 5, 1, 1])).toEqual(view === 'quarter'
    ? [[left + 8, top], [left + 16, top + 4], [left + 8, top + 8], [left, top + 4]] : [[left, top], [left + 16, top], [left + 16, top + 16], [left, top + 16]])
})

describe('the prop that moves', () => {
  it('keeps naming the same prop after another one is removed', () => {
    const before = room({ props: [{ name: 'poster', x: 1, y: 9 }, { name: 'clock', x: 3, y: 9 }] })
    const after = withRoomGoal(before, { ...goal, prop: 1 })
    expect(after.props.map(({ order }) => order)).toEqual([0, 1])
    expect(after.props[goalPropIndex(after.props.slice(1), 1) + 1].name).toBe('clock')
    // Nothing is written on the props of a goal without one.
    expect(withRoomGoal(before, goal).props).toBe(before.props)
  })

  it('follows a prop both sides added when a kept draft is put back', () => {
    const base = room({ props: [], nextOrder: 3 })
    const draft = withRoomGoal({ ...base, props: [{ name: 'clock', x: 3, y: 9, order: 3 }], nextOrder: 4 }, { ...goal, prop: 3 })
    const current = { ...base, props: [{ name: 'poster', x: 8, y: 9, order: 3 }], nextOrder: 4 }
    const { next: placement } = mergeRoomDraft(base, current, draft, [], () => undefined)
    expect(placement.props[goalPropIndex(placement.props, placement.goal?.prop)].name).toBe('clock')
  })
})

describe('changing the room around a goal', () => {
  it('moves, shortens and drops the place with the edge', () => {
    const pull = (side: 'left' | 'right', cells: number) => pullRoom(room({ goal }), { side, cells }, {}, {})
    expect(pull('left', 2).placement.goal?.area).toEqual([16, 8, 3, 2])
    expect(pull('right', -5).placement.goal?.area).toEqual([14, 8, 1, 2])
    const gone = pull('right', -6)
    expect([gone.placement.goal, gone.asks, gone.cut.some(({ kind }) => kind === '목표')]).toEqual([undefined, true, true])
  })

  it('turns the place with the room and back', () => {
    const start = room({ goal }, 'quarter')
    let turned = start
    for (let i = 0; i < 4; i++) {
      turned = turnedRoom(turned, 1, {}, {})
      expect(isRoomGoal(turned.goal, turned.size)).toBe(true)
    }
    expect(turned.goal).toEqual(goal)
  })

  it('names the goal among the changes of a version', () => {
    expect(roomChanges(room(), room({ goal }))).toEqual([expect.objectContaining({ kind: '목표', count: 1 })])
  })
})

describe('decorations', () => {
  it('sets the two halves on their own, for the picked items only', () => {
    const placed = room({ items: [gear(1, 0), { ...gear(2, 1), role: 'key' }, gear(3, 2)] })
    const decor = withItemUse(placed, [0, 1], { pickup: false, still: true })
    expect(decor.items).toEqual([{ ...gear(1, 0), pickup: false, still: true }, { ...gear(2, 1), pickup: false, still: true }, gear(3, 2)])
    // A fire keeps burning but is not picked up.
    expect(withItemUse(decor, [0], { still: false }).items?.[0]).toEqual({ ...gear(1, 0), pickup: false })
    expect(withItemUse(decor, [0, 1], { pickup: true, still: false }).items).toEqual([gear(1, 0), gear(2, 1), gear(3, 2)])
  })

  it('draws a still one in the same place without its cuts', () => {
    const [moving, still] = roomSprites(room({ items: [gear(40, 0), { ...gear(40, 1), still: true }] }), {}, {}, undefined, [], pictures.items)
      .filter(({ kind }) => kind === 'item')
    expect([!!moving.prop.layers, !!still.prop.layers]).toEqual([true, false])
    expect([still.x, still.y, still.width, still.height]).toEqual([moving.x, moving.y, moving.width, moving.height])
  })
})

describe('arriving at a door', () => {
  const clock = (x: number, order?: number) => ({ name: 'clock', x, y: 9, ...(order !== undefined && { order }) })
  const door = (more: object = {}): RoomPlacement['exits'] => [{ id: 'out', cell: [15, 9], end: true, ...more }]

  it('keeps the prop of an arrival when another window took its order', () => {
    const base = room({ props: [clock(3, 10)], exits: door(), nextOrder: 11 })
    const current = { ...base, props: [...base.props, clock(6, 11)], nextOrder: 12 }
    const draft = { ...base, props: [...base.props, clock(14, 11)], nextOrder: 12, exits: door({ arrival: { prop: 11, state: 'open' } }) }
    const { next, conflicts } = mergeRoomDraft(base, current, draft, [], () => undefined)
    expect(conflicts).toEqual([])
    expect(next.props[goalPropIndex(next.props, next.exits[0].arrival?.prop)]).toMatchObject({ x: 14 })
  })

  it('does not double props that had no order before the arrival was chosen', () => {
    const base = room({ props: [clock(3), clock(6)], exits: door() })
    const current = { ...base, props: [clock(4), clock(6)] }
    const draft = { ...base, props: [clock(3, 0), clock(6, 1)], exits: door({ arrival: { prop: 1 } }) }
    const { next, conflicts } = mergeRoomDraft(base, current, draft, [], () => undefined)
    expect(conflicts).toEqual([])
    expect(next.props.map(({ x, order }) => [x, order])).toEqual([[4, 0], [6, 1]])
  })

  it('tells two arrivals apart when both windows changed them', () => {
    const reach: RoomGoal = { item: null, count: 0, area: [14, 8, 3, 2] }
    const base = room({ exits: door() })
    const goals = mergeRoomDraft(base, { ...base, goal: { ...reach, hide: true } }, { ...base, goal: { ...reach, effect: 'burst' } }, [], () => undefined)
    expect(goals.conflicts).toMatchObject([{ saved: expect.stringMatching(/^모을 것 없음.*주인공 사라짐$/), mine: expect.stringMatching(/^모을 것 없음.*이펙트 burst$/) }])
    const doors = mergeRoomDraft(base, { ...base, exits: door({ arrival: { hide: true } }) }, { ...base, exits: door({ markerEffect: 'burst' }) }, [], () => undefined)
    expect(doors.conflicts).toMatchObject([{ saved: expect.stringContaining('도착 연출 주인공 사라짐'), mine: expect.stringContaining('바닥 이펙트 burst') }])
  })

  it('writes only a custom time for hiding inside an animated prop', () => {
    const timed = { ...goal, prop: 0, hide: true, hideMs: 200 } as const
    expect(withRoomGoal(room(), timed).goal).toEqual(timed)
    expect(withRoomGoal(room(), { ...timed, hideMs: 250 }).goal).not.toHaveProperty('hideMs')
  })

  it.each(['side', 'quarter', 'top-down'] as const)('recognizes outward edges in %s', view => {
    const exits = [[0, 9], [19, 9], [10, 0], [10, 11], [18, 9]].flatMap((cell, i) =>
      door({ id: 'door' + i, cell, end: undefined, link: { room: 'next', exit: 'in' } }))
    expect(unmarkedExits(room({ view, exits }), pictures)).toEqual(view === 'side' ? [2, 3, 4] : [4])
  })

  it('asks for a sign only at a way out nobody can see', () => {
    const wide = { props: { ...pictures.props, gate: { ...pictures.props.clock, footprint: [3, 1] } }, effects: {} } as unknown as RoomSnapshot
    const check = (extra: Partial<RoomPlacement>) => unmarkedExits(room({ exits: door(), ...extra }), wide)
    expect(check({})).toEqual([0])
    expect(check({ exits: door({ end: undefined }) })).toEqual([])
    expect(check({ exits: door({ end: undefined, link: { room: 'next', exit: 'in' } }) })).toEqual([0])
    expect(check({ props: [{ name: 'gate', x: 13, y: 9 }] })).toEqual([])
    expect(check({ props: [{ name: 'gate', x: 12, y: 9 }] })).toEqual([0])
    const walls = room().walls.map((row, y) => row.map((_, x) => y === 9 && (x === 14 || x === 16) ? 'stone' : null))
    expect(check({ walls })).toEqual([])
  })
})

it('checks a campfire after painting, skipping traps, doors and unreachable neighbours', () => {
  const map = room({ view: 'top-down', rest: [40, 24], pass: ['##.##', '#.#.#', '##!##'],
    exits: [{ id: 'gate', cell: [2, 0], opens: 'key' }], actors: [{ asset: 'hero', at: [56, 24], tag: 'player', order: 0, scale: 1 }] })
  expect(blockedCampfire(map, roomReach(map, null))).toEqual({ cell: [2, 1], near: [3, 1], reason: '막힘' })
  expect(blockedCampfire({ ...map, rest: [40, 40] }, null)?.reason).toBe('위험')
  expect(blockedCampfire({ ...map, rest: [56, 24] }, null)).toBeNull()
})

it('counts the side fire above its floor and never suggests a gap', () => {
  const map = room({ rest: [40, 32], pass: ['.....', '..#..', '..#=.'] })
  expect(blockedCampfire(map, null)?.near).toEqual([3, 1])
  expect(blockedCampfire({ ...map, rest: [56, 32] }, null)).toBeNull()
  expect(blockedCampfire({ ...map, rest: [49, 32] }, null)?.reason).toBe('막힘')
  const door = room({ rest: [50, 32], pass: ['.....', '.....', '#####'], exits: [{ id: 'gate', cell: [2, 1], opens: 'key' }] })
  expect(blockedCampfire(door, null)?.near).toEqual([3, 1])
  expect(blockedCampfire({ ...map, pass: ['#####', '#####', '#####'] }, null)?.near).toBeUndefined()
})

it('checks the actual side entrance column down to the first floor, ledge, hazard or pit', () => {
  const map = room({ size: [5, 4], pass: ['.....', '.....', '...!.', '#####'], exits: [{ id: 'right', cell: [4, 0] }] })
  expect(unsafeEntries(map)).toMatchObject([{ id: 'right', cell: [3, 2] }])
  for (const ledge of ['...=.', '...#.']) {
    expect(unsafeEntries({ ...map, pass: ['.....', ledge, '...!.', '#####'] })).toEqual([])
  }
  expect(unsafeEntries({ ...map, pass: ['.....', '.....', '.....', '###.#'] })).toMatchObject([{ cell: [3, 3] }])
  expect(unsafeEntries({ ...map, view: 'top-down' })).toEqual([])
})

it('warns about a closed entrance without a walkable neighbour, including tall locks but not cleared doors', () => {
  const map = room({ size: [5, 3], pass: ['.....', '.....', '#####'], exits: [
    { id: 'outer', cell: [0, 0], opens: 'key' }, { id: 'inner', cell: [1, 1], opens: 'key', tall: true }
  ] })
  expect(unsafeEntries(map).map(e => e.id)).toEqual(['outer'])
  expect(unsafeEntries({ ...map, exits: map.exits.map(e => ({ ...e, opens: 'enemy-clear' })) })).toEqual([])
  // The entry column is picked before the empty room opens its doors.
  const cleared = room({ size: [5, 3], pass: ['.....', '!....', '#####'], exits: [
    { id: 'gate', cell: [0, 0] }, { id: 'next', cell: [1, 0], opens: 'enemy-clear' }
  ] })
  expect(unsafeEntries(cleared)).toMatchObject([{ id: 'gate', cell: [0, 1] }])
  const top = room({ view: 'top-down', size: [5, 3], pass: ['.####', '#....', '#####'], exits: [map.exits[0]] })
  expect(unsafeEntries(top).map(e => e.id)).toEqual(['outer'])
  expect(unsafeEntries({ ...top, pass: ['.####', '.....', '#####'] })).toEqual([])
  // Every cell of a wide door closes.
  const wide = { ...top, pass: ['#...#', '#####', '#####'], exits: [{ id: 'wide', cell: [2, 0] as [number, number], opens: 'key' as const }] }
  expect(unsafeEntries(wide)).toEqual([])
  expect(unsafeEntries({ ...wide, exits: [{ ...wide.exits[0], width: 3 }] }).map(e => e.id)).toEqual(['wide'])
})
