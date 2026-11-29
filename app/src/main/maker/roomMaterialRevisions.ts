import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { MapV2 } from '../../shared/maker/map'
import { usedWallNames } from '../../shared/maker/roomWalls'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registeredDirectory } from '../assets/transfer'
import { sha256, sha256File } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'

type RoomMaterials = Pick<MapV2, 'tilesets' | 'walls'>
type Revisions = Record<string, string | null>
export interface RoomMaterialRevisions { tilesets: Revisions; wallSets: Revisions }
type Material = { kind: 'tileset' | 'wall'; name: string }

function revision(game: string, { kind, name }: Material): string | null {
  if (!ASSET_NAME.test(name)) return null
  try {
    const folder = relative(game, registeredDirectory(game, name))
    resolveInside(game, folder, { mustExist: true })
    const file = (name: string) => resolveInside(game, join(folder, name), { mustBeFile: true })
    const config = file(kind === 'tileset' ? 'tileset.json' : 'wall.json')
    const data = readFileSync(config)
    const meta: unknown = JSON.parse(data.toString('utf8'))
    if (!isRecord(meta)) return null
    const images = kind === 'wall' ? ['walls.png', 'walls-low.png'] :
      meta.layout === 47 ? ['tiles.png', 'lower.png'] : ['tiles.png']
    return sha256(JSON.stringify([sha256(data), ...images.map((image) => sha256File(file(image)))]))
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
