import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import type { AixelFileCompare, AixelImportApply, AixelImportPlan, AixelImportResult } from '../../shared/aixelImport'
import { effectDefinition, effectLayers, parseEffect } from '../../shared/playAssets'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { aixelEffectName, type AixelBundle } from './aixelBundle'
import { aixelMaker, readInstalledAixel } from './aixelInstalled'
import { fileHash } from './aixelMerge'
import { prepareImportedEffectBake } from './effectBake'
import { OUTPUT_CONTRACT_VERSION, registrationBytes, registrationPath } from './registrationOutput'
import { REGISTRATION_MARKER, registrationRecordPath, type RegistrationV2 } from './registrationState'
import { executeRegistration, registrationJsonBytes, type RegistrationCheckpoint, type RegistrationWrite } from './registrationTransaction'

type ValueBundle = Extract<AixelBundle, { mode: 'values' }>
const metadata = 'effect.json'
const choiceId = 'file:effect.json'
const settingsPath = '.workbench/settings.json'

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
  const previousBundle = previous?.oldBundle?.get(metadata) ?? null
  const before = fileHash(current)
  const incomingHash = bundle.hashes[metadata]
  const previousProduction = previous?.production
  const gameChanged = previous && !same && (before !== previous.installed.get(metadata) ||
    isRecord(previousProduction) && previousProduction.keptValueEffect === true)
  const bundleChanged = previousBundle !== incomingHash
  const conflict = !!gameChanged && bundleChanged
  const keepGame = !!gameChanged && !bundleChanged
  const files: AixelFileCompare[] = same ? [] : [{
    path: metadata, state: !previous ? 'bundle-added' : conflict ? 'both-changed' : keepGame ? 'game-changed' : bundleChanged ? 'bundle-changed' : 'unchanged',
    base: previousBundle, game: before, bundle: incomingHash, motion: null, images: null, pixels: null
  }]
  const plan = {
    status: same ? 'same' : previous ? 'update' : 'first-install',
    source, name: bundle.name, kind: bundle.kind, why: null, bundle: folder, exportedAt: bundle.exportedAt,
    installed: previous ? { asset: gameAsset, dir, exportVersion: previous.version,
      displayName: original && original.ok ? original.value.name : bundle.name, importedAt: previous.record.updatedAt, base: 'import' } : null,
    bundleSummary: { base: null, motions: [], colors: bundle.palette?.colors.length ?? 0, detail: bundle.detail },
    files, motions: [], choices: conflict ? [{ kind: 'file', id: choiceId, path: metadata, motion: null, pixels: null }] : [],
    gameKeeps: null, suggested: null
  } satisfies Omit<AixelImportPlan, 'planHash'>
  const sheet = original && original.ok && effectLayers(original.value).some(layer => layer.style === 'sheet')
    ? read(dir + '/sheet.png') : null
  const checks = [...(previous?.checks ?? []), ...[...reads].map(([path, bytes]) => ({ path, hash: fileHash(bytes) }))]
  const planHash = sha256(JSON.stringify({ bundle: bundle.hash, manifest: fileHash(registrationBytes(folder, 'export.json')), checks, plan }))
  return { plan: { ...plan, planHash }, previous, bundle, gameAsset, maker, dir, read, current, original, checks, settingsHash, keepGame, sheet }
}

export function persistValueEffect(game: string, context: ReturnType<typeof buildValueEffectPlan>,
  answers: AixelImportApply['answers'], checkpoint?: (point: RegistrationCheckpoint) => void): AixelImportResult {
  const { bundle, previous, maker, gameAsset, dir, original, current } = context
  const { source } = bundle
  const keep = context.keepGame || answers[choiceId]?.pick === 'keep-game'
  const effect = keep && original && original.ok ? original.value : { ...bundle.effect, id: gameAsset }
  const bytes = keep && current ? current : registrationJsonBytes(effectDefinition(effect))
  const writes: RegistrationWrite[] = []
  function add(path: string, data: Buffer) {
    writes.push({ path, before: fileHash(context.read(dir + '/' + path)), bytes: data })
  }
  add(metadata, bytes)
  prepareImportedEffectBake(game, { effect, bytes, dir, sheet: keep ? context.sheet : null, nativeValues: !keep || !context.sheet }, add)
  const at = new Date().toISOString()
  const registrationId = previous?.record.registrationId ?? randomUUID()
  const sourceId = previous?.record.sourceId ?? source.assetId
  const record = {
    version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset: gameAsset, kind: 'effect', dir, registrationId, sourceId, source,
    at: previous?.record.at ?? at, updatedAt: at, revision: (previous?.record.revision ?? 0) + 1,
    transactionId: randomUUID(), bundleHash: bundle.hash, files: {}, assetJsonFields: [],
    aixelBundleFiles: { [metadata]: bundle.hashes[metadata] }, aixelProduction: { keptValueEffect: keep },
    aixelTransactionFiles: Object.fromEntries(writes.filter(write => write.path.startsWith('baked/')).map(write => [write.path, fileHash(write.bytes)]))
  } satisfies RegistrationV2 & Record<string, unknown>
  add(REGISTRATION_MARKER, registrationJsonBytes({ version: 1, sourceId, registrationId, source, kind: 'effect',
    profile: bundle.profile, rig: bundle.rig, files: { [metadata]: sha256(bytes) } }))
  const previousHash = context.checks.find(check => check.path === registrationRecordPath(maker))?.hash ?? null
  const written = new Set(writes.map(write => dir + '/' + write.path))
  mkdirSync(registrationPath(game, maker).path, { recursive: true })
  executeRegistration(game, { maker, record, previousHash, destination: previous ? 'existing' : 'absent',
    settingsHash: context.settingsHash, statusHash: null, makerLayoutHash: null,
    checks: context.checks.filter(check => !written.has(check.path)), writes }, checkpoint)
  return { status: previous ? 'updated' : 'installed', dir, asset: gameAsset, from: previous?.version ?? null,
    to: source.exportVersion, received: keep ? [] : [metadata], kept: keep ? [metadata] : [] }
}
