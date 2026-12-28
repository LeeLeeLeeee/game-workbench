import { readdirSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { aixelBundleLabel } from '../../shared/aixelImport'
import { aixelCutIds, aixelEdition, motionIds, type AixelBundle } from './aixelBundle'
import { requireSeparateRegistrationRoot } from './registeredDirectory'
import {
  contractPathProblem, registrationHash, registrationJson, registrationPath, safeRegistrationPath
} from './registrationOutput'
import {
  matchingMarker, parseV2, REGISTRATION_MARKER, registrationRecordPath, registrationSiblings,
  registrationWorkPath, validHash, type RegistrationV2
} from './registrationState'
import { isRecord } from '../workbench'

import { readMovementTrail } from '../../shared/snakeTrail'
import { aixelAssetName, aixelMaker } from './aixelIdentity'
export { aixelMaker, aixelMakerAsset } from './aixelIdentity'

type Check = { path: string; hash: string | null }

/**
 * A character moved in by `aixel migrate` installs only into the folder its record names. Without that folder the game
 * cannot take it in: the message says why and what to do (put the folder back, or move the record away to install anew).
 */
export class MigratedFolderMissing extends Error {
  constructor(readonly dir: string, readonly record: string) {
    super(`aixel migrate로 옮긴 캐릭터라 이전 기록 ${record}이 가리키는 원래 폴더 ${dir}에만 들일 수 있는데, 이 게임에 그 폴더가 없습니다. ` +
      `원래 폴더를 되돌려 놓은 뒤 다시 가져오세요. 새 폴더로 들이려면 이전 기록 파일을 다른 곳으로 옮긴 뒤 가져오세요.`)
  }
}

function hashes(raw: unknown) {
  if (!isRecord(raw)) return undefined
  const result = new Map<string, string>()
  const spellings = new Set<string>()
  for (const [path, hash] of Object.entries(raw)) {
    const spelling = path.normalize('NFC').toLowerCase()
    if (!safeRegistrationPath(path) || contractPathProblem(path) || !validHash(hash) || spellings.has(spelling)) return undefined
    result.set(path, hash)
    spellings.add(spelling)
  }
  return result
}

/** The cut IDs of the sheets last installed, by motion name. Sheets from v1 bundles have none. */
function cutIds(raw: unknown) {
  if (!isRecord(raw)) return undefined
  const result = new Map<string, string[]>()
  for (const [name, ids] of Object.entries(raw)) {
    const valid = Array.isArray(ids) ? aixelCutIds(ids, ids.length) : undefined
    if (valid) result.set(name, valid)
  }
  return result
}

export function readMigratedAixel(game: string, source: AixelBundle['source'], sameLibraryOnly = false) {
  const makerRoot = registrationPath(game, 'art/make')
  if (!makerRoot.stat?.isDirectory()) return undefined
  const found = readdirSync(makerRoot.path, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isDirectory() || !safeRegistrationPath(entry.name)) return []
    const path = `art/make/${entry.name}/aixel-managed.json`
    const raw = registrationJson(game, path)
    if (!isRecord(raw) || raw.assetId !== source.assetId || sameLibraryOnly && raw.libraryId !== source.libraryId) return []
    const gameFiles = hashes(raw.gameFiles)
    const bundleFiles = hashes(raw.bundleFiles)
    if (raw.version !== 1 || raw.managedBy !== 'aixel' || raw.libraryId !== source.libraryId ||
        raw.name !== entry.name || typeof raw.migratedAt !== 'string' || !Number.isFinite(Date.parse(raw.migratedAt)) ||
        !safeRegistrationPath(raw.registeredDir) || contractPathProblem(raw.registeredDir) ||
        !aixelEdition(raw.exportVersion) || !gameFiles?.has('asset.json')) {
      throw new Error(`이전 기록의 출처, 등록 위치 또는 파일 목록을 확인하세요. ${path}`)
    }
    const motions = motionIds(raw.motions, { lock: true })
    if ([...motions.keys()].some(name => !gameFiles.has(`${name}.png`))) {
      throw new Error(`이전 기록에 동작 PNG의 SHA-256이 없습니다. ${path}`)
    }
    if (raw.bundleFiles !== undefined && (!bundleFiles?.has('asset.json') ||
        [...motions.keys()].some(name => !bundleFiles.has(`${name}.png`)))) {
      throw new Error(`이전 기록의 묶음 파일 목록과 SHA-256을 확인하세요. ${path}`)
    }
    const dir = raw.registeredDir
    requireSeparateRegistrationRoot(game, dirname(registrationPath(game, dir).path))
    if (!registrationPath(game, dir).stat?.isDirectory()) throw new MigratedFolderMissing(dir, path)
    const marker = registrationJson(game, `${dir}/${REGISTRATION_MARKER}`)
    if (isRecord(marker) && Object.hasOwn(marker, 'source')) throw new Error(`이전한 캐릭터에 가져오기 출처가 이미 있습니다. ${dir}`)
    if (source.exportVersion < raw.exportVersion) throw new Error(`aixel ${aixelBundleLabel(raw.exportVersion)}으로 이미 이전했습니다.`)
    return [{ dir, marker, motions, gameFiles, bundleFiles, migratedAt: raw.migratedAt, version: raw.exportVersion,
      check: { path, hash: registrationHash(game, path) } }]
  })
  if (found.length > 1) throw new Error('같은 에셋 ID를 가진 이전 기록이 여러 개 있습니다.')
  return found[0]
}

/**
 * The hashes the last install wrote, for a game that came without its journals (git leaves them out). The import writes the
 * record and the marker together, so both must list the same files. Undefined when they leave any doubt.
 */
function installedWithoutJournal(game: string, dir: string, primary: string, raw: Record<string, unknown>, record: RegistrationV2, marker: unknown) {
  if (!isRecord(marker) || !isRecord(marker.source) || !isRecord(raw.source) ||
      marker.source.exportVersion !== raw.source.exportVersion) return undefined
  const installed = hashes(marker.files)
  const layoutHash = installed?.get(primary)
  if (!installed || !layoutHash || installed.size !== new Set([primary, ...Object.keys(record.files)]).size ||
      Object.entries(record.files).some(([path, file]) => installed.get(path) !== file.sha256)) return undefined
  // Only the marker has the hash of the layout, so check it against what else the record knows about that file.
  const written = isRecord(raw.aixelTransactionFiles) ? raw.aixelTransactionFiles[primary] : undefined
  if (written !== undefined && written !== layoutHash) return undefined
  if (record.kind !== 'character') return installed
  // Records from before these fields kept the installed layout only beside the journal.
  if (!isRecord(raw.aixelLayout) || !isRecord(raw.aixelMotions)) return undefined
  const path = dir + '/' + primary
  if (registrationHash(game, path) === layoutHash &&
      !isDeepStrictEqual(registrationJson(game, path), raw.aixelLayout)) return undefined
  return installed
}

export function readInstalledAixel(game: string, asset: string, bundle: AixelBundle) {
  const { source } = bundle
  const maker = aixelMaker(source.assetId)
  const recordPath = registrationRecordPath(maker)
  const raw = registrationJson(game, recordPath)
  if (raw === undefined) return undefined
  const record = parseV2(raw, maker, asset)
  if (!isRecord(raw) || !isRecord(raw.source) || raw.source.type !== source.type ||
      raw.source.libraryId !== source.libraryId || raw.source.assetId !== source.assetId) {
    throw new Error(`같은 에셋 ID를 다른 출처에서 이미 등록했습니다. ${source.assetId}`)
  }
  if (record.kind !== bundle.kind) throw new Error('설치한 묶음과 가져올 묶음의 종류가 다릅니다.')
  const version = raw.source.exportVersion
  if (!aixelEdition(version)) throw new Error(`등록 기록의 묶음 번호를 확인하세요. ${recordPath}`)
  if (version > source.exportVersion) throw new Error(`게임에 ${aixelBundleLabel(version)}이 이미 들어 있습니다.`)
  let same = version === source.exportVersion
  if (same && raw.bundleHash !== bundle.hash) throw new Error('같은 묶음에 다른 내용이 들어 있습니다.')

  const originalMarker = registrationJson(game, `${record.dir}/${REGISTRATION_MARKER}`)
  const dirs = record.kind === 'effect' ? [] : registrationSiblings(game, record)
  if (matchingMarker(originalMarker, record)) dirs.unshift(record.dir)
  if (dirs.length !== 1) throw new Error(`기존 등록 표식의 위치를 확인하세요. ${record.dir}`)
  const dir = dirs[0]
  const checks: Check[] = [{ path: recordPath, hash: registrationHash(game, recordPath) }]

  const oldBundle = hashes(raw.aixelBundleFiles)
  const handEditFiles = raw.aixelMigration === true && Array.isArray(raw.aixelMigrationHandEdits)
    ? raw.aixelMigrationHandEdits.filter((path): path is string => typeof path === 'string' && Object.hasOwn(record.files, path)) : []
  // Adoption kept the game PNGs, so the first update compares these motions against the installed pictures.
  for (const path of handEditFiles) oldBundle?.set(path, record.files[path].sha256)
  if (raw.aixelMigration === true && oldBundle) {
    for (const [path, file] of Object.entries(record.files)) {
      const hash = oldBundle.get(file.source)
      if (!oldBundle.has(path) && hash) oldBundle.set(path, hash)
    }
  }
  const posesPath = basename(record.dir) + '.poses.png'
  // An import that skipped the poses never recorded their bundle hash or installed PNG.
  const posesSkipped = same && bundle.kind === 'item' && bundle.madeFor !== null &&
    oldBundle !== undefined && !oldBundle.has(posesPath) && !Object.hasOwn(record.files, posesPath)
  // An older installer can record the same edition while dropping the two extra sheets.
  if (same && bundle.kind === 'character') {
    const saved = isRecord(raw.aixelLayout) && isRecord(raw.aixelLayout.motions) ? raw.aixelLayout.motions : {}
    for (const [name, { motion, path }] of bundle.motions) {
      const old = saved[name]
      const extra = motion.weaponless
      if (!extra || !isRecord(old) || isDeepStrictEqual(old.weaponless, extra)) continue
      if (extra.sheetSha256 !== bundle.hashes[path] || registrationHash(game, dir + '/' + path) !== extra.sheetSha256) continue
      same = false
      break
    }
  }
  const compareInstalled = !same || posesSkipped
  const work = registrationWorkPath(record.registrationId, record.transactionId)
  const path = work + '/journal'
  const journal = compareInstalled ? registrationJson(game, path) : undefined
  const marker = dir === record.dir ? originalMarker : registrationJson(game, `${dir}/${REGISTRATION_MARKER}`)
  const installed = new Map<string, string>()
  let oldMarker: unknown
  let legacyLayout: unknown
  if (compareInstalled) {
    const entries = isRecord(journal) && journal.state === 'complete' && journal.maker === maker &&
      journal.nextHash === checks[0].hash && Array.isArray(journal.files) ? journal.files : []
    for (const [index, entry] of entries.entries()) {
      if (!isRecord(entry) || entry.gamePath || !safeRegistrationPath(entry.path) || !validHash(entry.after)) continue
      installed.set(entry.path, entry.after)
      // Staged output can be hard-linked to the live file. Use it only when its bytes still match the journal.
      if (entry.path === REGISTRATION_MARKER || (entry.path === 'asset.json' && !isRecord(raw.aixelLayout))) {
        const slot = `${work}/staged/${index}`
        if (registrationHash(game, slot) === entry.after) {
          if (entry.path === REGISTRATION_MARKER) oldMarker = registrationJson(game, slot)
          else legacyLayout = registrationJson(game, slot)
        }
      }
    }
    const primary = record.kind === 'effect' ? 'effect.json' : 'asset.json'
    const recorded = journal === undefined ? installedWithoutJournal(game, dir, primary, raw, record, marker) : undefined
    for (const [file, hash] of recorded ?? []) installed.set(file, hash)
    if (!recorded && [primary, REGISTRATION_MARKER, ...Object.keys(record.files)].some(file => !installed.has(file))) {
      throw new Error(`지난 설치 일지를 찾지 못해 게임에서 고친 파일을 확인할 수 없습니다. ${path}`)
    }
    checks.push({ path, hash: registrationHash(game, path) })
  }
  const savedMotions = raw.aixelMotions ?? (isRecord(oldMarker) ? oldMarker.motions : undefined)
  // Adoption leaves the game's files intact. A basis synthesized for the comparison bundle enters the game on its first update.
  const synthesizedBasis = raw.aixelMigration === true && !Object.hasOwn(record.files, '기준그림.png') &&
    oldBundle?.has('기준그림.png') && isRecord(savedMotions) && !Object.hasOwn(savedMotions, '기준그림')
  if (synthesizedBasis) oldBundle?.delete('기준그림.png')
  // The first format put only the basis motion in the marker.
  const motions = same || record.kind !== 'character' ? new Map<string, string>() :
    motionIds(savedMotions ?? (isRecord(marker) ? marker.motions : undefined), { requireBasis: !synthesizedBasis })
  const oldLayout = isRecord(raw.aixelLayout) ? raw.aixelLayout : isRecord(legacyLayout) ? legacyLayout : undefined
  const ids = (value: unknown) => new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [])
  return { retained: ids(raw.aixelRetained), skipped: ids(raw.aixelSkipped), aliases: ids(raw.aixelAliases),
    record, dir, marker, motions, version, same, posesSkipped, installed, oldLayout, checks, oldBundle, handEditFiles,
    production: isRecord(raw.aixelProduction) ? raw.aixelProduction : undefined, oldHands: isRecord(raw.aixelBundleHands) ? raw.aixelBundleHands : undefined,
    oldTrail: readMovementTrail(raw.aixelBundleTrail), trailKept: raw.aixelTrailKept === true, oldCutIds: cutIds(raw.aixelCutIds), sentCutIds: cutIds(raw.aixelBundleCutIds), oldMaterials: raw.aixelMaterials, oldBundleMaterials: raw.aixelBundleMaterials }
}

/** Resolve the game name by identity, including characters migrated from this game. */
export function installedPoseCharacter(game: string, libraryId: string, assetId: string) {
  const maker = aixelMaker(assetId)
  const path = registrationRecordPath(maker)
  const raw = registrationJson(game, path)
  if (raw !== undefined) {
    const source = isRecord(raw) && isRecord(raw.source) ? raw.source : undefined
    if (!isRecord(raw) || raw.kind !== 'character' || source?.type !== 'asset-tool' ||
        source.libraryId !== libraryId || source.assetId !== assetId) return { dir: null, paths: [path] }
    const record = parseV2(raw, maker, aixelAssetName(assetId))
    const dir = [record.dir, ...registrationSiblings(game, record)].filter(dir =>
      matchingMarker(registrationJson(game, dir + '/' + REGISTRATION_MARKER), record))
    return { dir: dir.length === 1 ? dir[0] : null, paths: [path, ...dir.map(dir => dir + '/' + REGISTRATION_MARKER)] }
  }
  try {
    const migrated = readMigratedAixel(game, { type: 'asset-tool', libraryId, assetId, exportVersion: Number.MAX_SAFE_INTEGER }, true)
    return { dir: migrated?.dir ?? null, paths: migrated ? [path, migrated.check.path] : [path] }
  } catch (error) {
    // The holder is not in this game; the item says so first and adds why the character cannot come in yet.
    if (!(error instanceof MigratedFolderMissing)) throw error
    return { dir: null, paths: [path, error.record], missing: error }
  }
}
