import { describe, expect, it } from 'vitest'
import { parseSpec } from '../../src/shared/maker/files'
import type { MapSettings, MapTerrain } from '../../src/shared/maker/map'
import {
  isRoomDoodleDraft, isRoomDoodleRef, isRoomDoodleRevision, normalizeRoomDoodleMeaning,
  reconcileRoomDoodle, roomDoodleRevisionPath, roomDoodleTerrains, type RoomDoodleDraft
} from '../../src/shared/maker/roomDoodle'
import { newSpec } from '../../src/shared/maker/spec'
import { IPC, type InvokeArgs, type InvokeResult } from '../../src/shared/ipc'

const rock = { id: 'asset:rock', name: '바위', color: '#805030' }
const water = { id: 'words:고인 물', name: '고인 물', color: '#102040' }
const sand = { id: 'asset:sand', name: '모래', color: '#805030' }
const tilesets: { name: string; terrains: MapTerrain[] }[] = [
  { name: 'cave', terrains: [rock, water] },
  { name: 'bank', terrains: [sand, { ...rock, color: '#201010' }] }
]
const settings = { size: [16, 8], view: 'side', tileSize: 16, tilesets: ['cave'], props: [], description: '' } satisfies MapSettings
const draft: RoomDoodleDraft = {
  size: settings.size, view: settings.view, tileSize: settings.tileSize, tilesets: settings.tilesets,
  terrains: [rock, water],
  cells: [{ x: 4, y: 1, key: rock.id }, { x: 7, y: 2, key: water.id }, { x: 12, y: 4, key: 'structure:hole' }],
  meanings: { [water.id]: '발이 잠김', 'structure:hole': '아래에 낭떠러지' }
}
const sha256 = 'ab'.repeat(32)
const revision = { ...draft, version: 1, revision: 2 }

describe('room doodle v1', () => {
  it('keeps a sparse grid, accepts valid stale material IDs and checks the revision reference', () => {
    expect(isRoomDoodleDraft({ ...draft, terrains: [rock] })).toBe(true)
    expect(isRoomDoodleRevision(revision)).toBe(true)
    expect(isRoomDoodleRevision({ ...revision, version: 2 })).toBe(false)
    expect(isRoomDoodleRevision({ ...revision, revision: Number.MAX_SAFE_INTEGER + 1 })).toBe(false)
    expect(isRoomDoodleRevision({ ...revision, tilesetSha256: { cave: sha256 } })).toBe(true)
    expect(isRoomDoodleRevision({ ...revision, tilesetSha256: { other: sha256 } })).toBe(false)
    expect(roomDoodleRevisionPath(2)).toBe('.room-doodle/rev-2.json')
    expect(isRoomDoodleRef({ revision: 2, sha256 })).toBe(true)
    expect(isRoomDoodleRef({ revision: 0, sha256 })).toBe(false)
    expect(isRoomDoodleRef({ revision: 2, sha256: sha256 + '\n' })).toBe(false)
    expect(isRoomDoodleRef({ revision: 2, sha256, cells: [] })).toBe(false)
  })

  it('rejects repeated, out-of-grid, fractional and malformed cells', () => {
    for (const extra of [
      { x: 4, y: 1, key: 'structure:wall' }, { x: 16, y: 0, key: rock.id },
      { x: 1, y: 8, key: rock.id }, { x: 0, y: -1, key: rock.id },
      { x: 0.5, y: 0, key: rock.id }, { x: 0, y: 0, key: 'structure:door' },
      { x: 0, y: 0, key: 'words:  ' }, { x: 0, y: 0, key: rock.id, color: rock.color }
    ]) expect(isRoomDoodleRevision({ ...revision, cells: [...draft.cells, extra] }), JSON.stringify(extra)).toBe(false)
    expect(isRoomDoodleRevision({ ...revision, view: 'quarter' })).toBe(true)
    expect(isRoomDoodleRevision({ ...revision, view: 'quarter', tileSize: 15 })).toBe(false)
    expect(isRoomDoodleRevision({ ...revision, view: 'unknown' })).toBe(false)
    expect(isRoomDoodleRevision({ ...revision, size: [129, 8] })).toBe(false)
    expect(isRoomDoodleRevision({ ...revision, terrains: [rock, rock] })).toBe(false)
  })

  it('normalizes a meaning to one line and bounds it in Unicode code points', () => {
    expect(normalizeRoomDoodleMeaning('  오가는\r\n길\u2028위  ')).toBe('오가는 길 위')
    const tooLong = '🌿'.repeat(201)
    expect(normalizeRoomDoodleMeaning(tooLong)).toBe('🌿'.repeat(200))
    for (const meaning of ['두\n줄', tooLong]) {
      expect(isRoomDoodleRevision({ ...revision, meanings: { [rock.id]: meaning } })).toBe(false)
    }
  })

  it('keeps old map specs readable and declares both dedicated invoke channels', () => {
    const spec = newSpec('test_room', { kind: 'map', map: settings }, '2026-12-03', [])
    if (!spec.ok) throw new Error('map fixture')
    const ref = { revision: 2, sha256 }
    expect(parseSpec(spec.value)).toEqual(spec)
    expect(parseSpec({ ...spec.value, roomDoodle: ref })).toMatchObject({ ok: true, value: { roomDoodle: ref } })
    expect(parseSpec({ ...spec.value, roomDoodle: { ...ref, sha256: 'xx' } }).ok).toBe(false)
    expect(['game', 'test_room', 'request'] satisfies InvokeArgs<'makerReadRoomDoodle'>).toHaveLength(3)
    expect(['game', 'test_room', draft] satisfies InvokeArgs<'makerSaveRoomDoodle'>).toHaveLength(3)
    expect({ ok: true, value: { ref, doodle: { ...draft, version: 1, revision: 2 } } } satisfies InvokeResult<'makerReadRoomDoodle'>).toBeTruthy()
    expect(IPC.makerReadRoomDoodle).toBe('wb:maker-read-room-doodle')
    expect(IPC.makerSaveRoomDoodle).toBe('wb:maker-save-room-doodle')
  })
})

describe('room doodle materials and settings', () => {
  it('matches 02’s first terrain per ID in tileset order and keeps different IDs of the same color', () => {
    expect(roomDoodleTerrains(['cave', 'bank'], tilesets, ['#000000'])).toEqual([rock, water, sand])
    expect(roomDoodleTerrains(['bank', 'cave'], tilesets, [])).toEqual([...tilesets[1].terrains, water])
    expect(roomDoodleTerrains(['unavailable'], tilesets, ['#000000'])).toEqual([])
  })

  it('uses palette terrain IDs in palette order when no tileset is selected', () => {
    expect(roomDoodleTerrains([], tilesets, ['#805030', '#102040', '#805030'])).toEqual([
      { id: 'color:#805030', color: '#805030', name: '색 1' }, { id: 'color:#102040', color: '#102040', name: '색 2' }
    ])
  })

  it('crops resized cells, keeps a missing material in the draft, and restores it when it returns', () => {
    const changed = { ...settings, size: [8, 8] as MapSettings['size'], view: 'top-down' as const, tileSize: 32, tilesets: ['bank'] }
    const first = reconcileRoomDoodle(draft, changed, [sand, rock])
    expect(first).toMatchObject({ clipped: 1, missing: 1, quarter: false })
    expect(first.draft).toMatchObject({ size: [8, 8], view: 'top-down', tileSize: 32, tilesets: ['bank'], cells: draft.cells.slice(0, 2), meanings: draft.meanings })
    expect(first.request?.cells).toEqual([draft.cells[0]])
    expect(first.request?.terrains).toEqual([sand, rock])
    expect(first.request?.meanings).not.toHaveProperty(water.id)
    expect(first.draft.terrains).toContainEqual(water)
    const reordered = { ...changed, tilesets: ['bank', 'cave'] }
    const again = reconcileRoomDoodle(first.draft, reordered, roomDoodleTerrains(reordered.tilesets, tilesets, []))
    expect(again).toMatchObject({ clipped: 0, missing: 0 })
    expect(again.request?.cells).toEqual(first.draft.cells)
    expect(again.request?.meanings[water.id]).toBe(draft.meanings[water.id])
    expect(draft.cells).toHaveLength(3)
  })

  it('keeps logical cell positions in quarter view and attaches only if at least one cell can be sent', () => {
    expect(reconcileRoomDoodle(draft, { ...settings, view: 'quarter' }, [rock, water])).toMatchObject({
      draft: { view: 'quarter', cells: draft.cells },
      request: { view: 'quarter', cells: draft.cells },
      clipped: 0, missing: 0, quarter: true
    })
    expect(reconcileRoomDoodle({ ...draft, cells: [draft.cells[0]] }, settings, []).request).toBeNull()
    expect(reconcileRoomDoodle({ ...draft, cells: [draft.cells[2]] }, settings, []).request?.cells).toEqual([draft.cells[2]])
    expect(reconcileRoomDoodle({ ...draft, cells: [] }, settings, [rock, water]).request).toBeNull()
  })
})
