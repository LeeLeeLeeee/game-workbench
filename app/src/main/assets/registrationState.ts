import { TERRAIN_DETAIL_PNG } from '../../shared/maker/terrainDetail'
import type { RoomMaterialRevisions } from '../maker/roomMaterialRevisions'
import { readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { PNG } from 'pngjs'
import type { MakerRegistrationBackup } from '../../shared/types'
import { sha256 } from '../infra/jsonStore'
import { isMapPictureFile, MAP_GROUND_MOTION } from '../../shared/maker/map'
import { TILESET_MOTION_FILES } from '../../shared/maker/tileset'
import { KIND_POLICY, type ReadyAssetKind } from '../../shared/maker/kinds'
import { isEffectLayerPath } from '../../shared/playAssets'
import { isPropPartPath } from '../../shared/maker/prop'
import { aixelEffectName, aixelMakerAsset } from './aixelIdentity'
import { isRecord } from '../workbench'
import {
  CHARACTER_RIG, classifyLegacyFiles, emptyRegistrationDirectory, hasStaticRegistration, hasTilesetVariants, OUTPUT_CONTRACT_VERSION, otherMotionSheets, outputContract, posePaths, registrationBytes, registrationHash, TILESET_VARIANTS,
  readImage, registrationJson, registrationPath, REGISTRATION_MARKER, safeRegistrationPath, WALL_EXPORTS, type OutputRole
} from './registrationOutput'

export { REGISTRATION_MARKER }
export const REGISTRATION_JOURNALS = '.workbench/registration'
export const registrationWorkPath = (id: string, transaction: string) => `${REGISTRATION_JOURNALS}/${id}/${transaction}`
export const registrationRecordPath = (maker: string) => maker + '/registered-v2.json'
export const registrationId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(value)
export const validHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const isoTimestamp = /(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z/
function timestamp(value: unknown) {
  if (typeof value !== 'string' || isoTimestamp.exec(value)?.[0] !== value) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value
}
const kinds = new Set(Object.keys(KIND_POLICY))
const roles = new Set(['output', 'editor', 'rig', 'part', 'layer', 'reference'])
const mapRootOutputs = ['map.json', 'map-preview.png', 'map-ground.png', MAP_GROUND_MOTION]
const staticKindOutputs = (kind: unknown, asset: string) => kind === 'tileset'
  ? ['tiles.png', 'lower.png', 'tileset.json', 'tiles.aseprite', TILESET_VARIANTS, TERRAIN_DETAIL_PNG, ...Object.values(TILESET_MOTION_FILES)]
  : kind === 'item' || kind === 'prop' ? [asset + '.png', kind + '.json', asset + '.aseprite']
    : kind === 'wall' ? WALL_EXPORTS : []

const choiceOutputs = (kind: unknown, asset: string) => kind === 'character'
  ? ['04-touch/base.aseprite', `06-parts/${asset}.aseprite`] : staticKindOutputs(kind, asset)

const characterPartOutput = (kind: unknown, path: string) => kind === 'character' && safeRegistrationPath(path) &&
  /^06-parts\/(?:parts\/[^/]+\.json|layers\/[^/]+\.png)$/.test(path)

export function registrationChoicePath(kind: unknown, asset: string, path: string, role: unknown) {
  if (role === 'editor') return choiceOutputs(kind, asset).includes(path) && path.endsWith('.aseprite')
  if (role === 'part' || role === 'layer') {
    return characterPartOutput(kind, path) && (role === 'part' ? path.startsWith('06-parts/parts/') : path.startsWith('06-parts/layers/'))
  }
  if (role !== 'output') return false
  if (kind === 'character') return path === '기준그림.png'
  if (kind === 'map') return mapRootOutputs.includes(path) || isMapPictureFile(path)
  if (kind === 'prop' && isPropPartPath(path)) return true
  if (kind === 'effect') return path === 'effect.json' || isEffectLayerPath(path)
  if (kind === 'material') return path === 'material.json' || path === 'tiles.png'
  return !path.endsWith('.aseprite') && staticKindOutputs(kind, asset).includes(path)
}

export interface RetainedFileHashes { maker: string; game: string }

export interface RegistrationMarker {
  version: 1
  sourceId: string
  registrationId: string
}

export interface OwnedRegistrationFile {
  sha256: string
  role: OutputRole
  writer: 'make'
  source: string
  origin: 'adopted' | 'installed'
  state: 'active' | 'referenced'
}

export const AUTO_FRAME_FIELDS = ['frameWidth', 'frameHeight', 'frameCount'] as const
export interface RegistrationField {
  motion: string
  field: typeof AUTO_FRAME_FIELDS[number]
  value: number
  evidence: 'v1 기본 모양 일치' | 'PNG 크기'
}

export interface RegistrationV2 extends Omit<RegistrationMarker, 'version'> {
  version: 2
  outputContractVersion: typeof OUTPUT_CONTRACT_VERSION
  asset: string
  kind: ReadyAssetKind | 'effect'
  dir: string
  at: string
  updatedAt: string
  revision: number
  transactionId: string
  files: Record<string, OwnedRegistrationFile>
  assetJsonFields: RegistrationField[]
  preservedLegacyPaths?: string[]
  roomMaterials?: RoomMaterialRevisions
  retainedFileHashes?: Record<string, RetainedFileHashes>
  retainedMakerHashes?: Record<string, string>
  retainedGameHashes?: Record<string, string>
  aixelMotions?: Record<string, { motionId: string }>
  aixelMigration?: true
  /** Different motion PNGs left in the game when a hand-edited document was adopted. */
  aixelMigrationHandEdits?: string[]
  preservedBackups?: { path: string; transactionId: string; index: number }[]
}

export function registrationBackups(record: RegistrationV2, transactionId?: string): MakerRegistrationBackup[] {
  return (record.preservedBackups ?? []).filter(file => !transactionId || file.transactionId === transactionId)
    .map(file => ({ path: file.path,
      backup: `${registrationWorkPath(record.registrationId, file.transactionId)}/originals/${file.index}` }))
}

export type RegistrationState =
  | { state: 'none' | 'v1' }
  | { state: 'v2' | 'removed'; record: RegistrationV2 }
  | { state: 'recovery-needed' | 'link-check' | 'moved' | 'copied'; reason: string; journal?: string; search?: RegistrationV2 }

export function readV2(game: string, maker: string, asset: string): RegistrationV2 | undefined {
  const raw = registrationJson(game, registrationRecordPath(maker))
  if (raw === undefined) return undefined
  return parseV2(raw, maker, asset)
}

function aixelEffectRecord(raw: Record<string, unknown>, maker: string, asset: string) {
  const id = aixelMakerAsset(maker)
  return id !== undefined && asset === aixelEffectName(id) && (raw.dir === 'assets/effects/' + asset || raw.aixelMigration === true && typeof raw.dir === 'string' && /^assets\/effects\/[a-z0-9-]+$/.test(raw.dir)) &&
    isRecord(raw.source) && raw.source.type === 'asset-tool' && raw.source.assetId === id
}

export function parseV2(raw: unknown, maker: string, asset: string): RegistrationV2 {
  if (!isRecord(raw) || raw.version !== 2 || raw.outputContractVersion !== OUTPUT_CONTRACT_VERSION ||
      raw.asset !== asset || typeof raw.kind !== 'string' || !(kinds.has(raw.kind) || raw.kind === 'effect' && aixelEffectRecord(raw, maker, asset)) || !safeRegistrationPath(raw.dir) ||
      !registrationId(raw.sourceId) || !registrationId(raw.registrationId) || !registrationId(raw.transactionId) ||
      !timestamp(raw.at) || !timestamp(raw.updatedAt) || typeof raw.revision !== 'number' ||
      !Number.isSafeInteger(raw.revision) || raw.revision < 1 || !isRecord(raw.files) ||
      !Array.isArray(raw.assetJsonFields)) throw new Error(`등록 기록의 형식 또는 버전이 올바르지 않습니다: ${registrationRecordPath(maker)}`)
  const files = raw.files
  const paths = new Set<string>()
  for (const [path, file] of Object.entries(files)) {
    const key = path.normalize('NFC').toLowerCase()
    if (!safeRegistrationPath(path) || paths.has(key) || [REGISTRATION_MARKER, 'asset.json'].includes(key) ||
        !isRecord(file) || !validHash(file.sha256) || typeof file.role !== 'string' || !roles.has(file.role) ||
        file.writer !== 'make' || !safeRegistrationPath(file.source) ||
        (file.origin !== 'adopted' && file.origin !== 'installed') || (file.state !== 'active' && file.state !== 'referenced')) {
      throw new Error(`등록 기록에서 관리 파일을 읽을 수 없습니다: ${path}`)
    }
    paths.add(key)
  }
  const preservedPaths = new Set<string>()
  if (raw.preservedLegacyPaths !== undefined) {
    if (!Array.isArray(raw.preservedLegacyPaths)) throw new Error('보존한 등록 경로를 읽을 수 없습니다.')
    const outputs = raw.kind === 'map' ? mapRootOutputs : staticKindOutputs(raw.kind, asset)
    for (const path of raw.preservedLegacyPaths) {
      if (typeof path !== 'string' || !outputs.includes(path) || paths.has(path)) {
        throw new Error(`보존한 등록 경로를 읽을 수 없습니다: ${path}`)
      }
      paths.add(path)
      preservedPaths.add(path)
    }
  }
  if (raw.preservedBackups !== undefined) {
    const outputs = raw.kind === 'map' ? mapRootOutputs : choiceOutputs(raw.kind, asset)
    // Legacy wall shading may survive as an archived original after a replacement.
    const backupOutputs = raw.kind === 'wall' ? [...outputs, 'shade.png'] : outputs
    if (!Array.isArray(raw.preservedBackups) || raw.preservedBackups.some(file =>
      !isRecord(file) || typeof file.path !== 'string' || (!backupOutputs.includes(file.path) && !characterPartOutput(raw.kind, file.path) &&
        !registrationChoicePath(raw.kind, asset, file.path, 'output')) ||
      !registrationId(file.transactionId) || typeof file.index !== 'number' || !Number.isSafeInteger(file.index) || file.index < 0)) {
      throw new Error('게임 원본 보관 위치를 읽을 수 없습니다.')
    }
  }
  if (raw.retainedFileHashes !== undefined && (!isRecord(raw.retainedFileHashes) ||
      Object.entries(raw.retainedFileHashes).some(([path, pair]) => {
        const file = Object.hasOwn(files, path) ? files[path] : undefined
        const owned = isRecord(file) && file.state === 'active' && registrationChoicePath(raw.kind, asset, path, file.role)
        const preservedMapOutput = !file && raw.kind === 'map' && preservedPaths.has(path)
        return (!owned && !preservedMapOutput) || !isRecord(pair) || Object.keys(pair).length !== 2 ||
          !validHash(pair.maker) || !validHash(pair.game)
      }))) throw new Error('게임 파일의 제작본·게임본 유지 기록을 읽을 수 없습니다.')
  if (raw.retainedMakerHashes !== undefined) {
    const outputs = choiceOutputs(raw.kind, asset)
    if (!isRecord(raw.retainedMakerHashes) ||
        Object.entries(raw.retainedMakerHashes).some(([path, hash]) => !validHash(hash) ||
          (characterPartOutput(raw.kind, path) ? !Object.hasOwn(files, path) : !outputs.includes(path) || !paths.has(path)))) {
      throw new Error('게임 파일 유지 기록을 읽을 수 없습니다.')
    }
  }
  if (raw.retainedGameHashes !== undefined) {
    const makerHashes = raw.retainedMakerHashes
    if (raw.kind !== 'wall' || !isRecord(makerHashes) || !isRecord(raw.retainedGameHashes) ||
        Object.entries(raw.retainedGameHashes).some(([path, hash]) =>
          !WALL_EXPORTS.includes(path) || !path.endsWith('.png') || !Object.hasOwn(makerHashes, path) || !validHash(hash))) {
      throw new Error('유지한 게임 PNG의 확인 기록을 읽을 수 없습니다.')
    }
  }
  const fields = new Set<string>()
  for (const field of raw.assetJsonFields) {
    if (!isRecord(field) || !safeRegistrationPath(field.motion) || typeof field.field !== 'string' ||
        !AUTO_FRAME_FIELDS.some(name => name === field.field) || typeof field.value !== 'number' ||
        !Number.isSafeInteger(field.value) || field.value < 1 ||
        (field.evidence !== 'v1 기본 모양 일치' && field.evidence !== 'PNG 크기')) {
      throw new Error('등록 기록에서 asset.json의 관리 필드를 읽을 수 없습니다.')
    }
    const key = JSON.stringify([field.motion, field.field])
    if (fields.has(key)) throw new Error('등록 기록의 asset.json 관리 필드가 중복됩니다.')
    fields.add(key)
  }
  return raw as unknown as RegistrationV2
}

export function matchingMarker(raw: unknown, ids: Pick<RegistrationV2, 'sourceId' | 'registrationId'>) {
  return isRecord(raw) && raw.version === 1 && raw.sourceId === ids.sourceId && raw.registrationId === ids.registrationId
}

export function* registrationJournalPaths(game: string) {
  const root = registrationPath(game, REGISTRATION_JOURNALS)
  if (!root.stat) return
  if (!root.stat.isDirectory()) throw new Error(`등록 일지 폴더를 확인하세요: ${REGISTRATION_JOURNALS}`)
  for (const id of readdirSync(root.path, { withFileTypes: true })) {
    if (!id.isDirectory() || !registrationId(id.name)) continue
    const parent = registrationPath(game, REGISTRATION_JOURNALS + '/' + id.name)
    for (const tx of readdirSync(parent.path, { withFileTypes: true })) {
      if (!tx.isDirectory() || !registrationId(tx.name)) continue
      yield `${REGISTRATION_JOURNALS}/${id.name}/${tx.name}/journal`
    }
  }
}

// Only makeEntries shares journals, for the duration of its synchronous read. Writes always check live.
let journalScan: { game: string; found: { path: string; raw: unknown }[]; rest: ReturnType<typeof unfinishedRegistrations> } | undefined

export function withRegistrationJournals<T>(game: string, inspect: () => T): T {
  const previous = journalScan
  try {
    journalScan = { game, found: [], rest: unfinishedRegistrations(game) }
    return inspect()
  } finally {
    journalScan = previous
  }
}

function* unfinishedRegistrations(game: string, except?: string) {
  for (const path of registrationJournalPaths(game)) {
    if (path === except) continue
    const raw = registrationJson(game, path)
    if (raw === undefined) continue // Preparation cannot touch game files before its journal is durable.
    if (isRecord(raw) && safeRegistrationPath(raw.maker) && safeRegistrationPath(raw.dir) &&
        (raw.state === 'complete' || raw.state === 'restored')) continue
    yield { path, raw }
  }
}

/** Reads on only as far as asked: a damaged journal must not hide the one found before it. */
function* sharedRegistrations(scan: NonNullable<typeof journalScan>) {
  for (let i = 0; ; i++) {
    if (i === scan.found.length) {
      try {
        const next = scan.rest.next()
        if (next.done) return
        scan.found.push(next.value)
      } catch (error) {
        scan.rest = (function* () { throw error })()
        throw error
      }
    }
    yield scan.found[i]
  }
}

export function pendingRegistration(game: string, maker?: string, configured?: string, recorded?: string, except?: string): string | undefined {
  const scan = journalScan?.game === game ? journalScan : undefined
  const pending = scan ? sharedRegistrations(scan) : unfinishedRegistrations(game, except)
  for (const { path, raw } of pending) {
    if (path === except) continue
    if (!isRecord(raw) || !safeRegistrationPath(raw.maker) || !safeRegistrationPath(raw.dir)) return path
    if ((!maker && !configured) || raw.maker === maker || (maker && isRecord(raw.migration) && raw.migration.makerDir === maker) || raw.dir === configured || raw.dir === recorded) return path
  }
  return undefined
}

export function registrationSiblings(game: string, record: RegistrationV2) {
  const root = dirname(record.dir)
  if (root === '.') return []
  const folder = registrationPath(game, root)
  if (!folder.stat?.isDirectory()) return []
  return readdirSync(folder.path, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isDirectory()) return []
    const dir = root + '/' + entry.name
    if (!safeRegistrationPath(dir) || dir.normalize('NFC').toLowerCase() === record.dir.normalize('NFC').toLowerCase()) return []
    try {
      return matchingMarker(registrationJson(game, dir + '/' + REGISTRATION_MARKER), record) ? [dir] : []
    } catch {
      return [] // Other assets can have unreadable or unrelated markers.
    }
  })
}

export function readRegistration(game: string, maker: string, asset: string, configured: string): RegistrationState {
  const recovery = (reason: string, journal?: string): RegistrationState => ({ state: 'recovery-needed', reason, journal })
  const link = (reason: string, search?: RegistrationV2): RegistrationState => ({ state: 'link-check', reason, ...(search ? { search } : {}) })
  try {
    const pending = pendingRegistration(game, maker, configured)
    if (pending) return recovery(`중단된 등록 작업이 있습니다: ${pending}`, pending)
    const record = readV2(game, maker, asset)
    const configuredMarker = registrationJson(game, `${configured}/${REGISTRATION_MARKER}`)
    if (!record) {
      if (configuredMarker !== undefined) return link(`표식의 제작 등록 기록을 확인하세요: ${configured}`)
      return registrationPath(game, maker + '/registered.json').stat ? { state: 'v1' } : { state: 'none' }
    }
    const olderPending = pendingRegistration(game, maker, configured, record.dir)
    if (olderPending) return recovery(`중단된 등록 작업이 있습니다: ${olderPending}`, olderPending)
    const recordedMarker = record.dir === configured ? configuredMarker : registrationJson(game, `${record.dir}/${REGISTRATION_MARKER}`)
    if (record.dir !== configured) {
      if (!matchingMarker(configuredMarker, record)) return link(`기록 경로와 설정 경로를 확인하세요: ${record.dir}, ${configured}`,
        emptyRegistrationDirectory(registrationPath(game, record.dir)) ? record : undefined)
      if (!registrationPath(game, record.dir).stat) return { state: 'moved', reason: `옮긴 등록본의 연결을 확인하세요: ${record.dir}, ${configured}`, search: record }
      if (matchingMarker(recordedMarker, record)) return { state: 'copied', reason: `같은 등록 표식이 두 곳에 있습니다: ${record.dir}, ${configured}` }
      return link(`기존 경로의 표식과 옮긴 등록본을 확인하세요: ${record.dir}, ${configured}`)
    }
    if (matchingMarker(recordedMarker, record)) return { state: 'v2', record }
    const folder = registrationPath(game, record.dir)
    if ((record.kind === 'character' || record.kind === 'effect' || hasStaticRegistration(record.kind)) && emptyRegistrationDirectory(folder)) {
      const siblings = registrationSiblings(game, record)
      if (siblings.length) return link(`같은 등록 표식이 다른 경로에 있습니다: ${siblings.join(', ')}`, record)
      if (recordedMarker === undefined) return { state: 'removed', record }
    }
    if (!folder.stat) return { state: 'removed', record }
    return link(`등록 표식이 없거나 제작 기록과 다릅니다: ${record.dir}`)
  } catch (error) {
    return recovery(error instanceof Error ? error.message : String(error))
  }
}

type LegacyPreviewFile = { path: string } & (
  { state: 'adopt'; record: OwnedRegistrationFile; evidence: string } |
  { state: 'preserve'; evidence?: string } |
  { state: 'missing' | 'changed' | 'unproven'; candidates: string[] }
)

export interface LegacyRegistrationPreview {
  kind: ReadyAssetKind | null
  step: string | null
  files: LegacyPreviewFile[]
  issues: string[]
  assetJsonFields: RegistrationField[]
  checks: { path: string; hash: string | null }[]
}

export function attemptCandidates(game: string, maker: string, step: string, source: string, hash: string | null,
  beforeAttempt?: number): string[] {
  const folder = registrationPath(game, maker + '/' + step)
  if (!hash || !folder.stat?.isDirectory()) return []
  const name = source.startsWith(step + '/') ? source.slice(step.length + 1) : source
  return readdirSync(folder.path).flatMap(attempt => {
    const number = attempt.match(/^_attempt-(\d+)$/)?.[1]
    if (number === undefined || (beforeAttempt !== undefined && (number.startsWith('0') || Number(number) >= beforeAttempt))) return []
    const path = `${step}/${attempt}/${name}`
    return registrationHash(game, `${maker}/${path}`) === hash ? [path] : []
  })
}

function archivedMapOutputs(game: string, maker: string, step: string, attempt: unknown, placed: string, hash: string,
  registeredAt: number, checks: LegacyRegistrationPreview['checks']) {
  const folder = registrationPath(game, `${maker}/${step}`)
  if (typeof attempt !== 'number' || !Number.isSafeInteger(attempt) || !folder.stat?.isDirectory() ||
      registrationHash(game, placed) !== hash) return new Map<string, { path: string; hash: string }>()
  const matching = readdirSync(folder.path).flatMap(entry => {
    const number = /^_attempt-([1-9]\d*)$/.exec(entry)?.[1]
    if (!number || Number(number) >= attempt) return []
    const folder = `${step}/${entry}`
    let document = `${maker}/${folder}/_attempt-map-archive.json`
    let archiveFolder = '_attempt-outputs'
    let bytes: Buffer | null
    let raw: unknown
    try {
      bytes = registrationBytes(game, document)
      if (bytes === null) {
        document = `${maker}/${folder}/map-archive.json`
        archiveFolder = 'outputs'
        bytes = registrationBytes(game, document)
      }
      if (!bytes) return []
      raw = JSON.parse(bytes.toString('utf8'))
    } catch { return [] }
    if (!isRecord(raw) || raw.version !== 1 || raw.attempt !== Number(number) || raw.placementSha256 !== hash ||
        typeof raw.startedAt !== 'string' || typeof raw.endedAt !== 'string' ||
        !(Date.parse(raw.startedAt) <= Date.parse(raw.endedAt) && Date.parse(raw.endedAt) <= registeredAt) ||
        !Array.isArray(raw.outputs)) return []
    const outputs = new Map<string, { path: string; hash: string }>()
    for (const file of raw.outputs) {
      if (!isRecord(file) || typeof file.source !== 'string' || !mapRootOutputs.includes(file.source) ||
          file.archive !== `${archiveFolder}/${file.source}` || !validHash(file.sha256) || outputs.has(file.source)) return []
      outputs.set(file.source, { path: `${folder}/${file.archive}`, hash: file.sha256 })
    }
    return [{ document, bytes, outputs }]
  })
  if (matching.length !== 1) return new Map<string, { path: string; hash: string }>()
  const [{ document, bytes, outputs }] = matching
  checks.push({ path: placed, hash }, { path: document, hash: sha256(bytes) })
  return outputs
}

// A tileset redo archives the working PNGs first and the separately published PNGs under outputs/.
const archiveExport = (kind: string, source: string) => kind === 'tileset' && source.endsWith('.png') ? 'outputs/' + source : source

export function automaticFrameFields(
  game: string, maker: string, dest: string, paths: string[],
  readMakerManifest: () => unknown = () => registrationJson(game, maker + '/asset.json')
): RegistrationField[] {
  const layout = registrationJson(game, dest + '/asset.json')
  if (!isRecord(layout) || !isRecord(layout.motions)) return []
  const makerLayout = readMakerManifest()
  const manual = isRecord(makerLayout) && isRecord(makerLayout.motions) ? makerLayout.motions : {}
  const motions = layout.motions
  return paths.filter(path => !path.includes('/') && path.endsWith('.png') && !path.endsWith('_n.png')).flatMap(path => {
    const motion = path.slice(0, -4)
    const settings = motions[motion]
    if (Object.hasOwn(manual, motion) || !isRecord(settings) || Object.keys(settings).length !== 3) return []
    const bytes = registrationBytes(game, dest + '/' + path)
    if (!bytes) return []
    let image: PNG
    try { image = PNG.sync.read(bytes) }
    catch { return [] }
    const values = { frameWidth: image.width, frameHeight: image.height, frameCount: 1 }
    if (!AUTO_FRAME_FIELDS.every(field => settings[field] === values[field])) return []
    return AUTO_FRAME_FIELDS.map(field => ({ motion, field, value: values[field], evidence: 'v1 기본 모양 일치' }))
  })
}

export function previewLegacyRegistration(
  game: string, maker: string, asset: string, dest: string,
  readMakerManifest: () => unknown = () => registrationJson(game, maker + '/asset.json')
): LegacyRegistrationPreview {
  const preview: LegacyRegistrationPreview = { kind: null, step: null, files: [], issues: [], assetJsonFields: [], checks: [] }
  try {
    const raw = registrationJson(game, maker + '/registered.json')
    if (!isRecord(raw) || raw.version !== 1 || raw.asset !== asset || raw.dir !== dest ||
        !safeRegistrationPath(raw.dir) || typeof raw.at !== 'string' || !Number.isFinite(Date.parse(raw.at)) || !isRecord(raw.files) || !Object.keys(raw.files).length) {
      throw new Error('v1 등록 기록의 버전, 에셋, 대상 경로 또는 파일 목록을 확인하세요.')
    }
    const hashes: Record<string, string> = Object.create(null)
    const normalized = new Set<string>()
    for (const [path, hash] of Object.entries(raw.files)) {
      const spelling = path.normalize('NFC').toLowerCase()
      if (!safeRegistrationPath(path) || !validHash(hash) || normalized.has(spelling)) throw new Error(`v1 파일의 경로나 해시가 올바르지 않습니다: ${path}`)
      normalized.add(spelling)
      hashes[path] = hash
    }
    const spec = registrationJson(game, maker + '/spec.json')
    const status = registrationJson(game, maker + '/status.json')
    const kind = isRecord(spec) ? spec.kind ?? 'character' : null
    if (typeof kind !== 'string' || !kinds.has(kind) || !isRecord(status) || !isRecord(status.steps)) {
      throw new Error('제작 종류와 완료 단계 기록을 확인하세요.')
    }
    preview.kind = kind as ReadyAssetKind
    const steps = status.steps
    const possible = (kind === 'character' ? ['04-touch', '06-parts'] : [KIND_POLICY[preview.kind].finishStepId])
      .filter((step): step is string => step !== null)
    const completed = possible.filter(step => {
      const entry = steps[step]
      return isRecord(entry) && entry.state === 'done'
    })
    const proven = completed.filter(step => registrationPath(game, `${dest}/${step}`).stat?.isDirectory() &&
      Object.entries(hashes).some(([path, hash]) => !path.endsWith('.import') && registrationHash(game, `${dest}/${step}/${path}`) === hash))
    if (proven.length !== 1) throw new Error(`v1 해시로 등록 단계를 하나로 정할 수 없습니다: ${proven.join(', ') || completed.join(', ')}`)
    const step = proven[0]
    preview.step = step
    const last = steps[completed.at(-1)!]
    if (!isRecord(last) || !Array.isArray(last.outputs) || !last.outputs.every(output => isRecord(output) && safeRegistrationPath(output.file))) {
      throw new Error('확정된 제작 출력 목록을 읽을 수 없습니다.')
    }
    if (step !== completed.at(-1)) throw new Error(`v1 등록 단계와 마지막 제작 단계가 다릅니다: ${step}, ${completed.at(-1)}`)
    const outputNames = new Set(last.outputs.map(output => output.file))
    const finishedAt = typeof last.endedAt === 'string' ? Date.parse(last.endedAt) : NaN
    const startedAt = typeof last.startedAt === 'string' ? Date.parse(last.startedAt) : NaN
    const registrationAt = Date.parse(raw.at)
    const registeredAttempt = finishedAt <= registrationAt && !(startedAt > registrationAt)
    const laterAttempt = startedAt > registrationAt
    const laterMapAttempt = kind === 'map' && laterAttempt
    const layoutPath = dest + '/asset.json'
    const layout = registrationJson(game, layoutPath)
    const placementPath = `${dest}/${step}/placement.json`
    const placementHash = hashes['placement.json']
    const attempt = last.attempt
    const archivedMap = laterMapAttempt && placementHash
      ? archivedMapOutputs(game, maker, step, attempt, placementPath, placementHash, registrationAt, preview.checks) : undefined
    const mapGround = kind === 'map' && outputNames.has('map-ground.png')
    const sprite = kind === 'item' || kind === 'prop'
    const checkedExport = kind === 'tileset' || sprite
    const registeredRig = `${dest}/${CHARACTER_RIG}`
    const rigHash = step === '06-parts' ? hashes['rig.json'] : undefined
    const readRig = rigHash && rigHash === registrationHash(game, registeredRig)
      ? () => registrationJson(game, registeredRig) : undefined
    const stagePrefix = step + '/'
    const characterPoses = kind === 'character' ? posePaths(layout).filter(path => {
      if (!path.startsWith(stagePrefix)) return false
      const hash = hashes[path.slice(stagePrefix.length)]
      if (hash === undefined) return false
      const gamePath = `${dest}/${path}`
      const bytes = registrationBytes(game, gamePath)
      if (!bytes || sha256(bytes) !== hash) return false
      readImage(bytes, gamePath)
      return true
    }) : []
    const confirmedPoses = () => ({ motions: Object.fromEntries(characterPoses.map(path => [path, { keyPoses: { file: path } }])) })
    const contract = outputContract(game, maker, asset, preview.kind, { id: step, state: 'done', outputs: last.outputs },
      checkedExport ? () => undefined : kind === 'character' ? confirmedPoses : readMakerManifest, mapGround, readRig)
    const missingSource = '제작 파일이 없습니다: '
    preview.issues.push(...contract.issues.filter(issue => {
      if (!issue.startsWith(missingSource)) return true
      const source = issue.slice(missingSource.length)
      if (kind === 'map' && registeredAttempt && !outputNames.has(source)) return false
      return !contract.files.some(file => file.source === source &&
        ((kind === 'character' && file.role === 'reference') ||
          (readRig && (file.role === 'part' || file.role === 'layer'))))
    }))
    if (kind === 'map' && !mapGround && registrationHash(game, dest + '/map-ground.png') !== null) {
      preview.files.push({ path: 'map-ground.png', state: 'preserve' })
    }
    let archivedExport: string | undefined
    let ambiguousExport = false
    const report = 'checks.json'
    const stageReport = `${dest}/${step}/${report}`
    const reportHash = hashes[report]
    const priorAttempt = laterAttempt && typeof attempt === 'number' && Number.isSafeInteger(attempt) ? attempt : undefined
    if (checkedExport && priorAttempt !== undefined && reportHash && registrationHash(game, stageReport) === reportHash) {
      // The v1 stage hash identifies candidates independently of later edits to game files.
      const candidates = attemptCandidates(game, maker, step, report, reportHash, priorAttempt)
      ambiguousExport = candidates.length > 1
      if (candidates.length) preview.checks.push({ path: stageReport, hash: reportHash },
        ...candidates.map(path => ({ path: `${maker}/${path}`, hash: reportHash })))
      if (candidates.length === 1) {
        archivedExport = candidates[0].slice(0, -report.length)
      }
    }
    const classified = classifyLegacyFiles(game, dest, step, hashes, contract)
    const ownedStage = new Map(classified.filter(file => file.role === 'stage').map(file => [file.path, file.sha256]))
    const motions = kind === 'character' ? ['기준그림'] : kind === 'material' ? ['tiles'] : kind === 'map' ? ['map-preview', 'map-ground']
      : kind === 'tileset' ? ['tiles', 'lower'] : kind === 'wall' ? ['walls', 'walls-low'] : sprite ? [asset] : undefined
    if (kind === 'tileset' && automaticFrameFields(game, maker, dest, [TILESET_VARIANTS], readMakerManifest).length === AUTO_FRAME_FIELDS.length) {
      motions?.push('variants')
    }
    const motionSheets = motions ? otherMotionSheets(layout, motions) : new Set<string>()
    const layoutMotions = isRecord(layout) && isRecord(layout.motions) ? layout.motions : {}
    for (const file of contract.files) {
      const current = registrationHash(game, `${dest}/${file.path}`)
      if (kind === 'map' && registeredAttempt && !outputNames.has(file.source)) {
        if (current !== null) preview.files.push({ path: file.path, state: 'preserve' })
        continue
      }
      if (kind === 'tileset' && file.path === TILESET_VARIANTS && current === null &&
          !hasTilesetVariants(registrationJson(game, dest + '/tileset.json'))) continue
      const mapProof = archivedMap?.get(file.path)
      const stageSource = `${dest}/${file.source}`
      const oldBasis = kind === 'character' && file.path === '기준그림.png' && priorAttempt !== undefined &&
        current !== null && current !== file.sha256 && current === hashes[file.source.slice(stagePrefix.length)] &&
        registrationHash(game, stageSource) === current
        ? attemptCandidates(game, maker, step, file.source, current, priorAttempt)[0] : undefined
      const archivedPath = mapProof ? mapProof.path
        : archivedExport && file.role !== 'reference' ? archivedExport + archiveExport(kind, file.source) : oldBasis
      const archivedHash = archivedPath ? registrationHash(game, `${maker}/${archivedPath}`) : null
      const archivedRole = oldBasis ? true : mapProof ? archivedHash === mapProof.hash
        : !file.path.endsWith('.png') || Object.hasOwn(layoutMotions, file.path.slice(0, -4)) ||
          (kind === 'tileset' && file.path === TILESET_VARIANTS)
      const stageHash = ownedStage.get(file.path)
      const isStage = file.path.startsWith(step + '/')
      const motionConflict = motionSheets.has(file.path.normalize('NFC').toLowerCase())
      // A reference needs a matching v1 hash at its actual path. Identical bytes at a custom root are insufficient.
      const legacyHash = file.role === 'reference' ? hashes[file.path.slice(step.length + 1)] : stageHash
      const fromArchive = archivedPath && archivedRole && current !== null && current === archivedHash
      const currentProof = kind === 'map' || checkedExport ? registeredAttempt && outputNames.has(file.source) : true
      const fromCurrent = currentProof && current !== null && current === file.sha256
      // A wall seam report can match after its atlases have been edited.
      const v1WallHash = kind === 'wall' && Object.hasOwn(hashes, file.source) && hashes[file.source] === current
      const proven = (!motionConflict || (isStage && (file.role === 'layer' ||
        (kind === 'character' && file.role === 'reference')))) && (kind === 'wall' ? v1WallHash
        : isStage ? legacyHash === current : file.role !== 'reference' && (fromCurrent || fromArchive))
      if (proven && current !== null) {
        const evidence = fromArchive ? `지난 시도 보관본과 일치 · ${archivedPath}`
          : isStage || v1WallHash ? 'v1 단계 해시 일치' : '게임 파일이 제작 결과와 같음'
        if (fromArchive) preview.checks.push({ path: `${maker}/${archivedPath}`, hash: current })
        if (oldBasis) preview.checks.push({ path: stageSource, hash: current })
        preview.files.push({ path: file.path, state: 'adopt', evidence,
          record: { sha256: current, role: file.role, writer: 'make', source: file.source, origin: 'adopted', state: 'active' } })
        continue
      }
      if (ambiguousExport && !motionConflict && staticKindOutputs(kind, asset).includes(file.path)) {
        if (current !== null) preview.files.push({ path: file.path, state: 'preserve', evidence: '같은 검사 기록이 여럿이라 등록 시도 확인 불가' })
        continue
      }
      if ((kind === 'map' && mapRootOutputs.includes(file.path)) ||
          (kind === 'wall' && !motionConflict && WALL_EXPORTS.includes(file.path))) {
        const evidence = kind === 'wall' && !Object.hasOwn(hashes, file.source)
          ? '등록 당시 출력임을 확인할 수 없음 · 옛 등록 방식은 이 파일을 확인할 기록을 남기지 않았습니다'
          : '등록 당시 출력임을 확인할 수 없음'
        if (current !== null) preview.files.push({ path: file.path, state: 'preserve', evidence })
        continue
      }
      const state = current === null ? 'missing' : isStage && stageHash ? 'changed' : 'unproven'
      preview.issues.push(`기존 파일을 인수할 수 없습니다 (${state}): ${dest}/${file.path}`)
      preview.files.push({ path: file.path, state, candidates: attemptCandidates(game, maker, step, file.source, current) })
    }
    const adopted = preview.files.filter(file => file.state === 'adopt').map(file => file.path)
    preview.assetJsonFields = automaticFrameFields(game, maker, dest, adopted, readMakerManifest)
    if (kind === 'map' && preview.files.some(file => file.path === 'map-preview.png' && file.state === 'preserve')) {
      try {
        // Default frame geometry is independent of who owns the existing PNG.
        preview.assetJsonFields.push(...automaticFrameFields(game, maker, dest, ['map-preview.png'], readMakerManifest))
      } catch {
        // An unreadable PNG can still be preserved, but cannot establish the default geometry.
      }
    }
  } catch (error) {
    preview.issues.push(error instanceof Error ? error.message : String(error))
  }
  return preview
}
