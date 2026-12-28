import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { includeNewSpawns, setWaves, startWaves, stopWaves, validWaves, waveCells, waveSpots } from '../../src/renderer/assets/maker/waveEdit'
import { joinSpawn } from '../../src/renderer/assets/maker/spawnEdit'
import { setRoomEffect } from '../../src/renderer/assets/maker/roomEdits'
import { mergeRoomDraft } from '../../src/main/maker/roomDraftMerge'
import { createBlankRoom, openRoom, sameRegisteredRoom } from '../../src/main/maker/roomEditor'
import { readMapOutput, type MapSettings } from '../../src/shared/maker/map'
import { emptyRoom, sameRoomPlacementIgnoringTerrainLabels, type RoomPlacement } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'
import { roomLights } from '../../src/shared/maker/roomLight'
import { samePreviewProps, roomFrame, roomSceneLayout, roomSprites } from '../../src/shared/maker/room'
import { resizeRoom } from '../../src/shared/maker/roomResize'
import { turnedRoom, turnRoomPixel } from '../../src/shared/maker/roomTurn'
import { roomChangeSummary } from '../../src/shared/maker/roomVersions'
import { propLayerFrame } from '../../src/shared/maker/propLayers'
import { gameRoom, ROOM_FIELDS, type RoomField } from '../../src/shared/maker/roomFields'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))

let game: string
let settings: MapSettings
let flat: RoomPlacement
let high: RoomPlacement
let values: Record<RoomField, unknown>
beforeAll(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-room-fields-'))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  const made = createBlankRoom(game, { view: 'quarter', tileSize: 16, size: [20, 12] }, 'left')
  if (!made.ok) throw new Error(made.message)
  const room = openRoom(game, made.room)
  settings = room.settings
  const [ground] = room.placement.terrains
  // Two materials, so a tileset can join them.
  flat = { ...room.placement, backdrop: '#000000', terrains: [ground, { ...ground, id: 'sand', name: 'sand' }] }
  high = { ...flat, version: 3, heightStep: 8, heights: flat.terrain.map((row, y) => (y ? '0' : '1').repeat(row.length)), stairs: [], heightFaces: 'cliff' }

  // Everything stands past [8, 8], the size of the new room below.
  const at = [15, 9] as const
  const put = <T,>(grid: T[][], value: T) => grid.map((row, y) => row.map((old, x) => x === at[0] && y === at[1] ? value : old))
  values = {
    version: 3, size: [21, 12], tileSize: 32, view: 'top-down',
    terrain: put(flat.terrain, 'sand'), terrains: [{ ...ground, pass: 'block' }, flat.terrains[1]], terrainOrder: ['sand', ground.id],
    terrainDetailEdits: { hidden: [{ tileset: 'grass', terrain: ground.id, place: 'inside', at: [14, 9] }] },
    tilesets: [{ name: 'grass', upper: 'sand', lower: ground.id }],
    walls: put(flat.walls, 'brick'), wallPieces: put(flat.wallPieces, 3), wallSets: [{ name: 'brick', height: 32, lowHeight: 8 }], lowFrontWalls: undefined, brightOutside: undefined, footShadows: false, shadowLift: false, touchPickup: false, flatShadows: true, hazard: { hero: 1, enemy: 'fall' },
    props: [{ name: 'barrel', x: at[0], y: at[1], order: 0 }], actors: [{ asset: 'hero', at: [200, 100], scale: 1, tag: 'player', order: 0 }],
    effects: [{ asset: 'rain', at: [100, 50], order: 0, front: false, when: 'always', repeat: true }],
    feet: { hero: [8, 30] }, items: [{ asset: 'key', at: [200, 100], order: 0, pickup: false, still: true }],
    task: { seconds: 45, fell: 40, end: 'win' },
    waveWaitMs: [500, 300],
    goal: { item: 'key', count: 3, area: [14, 8, 3, 2], prop: 0, sound: 'tick', collectedSound: { sound: 'all-in', volume: 70 } }, exits: [...flat.exits, { id: 'east', cell: [19, 9] }],
    pictures: [{ id: 'sky', file: 'pictures/sky.png', at: [0, 0], layer: 'back', order: 0 }], rest: [240, 150], music: { sound: 'sound-2', volume: 40 },
    ambience: { sound: 'rain', volume: 30 }, pickupSound: { sound: 'coin', volume: 80 },
    pass: flat.pass.map((row, y) => y === at[1] ? row.replaceAll('.', '#') : row), passEdits: [{ x: at[0], y: at[1], pass: 'block' }], seed: flat.seed + 1,
    brightness: 40, backdrop: '#102030',
    heightStep: 16, heights: flat.terrain.map((row) => '1'.repeat(row.length)), stairs: [{ cell: at, up: 'N' }], heightFaces: 'rock', heightFaceColors: ['#102030', '#203040'], autoHeightColors: true,
    missingTilesets: [{ a: ground.id, b: 'sand' }], junctions: 3, preview: { size: [1, 1], origin: [0, 0] },
    ground: { file: 'map-ground.png', size: [1, 1] }, wallPieceOverrides: [at],
    passCheck: 'needed', terrainEdits: [{ x: at[0], y: at[1], terrain: 'sand' }], terrainMigratedFrom: '0'.repeat(64), terrainMigrationCount: 2,
    terrainReviewSettings: { styles: [], links: [] }, designBackground: true, unusedTilesets: ['old_grass'], unusedWallSets: ['old_brick'], nextOrder: 50,
    propPassageMigrated: true, resizeChanges: [{ added: [1, 0], anchor: [0, 0] }],
    doodleApplied: { ref: { revision: 1 }, manifestSha256: '0'.repeat(64), pass: [], exits: [] }
  }
})
afterAll(() => rmSync(game, { recursive: true, force: true }))

const fields = Object.keys(ROOM_FIELDS) as RoomField[]
const change = (room: RoomPlacement, ...keys: RoomField[]): RoomPlacement =>
  ({ ...room, ...Object.fromEntries(keys.map((key) => [key, values[key]])) } as RoomPlacement)

it('has a sample of every field', () => {
  expect(Object.keys(values).sort()).toEqual([...fields].sort())
  expect(new Set(Object.values(ROOM_FIELDS))).toEqual(new Set(['game', 'derived', 'editor']))
})

it.each(fields)('tells a room of the game from one whose %s changed', (field) => {
  // The scene key ignores the version alone; the heights it brings are fields of their own.
  const before = field === 'version' ? flat : high
  const after = change(before, field)
  const differs = ROOM_FIELDS[field] === 'game'
  // A room whose passage is not checked yet never counts as the one in the game.
  expect(sameRegisteredRoom({ ...before }, after)).toBe(!differs && field !== 'passCheck')
  if (field === 'version') return
  expect(sameRoomPlacementIgnoringTerrainLabels(before, after, 'game')).toBe(!differs)
})

it('puts everything but the editor\'s own fields in the game', () => {
  expect(Object.keys(gameRoom(change(high, ...fields))).sort()).toEqual(fields.filter((field) => ROOM_FIELDS[field] !== 'editor').sort())
})

/** Not merged field by field. */
const UNMERGED: Partial<Record<RoomField, string>> = {
  version: 'height', heightStep: 'height', heights: 'height', stairs: 'height', heightFaces: 'height', heightFaceColors: 'height', autoHeightColors: 'height',
  size: 'the whole room is chosen', resizeChanges: 'the whole room is chosen', tileSize: 'fixed in the settings', view: 'fixed in the settings',
  pass: 'worked out again', nextOrder: 'worked out again', passCheck: 'asked again',
  terrainMigratedFrom: 'not changed in the editor', terrainMigrationCount: 'not changed in the editor', propPassageMigrated: 'not changed in the editor',
  terrainReviewSettings: 'not changed in the editor', designBackground: 'not changed in the editor'
}
const TOGETHER: Partial<Record<RoomField, RoomField[]>> = {
  terrain: ['terrainEdits'], terrainEdits: ['terrain'], wallPieces: ['walls', 'wallSets'], walls: ['wallPieces', 'wallSets'], tilesets: ['terrainOrder']
}
it.each(fields.filter((field) => ROOM_FIELDS[field] !== 'derived' && !UNMERGED[field]))('recovers a draft\'s change of %s', (field) => {
  const draft = change(flat, field, ...TOGETHER[field] ?? [])
  const { next, conflicts } = mergeRoomDraft(flat, { ...flat, junctions: 9 }, draft, [], () => undefined)
  expect(conflicts).toEqual([])
  expect(next[field as keyof RoomPlacement]).toEqual(draft[field as keyof RoomPlacement])
})

it('makes a smaller room of one that has everything, which opens and has nothing placed', () => {
  const full = change(flat, ...fields.filter((field) => !UNMERGED[field]))
  const made = emptyRoom(full, [8, 8])
  expect(readMapOutput(JSON.parse(JSON.stringify(made)), { ...settings, size: [8, 8] })).not.toBeNull()
  for (const field of ['props', 'actors', 'items', 'effects', 'exits', 'pictures', 'rest', 'goal', 'task', 'terrainDetailEdits', 'passEdits'] as const) {
    expect(made[field] ?? [], field).toEqual([])
  }
})

it('keeps independent queues byte for byte and recovers them after changing a group', () => {
  const actor = { ...change(flat, 'actors').actors[0], tag: 'spawn' }
  const original = { ...flat, actors: [
    { ...actor, spawn: { list: [actor.asset, 'wolf'], gapMs: 1500 } },
    { ...actor, order: 1, spawn: { list: [actor.asset], gapMs: 500, nextWhenLeft: 1 } }
  ] }
  expect(readMapOutput(JSON.parse(JSON.stringify(gameRoom(original))), settings)).not.toBeNull()
  const bytes = JSON.stringify(gameRoom(original))
  expect(bytes).not.toMatch(/waveWaitMs|waveNos|beforeWaves/)
  expect(JSON.stringify(gameRoom(stopWaves(startWaves(original))))).toBe(bytes)
  const grouped = setWaves(startWaves(original), [500, 250, 0], [['', 'wolf', 'fox'], ['wolf', '', '']], 0)
  const saved = JSON.parse(JSON.stringify(gameRoom(grouped)))
  expect(readMapOutput(saved, settings)).toMatchObject({ waveWaitMs: [500, 250, 0], actors: grouped.actors })
  expect(waveCells(waveSpots(saved), saved.waveWaitMs)).toEqual([['', 'wolf', 'fox'], ['wolf', '', '']])
  expect(JSON.stringify(gameRoom(stopWaves(grouped)))).toBe(bytes)
  expect(readMapOutput({ ...saved, waveWaitMs: [-1] }, settings)).toBeNull()
  saved.actors[0].spawn.waveNos = [2, 2]
  expect(validWaves(saved)).toBe(false)
  expect(readMapOutput(saved, settings)).not.toBeNull()
  const added = includeNewSpawns(grouped, { ...grouped, actors: [...grouped.actors, { ...original.actors[0], order: 2 }] })
  expect(validWaves(added)).toBe(true)
  expect(added.actors[2].spawn?.waveNos).toEqual([1, 2])
  expect(includeNewSpawns(grouped, { ...grouped, actors: [] })).not.toHaveProperty('waveWaitMs')
})

it('does not lose an enemy that joined after the waves were changed', () => {
  const actor = { ...change(flat, 'actors').actors[0], tag: 'spawn' }
  const lines = (room: RoomPlacement) => waveSpots(room).map(({ spawn }) => spawn.list)
  const grouped = startWaves({ ...flat, actors: [{ ...actor, spawn: { list: ['bat', 'bat'], gapMs: 500 } }, { ...actor, asset: 'fox', tag: 'enemy', order: 1 }] })
  const joined = includeNewSpawns(grouped, joinSpawn(grouped, 0, 'fox', 1)!.room)
  expect(lines(joined)).toEqual([['bat', 'bat', 'fox']])
  expect(lines(stopWaves(joined))).toEqual([['bat', 'bat', 'fox']])

  // An older app made the line longer, so the waves are laid out again from it.
  const edited = setWaves(grouped, [500, 300], [['bat', 'wolf']], 0)
  const longer = { ...edited, actors: edited.actors.map(a => a.spawn ? { ...a, spawn: { ...a.spawn, list: [...a.spawn.list, 'fox'] } } : a) }
  expect(validWaves(longer)).toBe(false)
  const again = startWaves(longer)
  expect(validWaves(again)).toBe(true)
  expect(lines(stopWaves(again))).toEqual([['bat', 'wolf', 'fox']])
  expect(waveSpots(stopWaves(again))[0].spawn).not.toHaveProperty('nextWhenLeft')

  // Another window went back to 위치마다 while this line kept what it had before.
  const { waveWaitMs: _, ...apart } = edited
  expect(lines(stopWaves(startWaves(apart)))).toEqual([['bat', 'wolf']])
  const byTime = setWaves(edited, [500, 300], [['bat', 'wolf']], undefined)
  expect(Object.keys(byTime.actors[0].spawn!)).not.toContain('nextWhenLeft')
})

it('round trips challenges and conditional spawns without adding them to old rooms', () => {
  const actor = change(flat, 'actors').actors[0]
  const spawn = { list: [actor.asset], gapMs: 4000, nextWhenLeft: 0 }
  const room = { ...change(flat, 'task'), actors: [{ ...actor, tag: 'spawn', spawn }], exits: [{ id: 'east', cell: [19, 9] as [number, number], opens: 'task' as const }] }
  const saved = JSON.parse(JSON.stringify(gameRoom(room)))
  expect(readMapOutput(saved, settings)).toMatchObject({ task: room.task, actors: room.actors, exits: room.exits })
  expect(gameRoom(flat)).not.toHaveProperty('task')
  for (const task of [undefined, {}, { end: 'win', fell: 0 }, { end: 'lose', seconds: 5 }, { end: 'win', seconds: 1.5 }])
    expect(readMapOutput({ ...saved, task }, settings)).toBeNull()
  for (const task of [{ end: 'win', seconds: 5 }, { end: 'win', fell: 3 }, { end: 'lose', fell: 3, seconds: 5 }])
    expect(readMapOutput({ ...saved, task }, settings)).not.toBeNull()
  saved.actors[0].spawn.nextWhenLeft = -1
  expect(readMapOutput(saved, settings)).toBeNull()
})

it('keeps the room goal when one window removes it and another ties a door to it', () => {
  const east = { id: 'east', cell: [19, 9] as [number, number] }
  const base: RoomPlacement = { ...change(flat, 'task'), exits: [east] }
  const removed = { ...base }
  delete removed.task
  const door: RoomPlacement = { ...base, exits: [{ ...east, opens: 'task' }] }
  for (const [saved, mine] of [[removed, door], [door, removed]]) {
    const { next } = mergeRoomDraft(base, saved, mine, [], () => undefined)
    expect(next).toMatchObject({ task: base.task, exits: door.exits })
    expect(readMapOutput(JSON.parse(JSON.stringify(gameRoom(next))), settings)).not.toBeNull()
  }
  expect(mergeRoomDraft(base, base, removed, [], () => undefined).next).not.toHaveProperty('task')
})

it('shrinks shadows by default only for new rooms', () => {
  expect(flat.flatShadows).toBeUndefined()
  expect(readMapOutput(flat, settings)).not.toHaveProperty('flatShadows')
  expect(readMapOutput({ ...flat, flatShadows: 1 }, settings)).toBeNull()
  expect(emptyRoom({ ...flat, view: 'top-down', flatShadows: false }, [20, 12]).flatShadows).toBe(true)
  expect(flat.shadowLift).toBe(true)
  const old = { ...flat }
  delete old.shadowLift
  expect(readMapOutput(old, settings)).not.toHaveProperty('shadowLift')
  expect(readMapOutput({ ...old, shadowLift: 1 }, settings)).toBeNull()
  expect(emptyRoom({ ...old, shadowLift: false }, [20, 12]).shadowLift).toBe(true)
})

it('exports noLaunch and opens a room where an older app left it on another role', () => {
  const actor = change(flat, 'actors').actors[0]
  const room = { ...flat, actors: [{ ...actor, tag: 'enemy' }, { ...actor, tag: 'boss', order: 1, noLaunch: true as const }] }
  const saved = JSON.parse(JSON.stringify(gameRoom(room)))
  expect(readMapOutput(saved, settings)).toMatchObject({ actors: room.actors })
  for (const tag of ['player', 'npc', '']) expect(readMapOutput({ ...saved, actors: [{ ...actor, tag, noLaunch: true }] }, settings)).not.toBeNull()
  expect(readMapOutput({ ...saved, actors: [{ ...actor, tag: 'enemy', noLaunch: 'true' }] }, settings)).toBeNull()
})

it('keeps an old room unchanged, rejects bad zones and reports an effect conflict', () => {
  const before = change(flat, 'effects')
  expect(gameRoom(flat)).not.toHaveProperty('effects')
  expect(roomSceneLayout(flat)).toBe(roomSceneLayout({ ...flat, effects: [] }))
  expect(roomSceneLayout(flat)).not.toBe(roomSceneLayout(before))
  const effect = before.effects![0]
  const a = { ...before, effects: [{ ...effect, when: 'near' as const, radius: 32 }] }
  const b = { ...before, effects: [{ ...effect, repeat: false }] }
  expect(readMapOutput(JSON.parse(JSON.stringify(a)), settings)).not.toBeNull()
  expect(readMapOutput({ ...a, effects: [{ ...a.effects[0], radius: 0 }] }, settings)).toBeNull()
  expect(mergeRoomDraft(before, a, b, [], () => undefined).conflicts).toHaveLength(1)
  expect(roomChangeSummary(a, b)).toContain('이펙트 1')
})

it('names the cells when two drafts differ only in how a flipped prop blocks', () => {
  const two = { name: 'two', x: 5, y: 5, facing: 'left' as const }
  const base: RoomPlacement = { ...flat, props: [two] }
  const { conflicts } = mergeRoomDraft(base, { ...base, props: [{ ...two, swapFootprint: true }] },
    { ...base, props: [{ ...two, swapFootprint: false }] }, [], () => undefined)
  expect(conflicts).toMatchObject([{ saved: expect.stringContaining('그림에 맞춤'), mine: expect.stringContaining('원래대로') }])
})

it.each([false, true])('merges an effect into an unnumbered switch room (moved box: %s)', moved => {
  const box = { name: 'box', x: 1, y: 2 }
  const lever = { name: 'lever', x: 2, y: 3 }
  const effect = { ...change(flat, 'effects').effects![0], order: 9 }
  const base: RoomPlacement = { ...flat, props: [box, lever], nextOrder: 10, effects: [effect],
    exits: [{ id: 'east', cell: [19, 9], opens: 'switch', switch: 1 }] }
  const draft = setRoomEffect(base, 0, { ...effect, when: 'prop', prop: 1 })
  const current = { ...base, seed: 7, props: [{ ...box, x: moved ? 4 : box.x }, lever] }
  const { next, conflicts } = mergeRoomDraft(base, current, draft, [], () => undefined)
  expect(conflicts).toEqual([])
  expect(next.props).toEqual(current.props.map((p, order) => ({ ...p, order })))
  expect(next.props.find(p => p.order === next.exits[0].switch)?.name).toBe('lever')
  expect(next.effects).toMatchObject([{ when: 'prop', prop: next.exits[0].switch }])
  expect(box).not.toHaveProperty('order')
})

it('keeps effect links when another prop is deleted or a draft prop is renumbered', () => {
  const effect = { ...change(flat, 'effects').effects![0], when: 'prop' as const, prop: 1 }
  const lever = { name: 'lever', x: 2, y: 3 }
  const box = { name: 'box', x: 1, y: 2 }
  const linked = setRoomEffect({ ...flat, props: [box, lever], effects: [effect] }, 0, effect)
  expect(linked.props[1].order).toBe(1)
  const missing = { ...linked, props: linked.props.slice(0, 1) }
  expect(readMapOutput(JSON.parse(JSON.stringify(missing)), settings)).not.toBeNull()
  const base = { ...flat, props: [], nextOrder: 3 }
  const mine = { ...base, props: [{ ...lever, order: 3 }], effects: [{ ...effect, prop: 3, order: 4 }], nextOrder: 5 }
  const current = { ...base, props: [{ ...box, order: 3 }], nextOrder: 4 }
  const { next } = mergeRoomDraft(base, current, mine, [], () => undefined)
  expect(next.effects![0]).toMatchObject({ when: 'prop', prop: 4 })
  expect(next.props[1]).toMatchObject({ name: 'lever', order: 4 })
  const both = mergeRoomDraft(base, { ...current, effects: mine.effects }, mine, [], () => undefined)
  expect(both.next.effects).toMatchObject([{ prop: 3 }, { prop: 5 }])
})

it('moves a zone with its effect when resizing and turning, and reports a cut', () => {
  const at: [number, number] = [96, 4]
  const e = { ...change(flat, 'effects').effects![0], at, when: 'near' as const, radius: 48 }
  const room = { ...flat, effects: [e] }
  expect(turnedRoom(room, 1, {}, {}).effects).toEqual([{ ...e, at: turnRoomPixel(room, at, 1) }])
  const grow = resizeRoom(room, [22, 12], { mode: 'side', side: 'left' }, {}, {})
  expect(grow.placement.effects).toEqual([{ ...e, at: [112, 12] }])
  const shrink = resizeRoom(room, [18, 12], { mode: 'side', side: 'left' }, {}, {})
  expect(shrink.removed.get('이펙트')).toHaveLength(1)
  expect(shrink.placement.effects).toEqual([])
})

it('draws a floor effect above a raised tile and under the actor on it', () => {
  const at: [number, number] = [128, 20]
  const map: RoomPlacement = { ...high, actors: [{ asset: 'hero', at, tag: 'player', order: 0, scale: 1 }],
    effects: [{ asset: 'rain', at, order: 1, front: false, when: 'always', repeat: true }] }
  const pixel = { image: { width: 1, height: 1, data: new Uint8Array(4) }, anchor: [0, 1] as [number, number] }
  const sprites = roomSprites(map, {}, { hero: { ...pixel, file: 'hero.png', visibleBounds: null } }, undefined, [], {}, { rain: pixel })
  const ground = { width: 256, height: 128, data: new Uint8Array(256 * 128 * 4) }
  const frame = roomFrame(ground, map, sprites, {})
  const here = frame.sprites.filter(s => s.x <= 128 && s.x + s.width > 128 && s.y <= 11 && s.y + s.height > 11)
  expect(here.map(s => s.kind)).toEqual(['height', 'effect', 'actor'])
})

it('draws both versions at their own anchors and restarts delayed layers together', () => {
  const room = change(flat, 'effects')
  const rain = { image: { width: 1, height: 1, data: new Uint8Array(4) }, anchor: [0, 1] as [number, number] }
  const draw = (map: RoomPlacement) => roomSprites(map, {}, {}, undefined, [], {}, { rain })
  expect(draw(flat)).toHaveLength(0)
  expect(draw(room)[0]).toMatchObject({ kind: 'effect', x: 100, y: 49, layer: -2 })
  const timing = { delay: 40, cycle: 200, resolution: 1, still: 0 }
  expect([0, 40, 99, 100, 140, 240].map(ms => propLayerFrame([60, 100], ms, false, timing))).toEqual([-1, 0, 0, 1, -1, 0])
  expect(propLayerFrame([60, 100], 240, true, timing)).toBe(-1)
})

it('previews both lamp states per placement, including mirrored props and top-down rooms without a backdrop', () => {
  const image = roomImage(16, 16), flipped = roomImage(16, 16)
  flipped.data[0] = 99
  const props = { lamp: { image, footprint: [1, 1], anchor: [8, 16], stateImages: { flipped },
    light: { at: [3, 4], color: '#ffbb55', radius: 48 } } } satisfies import('../../src/shared/maker/room').RoomSnapshot['props']
  const lamp = { name: 'lamp', x: 2, y: 3, change: { to: 'flipped' as const } }
  const map: RoomPlacement = { ...flat, view: 'top-down', backdrop: undefined, props: [
    { ...lamp, facing: 'left', change: { ...lamp.change, light: 'on' } },
    { ...lamp, x: 4, change: { ...lamp.change, light: 'off' } }, { ...lamp, x: 6 }
  ] }
  const draw = (index: number) => roomSprites(map, props, {}, undefined, [], {}, {}, { index, state: 'flipped' })
  const original = roomSprites(map, props), on = draw(0), off = draw(1)
  expect(roomLights(original, map.view)).toHaveLength(2)
  expect(roomLights(on, map.view)).toHaveLength(3)
  expect(roomLights(off, map.view)).toHaveLength(1)
  expect(roomLights(draw(2), map.view)).toHaveLength(2)
  expect(roomLights(on, map.view, false)).toHaveLength(2)
  expect(roomLights(off, map.view, false)).toHaveLength(0)
  expect(on[0].prop.image.data[15 * 4]).toBe(99)
  expect(on[0].prop.light?.at).toEqual([13, 4])
  expect(samePreviewProps(map.props, map.props.map(p => ({ ...p, change: lamp.change })))).toBe(false)
})

it('merges a prop moved in one window with its time set in the other, and tells two times apart', () => {
  const ice = { name: 'ice', x: 2, y: 2, order: 0, pass: 'walk' as const }
  const base = { ...flat, props: [{ ...ice, change: { to: 'broken' as const } }] }
  const timed = (seconds: number, x = 2) => ({ ...flat, props: [{ ...ice, x, timedChange: { to: 'broken' as const, seconds, pass: 'hazard' as const } }] })
  const merged = mergeRoomDraft(base, timed(8), { ...flat, props: [{ ...base.props[0], x: 5 }] }, [], () => undefined)
  expect(merged.conflicts).toEqual([])
  expect(merged.next.props).toEqual(timed(8, 5).props)
  const { conflicts } = mergeRoomDraft(base, timed(8), timed(22), [], () => undefined)
  expect(conflicts).toMatchObject([{ saved: 'ice · 칸 2, 2 · 부서진 그림 8초 뒤 바뀐 뒤 위험', mine: 'ice · 칸 2, 2 · 부서진 그림 22초 뒤 바뀐 뒤 위험' }])
})

it('exports independent trail spacing and lunge turns and describes conflicting choices', () => {
  const enemy = { ...change(flat, 'actors').actors[0], tag: 'enemy' }
  const lunge = { warnMs: 630, cells: 4, turnMs: 1140 }
  const base = { ...flat, actors: [enemy] }
  const saved = { ...flat, actors: [{ ...enemy, lunge }] }
  const draft = { ...flat, actors: [{ ...enemy, trailCells: 1.25 }] }
  const { conflicts } = mergeRoomDraft(base, saved, draft, [], () => undefined)
  expect(JSON.stringify(conflicts)).toContain('지나온 길 따라 1.25칸')
  expect(JSON.stringify(conflicts)).toContain('한 마리씩 돌진 1140ms')
  const output = JSON.parse(JSON.stringify(gameRoom({ ...flat, actors: [{ ...enemy, lunge, trailCells: 1.25 }] })))
  expect(readMapOutput(output, settings)).toMatchObject({ actors: [{ ...enemy, lunge, trailCells: 1.25 }] })
  for (const trailCells of [0, 13]) expect(readMapOutput({ ...output, actors: [{ ...enemy, trailCells }] }, settings)).toBeNull()
  for (const turnMs of [99, 1140.5, 60001]) expect(readMapOutput({ ...output, actors: [{ ...enemy, lunge: { ...lunge, turnMs } }] }, settings)).toBeNull()
})
