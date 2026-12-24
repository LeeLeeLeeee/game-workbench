import { mkdirSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { isMigrationAseprite, type MigrationBundle, type MigrationEntry, type MigrationFileHashes, type MigrationPlan } from '../../shared/migration'
import { readAixelBundle } from '../assets/aixelBundle'
import { itemProduction } from '../assets/aixelKindBundle'
import { effectLayers, jsonHash } from '../assets/aixelKindImport'
import { picture, picturePath, samePixels } from '../assets/aixelFiles'
import { aixelAssetName, aixelEffectName, aixelMaker } from '../assets/aixelIdentity'
import { requireSeparateRegistrationRoot } from '../assets/registeredDirectory'
import { OUTPUT_CONTRACT_VERSION, REGISTRATION_MARKER, registrationBytes, registrationHash, registrationJson, registrationPath } from '../assets/registrationOutput'
import { parseV2, registrationRecordPath, registrationWorkPath, type RegistrationV2 } from '../assets/registrationState'
import { executeRegistration, recoverRegistration, RegistrationConflict, registrationJsonBytes, withRegistrationLock, type RegistrationCheckpoint, type RegistrationWrite } from '../assets/registrationTransaction'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'

export function sourceChange(root: string, entry: MigrationEntry, except: string[] = []) {
  return [...Object.entries(entry.source.files), ...entry.source.absentPaths.map(path => [path, null] as const)]
    .find(([path, hash]) => !except.includes(path) && registrationHash(root, path) !== hash)?.[0]
}

export const targetConflict = (path: string) => new RegistrationConflict({ current: path, target: path, token: sha256(path) })

export function migrationBundle(plan: MigrationPlan, entry: MigrationEntry, reserved: MigrationBundle, published = false) {
  if (reserved.dir !== `assets/${entry.assetId}/migration/bundle`) throw new Error('비교용 묶음의 경로를 확인하세요.')
  const folder = registrationPath(plan.library.root, published ? `exports/${entry.assetId}` : reserved.dir).path
  const bundle = readAixelBundle(folder)
  if (bundle.kind === 'effect-set' || bundle.kind === 'background' || bundle.kind === 'ui' || bundle.source.libraryId !== plan.library.libraryId || bundle.source.assetId !== entry.assetId ||
      bundle.source.exportVersion !== reserved.exportVersion || bundle.kind !== entry.source.kind ||
      !isDeepStrictEqual({ ...bundle.hashes, 'export.json': registrationHash(folder, 'export.json') }, reserved.files)) {
    throw targetConflict(folder)
  }
  return bundle
}

function target(plan: MigrationPlan, entry: MigrationEntry, transaction: string) {
  const dest = entry.source.destination
  if (dest.mode !== 'registered' || !entry.assetId) throw new Error('채택할 기존 등록 경로를 확인하세요.')
  const root = plan.source.root
  const dir = dest.registeredDir
  const maker = aixelMaker(entry.assetId)
  const asset = entry.source.kind === 'effect' ? aixelEffectName(entry.assetId) : aixelAssetName(entry.assetId)
  const owner = { planId: plan.planId, entryId: entry.entryId, makerDir: dest.makerDir }
  const path = registrationWorkPath(entry.entryId, transaction) + '/journal'
  return { root, dir, maker, asset, owner, path }
}

export function installedMigration(plan: MigrationPlan, entry: MigrationEntry, transaction: string) {
  const { root, dir, maker, asset, owner, path } = target(plan, entry, transaction)
  const raw = registrationJson(root, path)
  if (raw === undefined) return null
  if (!isRecord(raw) || raw.maker !== maker || raw.dir !== dir || !isDeepStrictEqual(raw.migration, owner)) throw targetConflict(path)
  if (raw.state !== 'complete') return null
  const recordPath = registrationRecordPath(maker)
  if (registrationHash(root, recordPath) !== raw.nextHash) throw targetConflict(recordPath)
  const record = parseV2(registrationJson(root, recordPath), maker, asset)
  if (record.transactionId !== transaction || record.dir !== dir || record.registrationId !== entry.entryId ||
      !Array.isArray(raw.files)) throw targetConflict(path)
  const files: MigrationFileHashes = {}
  for (const file of raw.files) {
    if (!isRecord(file) || typeof file.path !== 'string' || typeof file.after !== 'string') throw targetConflict(path)
    const live = file.gamePath ? file.path : dir + '/' + file.path
    if (registrationHash(root, live) !== file.after) throw targetConflict(live)
    if (!file.gamePath && file.path !== REGISTRATION_MARKER) Object.defineProperty(files, file.path, { value: file.after, enumerable: true })
  }
  const changed = sourceChange(root, entry, [dir + '/' + REGISTRATION_MARKER, ...entry.ownership?.paths ?? []])
  if (changed) throw targetConflict(changed)
  return { record, files }
}

/** Returns null if this ID has no journal, or restored if an interrupted installation was undone. */
export function recoverMigrationRegistration(plan: MigrationPlan, entry: MigrationEntry, transaction: string) {
  const { root, dir, maker, asset, owner, path } = target(plan, entry, transaction)
  const raw = registrationJson(root, path)
  if (raw === undefined) return null
  if (!isRecord(raw) || raw.maker !== maker || raw.dir !== dir || !isDeepStrictEqual(raw.migration, owner)) throw targetConflict(path)
  if (raw.state === 'prepared' || raw.state === 'probing') {
    const result = recoverRegistration(root, maker, asset, path)
    if (result.state === 'restored') return 'restored' as const
  }
  if (raw.state === 'restored') return 'restored' as const
  const installed = installedMigration(plan, entry, transaction)
  if (!installed) throw targetConflict(path)
  return installed
}

export function adoptMigration(plan: MigrationPlan, entry: MigrationEntry, transaction: string, checkpoint?: (point: RegistrationCheckpoint) => void) {
  const { root, dir, maker, asset, owner } = target(plan, entry, transaction)
  const reserved = entry.prepared?.bundle
  if (!reserved) throw new Error('비교용 묶음이 없습니다.')
  const bundle = migrationBundle(plan, entry, reserved)
  const makerLock = owner.makerDir ?? maker
  requireSeparateRegistrationRoot(root, dirname(registrationPath(root, dir).path))
  withRegistrationLock(root, makerLock, dir, () => {
    const changed = sourceChange(root, entry)
    if (changed) throw targetConflict(changed)
    const markerPath = dir + '/' + REGISTRATION_MARKER
    const old = registrationJson(root, markerPath)
    if (isRecord(old) && 'source' in old || registrationHash(root, registrationRecordPath(maker))) throw targetConflict(markerPath)
    const primary = bundle.kind === 'effect' ? 'effect.json' : 'asset.json'
    const layout = registrationJson(root, dir + '/' + primary)
    if (!isRecord(layout)) throw targetConflict(dir + '/' + primary)
    const files: RegistrationV2['files'] = Object.create(null)
    const writes: RegistrationWrite[] = []
    const motionRefs: Record<string, { motionId: string }> = Object.create(null)
    const cuts: Record<string, string[]> = Object.create(null)
    const lockFiles: Record<string, string> = Object.create(null)
    const add = (path: string, bytes: Buffer, before: string | null, gamePath?: true) => writes.push({ path, bytes, before, gamePath })
    const savePicture = (bytes: Buffer) => {
      const hash = sha256(bytes)
      const path = picturePath(maker, hash)
      const before = registrationHash(root, path)
      if (before !== null && before !== hash) throw targetConflict(path)
      if (!before && !writes.some(write => write.gamePath && write.path === path)) add(path, bytes, null, true)
    }
    const adopt = (path: string, bundlePath: string, required = true) => {
      const bytes = registrationBytes(root, dir + '/' + path)
      if (!bytes) {
        if (required) throw targetConflict(dir + '/' + path)
        return false
      }
      const hash = sha256(bytes)
      lockFiles[path] = hash
      if (path !== 'asset.json') files[path] = { sha256: hash, role: 'output', writer: 'make', source: bundlePath, origin: 'adopted', state: 'active' }
      add(path, bytes, hash)
      if (path.toLowerCase().endsWith('.png')) savePicture(bytes)
      return true
    }
    adopt(primary, 'asset.json')
    const imagePaths = new Map<string, string>()
    let production: { installed: string | null; bundle: string | null; frameCount?: number } | undefined
    if ('image' in bundle) {
      const name = basename(dir)
      const effect = bundle.kind === 'effect' ? effectLayers(layout, name).main : null
      imagePaths.set(bundle.image, effect?.sheet.file ?? name + '.png')
      if (bundle.kind === 'item') imagePaths.set('item.poses.png', name + '.poses.png')
      const local = registrationJson(root, dir + '/' + bundle.metadata)
      if (bundle.kind === 'effect' && effect) {
        production = { installed: jsonHash(effect.sheet), bundle: jsonHash(bundle.sheet), frameCount: effect.sheet.frameCount }
      } else if (bundle.kind === 'item' && isRecord(local)) {
        production = { installed: jsonHash(itemProduction(local)), bundle: jsonHash(itemProduction(bundle.json)) }
      } else if (bundle.kind === 'prop' && isRecord(local)) {
        production = { installed: jsonHash(local), bundle: jsonHash(bundle.json) }
      }
    }
    const handEditFiles: string[] = []
    const handEditMotions = bundle.kind === 'character' && isMigrationAseprite(entry.prepared?.lastEdit)
      ? new Set([...bundle.motions.values()].map(({ path }) => path)) : new Set<string>()
    for (const [path, incoming] of bundle.inputs) {
      const gamePath = imagePaths.get(path) ?? path
      const exists = adopt(gamePath, path, path !== '기준그림.png' || bundle.kind !== 'character')
      if (!path.toLowerCase().endsWith('.png')) continue
      savePicture(incoming)
      if (!exists || !handEditMotions.has(path)) continue
      const original = picture(registrationBytes(root, dir + '/' + gamePath), gamePath, null)
      const next = picture(incoming, path, null)
      if (original && next && !samePixels(original, next)) handEditFiles.push(gamePath)
    }
    if (bundle.kind === 'character') {
      for (const [name, motion] of bundle.motions) {
        if (!files[motion.path]) continue
        motionRefs[name] = { motionId: motion.id }
        if (motion.cutIds) cuts[name] = motion.cutIds
      }
    }
    const materials = 'materials' in bundle ? bundle.materials : null
    const at = new Date().toISOString()
    const record = {
      version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset, kind: bundle.kind, dir, at, updatedAt: at, revision: 1,
      transactionId: transaction, sourceId: entry.assetId!, registrationId: entry.entryId, source: bundle.source,
      aixelMigration: true, bundleHash: bundle.hash, files, assetJsonFields: [], aixelMotions: motionRefs, aixelLayout: layout,
      aixelCutIds: cuts, aixelBundleFiles: reserved.files,
      ...(handEditFiles.length ? { aixelMigrationHandEdits: handEditFiles } : {}),
      ...(bundle.kind === 'character' ? { aixelBundleCutIds: bundle.cutIds,
        aixelBundleHands: Object.fromEntries([...bundle.motions].map(([name, { motion }]) => [name, motion.hand ?? null])) } : {}),
      ...(materials ? { aixelMaterials: materials, aixelBundleMaterials: materials } : {}),
      ...(production ? { aixelProduction: production } : {}),
      aixelTransactionFiles: Object.fromEntries(writes.filter(w => w.gamePath).map(w => [w.path, sha256(w.bytes!)]))
    } satisfies RegistrationV2 & Record<string, unknown>
    add(REGISTRATION_MARKER, registrationJsonBytes({ ...(isRecord(old) ? old : {}), version: 1, sourceId: record.sourceId,
      registrationId: record.registrationId, source: bundle.source, kind: bundle.kind, rig: bundle.rig,
      profile: bundle.profile, ...(materials ? { materials } : {}), motions: motionRefs, files: lockFiles }), registrationHash(root, markerPath))
    const changedPaths = new Set(writes.map(w => w.gamePath ? w.path : dir + '/' + w.path))
    const checks = [...Object.entries(entry.source.files).map(([path, hash]) => ({ path, hash })),
      ...entry.source.absentPaths.map(path => ({ path, hash: null }))].filter(({ path }) => !changedPaths.has(path))
    mkdirSync(registrationPath(root, maker).path, { recursive: true })
    executeRegistration(root, { maker, record, migration: owner, previousHash: null, destination: 'existing',
      settingsHash: registrationHash(root, '.workbench/settings.json'), statusHash: null, makerLayoutHash: null, checks, writes }, checkpoint)
  })
  const installed = installedMigration(plan, entry, transaction)
  if (!installed) throw targetConflict(dir)
  return installed
}
