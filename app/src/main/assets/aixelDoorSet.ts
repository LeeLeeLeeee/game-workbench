import { createHash } from 'node:crypto'
import { basename, dirname } from 'node:path'
import type { AixelSource } from '../../shared/aixelImport'
import { readExitFrameFields } from '../../shared/maker/prop'
import { EXIT_SIDES } from '../../shared/maker/topWalls'
import { isRecord } from '../../shared/validators'
import { aixelUuid } from './aixelIdentity'
import { registrationJson } from './registrationOutput'

const doorNamespace = Buffer.from('652e61a6c5f44e86a1fbd171a5bf4350', 'hex')
const states = ['closed', 'open', 'locked'] as const

function cellId(set: string, side: string, state: string, height?: string) {
  const hash = createHash('sha1').update(doorNamespace)
    .update(`${set}:${side}:${state}${height === 'low' ? ':low' : ''}`).digest()
  hash[6] = (hash[6] & 15) | 80
  hash[8] = (hash[8] & 63) | 128
  return hash.subarray(0, 16).toString('hex').replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5')
}

interface DoorSetPublication { hasLocked: boolean; cells: string[]; exportVersion: number }

/** The cell list is usable after aixel commits that exact set version. */
export function readDoorSetPublication(folder: string, source: AixelSource, meta: Record<string, unknown>): DoorSetPublication | undefined {
  const fields = readExitFrameFields(meta)
  if (!fields || basename(folder) !== source.assetId || (fields.exitWallHeight ? meta.exitLayer !== undefined : meta.exitLayer !== 'floor')) return
  try {
    const manifest = registrationJson(folder, 'export.json')
    if (!isRecord(manifest) || manifest.assetId !== source.assetId || manifest.libraryId !== source.libraryId ||
        manifest.exportVersion !== source.exportVersion || !isRecord(manifest.doorSet) || !aixelUuid(manifest.doorSet.assetId)) return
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
    if (!Array.isArray(published) || !published.includes(source.assetId) || published.some(id => !ids.includes(id)) ||
        new Set(published).size !== published.length) return
    const proof = registrationJson(root, '.door-sets/' + set + '.json')
    const { libraryId, exportVersion } = source
    if (!isRecord(proof) || proof.version !== 1 || proof.assetId !== set || proof.libraryId !== libraryId ||
        proof.exportVersion !== exportVersion || !Array.isArray(proof.cells) || proof.cells.length !== published.length ||
        new Set(proof.cells).size !== published.length || !proof.cells.every(id => published.includes(id))) return
    if (published.length === ids.length) return { hasLocked: true, cells: ids, exportVersion }
    const unlocked = cells.filter(cell => cell.state !== 'locked')
    if (published.length === unlocked.length && unlocked.every(cell => published.includes(cell.id))) {
      return { hasLocked: false, cells: ids, exportVersion }
    }
  } catch {
    // A missing or unreadable proof leaves the set status unconfirmed.
    return
  }
}

export function readInstalledDoorCell(raw: unknown) {
  if (!isRecord(raw) || raw.kind !== 'prop' || !isRecord(raw.source)) return
  const { type, assetId, libraryId, exportVersion } = raw.source
  if (type !== 'asset-tool' || !aixelUuid(assetId) || typeof libraryId !== 'string' || !libraryId.trim() ||
      typeof exportVersion !== 'number' || !Number.isSafeInteger(exportVersion) || exportVersion < 1) return
  const evidence = raw.aixelDoorSet
  const evidenceVersion = isRecord(evidence) && evidence.exportVersion !== undefined ? evidence.exportVersion : exportVersion
  const publication = typeof evidenceVersion === 'number' && Number.isSafeInteger(evidenceVersion) &&
    evidenceVersion >= 1 && evidenceVersion <= exportVersion && isRecord(evidence) && typeof evidence.hasLocked === 'boolean' && Array.isArray(evidence.cells) &&
    (evidence.cells.length === 12 || evidence.cells.length === 18) && evidence.cells.every(aixelUuid) &&
    new Set(evidence.cells).size === evidence.cells.length && evidence.cells.includes(assetId)
    ? { hasLocked: evidence.hasLocked, cells: evidence.cells, exportVersion: evidenceVersion } : undefined
  return { assetId, libraryId, exportVersion, publication }
}

export function withdrawnDoorCells(cells: ReadonlyMap<string, NonNullable<ReturnType<typeof readInstalledDoorCell>>>) {
  const key = (library: string, asset: string) => library + ':' + asset
  const latest = new Map<string, { version: number; hasLocked: boolean }>()
  for (const { libraryId, publication } of cells.values()) {
    if (!publication) continue
    const { exportVersion } = publication
    for (const id of publication.cells) {
      const cell = key(libraryId, id)
      const previous = latest.get(cell)
      if (!previous || exportVersion > previous.version || exportVersion === previous.version && publication.hasLocked) {
        latest.set(cell, { version: exportVersion, hasLocked: publication.hasLocked })
      }
    }
  }
  return [...cells].flatMap(([name, { libraryId, assetId }]) => {
    const publication = latest.get(key(libraryId, assetId))
    return publication && !publication.hasLocked ? [name] : []
  })
}
