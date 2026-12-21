import { readdirSync } from 'node:fs'
import { AIXEL_SET_PHASES, type AixelSetPhases, type AixelSource, type InstalledAixelEffectSet } from '../../shared/aixelImport'
import { PLAY_ID } from '../../shared/playAssets'
import { isRecord } from '../workbench'
import { aixelEdition } from './aixelBundle'
import { aixelEffectName, aixelUuid } from './aixelIdentity'
import { registrationBytes, registrationPath } from './registrationOutput'
import { validHash } from './registrationState'

export const effectSetRoot = 'assets/effect-sets'

interface InstalledSet extends InstalledAixelEffectSet {
  source: AixelSource
  bundleHash: string
  importedAt: string
}

export function readSet(game: string, id: string,
  bytes = registrationBytes(game, effectSetRoot + '/' + id + '/set.json')): InstalledSet | null {
  const raw: unknown = bytes === null ? undefined : JSON.parse(bytes.toString('utf8'))
  if (!isRecord(raw) || raw.version !== 1 || raw.id !== id || typeof raw.name !== 'string' || !raw.name.trim() ||
      !validHash(raw.bundleHash) || typeof raw.importedAt !== 'string' || !isRecord(raw.phases) || !isRecord(raw.source)) return null
  const { libraryId, assetId, exportVersion, type } = raw.source
  if (type !== 'asset-tool' || typeof libraryId !== 'string' || !libraryId || !aixelUuid(assetId) ||
      id !== aixelEffectName(assetId) || !aixelEdition(exportVersion)) return null
  const phases: AixelSetPhases = { cast: null, travel: null, hit: null, end: null }
  for (const phase of AIXEL_SET_PHASES) {
    const value = raw.phases[phase]
    if (value === null) continue
    if (typeof value !== 'string' || !PLAY_ID.test(value)) return null
    phases[phase] = value
  }
  return { id, name: raw.name, phases, source: { type, libraryId, assetId, exportVersion },
    importedAt: raw.importedAt, bundleHash: raw.bundleHash }
}

export function readImportedEffectSets(game: string): InstalledSet[] {
  const folder = registrationPath(game, effectSetRoot)
  if (!folder.stat?.isDirectory()) return []
  return readdirSync(folder.path, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isDirectory() || !PLAY_ID.test(entry.name)) return []
    try {
      const set = readSet(game, entry.name)
      return set ? [set] : []
    } catch { return [] }
  })
}

