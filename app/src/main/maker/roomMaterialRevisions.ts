import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { PNG } from 'pngjs'
import { isPropLight } from '../../shared/maker/prop'
import type { RoomMaterialChange, RoomPropImage } from '../../shared/maker/room'
import { isMapSettings, readMapOutput, type MapSettings, type MapV2 } from '../../shared/maker/map'
import { aixelMaker, aixelUuid } from '../assets/aixelIdentity'
import { readAssetInfo } from '../assets/layout'
import { readRegistration } from '../assets/registrationState'
import { REGISTRATION_MARKER, registrationJson } from '../assets/registrationOutput'
import { detailRects, fitsDetailImage, readTerrainDetail, TERRAIN_DETAIL_PNG } from '../../shared/maker/terrainDetail'
import { readTilesetMotion, readTilesetVariants, type TilesetMotion } from '../../shared/maker/tileset'
import { usedWallNames } from '../../shared/maker/roomWalls'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registeredDirectory } from '../assets/registeredDirectory'
import { readJsonOptional, sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { makeDisplayName } from './management'
import { createMakeStore } from './store'

type RoomProps = Partial<Pick<MapV2, 'props' | 'exits' | 'pictures'>>
type RoomMaterials = Pick<MapV2, 'tilesets' | 'walls'> & RoomProps & Partial<Pick<MapV2, 'view' | 'terrains'>> & { heightFaces?: string }
type Revisions = Record<string, string | null>
export interface RoomMaterialRevisions { tilesets: Revisions; wallSets: Revisions; materials?: Revisions; propLights?: Revisions }
type Material = RoomMaterialChange

export const hashRoomMaterial = (...files: Buffer[]): string => sha256(JSON.stringify(files.map(sha256)))

// Keep the old box-wall hash when the declared file is still present.
export function legacyWallHashPictures(game: string, folder: string, meta: Record<string, unknown>): Buffer[] {
  if (meta.version !== 3 || !isRecord(meta.shade) || meta.shade.file !== 'shade.png') return []
  const rel = join(folder, 'shade.png')
  if (!existsSync(resolveInside(game, rel))) return []
  return [readFileSync(resolveInside(game, rel, { mustBeFile: true }))]
}

function tilesetRevision(data: Buffer, meta: Record<string, unknown>, read: (name: string) => Buffer): string | null {
  const images = meta.layout === 47 ? ['tiles.png', 'lower.png'] : ['tiles.png']
  const variants = 'variants' in meta ? readTilesetVariants(meta.variants) : undefined
  if (variants === null) return null
  if (variants) images.push(variants.file)
  const bytes = [data, ...images.map(read)]
  const motion = readTilesetMotion(meta)
  if (motion) bytes.push(...(readTilesetMotionPictures(motion, read) ?? []))

  if (meta.terrainDetail === undefined) return hashRoomMaterial(...bytes)
  const { tileWidth, tileHeight } = meta
  if (typeof tileWidth !== 'number' || typeof tileHeight !== 'number') return null
  // The renderer checks lower transparency. Those source pictures are already in the hash.
  const detail = readTerrainDetail(meta, [tileWidth, tileHeight], variants ?? { upper: 0, lower: 0 }, false)
  if (!detail) return null
  const rects = detailRects(detail)
  if (!rects.length) return hashRoomMaterial(...bytes)
  const picture = read(TERRAIN_DETAIL_PNG)
  if (!fitsDetailImage(rects, PNG.sync.read(picture))) return null
  return hashRoomMaterial(...bytes, picture)
}

// Keep the static hash usable if an optional strip is missing. Hash the strips together when they can all be read.
export function readTilesetMotionPictures({ files }: TilesetMotion, read: (file: string) => Buffer): Buffer[] | null {
  try {
    return [files.tiles, files.lower, ...(files.variants ? [files.variants] : [])].map(read)
  } catch {
    return null
  }
}

export function roomTilesetSource(game: string, name: string, finished: boolean): string | null {
  const registered = registeredDirectory(game, name)
  if (existsSync(join(registered, 'tileset.json'))) return relative(game, registered)
  return finished ? join('art', 'make', name) : null
}

export function roomPropSource(game: string, name: string, store: ReturnType<typeof createMakeStore>, allowDraft: boolean) {
  const registered = registeredDirectory(game, name)
  if (existsSync(join(registered, 'prop.json'))) return { folder: relative(game, registered), installed: true }
  if (allowDraft && store.readSpec(name)?.kind === 'prop' && store.readStatus(name)?.steps['05-prop']?.state === 'done') {
    return { folder: join('art', 'make', name), installed: false }
  }
  return null
}

export function roomPropNames(map: RoomProps): Set<string> {
  return new Set([...(map.props ?? []).map(({ name }) => name), ...(map.exits ?? []).flatMap(({ frame, openFrame, lockedFrame }) =>
    [frame, openFrame, lockedFrame].filter((name): name is string => name !== undefined)),
  ...(map.pictures ?? []).flatMap(({ prop }) => prop ? [prop] : [])])
}

export function roomTerrainMaterialNames(room: Pick<RoomMaterials, 'terrains'>): Set<string> {
  return new Set(room.terrains?.flatMap(({ material }) => material ? [material] : []))
}

function terrainMaterialRevisions(room: RoomMaterials, read: (name: string) => string | null): Pick<RoomMaterialRevisions, 'materials'> {
  const names = roomTerrainMaterialNames(room)
  return names.size ? { materials: Object.fromEntries([...names].map((name) => [name, read(name)])) } : {}
}

const propLightHash = (light: unknown): string | null => isPropLight(light)
  ? sha256(JSON.stringify([light.color.toLowerCase(), light.radius, light.at])) : null

function propLightRevisions(room: RoomMaterials, read: (name: string) => string | null): Pick<RoomMaterialRevisions, 'propLights'> {
  const names = room.view === 'quarter' ? roomPropNames(room) : new Set<string>()
  return names.size ? { propLights: Object.fromEntries([...names].map((name) => [name, read(name)])) } : {}
}

export function usedRoomMaterialRevisions(room: RoomMaterials, revisions: RoomMaterialRevisions, props: Record<string, RoomPropImage>): RoomMaterialRevisions {
  return {
    tilesets: Object.fromEntries(room.tilesets.map(({ name }) => [name, revisions.tilesets[name] ?? null])),
    wallSets: Object.fromEntries([...usedWallNames(room.walls, room.heightFaces)].map((name) => [name, revisions.wallSets[name] ?? null])),
    ...terrainMaterialRevisions(room, (name) => revisions.materials?.[name] ?? null),
    ...propLightRevisions(room, (name) => propLightHash(props[name]?.light))
  }
}

function revision(game: string, { kind, name }: Material): string | null {
  if (!ASSET_NAME.test(name)) return null
  try {
    if (kind === 'prop') {
      const source = roomPropSource(game, name, createMakeStore(game), true)
      if (!source) return null
      const meta = readJsonOptional(resolveInside(game, join(source.folder, 'prop.json'), { mustBeFile: true }))
      return propLightHash(isRecord(meta) ? meta.light : undefined)
    }
    const registered = registeredDirectory(game, name)
    if (kind === 'material') {
      const file = (name: string) => readFileSync(resolveInside(game, relative(game, join(registered, name)), { mustBeFile: true }))
      return hashRoomMaterial(file('material.json'), file('tiles.png'))
    }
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
    const read = (name: string) => readFileSync(file(name))
    if (kind === 'tileset') return tilesetRevision(data, meta, read)
    const images = meta.version === 2 || meta.version === 3 ? ['walls.png'] : ['walls.png', 'walls-low.png']
    return hashRoomMaterial(data, ...images.map(read), ...legacyWallHashPictures(game, folder, meta))
  } catch {
    return null
  }
}

export function captureRoomMaterialRevisions(game: string, room: RoomMaterials): RoomMaterialRevisions {
  return {
    tilesets: Object.fromEntries(room.tilesets.map(({ name }) => [name, revision(game, { kind: 'tileset', name })])),
    wallSets: Object.fromEntries([...usedWallNames(room.walls, room.heightFaces)].map((name) => [name, revision(game, { kind: 'wall', name })])),
    ...terrainMaterialRevisions(room, (name) => revision(game, { kind: 'material', name })),
    ...propLightRevisions(room, (name) => revision(game, { kind: 'prop', name }))
  }
}

export const roomMaterialsChangedMessage = '재료가 다시 바뀌었습니다. 방 편집에서 게임에 다시 넣기를 눌러 방을 다시 그리세요.'

export function verifyRoomOutputMaterials(game: string, map: RoomMaterials & { materialRevisions?: unknown }): RoomMaterialRevisions | undefined {
  const rendered = map.materialRevisions
  // Outputs made before the editor recorded render hashes have no baseline to carry forward.
  if (rendered === undefined) {
    if (map.heightFaces) throw new Error(roomMaterialsChangedMessage)
    return undefined
  }
  const current = captureRoomMaterialRevisions(game, map)
  // Older v2 renders can be registered without a light baseline.
  if (!map.heightFaces && isRecord(rendered) && !Object.hasOwn(rendered, 'propLights')) delete current.propLights
  // Older renders have no standalone material hashes. Keep that baseline unknown until the next render.
  if (isRecord(rendered) && !Object.hasOwn(rendered, 'materials')) delete current.materials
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
    ...changed('wall', usedWallNames(room.walls, room.heightFaces), baseline.wallSets),
    ...changed('material', roomTerrainMaterialNames(room), baseline.materials),
    ...changed('prop', room.view === 'quarter' ? roomPropNames(room) : [], baseline.propLights)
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
    const marker = kind === 'material' ? registrationJson(game, join(folder, REGISTRATION_MARKER)) : undefined
    const source = isRecord(marker) ? marker.source : undefined
    const maker = isRecord(source) && source.type === 'asset-tool' && aixelUuid(source.assetId)
      ? aixelMaker(source.assetId) : join('art', 'make', name)
    const state = readRegistration(game, maker, name, folder)
    if (state.state !== 'v2' && state.state !== 'v1') return NaN
    if (state.state === 'v2') {
      if (state.record.kind !== kind) return NaN
      if (state.record.revision > 1) return Date.parse(state.record.updatedAt)
    }
    const metadata = registrationJson(game, join(folder, `${kind}.json`))
    if (!isRecord(metadata)) return NaN
    return dateValue(legacyRegistration(game, maker, name, folder)?.updatedAt)
  } catch {
    return NaN
  }
}

export function roomMaterialDisplayName(game: string, name: string): string {
  let registeredName: string | undefined
  try {
    const manifest = relative(game, join(registeredDirectory(game, name), 'asset.json'))
    const path = resolveInside(game, manifest, { mustBeFile: true })
    registeredName = readAssetInfo(dirname(path)).displayName
  } catch { /* use the maker name when the registered manifest is unavailable */ }
  return registeredName ?? makeDisplayName(game, name)
}

function materialWithDisplayName(game: string, material: Material): Material {
  const displayName = roomMaterialDisplayName(game, material.name)
  return displayName === material.name ? material : { ...material, displayName }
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
    const hashes = record?.roomMaterials
    const changes = hashes && map.version !== 1 ? changedRoomMaterials(game, { ...map, materialRevisions: hashes }) : []

    // A v1 migration writes a new record without publishing the room again.
    const legacy = !record || record.revision === 1 ? legacyRegistration(game, maker, name, folder) : undefined
    const installedAt = legacy ? dateValue(legacy.updatedAt ?? legacy.at) : dateValue(record?.updatedAt)
    const tilesets = map.version !== 1 ? map.tilesets.map(({ name }) => name) : settings.tilesets
    const materials: Material[] = [
      ...(!hashes ? Array.from(new Set(tilesets), (name) => ({ kind: 'tileset' as const, name })) : []),
      ...(!hashes && map.version !== 1 ? Array.from(usedWallNames(map.walls, map.version === 3 ? map.heightFaces : undefined), (name) => ({ kind: 'wall' as const, name })) : []),
      ...(!hashes?.materials && map.version !== 1 ? Array.from(roomTerrainMaterialNames(map), (name) => ({ kind: 'material' as const, name })) : [])
    ]
    if (Number.isFinite(installedAt)) {
      for (const material of materials) {
        if (materialRegisteredAgainAt(game, material) > installedAt) changes.push({ ...material, needsCheck: true })
      }
    }
    return changes.map((material) => materialWithDisplayName(game, material))
  } catch {
    // Registration handles unreadable records or destinations separately.
    return []
  }
}
