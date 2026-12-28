import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { AixelFileCompare, AixelImportApply, AixelImportPlan } from '../../shared/aixelImport'
import { effectDefinition, effectLayers, isEffectLayerPath, newEffectLayer, parseEffect, type EffectFile } from '../../shared/playAssets'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { comparePixels, picture, type AixelInstallResult } from './aixelFiles'
import { aixelEffectName, type AixelBundle } from './aixelBundle'
import { aixelMaker, readInstalledAixel } from './aixelInstalled'
import { jsonHash } from './aixelKindImport'
import { fileHash } from './aixelMerge'
import { prepareImportedEffectBake } from './effectBake'
import { OUTPUT_CONTRACT_VERSION, registrationBytes, registrationPath } from './registrationOutput'
import { REGISTRATION_MARKER, registrationRecordPath, validHash, type OwnedRegistrationFile, type RegistrationV2 } from './registrationState'
import { executeRegistration, registrationJsonBytes, type RegistrationCheckpoint, type RegistrationWrite } from './registrationTransaction'

type ValueBundle = Extract<AixelBundle, { mode: 'values' | 'layers' }>
const metadata = 'effect.json'
const choiceId = 'file:effect.json'
const settingsPath = '.workbench/settings.json'

/**
 * Whether the game holds more than the last bundle's one sheet: updates of a sheet effect keep edits and added layers without
 * a word, but this import replaces the whole effect. `follow` is left out, as it was not always set on the first install.
 */
function editedSheetEffect(previous: NonNullable<ReturnType<typeof readInstalledAixel>>, effect: EffectFile, read: (path: string) => Buffer | null) {
  const sent = previous.production?.bundle
  if (!validHash(sent)) return false
  const [layer, ...others] = effectLayers(effect)
  if (others.length || effect.description || layer.style !== 'sheet' || jsonHash(layer.sheet) !== sent) return true
  const fresh = { ...newEffectLayer(layer.id, { style: 'sheet', sheet: layer.sheet }), follow: layer.follow }
  return !isDeepStrictEqual(layer, fresh) || fileHash(read(layer.sheet.file)) !== previous.oldBundle?.get(layer.sheet.file)
}

export function buildValueEffectPlan(folder: string, game: string, bundle: ValueBundle) {
  if (!registrationPath(game, 'project.godot').stat?.isFile()) throw new Error('Godot 게임 폴더를 지정하세요.')
  const { source } = bundle
  const gameAsset = aixelEffectName(source.assetId)
  const maker = aixelMaker(source.assetId)
  const previous = readInstalledAixel(game, gameAsset, bundle)
  const dir = previous?.dir ?? 'assets/effects/' + gameAsset
  if (!previous && registrationPath(game, dir).stat) throw new Error('같은 ID의 등록 에셋이 이미 있습니다. ' + dir)
  const reads = new Map<string, Buffer | null>()
  function read(path: string) {
    if (!reads.has(path)) reads.set(path, registrationBytes(game, path))
    return reads.get(path) ?? null
  }
  const settingsHash = fileHash(read(settingsPath))
  const current = read(dir + '/' + metadata)
  const original = current && parseEffect(JSON.parse(current.toString('utf8')))
  if (previous && (!original || !original.ok)) throw new Error('게임의 effect.json을 읽을 수 없습니다.')
  if (previous) read(dir + '/' + REGISTRATION_MARKER)

  const same = previous?.same
  const owned = Object.keys(previous?.record.files ?? {}).filter(isEffectLayerPath)
  const incoming = [...bundle.inputs.keys()].filter(isEffectLayerPath)
  const paths = [...new Set([...owned, ...incoming])].sort()
  const layered = paths.length > 0
  const previousProduction = previous?.production
  const sheets = (effect: Parameters<typeof effectLayers>[0]) => new Map(effectLayers(effect)
    .flatMap(layer => layer.style === 'sheet' ? [[layer.sheet.file, layer.sheet] as const] : []))
  const sheetEdited = !!previous && !same && !!original && original.ok &&
    editedSheetEffect(previous, original.value, path => read(dir + '/' + path))
  const currentSheets = original && original.ok ? sheets(original.value) : undefined
  const incomingSheets = sheets(bundle.effect)
  const rows: AixelFileCompare[] = [metadata, ...paths].map(path => {
    const base = previous?.oldBundle?.get(path) ?? null
    const local = read(dir + '/' + path)
    const gameHash = fileHash(local)
    const bundleHash = bundle.hashes[path] ?? null
    const gameChanged = !!previous && (gameHash !== (previous.installed.get(path) ?? null) ||
      path === metadata && (sheetEdited || isRecord(previousProduction) && previousProduction.keptValueEffect === true))
    const bundleChanged = base !== bundleHash
    const gamePicture = isEffectLayerPath(path) ? picture(local, join(game, dir, path), currentSheets?.get(path)?.frameCount ?? null, currentSheets?.get(path)?.display === 'smooth') : null
    const bundlePicture = isEffectLayerPath(path) ? picture(bundle.inputs.get(path), join(folder, path), incomingSheets.get(path)?.frameCount ?? null, incomingSheets.get(path)?.display === 'smooth') : null
    const basePicture = base && gameHash === base ? gamePicture : base && bundleHash === base ? bundlePicture : null
    const images = gamePicture || bundlePicture ? { base: basePicture?.ref ?? null, game: gamePicture?.ref ?? null, bundle: bundlePicture?.ref ?? null } : null
    return {
      path, state: !previous ? 'bundle-added' : gameChanged && bundleChanged ? 'both-changed' :
        gameChanged ? 'game-changed' : bundleChanged ? 'bundle-changed' : 'unchanged',
      base, game: gameHash, bundle: bundleHash, motion: null, images, pixels: comparePixels(basePicture, gamePicture, bundlePicture)
    }
  })
  const gameChanged = rows.some(row => row.state === 'game-changed' || row.state === 'both-changed')
  const bundleChanged = rows.some(row => row.base !== row.bundle)
  const conflict = !same && gameChanged && (layered || bundleChanged)
  const keepGame = !same && gameChanged && !conflict
  const files = same ? [] : rows
  if (conflict) files[0].state = 'both-changed'
  const plan: Omit<AixelImportPlan, 'planHash'> = {
    status: same ? 'same' : previous ? 'update' : 'first-install',
    source, name: bundle.name, kind: bundle.kind, why: null, bundle: folder, exportedAt: bundle.exportedAt,
    installed: previous ? { asset: gameAsset, dir, exportVersion: previous.version,
      displayName: original && original.ok ? original.value.name : bundle.name, importedAt: previous.record.updatedAt, base: 'import' } : null,
    bundleSummary: {
      base: rows.find(row => row.images?.bundle)?.images?.bundle ?? null,
      motions: [], colors: bundle.palette?.colors.length ?? 0, detail: bundle.detail
    },
    files, motions: [], choices: conflict ? [{ kind: 'file', id: choiceId, path: metadata, motion: null, pixels: null,
      ...(layered && { effectLayers: true as const, related: [metadata, ...paths] }) }] : [],
    gameKeeps: null, suggested: null
  }
  const originalSheets = new Map<string, Buffer>()
  if (original && original.ok) {
    for (const layer of effectLayers(original.value)) {
      if (layer.style !== 'sheet') continue
      const bytes = read(dir + '/' + layer.sheet.file)
      if (bytes) originalSheets.set(layer.sheet.file, bytes)
    }
  }
  const checks = [...(previous?.checks ?? []), ...[...reads].map(([path, bytes]) => ({ path, hash: fileHash(bytes) }))]
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, manifest: fileHash(registrationBytes(folder, 'export.json')), checks, plan }))
  return { plan: { ...plan, planHash }, previous, bundle, gameAsset, maker, dir, read, current, original, checks, settingsHash, keepGame, owned, originalSheets }
}

export function persistValueEffect(game: string, context: ReturnType<typeof buildValueEffectPlan>,
  answers: AixelImportApply['answers'], checkpoint?: (point: RegistrationCheckpoint) => void): AixelInstallResult {
  const { bundle, previous, maker, gameAsset, dir, original, current } = context
  const { source } = bundle
  const keep = context.keepGame || answers[choiceId]?.pick === 'keep-game'
  const effect = keep && original && original.ok ? original.value : { ...bundle.effect, id: gameAsset }
  const bytes = keep && current ? current : registrationJsonBytes(effectDefinition(effect))
  const writes: RegistrationWrite[] = []
  function add(path: string, data: Buffer | null) {
    writes.push({ path, before: fileHash(context.read(dir + '/' + path)), bytes: data })
  }
  add(metadata, bytes)
  const sheet = keep ? context.originalSheets.get('sheet.png') ?? null : null
  const layerSheets = new Map(keep ? context.originalSheets : bundle.inputs)
  for (const path of layerSheets.keys()) if (!isEffectLayerPath(path)) layerSheets.delete(path)
  const ownedFiles: RegistrationV2['files'] = {}
  const own = (path: string, data: Buffer) => {
    const file: OwnedRegistrationFile = { sha256: sha256(data), role: 'output', writer: 'make',
      source: path, origin: 'installed', state: 'active' }
    ownedFiles[path] = file
  }
  const layerPaths = keep ? context.owned : [...layerSheets.keys()]
  for (const path of layerPaths) {
    const data = keep ? context.read(dir + '/' + path) : layerSheets.get(path)
    if (!data) continue
    add(path, data)
    own(path, data)
  }
  if (layerPaths.length || layerSheets.size) own(metadata, bytes)
  if (!keep) {
    for (const path of context.owned) {
      if (!layerSheets.has(path) && context.read(dir + '/' + path)) add(path, null)
    }
  }
  prepareImportedEffectBake(game, { effect, bytes, dir, sheet, layerSheets, nativeValues: !keep || !sheet }, add)
  const at = new Date().toISOString()
  const registrationId = previous?.record.registrationId ?? randomUUID()
  const sourceId = previous?.record.sourceId ?? source.assetId
  const record = {
    version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset: gameAsset, kind: 'effect', dir, registrationId, sourceId, source,
    at: previous?.record.at ?? at, updatedAt: at, revision: (previous?.record.revision ?? 0) + 1,
    transactionId: randomUUID(), bundleHash: bundle.hash, files: ownedFiles, assetJsonFields: [],
    ...(previous?.record.aixelMigration && { aixelMigration: true as const }),
    aixelBundleFiles: Object.fromEntries([...bundle.inputs.keys()].map(path => [path, bundle.hashes[path]])),
    aixelProduction: { keptValueEffect: keep },
    aixelDeletedFiles: Object.fromEntries(writes.filter(write => write.bytes === null).map(write => [write.path, write.before])),
    aixelTransactionFiles: Object.fromEntries(writes.filter(write => write.path === metadata || write.path.startsWith('baked/'))
      .map(write => [write.path, fileHash(write.bytes)]))
  } satisfies RegistrationV2 & Record<string, unknown>
  add(REGISTRATION_MARKER, registrationJsonBytes({ version: 1, sourceId, registrationId, source, kind: 'effect',
    profile: bundle.profile, rig: bundle.rig, files: { [metadata]: sha256(bytes),
      ...Object.fromEntries(Object.entries(ownedFiles).map(([path, file]) => [path, file.sha256])) } }))
  const previousHash = context.checks.find(check => check.path === registrationRecordPath(maker))?.hash ?? null
  const written = new Set(writes.map(write => dir + '/' + write.path))
  mkdirSync(registrationPath(game, maker).path, { recursive: true })
  const { picturesChanged } = executeRegistration(game, { maker, record, previousHash, destination: previous ? 'existing' : 'absent',
    settingsHash: context.settingsHash, statusHash: null, makerLayoutHash: null,
    checks: context.checks.filter(check => !written.has(check.path)), writes }, checkpoint)
  return { status: previous ? 'updated' : 'installed', dir, asset: gameAsset, from: previous?.version ?? null,
    to: source.exportVersion, received: keep ? [] : [metadata, ...layerPaths], kept: keep ? [metadata, ...layerPaths] : [], picturesChanged }
}
