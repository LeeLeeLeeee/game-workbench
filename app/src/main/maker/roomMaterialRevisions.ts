import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { RoomMaterialChange } from '../../shared/maker/room'
import { isMapSettings, readMapOutput, type MapSettings, type MapV2 } from '../../shared/maker/map'
import { readAssetInfo } from '../assets/layout'
import { readRegistration } from '../assets/registrationState'
import { registrationJson } from '../assets/registrationOutput'
import { readTilesetVariants } from '../../shared/maker/tileset'
import { usedWallNames } from '../../shared/maker/roomWalls'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registeredDirectory } from '../assets/registeredDirectory'
import { readJsonOptional, sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { makeDisplayName } from './management'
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
    if (kind === 'tileset' && 'variants' in meta) {
      const variants = readTilesetVariants(meta.variants)
      if (!variants) return null
      images.push(variants.file)
    }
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

export const roomMaterialsChangedMessage = '재료가 다시 바뀌었습니다. 방 편집에서 게임에 다시 넣기를 눌러 방을 다시 그리세요.'

export function verifyRoomOutputMaterials(game: string, map: RoomMaterials & { materialRevisions?: unknown }): RoomMaterialRevisions | undefined {
  const rendered = map.materialRevisions
  // Outputs made before the editor recorded render hashes have no baseline to carry forward.
  if (rendered === undefined) return undefined
  const current = captureRoomMaterialRevisions(game, map)
  if (!isDeepStrictEqual(rendered, current)) throw new Error(roomMaterialsChangedMessage)
  return current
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

function legacyRegistration(game: string, maker: string, name: string, folder: string) {
  const data = registrationJson(game, maker + '/registered.json')
  return isRecord(data) && data.version === 1 && data.asset === name && data.dir === folder ? data : undefined
}

const dateValue = (value: unknown) => typeof value === 'string' ? Date.parse(value) : NaN

function materialRegisteredAgainAt(game: string, { kind, name }: Material): number {
  try {
    const folder = relative(game, registeredDirectory(game, name))
    const maker = join('art', 'make', name)
    const state = readRegistration(game, maker, name, folder)
    if (state.state !== 'v2' && state.state !== 'v1') return NaN
    if (state.state === 'v2') {
      if (state.record.kind !== kind) return NaN
      if (state.record.revision > 1) return Date.parse(state.record.updatedAt)
    }
    const metadata = registrationJson(game, join(folder, kind === 'wall' ? 'wall.json' : 'tileset.json'))
    if (!isRecord(metadata)) return NaN
    return dateValue(legacyRegistration(game, maker, name, folder)?.updatedAt)
  } catch {
    return NaN
  }
}

function materialWithDisplayName(game: string, material: Material): Material {
  const { name } = material
  let registeredName: string | undefined
  try {
    const manifest = relative(game, join(registeredDirectory(game, name), 'asset.json'))
    const path = resolveInside(game, manifest, { mustBeFile: true })
    registeredName = readAssetInfo(dirname(path)).displayName
  } catch { /* use the maker name when the registered manifest is unavailable */ }
  const displayName = registeredName ?? makeDisplayName(game, name)
  return displayName === name ? material : { ...material, displayName }
}

/** Compare against the installed room, even while its maker output is being replaced. */
export function installedRoomMaterialChanges(game: string, name: string, settings: MapSettings): RoomMaterialChange[] {
  try {
    const folder = relative(game, registeredDirectory(game, name))
    const maker = join('art', 'make', name)
    const state = readRegistration(game, maker, name, folder)
    if (state.state !== 'v2' && state.state !== 'v1') return []
    const record = state.state === 'v2' ? state.record : undefined
    if (record && record.kind !== 'map') return []
    const data = readJsonOptional(resolveInside(game, join(folder, 'map.json')))
    if (!isRecord(data)) return []
    const props = data.version === 1 && Array.isArray(data.props)
      ? [...new Set(data.props.flatMap((prop: unknown) => isRecord(prop) && typeof prop.name === 'string' ? [prop.name] : []))]
      : settings.props
    const installedSettings = { ...settings, size: data.size, tileSize: data.tileSize, view: data.view, props, wallSets: [] }
    if (!isMapSettings(installedSettings)) return []
    const map = readMapOutput(data, installedSettings, { allowDuplicateExitCells: true })
    if (!map) return []
    if (record?.roomMaterials) return map.version === 2
      ? changedRoomMaterials(game, { ...map, materialRevisions: record.roomMaterials })
        .map((material) => materialWithDisplayName(game, material)) : []

    // A v1 migration writes a new record without publishing the room again.
    const legacy = !record || record.revision === 1 ? legacyRegistration(game, maker, name, folder) : undefined
    const installedAt = legacy ? dateValue(legacy.updatedAt ?? legacy.at) : dateValue(record?.updatedAt)
    if (!Number.isFinite(installedAt)) return []
    const tilesets = map.version === 2 ? map.tilesets.map(({ name }) => name) : settings.tilesets
    const materials: Material[] = [
      ...Array.from(new Set(tilesets), (name) => ({ kind: 'tileset' as const, name })),
      ...(map.version === 2 ? Array.from(usedWallNames(map.walls), (name) => ({ kind: 'wall' as const, name })) : [])
    ]
    return materials.filter((material) => materialRegisteredAgainAt(game, material) > installedAt)
      .map((material) => materialWithDisplayName(game, { ...material, needsCheck: true }))
  } catch {
    // Registration handles unreadable records or destinations separately.
    return []
  }
}
