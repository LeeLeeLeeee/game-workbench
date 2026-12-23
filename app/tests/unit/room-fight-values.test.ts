import { describe, expect, it } from 'vitest'
import { readMapOutput, type MapSettings, type MapV2 } from '../../src/shared/maker/map'
import { roomSceneLayout, type RoomPlacement } from '../../src/shared/maker/room'
import { resizeRoom } from '../../src/shared/maker/roomResize'
import { roomChanges } from '../../src/shared/maker/roomVersions'

const grid = <T>(value: T): T[][] => Array.from({ length: 4 }, () => Array<T>(8).fill(value))
const actor = { asset: 'spear', at: [40, 64] as [number, number], scale: 1, tag: 'enemy', order: 0 }
const room = (patch: Partial<MapV2> = {}): RoomPlacement => ({
  version: 2, size: [8, 4], view: 'side', tileSize: 16, terrains: [{ id: 'floor', name: 'floor', color: '#808080', pass: 'walk' }],
  terrain: grid('floor'), props: [], missingTilesets: [], junctions: 0, preview: { size: [128, 64], origin: [0, 0] },
  tilesets: [], walls: grid(null), wallPieces: grid(-1), wallSets: [], exits: [], actors: [actor], feet: {}, passEdits: [], seed: 1,
  pass: Array<string>(4).fill('........'), ground: { file: 'map-ground.png', size: [128, 64] }, ...patch
})
const settings: MapSettings = { size: [8, 4], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
const open = (map: RoomPlacement) => readMapOutput(JSON.parse(JSON.stringify(map)), settings)

describe('one enemy that differs in a room', () => {
  it('opens a room as it was saved, with or without its own values', () => {
    for (const map of [room(), room({ actors: [{ ...actor, override: { hp: 6, speed: 60, sight: 7.5 } }] })]) expect(open(map)).toEqual(map)
    const later = room({ actors: [{ ...actor, override: { hp: 6, later: 1 } as { hp: number } }] })
    expect(open(later)).toEqual(later)
  })

  it.each([{ hp: 0 }, { speed: 1000 }, { sight: 1.2 }, [], null])('refuses %j', (override) => {
    expect(open(room({ actors: [{ ...actor, override: override as { hp: number } }] }))).toBeNull()
  })

  it('makes the room differ and goes along when the room grows', () => {
    const own = room({ actors: [{ ...actor, override: { hp: 6 } }] })
    expect(roomSceneLayout(own)).not.toBe(roomSceneLayout(room()))
    expect(roomChanges(room(), own)).toEqual([{ kind: '캐릭터', count: 1 }])
    const grown = resizeRoom(own, [12, 4], { mode: 'edge', anchor: [2, 0], terrain: 'floor' }, {}, {}).placement
    expect(grown.actors[0]).toMatchObject({ at: [104, 64], override: { hp: 6 } })
  })
})

describe('the place to start again', () => {
  const rested = room({ rest: [40, 64] })

  it('opens as it was saved and refuses anything but a point', () => {
    expect(open(rested)).toEqual(rested)
    expect(open(room({ rest: [1.5, 2] }))).toBeNull()
  })

  it('makes the room differ, and a room without one keeps its key', () => {
    expect(roomSceneLayout(rested)).not.toBe(roomSceneLayout(room()))
    expect(roomSceneLayout(room({ rest: undefined }))).toBe(roomSceneLayout(room()))
    expect(roomChanges(room(), rested)).toEqual([{ kind: '방 설정', count: 1 }])
  })

  it('moves with its cell, and goes away with it', () => {
    const grown = resizeRoom(rested, [12, 4], { mode: 'edge', anchor: [2, 0], terrain: 'floor' }, {}, {})
    expect(grown.placement.rest).toEqual([104, 64])
    const cut = resizeRoom(rested, [2, 4], { mode: 'edge', anchor: [0, 0], terrain: 'floor' }, {}, {})
    expect(cut.placement).not.toHaveProperty('rest')
    expect([...cut.removed.keys()]).toContain('모닥불')
    expect(resizeRoom(room(), [12, 4], { mode: 'edge', anchor: [2, 0], terrain: 'floor' }, {}, {}).placement).not.toHaveProperty('rest')
  })
})
