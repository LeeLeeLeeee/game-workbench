import { createHash } from 'node:crypto'
import { basename, dirname } from 'node:path'
import type { AixelSource } from '../../shared/aixelImport'
import { readExitFrameFields } from '../../shared/maker/prop'
import { EXIT_SIDES } from '../../shared/maker/topWalls'
import { isRecord } from '../../shared/validators'
import { sha256 } from '../infra/jsonStore'
import { aixelUuid } from './aixelIdentity'
import { registrationBytes, registrationJson, withRegistrationDirectoryListing } from './registrationOutput'

const doorNamespace = Buffer.from('652e61a6c5f44e86a1fbd171a5bf4350', 'hex')
const states = ['closed', 'open', 'locked'] as const

function cellId(set: string, side: string, state: string, height?: string) {
  const hash = createHash('sha1').update(doorNamespace)
    .update(`${set}:${side}:${state}${height === 'low' ? ':low' : ''}`).digest()
  hash[6] = (hash[6] & 15) | 80
  hash[8] = (hash[8] & 63) | 128
  return hash.subarray(0, 16).toString('hex').replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5')
}

interface DoorSetPublication { hasLocked: boolean; cells: string[] }

/** Only the authored cell list can prove that the locked column was omitted. */
export function readDoorSetPublication(folder: string, source: AixelSource, meta: Record<string, unknown>): DoorSetPublication | undefined {
  const fields = readExitFrameFields(meta)
  if (!fields || basename(folder) !== source.assetId || (fields.exitWallHeight ? meta.exitLayer !== undefined : meta.exitLayer !== 'floor')) return
  try {
    const manifest = registrationJson(folder, 'export.json')
    if (!isRecord(manifest) || !isRecord(manifest.doorSet) || !aixelUuid(manifest.doorSet.assetId)) return
    const doorSet = manifest.doorSet
    const set = manifest.doorSet.assetId
    const root = dirname(folder)
    const frames: { side: string; height?: 'high' | 'low' }[] = EXIT_SIDES.map(side =>
      fields.exitWallHeight ? { side, height: 'high' } : { side })
    if (fields.exitWallHeight) frames.push({ side: 'down', height: 'low' }, { side: 'side-right', height: 'low' })
    const cells = frames.flatMap(({ side, height }) => states.map(state => ({ id: cellId(set, side, state, height), side, state, height })))
    if (!cells.some(({ id, side, state, height }) =>
      id === source.assetId && side === fields.exitSide && state === fields.exitState && height === fields.exitWallHeight &&
      side === doorSet.side && state === doorSet.state && height === doorSet.height)) return
    const ids = cells.map(cell => cell.id)
    const published = doorSet.cells
    if (published !== undefined) {
      if (!Array.isArray(published) || !published.includes(source.assetId) || published.some(id => !ids.includes(id)) ||
          new Set(published).size !== published.length) return
      if (published.length === ids.length) return { hasLocked: true, cells: ids }
      const unlocked = cells.filter(cell => cell.state !== 'locked')
      if (published.length === unlocked.length && unlocked.every(cell => published.includes(cell.id))) {
        return { hasLocked: false, cells: ids }
      }
      return
    }
    return withRegistrationDirectoryListing(root, () => {
      for (const { id, side, state, height } of cells) {
        const exported = registrationJson(root, id + '/export.json')
        const bytes = registrationBytes(root, id + '/prop.json')
        if (!isRecord(exported) || exported.version !== 2 || exported.kind !== 'prop' || exported.libraryId !== source.libraryId ||
            exported.assetId !== id || exported.exportVersion !== source.exportVersion || !isRecord(exported.doorSet) ||
            exported.doorSet.assetId !== set || exported.doorSet.side !== side || exported.doorSet.state !== state ||
            exported.doorSet.height !== height || !isRecord(exported.files) || !bytes || exported.files['prop.json'] !== sha256(bytes)) return
        const prop: unknown = JSON.parse(bytes.toString('utf8'))
        if (!isRecord(prop) || prop.tileSize !== meta.tileSize || prop.exitLayer !== meta.exitLayer) return
        const other = readExitFrameFields(prop)
        if (!other || other.exitSet !== fields.exitSet || other.exitState !== state ||
            other.exitSide !== side || other.exitWallHeight !== height) return
      }
      return { hasLocked: true, cells: ids }
    })
  } catch {
    // An unreadable sibling cannot prove omission. Its own import is validated independently.
    return
  }
}

export function readInstalledDoorCell(raw: unknown) {
  if (!isRecord(raw) || raw.kind !== 'prop' || !isRecord(raw.source)) return
  const { type, assetId, libraryId, exportVersion } = raw.source
  if (type !== 'asset-tool' || !aixelUuid(assetId) || typeof libraryId !== 'string' || !libraryId.trim() ||
      typeof exportVersion !== 'number' || !Number.isSafeInteger(exportVersion) || exportVersion < 1) return
  const evidence = raw.aixelDoorSet
  const publication = isRecord(evidence) && typeof evidence.hasLocked === 'boolean' && Array.isArray(evidence.cells) &&
    (evidence.cells.length === 12 || evidence.cells.length === 18) && evidence.cells.every(aixelUuid) &&
    new Set(evidence.cells).size === evidence.cells.length && evidence.cells.includes(assetId)
    ? { hasLocked: evidence.hasLocked, cells: evidence.cells } : undefined
  return { assetId, libraryId, exportVersion, publication }
}

export function withdrawnDoorCells(cells: ReadonlyMap<string, NonNullable<ReturnType<typeof readInstalledDoorCell>>>) {
  const key = (library: string, asset: string) => library + ':' + asset
  const latest = new Map<string, { version: number; hasLocked: boolean }>()
  for (const { libraryId, exportVersion, publication } of cells.values()) {
    if (!publication) continue
    for (const id of publication.cells) {
      const cell = key(libraryId, id)
      const previous = latest.get(cell)
      if (!previous || exportVersion > previous.version || exportVersion === previous.version && publication.hasLocked) {
        latest.set(cell, { version: exportVersion, hasLocked: publication.hasLocked })
      }
    }
  }
  return [...cells].flatMap(([name, { libraryId, assetId, exportVersion }]) => {
    const publication = latest.get(key(libraryId, assetId))
    return publication && !publication.hasLocked && publication.version >= exportVersion ? [name] : []
  })
}
