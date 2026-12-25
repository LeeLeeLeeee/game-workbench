import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { mergeRoomDraft } from '../../src/main/maker/roomDraftMerge'
import { createBlankRoom, openRoom, sameRegisteredRoom } from '../../src/main/maker/roomEditor'
import { readMapOutput, type MapSettings } from '../../src/shared/maker/map'
import { emptyRoom, sameRoomPlacementIgnoringTerrainLabels, type RoomPlacement } from '../../src/shared/maker/room'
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
    walls: put(flat.walls, 'brick'), wallPieces: put(flat.wallPieces, 3), wallSets: [{ name: 'brick', height: 32, lowHeight: 8 }], lowFrontWalls: true,
    props: [{ name: 'barrel', x: at[0], y: at[1], order: 0 }], actors: [{ asset: 'hero', at: [200, 100], scale: 1, tag: 'player', order: 0 }],
    feet: { hero: [8, 30] }, items: [{ asset: 'key', at: [200, 100], order: 0, pickup: false, still: true }],
    goal: { item: 'key', count: 3, area: [14, 8, 3, 2], prop: 0, sound: 'tick', collectedSound: { sound: 'all-in', volume: 70 } }, exits: [...flat.exits, { id: 'east', cell: [19, 9] }],
    pictures: [{ id: 'sky', file: 'pictures/sky.png', at: [0, 0], layer: 'back', order: 0 }], rest: [240, 150], music: { sound: 'sound-2', volume: 40 },
    ambience: { sound: 'rain', volume: 30 }, pickupSound: { sound: 'coin', volume: 80 },
    pass: flat.pass.map((row, y) => y === at[1] ? row.replaceAll('.', '#') : row), passEdits: [{ x: at[0], y: at[1], pass: 'block' }], seed: flat.seed + 1,
    brightness: 40, backdrop: '#102030',
    heightStep: 16, heights: flat.terrain.map((row) => '1'.repeat(row.length)), stairs: [{ cell: at, up: 'N' }], heightFaces: 'rock', heightFaceColors: ['#102030', '#203040'],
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
  version: 'height', heightStep: 'height', heights: 'height', stairs: 'height', heightFaces: 'height', heightFaceColors: 'height',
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
  for (const field of ['props', 'actors', 'items', 'exits', 'pictures', 'rest', 'goal', 'terrainDetailEdits', 'passEdits'] as const) {
    expect(made[field] ?? [], field).toEqual([])
  }
})
