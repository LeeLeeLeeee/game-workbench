import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { RoomMaterialChange } from '../../shared/maker/room'
import { isMapSettings, readMapOutput, type MapSettings, type MapV2 } from '../../shared/maker/map'
import { matchingMarker, readV2, REGISTRATION_MARKER } from '../assets/registrationState'
import { usedWallNames } from '../../shared/maker/roomWalls'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registeredDirectory } from '../assets/registeredDirectory'
import { readJsonOptional, sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { createMakeStore } from './store'

type RoomMaterials = Pick<MapV2, 'tilesets' | 'walls'>
type Revisions = Record<string, string | null>
export interface RoomMaterialRevisions { tilesets: Revisions; wallSets: Revisions }
type Material = RoomMaterialChange

export const hashRoomMaterial = (...files: Buffer[]): string => sha256(JSON.stringify(files.map(sha256)))

export function roomTilesetSource(game: string, name: string, finished: boolean): string | null {
  const registered = registeredDirectory(game, name)
  if (existsSync(join(registered, 'tileset.json'))) return relative(game, registered)
  return finished ? join('art', 'make', name) : null
}

export function usedRoomMaterialRevisions(room: RoomMaterials, revisions: RoomMaterialRevisions): RoomMaterialRevisions {
  return {
    tilesets: Object.fromEntries(room.tilesets.map(({ name }) => [name, revisions.tilesets[name] ?? null])),
    wallSets: Object.fromEntries([...usedWallNames(room.walls)].map((name) => [name, revisions.wallSets[name] ?? null]))
  }
}

function revision(game: string, { kind, name }: Material): string | null {
  if (!ASSET_NAME.test(name)) return null
  try {
    const registered = registeredDirectory(game, name)
    let folder = kind === 'wall' ? relative(game, registered) : roomTilesetSource(game, name, false)
    if (!folder) {
      const store = createMakeStore(game)
      folder = roomTilesetSource(game, name, store.readSpec(name)?.kind === 'tileset' &&
        store.readStatus(name)?.steps['05-tileset']?.state === 'done')
    }
    if (!folder) return null
    resolveInside(game, folder, { mustExist: true })
    const file = (name: string) => resolveInside(game, join(folder, name), { mustBeFile: true })
    const config = file(kind === 'tileset' ? 'tileset.json' : 'wall.json')
    const data = readFileSync(config)
    const meta: unknown = JSON.parse(data.toString('utf8'))
    if (!isRecord(meta)) return null
    const images = kind === 'wall' ? ['walls.png', 'walls-low.png'] :
      meta.layout === 47 ? ['tiles.png', 'lower.png'] : ['tiles.png']
    return hashRoomMaterial(data, ...images.map((image) => readFileSync(file(image))))
  } catch {
    return null
  }
}

export function captureRoomMaterialRevisions(game: string, room: RoomMaterials): RoomMaterialRevisions {
  return {
    tilesets: Object.fromEntries(room.tilesets.map(({ name }) => [name, revision(game, { kind: 'tileset', name })])),
    wallSets: Object.fromEntries([...usedWallNames(room.walls)].map((name) => [name, revision(game, { kind: 'wall', name })]))
  }
}

export function changedRoomMaterials(game: string, room: RoomMaterials & { materialRevisions?: unknown }): Material[] {
  const baseline = room.materialRevisions
  if (!isRecord(baseline)) return []
  function changed(kind: Material['kind'], names: Iterable<string>, prior: unknown): Material[] {
    if (!isRecord(prior)) return []
    const materials: Material[] = []
    for (const name of new Set(names)) {
      if (!Object.hasOwn(prior, name)) continue
      const hash = prior[name]
      if (hash !== null && (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) continue
      const material = { kind, name }
      if (revision(game, material) !== hash) materials.push(material)
    }
    return materials
  }
  return [
    ...changed('tileset', room.tilesets.map(({ name }) => name), baseline.tilesets),
    ...changed('wall', usedWallNames(room.walls), baseline.wallSets)
  ]
}

/** Compare against the installed room, even while its maker output is being replaced. */
export function installedRoomMaterialChanges(game: string, name: string, settings: MapSettings): RoomMaterialChange[] {
  try {
    const folder = relative(game, registeredDirectory(game, name))
    const record = readV2(game, join('art', 'make', name), name)
    if (!record?.roomMaterials || record.dir !== folder ||
        !matchingMarker(readJsonOptional(resolveInside(game, join(folder, REGISTRATION_MARKER))), record)) return []
    const data = readJsonOptional(resolveInside(game, join(folder, 'map.json')))
    if (!isRecord(data)) return []
    const installedSettings = { ...settings, size: data.size, tileSize: data.tileSize, view: data.view, wallSets: [] }
    if (!isMapSettings(installedSettings)) return []
    const map = readMapOutput(data, installedSettings, { allowDuplicateExitCells: true })
    return map?.version === 2 ? changedRoomMaterials(game, { ...map, materialRevisions: record.roomMaterials }) : []
  } catch {
    // Registration handles unreadable records or destinations separately.
    return []
  }
}
