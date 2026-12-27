import { searchedForReinstall } from './registrationSearch'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { inflateSync } from 'node:zlib'
import { PNG } from 'pngjs'
import { missingMotionDirectionsNotice } from '../../shared/animation'
import { ROOM_FIRST_PUBLISH_NOTICE, ROOM_OUTPUT_OLD } from '../../shared/contracts/maker'
import { directionInfo } from '../../shared/maker/directions'
import { parseStatus } from '../../shared/maker/files'
import { mapCompatibilityWarning } from '../../shared/maker/mapCompatibility'
import { readMapCompatibility } from '../maker/mapCompatibility'
import { roomExitHeightBlocks } from '../../shared/maker/heightGeometry'
import { isMapPictureFile, MAP_GROUND_MOTION, readRoomMapOutput, mapRegistrationVersionProblem, unsupportedMapVersion, withV1MapDefaults, type EditableMap, type MapSettings } from '../../shared/maker/map'
import { mapHeight } from '../../shared/maker/roomHeight'
import { isMaterialSettings, readMaterialOutput } from '../../shared/maker/material'
import { isCollisionBox, isPropFix, isPropLightRadius, propCanvas, propFixProblem, propPoint, type FinishedPropSettings } from '../../shared/maker/prop'
import lightRules from '../../shared/maker/roomLightRules.json'
import { readTilesetOutput } from '../../shared/maker/tileset'
import { wallOutputSizes } from '../../shared/maker/wall'
import type { AssetManifest, MakerView, MaterialRegistrationPreview, RegistrationFileChoices } from '../../shared/types'
import { isWeaponPoseSet, restRigHand, WEAPON_POSES } from '../../shared/weapon'
import { sha256 } from '../infra/jsonStore'
import { makeDisplayName } from '../maker/management'
import { isRecord } from '../workbench'
import { checkRoomPictureLoader, readRoomPicture, roomValuesProblem } from './mapPictures'
import { parseMotionLayout, readAssetLayout } from './layout'
import {
  CHARACTER_RIG, characterBasisProblem, characterMotionNames, characterMotionSheets, compareRegistration, contractPathProblem, emptyRegistrationDirectory, hasV2Registration, OUTPUT_CONTRACT_VERSION, otherMotionSheets, outputContract, posePaths,
  readImage, referenceMotionConflict, registrationBytes, registrationHash, registrationJson, registrationMotionPaths, registrationPath, rigPartNames, TILESET_VARIANTS, validateTilesetVariants, WALL_EXPORTS, type FileComparison, type FileState
} from './registrationOutput'
import {
  AUTO_FRAME_FIELDS, attemptCandidates, automaticFrameFields, previewLegacyRegistration, readRegistration, REGISTRATION_MARKER, registrationBackups, registrationChoicePath, registrationRecordPath,
  type OwnedRegistrationFile, type RegistrationField, type RegistrationV2, type RetainedFileHashes
} from './registrationState'
import { registrationJsonBytes, type RegistrationTransaction, type RegistrationWrite } from './registrationTransaction'

type PlannedRegistration = {
  preview: MaterialRegistrationPreview
  transaction?: RegistrationTransaction
  roomOutput?: EditableMap & { materialRevisions?: unknown }
}
const detail: Record<FileState, string> = {
  add: '추가', replace: '교체', same: '그대로', missing: '누락', 'game-changed': '게임에서 변경',
  unmanaged: '사용자 파일과 충돌', 'source-missing': '제작 원본 누락', preserve: '보존',
  referenced: '기존 자세 참조', 'reference-conflict': '기존 자세 참조와 충돌'
}
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)
const autoValues = ({ width, height }: { width: number; height: number }) =>
  ({ frameWidth: width, frameHeight: height, frameCount: 1 })
const autoFields = (motion: string, values: ReturnType<typeof autoValues>): RegistrationField[] =>
  AUTO_FRAME_FIELDS.map(field => ({ motion, field, value: values[field], evidence: 'PNG 크기' }))

function validateFrames(motion: string, settings: unknown, image: { width: number; height: number }, path: string) {
  let field = ''
  try {
    const { frameWidth, frameHeight, frameCount, keyPoses, hurtboxProblem } = parseMotionLayout(motion, settings)
    if (image.width % frameWidth !== 0) field = '.frameWidth'
    else if (image.height % frameHeight !== 0) field = '.frameHeight'
    else if (frameCount > (image.width / frameWidth) * (image.height / frameHeight)) field = '.frameCount'
    else if (!hurtboxProblem && (!isRecord(settings) || settings.keyPoses === undefined || keyPoses)) return
  } catch {
    // Report the affected motion when its settings do not parse.
  }
  throw new Error(`PNG와 프레임 설정이 맞지 않습니다: ${path} · motions.${motion}${field}`)
}

function validateCharacterRig(root: string, read: (path: string) => Buffer | null | undefined) {
  const readJson = (path: string): unknown => {
    try { return JSON.parse(read(path)!.toString('utf8')) }
    catch { throw new Error(`JSON을 읽을 수 없습니다: ${root}/${path}`) }
  }
  const rig = readJson(CHARACTER_RIG)
  const pair = (value: unknown): value is [number, number] =>
    Array.isArray(value) && value.length === 2 && value.every(Number.isSafeInteger)
  const rigError = new Error(`리그의 캔버스·뼈·슬롯·색 기호를 확인하세요: ${root}/${CHARACTER_RIG}`)
  if (!isRecord(rig) || !pair(rig.canvas) || !isRecord(rig.symbols) ||
      !Object.entries(rig.symbols).every(([key, value]) => [...key].length === 1 &&
        (value === null || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)))) ||
      !Array.isArray(rig.bones) || !Array.isArray(rig.slots)) throw rigError
  const { width, height } = readImage(read('기준그림.png'), `${root}/기준그림.png`)
  if (rig.canvas[0] !== width || rig.canvas[1] !== height) throw rigError
  const bones = new Set<string>()
  for (const bone of rig.bones) {
    if (!isRecord(bone) || typeof bone.name !== 'string' || !bone.name || bones.has(bone.name) ||
        (bone.parent !== null && (typeof bone.parent !== 'string' || !bones.has(bone.parent))) || !pair(bone.pivot)) throw rigError
    bones.add(bone.name)
  }
  const slots = new Set<string>()
  for (const slot of rig.slots) {
    if (!isRecord(slot) || typeof slot.name !== 'string' || !slot.name || slots.has(slot.name) ||
        typeof slot.bone !== 'string' || !bones.has(slot.bone)) throw rigError
    slots.add(slot.name)
  }
  const symbols = rig.symbols
  for (const part of rigPartNames(rig)) {
    const dataPath = `06-parts/parts/${part}.json`
    const data = readJson(dataPath)
    if (!isRecord(data) || !pair(data.at) || !Array.isArray(data.rows) ||
        !data.rows.some(row => typeof row === 'string' && row.length > 0) ||
        !data.rows.every(row => typeof row === 'string' && [...row].every(symbol => Object.hasOwn(symbols, symbol)))) {
      throw new Error(`부위의 위치와 픽셀 기호를 확인하세요: ${root}/${dataPath}`)
    }
    const layer = `06-parts/layers/${part}.png`
    const image = readImage(read(layer), `${root}/${layer}`)
    if (image.width !== width || image.height !== height) {
      throw new Error(`레이어 크기가 리그와 다릅니다: ${root}/${layer}`)
    }
  }
}

function validItemOutput(output: unknown, settings: { size: number; held: boolean }) {
  if (!isRecord(output) || output.size !== settings.size) return false
  if (!settings.held) return output.grip === null
  const { grip } = output
  return Array.isArray(grip) && grip.length === 2 && grip.every(value =>
    Number.isInteger(value) && value >= 0 && value < settings.size)
}

function shouldWriteRestRigHand(frames: unknown, rigReplaced: boolean) {
  if (!isRecord(frames)) return false
  const { hand } = frames
  return hand === undefined || (rigReplaced && isRecord(hand) && hand.source === 'rig')
}

function validItemPoses(output: Record<string, unknown>, asset: string, size: number, imageAt: (name: string) => { width: number; height: number }, madeFor?: string) {
  if (output.poseSet === undefined) return madeFor === undefined
  const { poseSet } = output
  if (!isWeaponPoseSet(poseSet, size) || poseSet.sheet !== `${asset}.poses.png` || output.grip === null ||
      (madeFor !== undefined && poseSet.madeFor !== madeFor)) return false
  const { width, height } = imageAt(poseSet.sheet)
  return width === size * WEAPON_POSES.length && height === size
}

function validPropOutput(output: Record<string, unknown>, settings: FinishedPropSettings) {
  const { footprint, tileSize, anchor, collision } = output
  return tileSize === settings.tileSize && propPoint(footprint) && footprint.every((value, index) => value === settings.footprint[index]) &&
    (!settings.exitFrame || output.exitFrame === true) && propPoint(anchor) && isCollisionBox(collision) && propFixProblem(settings, { anchor, collision }) === null
}

const redoProp = '제작 화면에서 소품 마무리(05-prop)를 다시 실행해 prop.json을 만드세요.'

function lightValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value)
    : value === undefined ? '없음' : '형식 오류'
}

function lightPositionProblem(at: unknown, width: number, height: number): string | undefined {
  if (!propPoint(at)) return `빛 자리는 두 정수 좌표로 적어 주세요. 범위는 X 0~${width}, Y 0~${height}입니다.`
  if (at[0] < 0 || at[0] > width || at[1] < 0 || at[1] > height) {
    return `빛 자리 (${at.join(', ')})가 그림 밖에 있습니다. 범위는 X 0~${width}, Y 0~${height}입니다.`
  }
}

function propLightProblem(light: unknown, settings: FinishedPropSettings): string | undefined {
  const requested = 'light' in settings ? settings.light : undefined
  if (requested === undefined) {
    return light === undefined ? undefined : '빛을 내지 않는 소품에서는 light를 빼 주세요.'
  }
  if (!isRecord(requested)) return '제작 설정에서 빛의 색과 범위를 확인해 주세요.'
  const color = Object.entries(lightRules.lightColors).find(([name]) => name === requested.color)?.[1]
  const radius = typeof requested.range === 'number' ? requested.range
    : Object.entries(lightRules.lightRanges).find(([name]) => name === requested.range)?.[1]
  if (color === undefined || radius === undefined) return '제작 설정에서 빛의 색과 범위를 확인해 주세요.'
  if (!isRecord(light)) return '‘빛을 냄’을 켠 소품에는 빛 설정이 필요합니다.'
  if (typeof light.color !== 'string' || light.color.toLowerCase() !== color) {
    return `빛의 색은 ${lightValue(light.color)}입니다. 제작에서 정한 색은 ${color}입니다.`
  }
  if (light.radius !== radius) {
    return `빛의 반경은 ${lightValue(light.radius)}입니다. 제작에서 정한 반경은 ${radius}입니다.`
  }
  return lightPositionProblem(light.at, ...propCanvas(settings))
}

const materialPngOutputs = new Set(['tiles.png', '05-material/tiles.png', '05-material/review/tiled-3x3-4x.png'])

export const materialPngGuidance = '검토 그림은 05-material/review/로 옮긴 뒤 완료 목록을 다시 확정하세요. 게임에서 쓰는 선택 자세라면 asset.json의 keyPoses.file에 지정하고 프레임 번호를 확인하세요.'

export function unexpectedMaterialPng(game: string, view: Omit<MakerView, 'runCommands'>, references?: string[]) {
  const poses = new Set(references ?? posePaths(registrationJson(game, view.dir + '/asset.json')))
  for (const pose of poses) {
    const problem = contractPathProblem(pose)
    if (problem) return problem
  }
  const outputs = view.job.steps.at(-1)?.outputs ?? []
  const extra = [...new Set(outputs.map(output => output.file))].filter(path => /\.png$/i.test(path) && !materialPngOutputs.has(path))
  if (!extra.length) return
  const unexpected = extra.filter(path => !poses.has(path))
  if (unexpected.length) return `계약에 없는 추가 PNG가 있습니다: ${unexpected.join(', ')}. 완료 목록에서 빼면 등록할 수 있습니다.`
}

// Aseprite file format: https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md
function validCel(chunk: Buffer, bytesPerPixel: number) {
  if (chunk.length < 22) return false
  const type = chunk.readUInt16LE(13)
  if (type === 1) return chunk.length === 24
  if (chunk.length < 26 || (type !== 0 && type !== 2 && type !== 3)) return false
  const cells = chunk.readUInt16LE(22) * chunk.readUInt16LE(24)
  if (type === 0) return chunk.length === 26 + cells * bytesPerPixel
  if (type === 3 && (chunk.length < 54 || chunk.readUInt16LE(26) !== 32)) return false
  const expected = cells * (type === 3 ? 4 : bytesPerPixel)
  if (expected === 0) return false
  try {
    return inflateSync(chunk.subarray(type === 3 ? 54 : 26), { maxOutputLength: expected }).length === expected
  } catch {
    return false
  }
}

function validAseprite(bytes: Buffer) {
  if (bytes.length < 128 || bytes.readUInt32LE(0) !== bytes.length || bytes.readUInt16LE(4) !== 0xa5e0 ||
      bytes.readUInt16LE(6) === 0 || bytes.readUInt16LE(8) === 0 || bytes.readUInt16LE(10) === 0 ||
      ![8, 16, 32].includes(bytes.readUInt16LE(12))) return false
  let offset = 128
  const frames = bytes.readUInt16LE(6)
  for (let frame = 0; frame < frames; frame++) {
    if (offset + 16 > bytes.length || bytes.readUInt16LE(offset + 4) !== 0xf1fa) return false
    const size = bytes.readUInt32LE(offset)
    const end = offset + size
    if (size < 16 || end > bytes.length) return false
    const oldCount = bytes.readUInt16LE(offset + 6)
    const count = oldCount === 0xffff ? bytes.readUInt32LE(offset + 12) : oldCount
    offset += 16
    for (let chunk = 0; chunk < count; chunk++) {
      if (offset + 6 > end) return false
      const chunkSize = bytes.readUInt32LE(offset)
      if (chunkSize < 6 || offset + chunkSize > end) return false
      if (bytes.readUInt16LE(offset + 4) === 0x2005 &&
          !validCel(bytes.subarray(offset, offset + chunkSize), bytes.readUInt16LE(12) / 8)) return false
      offset += chunkSize
    }
    if (offset !== end) return false
  }
  return offset === bytes.length
}

export function planStaticRegistration(game: string, view: Omit<MakerView, 'runCommands'>, dir: string,
  statusHash?: string, approval?: string, metadata?: Pick<AssetManifest, 'role' | 'gameScale'>): PlannedRegistration {
  const plan = buildStaticRegistration(game, view, dir, statusHash, 'replace', approval, metadata)
  if (!plan.preview.choicePaths?.length) return plan
  const kept = buildStaticRegistration(game, view, dir, statusHash, 'keep', undefined, metadata)
  if (kept.transaction && kept.preview.approval) {
    if (kept.preview.approval === approval) return kept
    if (plan.preview.state === 'blocked') return { preview: { ...kept.preview, approval: undefined,
      keepApproval: kept.preview.approval, replaceProblem: plan.preview.reason } }
    plan.preview.keepApproval = kept.preview.approval
  } else {
    plan.preview.keepProblem = kept.preview.reason
  }
  return plan
}

export function readMapRegistrationVersions(game: string, maker: string, dir: string, settings: MapSettings) {
  const checks = new Map<string, string | null>()
  const compatibility = readMapCompatibility(game)
  const placement = maker + '/05-map/placement.json'
  const made = maker + '/map.json'
  const installed = dir + '/map.json'
  let damagedPlacement = false
  const maps = new Map<string, unknown>()
  for (const path of [placement, made, installed]) {
    let bytes: Buffer | null
    try { bytes = registrationBytes(game, path) } catch (error) {
      if (path !== placement) throw error
      damagedPlacement = true
      continue
    }
    checks.set(path, bytes === null ? null : sha256(bytes))
    if (bytes === null) continue
    let data: unknown
    try { data = JSON.parse(bytes.toString('utf8')) } catch {
      if (path === placement) damagedPlacement = true
      continue
    }
    const reason = unsupportedMapVersion(data)
    if (reason) return { checks, reason, nextAction: 'update-workbench' as const }
    maps.set(path, data)
  }
  const fallback = maps.get(installed) ?? maps.get(made)
  const work = withV1MapDefaults(maps.get(placement), readRoomMapOutput(fallback, settings))
  if (maps.has(placement) && !readRoomMapOutput(work, settings, { allowDuplicateExitCells: true })) damagedPlacement = true
  if (damagedPlacement) return { checks, reason: '작업 배치 파일(placement.json)을 읽을 수 없습니다. 제작 화면에서 배치를 복구하세요.',
    nextAction: 'recover-room-placement' as const }
  const candidate = [work, maps.get(made), maps.get(installed)].find(isRecord)
  const reason = mapRegistrationVersionProblem(candidate, compatibility)
  if (reason) return { checks, reason, nextAction: 'preview-height-room' as const,
    warning: compatibility.missing ? undefined : mapCompatibilityWarning(candidate?.version, compatibility) }
  return { checks }
}

type FileDecision = 'keep' | 'replace'

function approvedFileChoices(approval: string | undefined, review: RegistrationFileChoices): Record<string, FileDecision> | null {
  if (!approval) return null
  let receipt: unknown
  try { receipt = JSON.parse(approval) } catch { return null }
  if (!isRecord(receipt) || receipt.token !== review.token || !isRecord(receipt.files)) return null
  const files = receipt.files
  if (Object.keys(files).length !== review.files.length || review.files.some(({ path, keep, replace }) =>
    !Object.hasOwn(files, path) || !((files[path] === 'keep' && keep) || (files[path] === 'replace' && replace)))) return null
  return files as Record<string, FileDecision>
}

function applyFileChoices(files: FileComparison[], decisions: Record<string, FileDecision>, pairPaths: Set<string>,
  retained: Set<string>, hashes: Record<string, RetainedFileHashes>, replacements: Set<string>) {
  const adoptions = new Set<string>()
  for (const { path, current, next, installed } of files) {
    if (!Object.hasOwn(decisions, path) || !pairPaths.has(path)) continue
    if (decisions[path] === 'keep' && current !== null && next !== null) {
      hashes[path] = { maker: next, game: current }
      retained.add(path)
      continue
    }
    delete hashes[path]
    if (current !== null && current === next && installed !== current) adoptions.add(path)
    else if (current !== next && next !== null) replacements.add(path)
  }
  return adoptions
}

// Only the dimensions survive decoding. Each source hash is verified against the bytes below.
export const mapImageSizes = new Map<string, { width: number; height: number }>()

function buildStaticRegistration(game: string, view: Omit<MakerView, 'runCommands'>, dir: string,
  readStatusHash: string | undefined, choice: 'keep' | 'replace', approval?: string, metadata?: Pick<AssetManifest, 'role' | 'gameScale'>): PlannedRegistration {
  const { char, dir: maker, spec, job } = view
  const preview: MaterialRegistrationPreview = { state: 'blocked', dir, files: [] }
  try {
    const normalizedDir = dir.normalize('NFC').toLowerCase()
    if (spec.kind === 'map' && (normalizedDir === 'generated/rooms' || normalizedDir.startsWith('generated/rooms/'))) {
      throw new Error(`맵을 확인 장면 폴더에 등록할 수 없습니다. 설정에서 등록 폴더를 바꾸세요: ${dir}`)
    }
    const state = readRegistration(game, maker, char, dir)
    if ('reason' in state) {
      if (state.journal) return { preview: { ...preview, state: 'recovery-needed', reason: state.reason, journal: state.journal } }
      if (state.search) return { preview: { ...preview, reason: state.reason, nextAction: 'find-registration', registrationSearchPath: state.search.dir } }
      throw new Error(state.reason)
    }
    if (state.state === 'removed' && !searchedForReinstall(game, char, state.record, dir)) {
      return { preview: { ...preview, reason: '기존 등록 폴더가 비었습니다. 이동한 등록본이 있는지 먼저 찾으세요.',
        nextAction: 'find-registration', registrationSearchPath: state.record.dir } }
    }
    if (state.state === 'none' && !emptyRegistrationDirectory(registrationPath(game, dir))) {
      return { preview: { ...preview, reason: `같은 ID의 에셋이 이미 있습니다. 제작 기록과 게임 경로를 확인하세요: ${dir}`,
        nextAction: 'new-asset-name' } }
    }
    const mapVersions = spec.kind === 'map' ? readMapRegistrationVersions(game, maker, dir, spec.map) : undefined
    if (mapVersions?.reason) return { preview: { ...preview, reason: mapVersions.reason, nextAction: mapVersions.nextAction } }
    const mapVersionChecks = mapVersions?.checks ?? []
    const previous = 'record' in state ? state.record : undefined
    if (previous?.preservedBackups?.length) preview.backups = registrationBackups(previous)
    if (!hasV2Registration(spec.kind, job.steps.at(-1)?.id) || view.fileProblem || view.stale || job.broken || !job.started ||
        job.steps.some(step => step.state !== 'done' || step.waiting !== null)) {
      throw new Error('모든 제작 단계와 확인을 마친 뒤 등록할 수 있습니다.')
    }
    const final = job.steps.at(-1)
    if (!final) throw new Error('확정한 마지막 제작 단계가 없습니다.')
    const { kind } = spec
    if (mapVersions && state.state === 'none' && job.steps.length === 1 && final.id === '05-map' && !final.outputs.length &&
        mapVersions.checks.get(maker + '/05-map/placement.json') &&
        mapVersions.checks.get(maker + '/map.json') === null && !registrationPath(game, dir).stat) {
      return { preview: { ...preview, reason: ROOM_FIRST_PUBLISH_NOTICE, nextAction: 'publish-room-in-editor' } }
    }
    const directions = spec.kind === 'character' && final.id === '07-directions' ? directionInfo(spec) : null
    const directionMotions = new Map(directions?.draw.map(direction => [`기준그림-${direction}`, direction]))
    const partsCharacter = spec.kind === 'character' && (final.id === '06-parts' ||
      final.id === '07-directions' && spec.parts !== false)
    const statusPath = maker + '/status.json'
    const statusBytes = directions ? registrationBytes(game, statusPath) : null
    const currentStatusHash = statusBytes === null ? registrationHash(game, statusPath) : sha256(statusBytes)
    if (readStatusHash !== undefined && currentStatusHash !== readStatusHash) {
      throw new Error(`등록을 준비한 뒤 파일이 바뀌었습니다: ${statusPath}`)
    }
    const statusHash = readStatusHash ?? currentStatusHash
    const status = statusBytes && parseStatus(JSON.parse(statusBytes.toString('utf8')))
    const directionInputs = status && status.ok ? status.value.steps['07-directions']?.inputs : undefined
    const makerLayout = maker + '/asset.json'
    const makerLayoutBytes = registrationBytes(game, makerLayout)
    const makerLayoutHash = makerLayoutBytes === null ? null : sha256(makerLayoutBytes)
    const makerManifest: unknown = makerLayoutBytes === null ? undefined : JSON.parse(makerLayoutBytes.toString('utf8'))
    const readMakerManifest = () => makerManifest
    const usesOutputChoices = kind === 'character' || kind === 'tileset' || kind === 'item' || kind === 'prop' || kind === 'wall'
    const makerMotions = isRecord(makerManifest) && isRecord(makerManifest.motions) ? makerManifest.motions : {}
    const destination = state.state === 'removed' && !registrationPath(game, dir).stat ? 'absent'
      : state.state === 'removed' || state.state === 'none' ? 'empty' : 'existing'
    const generatedMotions = kind === 'character' ? ['기준그림', ...directionMotions.keys()] : kind === 'tileset' ? ['tiles', 'lower']
      : kind === 'wall' ? ['walls', 'walls-low'] : kind === 'material' ? ['tiles']
        : kind === 'map' ? ['map-ground', 'map-preview'] : [char]
    const layoutPath = dir + '/asset.json'
    const targetLayoutBytes = registrationBytes(game, layoutPath)
    const targetLayout: unknown = targetLayoutBytes === null ? undefined : JSON.parse(targetLayoutBytes.toString('utf8'))
    const motionPaths = registrationMotionPaths(game, dir, generatedMotions, targetLayout, makerManifest)
    if (kind !== 'map' && kind !== 'wall') {
      for (const path of posePaths(makerManifest)) {
        const conflict = referenceMotionConflict(game, maker, dir, path, motionPaths)
        if (conflict) throw new Error(conflict)
      }
    }
    const publishedManifest = () => ({ motions: destination === 'existing' ? {} :
      Object.fromEntries(generatedMotions.map(motion => [motion, makerMotions[motion]])) })
    const contract = outputContract(game, maker, char, kind, final, usesOutputChoices ? publishedManifest : readMakerManifest)
    if (registrationHash(game, makerLayout) !== makerLayoutHash) {
      throw new Error(`등록을 준비한 뒤 파일이 바뀌었습니다: ${makerLayout}`)
    }
    const extra = kind === 'material' && unexpectedMaterialPng(game, view, contract.files.filter(file => file.role === 'reference').map(file => file.path))
    if (extra) throw new Error(extra)
    if (contract.issues.length) throw new Error(contract.issues.join('\n'))
    const sources = new Map<string, { bytes: Buffer; file: OwnedRegistrationFile }>()
    const checked = new Map<string, string | null>()
    const names = new Set<string>()
    for (const source of contract.files) {
      const key = source.path.normalize('NFC').toLowerCase()
      if (names.has(key)) throw new Error(`등록 경로와 이름이 겹칩니다: ${source.path}`)
      names.add(key)
      const path = maker + '/' + source.source
      const bytes = registrationBytes(game, path)
      if (!bytes || sha256(bytes) !== source.sha256) throw new Error(`확정한 제작 파일을 다시 확인하세요: ${path}`)
      if (directions && (source.path === '기준그림.png' || source.source.startsWith('07-directions/')) &&
          directionInputs?.[source.source] !== source.sha256) {
        throw new Error(`검사 뒤 방향 그림에 쓰는 파일이 바뀌었습니다. 다시 검사하세요: ${path}`)
      }
      if (source.role === 'reference') PNG.sync.read(bytes)
      if (source.role === 'editor' && !validAseprite(bytes)) {
        throw new Error(`제작 편집본의 Aseprite 형식을 확인하세요: ${path}`)
      }
      sources.set(source.path, { bytes, file: { sha256: source.sha256, role: source.role, writer: 'make', source: source.source,
        origin: 'installed', state: 'active' } })
      checked.set(path, source.sha256)
    }
    const marker = dir + '/' + REGISTRATION_MARKER
    const recordPath = registrationRecordPath(maker)
    const settingsHash = registrationHash(game, '.workbench/settings.json')
    checked.set('.workbench/settings.json', settingsHash)
    checked.set(maker + '/spec.json', registrationHash(game, maker + '/spec.json'))
    checked.set(statusPath, statusHash)
    checked.set(maker + '/decisions.json', registrationHash(game, maker + '/decisions.json'))
    checked.set(makerLayout, makerLayoutHash)
    checked.set(layoutPath, targetLayoutBytes === null ? null : sha256(targetLayoutBytes))
    checked.set(marker, registrationHash(game, marker))
    const imageAt = (name: string) => readImage(sources.get(name)?.bytes, maker + '/' + name)
    const jsonAt = (name: string): unknown => JSON.parse(sources.get(name)!.bytes.toString('utf8'))
    const images = new Map<string, { width: number; height: number }>()
    if (kind === 'character') {
      const base = imageAt('기준그림.png')
      images.set('기준그림', base)
      for (const motion of directionMotions.keys()) {
        const image = imageAt(motion + '.png')
        if (base.width !== image.width || base.height !== image.height) {
          throw new Error(`${motion}.png의 크기가 기준 그림과 다릅니다.`)
        }
        images.set(motion, image)
      }
    }
    if (partsCharacter) validateCharacterRig(maker, path => sources.get(path)?.bytes)
    if (spec.kind === 'material') {
      const settings = spec.material
      const image = imageAt('tiles.png')
      if (image.width !== settings.tileSize * settings.variants || image.height !== settings.tileSize ||
          !readMaterialOutput(jsonAt('material.json'), settings)) {
        throw new Error('재질 PNG 크기와 material.json을 제작 설정에 맞춰 주세요.')
      }
      images.set('tiles', image)
    }
    if (spec.kind === 'tileset') {
      const metadata = jsonAt('tileset.json')
      const output = readTilesetOutput(metadata, spec.tileset)
      if (!output) throw new Error('tileset.json을 타일셋 제작 설정에 맞춰 주세요.')
      const { tileWidth, tileHeight, columns, tiles } = output
      const atlas = imageAt('tiles.png')
      const lower = imageAt('lower.png')
      if (atlas.width !== columns * tileWidth || atlas.height !== Math.ceil(tiles.length / columns) * tileHeight) {
        throw new Error('tiles.png의 크기가 tileset.json과 다릅니다.')
      }
      if (lower.width !== tileWidth || lower.height !== tileHeight) {
        throw new Error('lower.png의 크기가 tileset.json과 다릅니다.')
      }
      validateTilesetVariants(metadata, () => imageAt(TILESET_VARIANTS))
      images.set('tiles', atlas)
      images.set('lower', lower)
    }
    if (spec.kind === 'wall') {
      const sizes = wallOutputSizes(jsonAt('wall.json'), spec.wall)
      if (!sizes) throw new Error('wall.json을 벽 세트 제작 설정에 맞춰 주세요.')
      for (const [motion, size] of Object.entries(sizes)) {
        const path = motion + '.png'
        const image = imageAt(path)
        if (image.width !== size.width || image.height !== size.height) {
          throw new Error(`${path}의 크기가 wall.json과 다릅니다.`)
        }
        images.set(motion, image)
      }
    }
    const swapWeapon = kind === 'character' && 'weapon' in spec && spec.weapon === 'item'
    const basisImage = images.get('기준그림')
    const sourceRigHand = partsCharacter && swapWeapon && basisImage
      ? restRigHand(jsonAt(CHARACTER_RIG), basisImage.width, basisImage.height) : undefined
    const sprite = spec.kind === 'item' || spec.kind === 'prop' ? spec : undefined
    let propSettings: FinishedPropSettings | undefined = sprite?.kind === 'prop' ? sprite.prop : undefined
    if (propSettings) {
      const path = maker + '/05-prop/placement.json'
      const bytes = registrationBytes(game, path)
      checked.set(path, bytes === null ? null : sha256(bytes))
      const placement: unknown = bytes && JSON.parse(bytes.toString('utf8'))
      if (isRecord(placement) && Object.hasOwn(placement, 'glow') &&
          (placement.source === 'app' || (isRecord(placement.source) && placement.source.glow === 'app'))) {
        const fix = { glow: placement.glow }
        if (!isPropFix(fix)) throw new Error(`${path}: 빛 설정을 확인하세요. ${redoProp}`)
        propSettings = { ...propSettings, light: fix.glow ?? undefined }
      }
    }
    const spriteName = char + '.png'
    const spriteInfo = sprite && sprite.kind + '.json'
    const spriteOutputProblem = (output: unknown): string | undefined => {
      if (sprite?.kind === 'item') {
        if (!isRecord(output) || !validItemOutput(output, sprite.item)) return '제작 설정에 맞춰 주세요.'
        if (!validItemPoses(output, char, sprite.item.size, imageAt, sprite.item.madeFor)) return '네 자세 그림의 크기와 자세 정보를 확인하세요.'
        return
      }
      if (propSettings && isRecord(output) && validPropOutput(output, propSettings)) {
        return propLightProblem(output.light, propSettings)
      }
      return '제작 설정에 맞춰 주세요.'
    }
    if (sprite && spriteInfo) {
      const problem = spriteOutputProblem(jsonAt(spriteInfo))
      if (problem) throw new Error(`${spriteInfo}: ${problem}${sprite.kind === 'prop' ? ` ${redoProp}` : ''}`)
      const image = imageAt(spriteName)
      const [width, height] = sprite.kind === 'item' ? [sprite.item.size, sprite.item.size] : propCanvas(sprite.prop)
      if (image.width !== width || image.height !== height) throw new Error(`${spriteName}의 크기가 ${spriteInfo}과 다릅니다.`)
      images.set(char, image)
    }
    let roomMap: EditableMap | undefined
    let legacyMap = false
    let groundSize: { width: number; height: number } | undefined
    if (spec.kind === 'map') {
      const map = readRoomMapOutput(jsonAt('map.json'), spec.map)
      if (!map) throw new Error('map.json을 맵 제작 설정에 맞춰 주세요.')
      const mapImageSize = (name: string) => {
        const hash = sources.get(name)?.file.sha256
        if (!hash) return imageAt(name)
        const cached = mapImageSizes.get(hash)
        if (cached) return cached
        const { width, height } = imageAt(name)
        if (mapImageSizes.size >= 1024) mapImageSizes.delete(mapImageSizes.keys().next().value!)
        mapImageSizes.set(hash, { width, height })
        return { width, height }
      }
      const previewImage = mapImageSize('map-preview.png')
      if (previewImage.width !== map.preview.size[0] || previewImage.height !== map.preview.size[1]) {
        throw new Error('map-preview.png의 크기가 map.json과 다릅니다.')
      }
      images.set('map-preview', previewImage)
      legacyMap = map.version === 1
      if (map.version === 1) {
        if (destination !== 'existing' || sources.has('map-ground.png')) {
          throw new Error('map-ground.png가 포함된 새 맵을 확정해 주세요.')
        }
      } else {
        roomMap = map
        for (const { file } of map.pictures ?? []) readRoomPicture(sources.get(file)?.bytes, file)
        const ground = mapImageSize('map-ground.png')
        groundSize = ground
        if (ground.width !== map.ground.size[0] || ground.height !== map.ground.size[1]) {
          throw new Error('map-ground.png의 크기가 map.json과 다릅니다.')
        }
      }
    }
    const previousBytes = registrationBytes(game, recordPath)
    const previousHash = previousBytes === null ? null : sha256(previousBytes)
    if (previousBytes === null ? previous !== undefined
      : !previous || JSON.stringify(previous) !== JSON.stringify(JSON.parse(previousBytes.toString('utf8')))) {
      throw new Error(`등록 미리보기를 준비하는 동안 기록이 바뀌었습니다: ${recordPath}`)
    }
    if (previous && previous.kind !== kind) throw new Error('제작 종류가 v2 등록 기록과 다릅니다.')
    const now = new Date().toISOString()
    const record: RegistrationV2 = {
      version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset: char, kind, dir,
      sourceId: previous?.sourceId ?? randomUUID(), registrationId: previous?.registrationId ?? randomUUID(),
      transactionId: randomUUID(), at: previous?.at ?? now, updatedAt: now, revision: (previous?.revision ?? 0) + 1,
      files: state.state === 'removed' ? {} : { ...previous?.files },
      assetJsonFields: state.state === 'removed' ? [] : previous?.assetJsonFields ?? []
    }
    if (previous?.roomMaterials) record.roomMaterials = previous.roomMaterials
    if (previous?.preservedBackups) record.preservedBackups = [...previous.preservedBackups]
    const writes: RegistrationWrite[] = []
    let adopting = false
    let removedPictures = false
    let replacingPreserved = false
    let selectedFiles = false
    let basisMotionSheets: string[] | undefined
    const write = (path: string, before: string | null, bytes: Buffer | null) => {
      writes.push({ path, before, bytes })
      checked.delete(dir + '/' + path)
    }
    const add = (path: string, before: string | null) => {
      const source = sources.get(path)!
      record.files[path] = source.file
      write(path, before, source.bytes)
    }
    const publishedBytes = (path: string) => {
      const pending = writes.find(file => file.path === path)
      if (pending) return pending.bytes
      const fullPath = dir + '/' + path
      const bytes = registrationBytes(game, fullPath)
      const hash = bytes === null ? null : sha256(bytes)
      if (checked.has(fullPath) && checked.get(fullPath) !== hash) {
        throw new Error(`등록을 준비한 뒤 파일이 바뀌었습니다: ${fullPath}`)
      }
      checked.set(fullPath, hash)
      return bytes
    }
    const validatePublishedItem = () => {
      const bytes = publishedBytes('item.json')
      const metadata: unknown = bytes && JSON.parse(bytes.toString('utf8'))
      const image = readImage(publishedBytes(spriteName), dir + '/' + spriteName)
      const readPose = (path: string) => readImage(publishedBytes(path), dir + '/' + path)
      if (!isRecord(metadata) || image.width !== image.height ||
          !validItemOutput(metadata, { size: image.width, held: metadata.grip !== null }) ||
          !validItemPoses(metadata, char, image.width, readPose)) {
        throw new Error(`게임에 남길 아이템 PNG와 설정이 맞지 않습니다: ${dir}/item.json`)
      }
    }
    const validatePublishedRig = () => validateCharacterRig(dir, publishedBytes)
    const validatePublishedProp = (settings?: FinishedPropSettings) => {
      const path = dir + '/prop.json'
      const bytes = publishedBytes('prop.json')
      const output: unknown = bytes && JSON.parse(bytes.toString('utf8'))
      if (!isRecord(output)) throw new Error(`${path}: 게임의 소품 설정을 확인하세요.`)
      const { light } = output
      const fail = (reason: string) => {
        throw new Error(`${path}: ${reason} 게임의 prop.json을 확인한 뒤 등록을 다시 시도하세요.`)
      }
      if (settings) {
        const problem = propLightProblem(light, settings)
        if (problem) fail(problem)
      }
      if (light === undefined) return
      if (!isRecord(light)) return fail('빛 설정의 형식이 잘못됐습니다.')
      if (typeof light.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(light.color)) {
        return fail(`빛의 색은 ${lightValue(light.color)}입니다. #RRGGBB 형식으로 적어 주세요.`)
      }
      if (!isPropLightRadius(light.radius)) {
        return fail(`빛의 반경은 ${lightValue(light.radius)}입니다. 0보다 크고 ${Number.MAX_SAFE_INTEGER} 이하여야 합니다.`)
      }
      const { width, height } = readImage(publishedBytes(spriteName), dir + '/' + spriteName)
      const problem = lightPositionProblem(light.at, width, height)
      if (problem) fail(problem)
    }
    const addMarker = () => write(REGISTRATION_MARKER, null, registrationJsonBytes({
      version: 1, sourceId: record.sourceId, registrationId: record.registrationId
    }))
    const finish = (): PlannedRegistration => {
      let roomOutput = ['new', 'reinstall', 'update'].includes(preview.state) ? roomMap : undefined
      if (preview.state === 'update' && spec.kind === 'map' && !legacyMap) {
        const data = publishedBytes('map.json')
        const finalMap = readRoomMapOutput(data && JSON.parse(data.toString('utf8')), spec.map)
        if (!finalMap || finalMap.version === 1) throw new Error(`게임에 남길 맵 설정을 읽을 수 없습니다: ${dir}/map.json`)
        for (const [path, expected] of [['map-ground.png', finalMap.ground.size], ['map-preview.png', finalMap.preview.size]] as const) {
          const fullPath = dir + '/' + path
          const image = readImage(publishedBytes(path), fullPath)
          if (image.width !== expected[0] || image.height !== expected[1]) {
            throw new Error(`게임에 남길 PNG와 map.json의 크기가 다릅니다: ${fullPath}`)
          }
        }
        for (const { file } of finalMap.pictures ?? []) readRoomPicture(publishedBytes(file), dir + '/' + file)
        roomOutput = finalMap
      }
      if (preview.state === 'repair' && spec.kind === 'map' &&
          writes.some(({ path }) => ['map.json', 'map-ground.png', 'map-preview.png'].includes(path) || path.startsWith('pictures/'))) {
        const bytes = publishedBytes('map.json')
        const data: unknown = bytes && JSON.parse(bytes.toString('utf8'))
        const problem = unsupportedMapVersion(data)
        if (problem) return { preview: { ...preview, state: 'blocked', reason: problem, nextAction: 'update-workbench' } }
        if (isRecord(data) && data.version === 3) {
          const repaired = readRoomMapOutput(data, spec.map)
          if (repaired?.version !== 3) throw new Error('복구할 3판 방의 map.json을 읽을 수 없습니다.')
          roomOutput = repaired
        } else if (isRecord(data) && data.version === 2 && (data.pictures !== undefined || data.backdrop !== undefined)) {
          const repaired = readRoomMapOutput(data, spec.map)
          if (repaired?.version !== 2) throw new Error('복구할 방 그림의 map.json을 읽을 수 없습니다.')
          roomOutput = repaired
        }
      }
      if (roomOutput?.pictures?.length) {
        const { problem, evidence } = checkRoomPictureLoader(game, roomOutput.version)
        if (problem) return { preview: { ...preview, state: 'blocked', reason: problem } }
        for (const [path, hash] of evidence) checked.set(path, hash)
      }
      if (roomOutput) {
        const valuesProblem = roomValuesProblem(game, roomOutput)
        if (valuesProblem) return { preview: { ...preview, state: 'blocked', reason: valuesProblem } }
        const [blocked] = roomExitHeightBlocks(roomOutput)
        if (blocked) return { preview: { ...preview, state: 'blocked', reason: blocked.message } }
        const reason = mapRegistrationVersionProblem(roomOutput, readMapCompatibility(game))
        if (reason) return { preview: { ...preview, state: 'blocked', reason, nextAction: 'preview-height-room' } }
      }
      for (const [path, hash] of mapVersionChecks) {
        const replacement = writes.find((write) => dir + '/' + write.path === path)
        const expected = replacement ? replacement.before : checked.has(path) ? checked.get(path) : hash
        if (expected !== hash) throw new Error(`등록을 준비한 뒤 파일이 바뀌었습니다: ${path}`)
        if (!replacement) checked.set(path, hash)
      }
      const checks = [...checked].map(([path, hash]) => ({ path, hash }))
      const requiresApproval = preview.state === 'migrate' || preview.state === 'repair' || replacingPreserved ||
        preview.replacesReferencedPose || preview.choicePaths?.length
      if (selectedFiles) preview.approval = approval
      else if (requiresApproval || preview.state === 'update') {
        const revision = sha256(registrationJsonBytes({ dir, previousHash, files: preview.files, checks, choice,
          writes: writes.filter(file => file.path !== REGISTRATION_MARKER).map(file => [file.path, file.before, file.bytes === null ? null : sha256(file.bytes)]) }))
        if (requiresApproval) preview.approval = revision
        else preview.revision = revision
      }
      return { preview, transaction: { maker, record, previousHash, writes, checks, settingsHash, statusHash, makerLayoutHash, destination,
        basisMotionSheets: preview.state === 'update' && writes.some(file => file.path === '기준그림.png') ? basisMotionSheets : undefined },
        roomOutput }
    }
    const targetMotions = isRecord(targetLayout) && targetLayout.version === 1 && isRecord(targetLayout.motions)
      ? targetLayout.motions : undefined
    if (kind === 'map' && groundSize &&
        (targetMotions?.['map-ground'] !== undefined || (destination !== 'existing' && makerMotions['map-ground'] !== undefined))) {
      images.set('map-ground', groundSize)
    }
    const existingCharacterMotions = (sheets = characterMotionSheets(game, dir)) => characterMotionNames(targetLayout, sheets)
    const protectCharacterBasis = (current: string | null, installed: string | null, next: string | null) => {
      if (kind !== 'character' || next === installed || (installed === null && next === current)) return
      basisMotionSheets = characterMotionSheets(game, dir)
      const problem = characterBasisProblem(existingCharacterMotions(basisMotionSheets).filter(motion =>
        !directionMotions.has(motion) || previous?.files[motion + '.png']?.writer !== 'make'))
      if (problem) {
        preview.nextAction = 'restore-character-basis'
        throw new Error(problem)
      }
    }
    const variantsMotion = targetMotions?.variants
    if (kind === 'tileset' && previous?.files[TILESET_VARIANTS] && sources.has(TILESET_VARIANTS) &&
        isRecord(variantsMotion) && Object.keys(variantsMotion).length === AUTO_FRAME_FIELDS.length) {
      const fields = previous.assetJsonFields.filter(field => field.motion === 'variants')
      if (fields.length === AUTO_FRAME_FIELDS.length && fields.every(field => variantsMotion[field.field] === field.value)) {
        images.set('variants', imageAt(TILESET_VARIANTS))
      }
    }
    const protectedSheets = otherMotionSheets(targetLayout, [...images.keys()])
    for (const [path, motion] of motionPaths) {
      const ownMotion = generatedMotions.some(name => name.normalize('NFC').toLowerCase() === motion)
      if (path !== motion + '.png' || !ownMotion && !sources.has(path)) protectedSheets.add(path)
    }
    const characterPoses = new Set(kind === 'character' ? posePaths(targetLayout) : [])
    const missingCharacterPoses = [...characterPoses].filter(path => registrationHash(game, dir + '/' + path) === null)
    for (const path of missingCharacterPoses) checked.set(dir + '/' + path, null)
    const showMissingCharacterPoses = () => {
      const remaining = missingCharacterPoses.filter(path => !writes.some(write => write.path === path))
      if (!remaining.length) return
      const missing = remaining.map(path => ({ path, detail: '기존 선택 자세 누락' }))
      preview.files = [...preview.files.filter(file => !remaining.includes(file.path)), ...missing]
      const warning = `게임에서 기존 선택 자세를 찾을 수 없습니다. ${remaining.join(', ')}`
      preview.reason = preview.reason ? `${preview.reason} ${warning}` : warning
    }
    const checkSharedPath = (path: string) => {
      if (protectedSheets.has(path.normalize('NFC').toLowerCase())) {
        const role = sources.get(path)?.file.role ?? previous?.files[path]?.role
        if (role === 'reference' || role === 'layer') {
          const conflict = referenceMotionConflict(game, maker, dir, path, motionPaths)
          if (conflict) throw new Error(conflict)
        }
        throw new Error(`다른 동작의 PNG와 경로가 겹칩니다: ${dir}/${path}`)
      }
    }
    const folder = destination === 'existing' ? null : registrationPath(game, dir)
    if (folder && (destination === 'absent' ? folder.stat : !emptyRegistrationDirectory(folder))) {
      throw new Error(`같은 ID의 에셋이 이미 있습니다. 제작 기록과 게임 경로를 확인하세요: ${dir}`)
    }
    if (destination !== 'existing') {
      const original = readAssetLayout(registrationPath(game, maker).path, makerLayoutBytes)
      if (original.issue) throw new Error(original.issue)
      const motions: Record<string, unknown> = {}
      const excludedPoses = new Set<string>()
      for (const [motion, image] of images) {
        const direction = directionMotions.get(motion)
        let configured = direction ? undefined : makerMotions[motion]
        if (kind === 'wall' && isRecord(configured) && isRecord(configured.keyPoses) &&
            typeof configured.keyPoses.file === 'string' && !sources.has(configured.keyPoses.file)) {
          excludedPoses.add(configured.keyPoses.file)
          const { keyPoses, ...frames } = configured
          configured = frames
        }
        const values = autoValues(image)
        if (configured === undefined) record.assetJsonFields.push(...autoFields(motion, values))
        validateFrames(motion, configured ?? values, image, makerLayout)
        motions[motion] = direction ? { ...values, of: '기준그림', dir: direction }
          : motion === '기준그림' && sourceRigHand
            ? { ...values, ...(isRecord(configured) ? configured : {}), hand: sourceRigHand }
            : configured ?? values
      }
      const manifest = { version: 1, kind, displayName: makeDisplayName(game, char), palette: spec.criteria.palette,
        ...metadata, ...(swapWeapon ? { swapWeapon: true } : {}), ...(directions ? { directions: directions.layout } : {}),
        motions } satisfies Omit<AssetManifest, 'motions'> & { motions: Record<string, unknown> }
      for (const path of posePaths(manifest)) {
        if (!sources.has(path)) throw new Error(`선택 자세의 원본이 없습니다: ${path}`)
        const conflict = kind === 'wall' && referenceMotionConflict(game, maker, dir, path, motionPaths)
        if (conflict) throw new Error(conflict)
      }
      for (const path of sources.keys()) add(path, null)
      write('asset.json', null, registrationJsonBytes(manifest))
      addMarker()
      preview.state = state.state === 'removed' ? 'reinstall' : 'new'
      if (preview.state === 'reinstall') preview.reason = '등록본이 게임에서 빠졌습니다. 확정한 결과를 다시 넣을 수 있습니다.'
      preview.files = [...writes.map(file => ({ path: file.path, detail: '추가' })),
        ...[...excludedPoses].map(path => ({ path, detail: '제작용 선택 자세 · 게임에 복사하지 않음' }))]
    } else if (state.state === 'v1') {
      const v1 = maker + '/registered.json'
      if (kind !== 'character') for (const path of sources.keys()) {
        if (kind !== 'tileset' || path !== TILESET_VARIANTS) checkSharedPath(path)
      }
      const legacy = previewLegacyRegistration(game, maker, char, dir, readMakerManifest)
      preview.files = legacy.files.map(file => ({ path: file.path, detail: file.state === 'adopt' ? file.evidence
        : file.state === 'preserve' ? ['사용자 파일 보존', file.evidence].filter(Boolean).join(' · ')
          : `인수 근거 없음${file.candidates.length ? ' · 후보 ' + file.candidates.join(', ') : ''}` }))
      if (legacy.issues.length || legacy.kind !== kind) {
        throw new Error(legacy.issues.join('\n') || '등록 기록을 확인하세요.')
      }
      if (kind === 'wall' && registrationHash(game, dir + '/walls.aseprite') !== null) {
        preview.files.push({ path: 'walls.aseprite', detail: '기존 편집본 보존 · Aseprite로 열면 게임의 현재 PNG가 열림' })
      }
      const original = registrationJson(game, v1)
      if (isRecord(original) && typeof original.at === 'string') {
        record.at = new Date(original.at).toISOString()
        const proof = Object.entries(isRecord(original.files) ? original.files : {})
          .find(([file, hash]) => !file.endsWith('.import') && registrationHash(game, `${dir}/${legacy.step}/${file}`) === hash)
        if (!proof || typeof proof[1] !== 'string') throw new Error('v1 등록 단계를 대조할 파일이 바뀌었습니다.')
        checked.set(`${dir}/${legacy.step}/${proof[0]}`, proof[1])
      }
      checked.set(v1, registrationHash(game, v1))
      for (const { path, hash } of legacy.checks) checked.set(path, hash)
      for (const file of legacy.files) {
        if (file.state === 'preserve' && (kind === 'map' || usesOutputChoices)) {
          const path = dir + '/' + file.path
          record.preservedLegacyPaths ??= []
          record.preservedLegacyPaths.push(file.path)
          checked.set(path, registrationHash(game, path))
        }
        if (file.state === 'adopt') {
          record.files[file.path] = file.record
          checked.set(dir + '/' + file.path, file.record.sha256)
        }
      }
      if (kind === 'tileset' && Object.hasOwn(record.files, TILESET_VARIANTS)) {
        const path = dir + '/' + TILESET_VARIANTS
        validateTilesetVariants(registrationJson(game, dir + '/tileset.json'), () => readImage(registrationBytes(game, path), path))
      }
      if (kind === 'prop' && Object.hasOwn(record.files, 'prop.json')) validatePublishedProp()
      if (partsCharacter) validatePublishedRig()
      record.assetJsonFields = legacy.assetJsonFields
      if (!targetMotions) throw new Error(`게임의 프레임 설정을 확인하세요: ${layoutPath}`)
      for (const motion of images.keys()) {
        const path = motion + '.png'
        if (!Object.hasOwn(record.files, path)) continue
        const installed = readImage(registrationBytes(game, dir + '/' + path), dir + '/' + path)
        validateFrames(motion, targetMotions[motion], installed, layoutPath)
      }
      addMarker()
      preview.state = 'migrate'
      if (kind === 'character') preview.characterMotions = existingCharacterMotions()
      preview.reason = '게임 파일을 그대로 두고 확인한 경로를 등록 기록에 인수합니다.'
      showMissingCharacterPoses()
    } else if (previous) {
      const installed = Object.fromEntries(Object.entries(previous.files).map(([path, file]) => [path, file.sha256]))
      const comparison = compareRegistration(game, dir, contract, installed)
      const unusedPictures = new Set(comparison.files.filter(file => {
        if (!roomMap || file.state !== 'preserve' || !isMapPictureFile(file.path) && file.path !== MAP_GROUND_MOTION) return false
        const owned = previous.files[file.path]
        return owned?.writer === 'make' && owned.role === 'output' && owned.state === 'active'
      }))
      const basis = kind === 'character' && comparison.files.find(file => file.path === '기준그림.png')
      if (basis) protectCharacterBasis(basis.current, basis.installed, basis.next)
      const unresolved = new Set(previous.preservedLegacyPaths)
      // A picture kept in the game when it left the room meets the made one again: the same bytes need no question.
      const returnedPictures = comparison.files.filter(file => roomMap && file.state === 'unmanaged' && !unresolved.has(file.path) &&
        (isMapPictureFile(file.path) || file.path === MAP_GROUND_MOTION))
      const samePictures = new Set(returnedPictures.filter(file => file.current === file.next).map(file => file.path))
      if (usesOutputChoices && comparison.issues.length) throw new Error(comparison.issues.join('\n'))
      const poseKeys = new Set([...characterPoses].map(path => path.normalize('NFC').toLowerCase()))
      const safeOutput = (path: string) => {
        const key = path.normalize('NFC').toLowerCase()
        return !poseKeys.has(key) && !protectedSheets.has(key)
      }
      const heldParts = new Map<string, string>()
      const returningParts = new Set<string>()
      let changedPartState = false
      for (const file of comparison.files) {
        const owned = previous.files[file.path]
        if (!partsCharacter || (owned?.role !== 'part' && owned?.role !== 'layer')) continue
        const layer = owned.role === 'layer' ? file.path : file.path.replace('/parts/', '/layers/').replace(/\.json$/, '.png')
        const safePart = safeOutput(layer)
        if (file.next === null) {
          file.state = 'referenced'
          record.files[file.path] = { ...owned, state: 'referenced' }
          changedPartState ||= owned.state !== 'referenced'
          heldParts.set(file.path, safePart ? '현재 리그에서 빠진 부위 보존' : '기존 자세에서 쓰는 부위 보존')
          continue
        }
        if (owned.state !== 'referenced') continue
        if (file.current === null && safePart) {
          file.state = 'add'
          continue
        }
        if (!safePart && file.current === null && (characterPoses.has(file.path) || file.next === file.installed)) continue
        if (!safePart && (file.current !== file.installed || file.next !== file.installed)) {
          throw new Error(`기존 부위의 마지막 설치본과 일치하지 않습니다: ${dir}/${file.path}`)
        }
        if (safePart) returningParts.add(file.path)
        record.files[file.path] = { ...owned, state: 'active' }
        changedPartState = true
      }
      const isWallPng = (path: string) => kind === 'wall' && WALL_EXPORTS.includes(path) && path.endsWith('.png')
      const retainedHashes = { ...previous.retainedMakerHashes }
      const retainedGameHashes = { ...previous.retainedGameHashes }
      const pairs = { ...previous.retainedFileHashes }
      const retained = new Set<string>()
      const eligiblePaths = new Set<string>()
      const pairPaths = new Set<string>()
      const retiredEditors = new Set<string>()
      const legacyMapOutputs = new Set<string>()
      const isPreservedMapOutput = (path: string) => kind === 'map' && !legacyMap && unresolved.has(path) && safeOutput(path)
      for (const file of comparison.files) {
        const { path, next, current, installed } = file
        const owned = previous.files[path]
        const role = owned?.role
        const safeLayer = role !== 'part' || safeOutput(path.replace('/parts/', '/layers/').replace(/\.json$/, '.png'))
        const eligible = safeOutput(path) && safeLayer && registrationChoicePath(kind, char, path, role) &&
          (owned?.state === 'active' || returningParts.has(path)) &&
          (next === null || sources.get(path)?.file.role === role)
        if (eligible) eligiblePaths.add(path)
        const wallPair = isWallPng(path) && Object.hasOwn(retainedGameHashes, path)
        const pair = pairs[path]
        if (role === 'editor' && file.state === 'preserve' && (pair || Object.hasOwn(retainedHashes, path))) {
          retiredEditors.add(path)
          continue
        }
        if (!owned && isPreservedMapOutput(path) && next !== null) {
          legacyMapOutputs.add(path)
          if (pair && current === pair.game && next === pair.maker) retained.add(path)
          else if (pair) pairPaths.add(path)
          continue
        }
        if (eligible && pair) {
          if (next === pair.maker && current === pair.game) retained.add(path)
          else pairPaths.add(path)
        } else if (eligible && wallPair) {
          if (next === retainedHashes[path] && current === retainedGameHashes[path]) retained.add(path)
          else pairPaths.add(path)
        } else if (eligible && (
          (Object.hasOwn(retainedHashes, path) && !wallPair) ||
          (next !== null && current === next && installed !== current) ||
          (kind === 'map' && !legacyMap && path === 'map.json' && file.state === 'game-changed')
        )) {
          pairPaths.add(path)
        } else if (!eligible && !owned && next !== null && current !== null && next === retainedHashes[path]) {
          retained.add(path)
        }
        if (pair && !eligible) {
          if (!safeOutput(path) || !safeLayer) throw new Error(`게임에서 쓰는 선택 자세나 동작의 교체 규칙을 다시 확인하세요: ${dir}/${path}`)
          if (role === 'part' || role === 'layer') pairPaths.add(path)
        }
      }
      // An untouched water strip of a room that lost its motion goes without a question; a game edit still asks.
      const dropsMotion = (file: FileComparison) => file.path === MAP_GROUND_MOTION && file.current !== null && file.current === file.installed
      for (const file of unusedPictures) {
        if (file.current !== null && !dropsMotion(file)) pairPaths.add(file.path)
      }
      for (const { path } of returnedPictures) {
        if (!samePictures.has(path)) pairPaths.add(path)
      }
      if (pairPaths.size) for (const path of legacyMapOutputs) {
        if (!retained.has(path)) pairPaths.add(path)
      }
      const unchangedLegacy = new Set(comparison.files.filter(file => usesOutputChoices && unresolved.has(file.path) &&
        file.state === 'unmanaged' && file.current !== null && file.current === file.next).map(file => file.path))
      const choices = new Set(comparison.files.filter(file => {
        if (!usesOutputChoices || !safeOutput(file.path) || retained.has(file.path) || pairPaths.has(file.path)) return false
        if (file.state === 'unmanaged') return unresolved.has(file.path) && !unchangedLegacy.has(file.path)
        if (file.state !== 'game-changed' || file.next === null || file.next === file.current) return false
        if (returningParts.has(file.path)) return true
        const role = sources.get(file.path)?.file.role
        if (isWallPng(file.path)) return true
        return file.next !== file.installed && (role === 'editor' || (kind === 'wall' && file.path === 'wall.json'))
      }).map(file => file.path))
      const poseReplacements = new Set<string>()
      const missing = comparison.files.filter(file => file.state === 'missing' && !pairPaths.has(file.path))
      const missingPoses = comparison.files.filter(file => {
        if (file.state !== 'referenced' || file.current !== null) return false
        const role = previous.files[file.path]?.role
        return role === 'reference' || (role === 'layer' && characterPoses.has(file.path))
      })
      if (usesOutputChoices) for (const file of [...missing, ...missingPoses]) {
        const { role, source } = previous.files[file.path]
        const pose = characterPoses.has(file.path)
        const optionalPose = pose && file.state === 'referenced'
        if (!pose && (!partsCharacter || role !== 'layer')) checkSharedPath(file.path)
        const currentPath = maker + '/' + source
        const archivedSource = kind === 'tileset' && source.endsWith('.png') ? 'outputs/' + source : source
        const archived = registrationHash(game, currentPath) === file.installed ? null
          : attemptCandidates(game, maker, final.id, archivedSource, file.installed)[0]
        const restored = archived ? maker + '/' + archived : currentPath
        const bytes = registrationBytes(game, restored)
        if (!bytes || sha256(bytes) !== file.installed) {
          if (optionalPose) continue
          if (pose && file.next !== null && file.next !== file.installed) {
            const conflict = referenceMotionConflict(game, maker, dir, file.path, motionPaths)
            if (conflict) throw new Error(conflict)
            poseReplacements.add(file.path)
            continue
          }
          throw new Error(`마지막 설치본을 찾을 수 없습니다: ${dir}/${file.path}`)
        }
        if (role === 'reference' || role === 'layer') {
          try { readImage(bytes, restored) }
          catch (error) {
            if (optionalPose) continue
            throw error
          }
          const conflict = referenceMotionConflict(game, maker, dir, file.path, motionPaths)
          if (conflict) throw new Error(conflict)
        }
        checked.set(restored, file.installed)
        write(file.path, null, bytes)
      }
      if (writes.length) {
        if (previous.preservedLegacyPaths) record.preservedLegacyPaths = previous.preservedLegacyPaths
        if (previous.retainedFileHashes) record.retainedFileHashes = previous.retainedFileHashes
        if (previous.retainedMakerHashes) record.retainedMakerHashes = previous.retainedMakerHashes
        if (previous.retainedGameHashes) record.retainedGameHashes = previous.retainedGameHashes
        if (sprite?.kind === 'prop') {
          const bytes = publishedBytes('prop.json')
          const restoresOlderOutput = bytes !== null && sha256(bytes) === previous.files['prop.json']?.sha256 &&
            sha256(bytes) !== sources.get('prop.json')?.file.sha256
          validatePublishedProp(restoresOlderOutput ? undefined : propSettings)
        }
        if (sprite?.kind === 'item') validatePublishedItem()
        preview.state = 'repair'
        preview.reason = '마지막으로 설치한 제작 원본으로 비어 있는 경로를 복원합니다.'
        preview.files = writes.map(file => ({ path: file.path, detail: '마지막 설치본으로 복구' }))
        if (partsCharacter) {
          record.files = { ...previous.files }
          validatePublishedRig()
        }
        showMissingCharacterPoses()
        return finish()
      }
      const retirementDetail = (file: FileComparison) => file.current === null ? '등록 기록에서 제거' : '게임 파일 보존 · 등록 관리 종료'
      const nextFrameSettings = (motion: string, frames: Record<string, unknown>, image: { width: number; height: number },
        replacing: boolean, fields: RegistrationField[]) => {
        const values = autoValues(image)
        const stillAutomatic = fields.length === AUTO_FRAME_FIELDS.length && fields.every(field => frames[field.field] === field.value)
        let resizing = false
        if (replacing) {
          const path = dir + '/' + motion + '.png'
          try {
            const oldImage = readImage(registrationBytes(game, path), path)
            resizing = oldImage.width !== image.width || oldImage.height !== image.height
          } catch {
            // An unreadable game PNG can still be backed up and replaced.
            try { validateFrames(motion, frames, image, layoutPath) }
            catch { resizing = true }
          }
        }
        return { values, stillAutomatic, frames: stillAutomatic || resizing ? { ...frames, ...values } : frames }
      }
      const adoptionDetail = '게임 파일과 새 제작본 일치 · 기록에 인수'
      const reviewedWrites = new Set<string>()
      let decisions: Record<string, FileDecision> = {}
      if (pairPaths.size) {
        const files = comparison.files.filter(file => pairPaths.has(file.path) || choices.has(file.path)).map(file => {
          const removes = unusedPictures.has(file)
          return { path: file.path, keep: file.current !== null && (file.next !== null || removes),
            replace: file.next !== null || removes || heldParts.has(file.path), ...(removes ? { removes: true as const } : {}) }
        })
        const fileChoices = new Map(files.map(file => [file.path, file]))
        preview.files = comparison.files.map(file => {
          const { path } = file
          const selection = fileChoices.get(path)
          if (selection) {
            const action = selection.removes ? '보관 후 삭제' : file.current === null ? '제작본 추가' : '보관 후 교체'
            const difference = returnedPictures.includes(file) ? '게임 파일과 제작본의 내용이 다름 · ' : ''
            return { path, detail: difference + (selection.keep ? `게임 파일 유지 또는 ${action}` : action) }
          }
          if (samePictures.has(path)) return { path, detail: adoptionDetail }
          if (unusedPictures.has(file) && dropsMotion(file)) return { path, detail: '게임 파일 보관 후 삭제' }
          if (unusedPictures.has(file) || retiredEditors.has(path)) return { path, detail: retirementDetail(file) }
          if (retained.has(path)) return { path, detail: '게임 파일 보존' }
          if (poseReplacements.has(path)) {
            reviewedWrites.add(path)
            return { path, detail: '누락된 선택 자세를 새 그림으로 교체' }
          }
          if (file.state === 'missing' && !usesOutputChoices) {
            reviewedWrites.add(path)
            return { path, detail: '마지막 설치본으로 복구' }
          }
          if (file.state === 'replace' || (file.state === 'add' && !(legacyMap && unresolved.has(path)))) reviewedWrites.add(path)
          return { path, detail: detail[file.state] }
        })
        const frameUpdates = [...images].flatMap(([motion, image]) => {
          const path = motion + '.png'
          const replacing = fileChoices.get(path)?.replace === true
          const frames = targetMotions?.[motion]
          if ((!replacing && !reviewedWrites.has(path)) || !isRecord(frames)) return []
          const existing = record.assetJsonFields.filter(field => field.motion === motion)
          const fields = usesOutputChoices && replacing && !existing.length
            ? automaticFrameFields(game, maker, dir, [path], readMakerManifest) : existing
          const next = nextFrameSettings(motion, frames, image, usesOutputChoices && replacing, fields).frames
          return AUTO_FRAME_FIELDS.some(field => frames[field] !== next[field]) ? [path] : []
        })
        const targetBasis = targetMotions?.['기준그림']
        const weaponUpdate = kind === 'character' && isRecord(targetLayout) &&
          ((targetLayout.swapWeapon === true) !== swapWeapon ||
            (sourceRigHand !== undefined && shouldWriteRestRigHand(targetBasis,
              Boolean(fileChoices.get(CHARACTER_RIG)?.replace || reviewedWrites.has(CHARACTER_RIG)))))
        if (weaponUpdate || frameUpdates.length) {
          reviewedWrites.add('asset.json')
          const updates = [
            weaponUpdate ? '무기 방식과 기준 그림의 손 정보 갱신' : '',
            frameUpdates.length ? `PNG 반영 시 프레임 설정 갱신 · ${frameUpdates.join(', ')}` : '',
          ]
          preview.files.push({ path: 'asset.json', detail: updates.filter(Boolean).join(' · ') })
        }
        const token = sha256(registrationJsonBytes([maker, dir, settingsHash, statusHash, previousHash,
          [...checked], comparison.files, files, preview.files]))
        preview.fileChoices = { token, files }
        const approved = approvedFileChoices(approval, preview.fileChoices)
        if (!approved) return { preview: { ...preview, state: 'update', reason: '경로마다 게임 파일을 유지할지 고른 뒤 승인하세요.' } }
        selectedFiles = true
        decisions = approved
      } else if (choices.size) {
        preview.choicePaths = [...choices]
      }
      const replacements = new Set(comparison.files.filter(file => file.state === 'unmanaged' && legacyMapOutputs.has(file.path) &&
        !retained.has(file.path) && !pairPaths.has(file.path)).map(file => file.path))
      const adoptions = applyFileChoices(comparison.files, decisions, pairPaths, retained, pairs, replacements)
      for (const path of samePictures) adoptions.add(path)
      for (const { path } of returnedPictures) {
        // The kept picture belongs to the room again, so its next change or removal asks like any other.
        if (retained.has(path)) record.files[path] = { ...sources.get(path)!.file, origin: 'adopted' }
      }
      for (const path of pairPaths) {
        delete retainedHashes[path]
        delete retainedGameHashes[path]
      }
      for (const file of comparison.files) {
        if (!choices.has(file.path)) continue
        const pick = selectedFiles ? decisions[file.path] : choice
        if (pick === 'replace') replacements.add(file.path)
        if (pick !== 'keep' || file.current === null || file.next === null) continue
        retained.add(file.path)
        if (eligiblePaths.has(file.path) && !isWallPng(file.path)) {
          pairs[file.path] = { maker: file.next, game: file.current }
        } else {
          retainedHashes[file.path] = file.next
          if (isWallPng(file.path)) retainedGameHashes[file.path] = file.current
        }
      }
      const editedMetadata = spec.kind === 'tileset' ? 'tileset.json' : spec.kind === 'wall' ? 'wall.json' : spriteInfo
      const validEditedMetadata = (metadata: unknown) => spec.kind === 'tileset' ? readTilesetOutput(metadata, spec.tileset)
        : spec.kind === 'wall' ? wallOutputSizes(metadata, spec.wall) : !spriteOutputProblem(metadata)
      const compatibleMetadata = comparison.files.find(file => file.path === editedMetadata &&
        file.state === 'game-changed' && file.next === file.installed && !replacements.has(file.path))
      if (compatibleMetadata) {
        const path = dir + '/' + compatibleMetadata.path
        const metadata = registrationJson(game, path)
        if (propSettings) validatePublishedProp(propSettings)
        if (validEditedMetadata(metadata)) {
          retained.add(compatibleMetadata.path)
        }
      }
      if (usesOutputChoices) for (const file of comparison.files) {
        if (file.state === 'game-changed' && file.next === file.installed && !replacements.has(file.path) && sources.get(file.path)?.file.role === 'editor') {
          retained.add(file.path)
        }
      }
      const lastGround = comparison.files.find(file => file.path === 'map-ground.png' && file.state === 'game-changed' &&
        file.next === file.installed)
      if (groundSize && lastGround && !replacements.has(lastGround.path) && !retained.has(lastGround.path)) {
        const path = dir + '/' + lastGround.path
        const ground = readImage(registrationBytes(game, path), path)
        if (ground.width !== groundSize.width || ground.height !== groundSize.height) {
          throw new Error(`게임 바닥 PNG와 새 맵의 크기가 다릅니다: ${path}`)
        }
      }
      adopting = adoptions.size > 0
      preview.files = comparison.files.map(file => ({ path: file.path, detail: retiredEditors.has(file.path) ? retirementDetail(file)
        : unusedPictures.has(file) ? decisions[file.path] === 'replace' || dropsMotion(file) ? '게임 파일 보관 후 삭제' : retirementDetail(file)
        : adoptions.has(file.path) ? adoptionDetail
        : replacements.has(file.path) ? '게임 파일 보관 후 교체'
          : file === lastGround ? '게임에서 수정한 바닥 PNG 보존'
            : retained.has(file.path) ? file.path === editedMetadata ? '게임에서 수정한 설정 보존' : '게임 파일 보존'
              : unchangedLegacy.has(file.path) ? '제작본과 같은 게임 파일 보존'
                : poseReplacements.has(file.path) ? '누락된 선택 자세를 새 그림으로 교체'
                  : heldParts.get(file.path) ?? (file.state === 'referenced' && file.current === null ? '기존 선택 자세 누락' : detail[file.state]) }))
      if (comparison.issues.length) throw new Error(comparison.issues.join('\n'))
      for (const file of comparison.files) {
        if (file.state === 'reference-conflict') checkSharedPath(file.path)
      }
      const gameChanges = comparison.files.filter(file =>
        (file.state === 'game-changed' && !adoptions.has(file.path) && file !== lastGround &&
          !retained.has(file.path) && !replacements.has(file.path)))
      const conflicts = comparison.files.filter(file =>
        (['unmanaged', 'source-missing', 'reference-conflict'].includes(file.state) && !replacements.has(file.path) &&
          !retained.has(file.path) && !adoptions.has(file.path) && !unchangedLegacy.has(file.path) && !(legacyMap && file.state === 'unmanaged' && unresolved.has(file.path))) ||
        (file.state === 'missing' && file.next !== file.installed && !poseReplacements.has(file.path) && !replacements.has(file.path) &&
          !writes.some(write => write.path === file.path)) || (gameChanges.includes(file) && file.next !== file.installed))
      if (kind === 'map' && gameChanges.some(file => file.next !== null)) {
        throw new Error(gameChanges.map(file => `${detail['game-changed']}: ${dir}/${file.path}`).join('\n'))
      }
      if (conflicts.length) throw new Error(conflicts.map(file => `${detail[file.state]}: ${dir}/${file.path}`).join('\n'))
      for (const file of comparison.files) {
        if (!writes.some(write => write.path === file.path)) checked.set(dir + '/' + file.path, file.current)
        if (adoptions.has(file.path) && file.current !== null) {
          const owned = record.files[file.path]
          record.files[file.path] = owned ? { ...owned, sha256: file.current } : { ...sources.get(file.path)!.file, origin: 'adopted' }
          unresolved.delete(file.path)
          delete retainedHashes[file.path]
          delete retainedGameHashes[file.path]
        }
      }
      if (!usesOutputChoices && missing.length) {
        for (const file of missing) {
          checkSharedPath(file.path)
          add(file.path, null)
        }
        if (!selectedFiles) {
          preview.state = 'repair'
          preview.reason = '마지막으로 설치한 제작 원본으로 비어 있는 경로를 복원합니다.'
        }
      }
      if (preview.state !== 'repair') {
        for (const path of retiredEditors) {
          delete record.files[path]
          delete pairs[path]
          delete retainedHashes[path]
        }
        for (const file of unusedPictures) {
          const { path, current } = file
          if (current !== null && (decisions[path] === 'replace' || dropsMotion(file))) {
            write(path, current, null)
            record.preservedBackups ??= []
            record.preservedBackups.push({ path, transactionId: record.transactionId, index: writes.length - 1 })
          }
          delete record.files[path]
          delete pairs[path]
          delete retainedHashes[path]
          removedPictures = true
        }
        for (const file of comparison.files) {
          const replacePose = poseReplacements.has(file.path)
          if (writes.some(write => write.path === file.path) || retained.has(file.path) ||
              (file.state !== 'add' && file.state !== 'replace' && !replacements.has(file.path) && !replacePose)) continue
          if (legacyMap && file.state === 'add' && unresolved.has(file.path)) continue
          if (replacePose) preview.replacesReferencedPose = true
          else checkSharedPath(file.path)
          add(file.path, file.current)
          if (replacements.has(file.path) && file.current !== null) {
            replacingPreserved = true
            if (kind === 'map' && file.path === 'map.json') preview.replacesEditedRoomMap = true
            record.preservedBackups ??= []
            record.preservedBackups.push({ path: file.path, transactionId: record.transactionId, index: writes.length - 1 })
          }
          unresolved.delete(file.path)
          delete retainedHashes[file.path]
          delete retainedGameHashes[file.path]
        }
      }
      if (unresolved.size) record.preservedLegacyPaths = [...unresolved]
      if (Object.keys(pairs).length) record.retainedFileHashes = pairs
      if (Object.keys(retainedHashes).length) record.retainedMakerHashes = retainedHashes
      if (Object.keys(retainedGameHashes).length) record.retainedGameHashes = retainedGameHashes
      if (legacyMap && preview.state !== 'repair' && (writes.length || adopting)) {
        throw new Error('map-ground.png가 포함된 새 맵을 확정해 주세요.')
      }
      if (!targetMotions || !isRecord(targetLayout)) throw new Error(`게임의 프레임 설정을 확인하세요: ${layoutPath}`)
      const changedMotions: Record<string, unknown> = {}
      const frameChanges: string[] = []
      const choosingKeep = selectedFiles || (choice === 'keep' && choices.size > 0)
      const publishing = writes.length > 0 || adopting || choosingKeep || changedPartState || removedPictures || retiredEditors.size > 0
      if (partsCharacter && publishing) validatePublishedRig()
      const keptOutputs = comparison.files.filter(file => retained.has(file.path) || (publishing && gameChanges.includes(file)))
      if (spec.kind === 'tileset' || spec.kind === 'wall') {
        const label = spec.kind === 'tileset' ? '타일셋' : '벽 세트'
        for (const file of keptOutputs) {
          const path = dir + '/' + file.path
          if (file.path === editedMetadata && !validEditedMetadata(registrationJson(game, path))) {
            throw new Error(`새 PNG와 게임에서 수정한 ${label} 설정이 맞지 않습니다: ${path}`)
          }
          if (!file.path.endsWith('.png')) continue
          const image = images.get(file.path.slice(0, -4))
          if (!image) continue
          const published = readImage(registrationBytes(game, path), path)
          if (published.width !== image.width || published.height !== image.height) {
            throw new Error(`게임 PNG와 새 ${label} 설정의 크기가 다릅니다: ${path}`)
          }
        }
      }
      if (kind === 'tileset' && publishing && (sources.has(TILESET_VARIANTS) || previous.files[TILESET_VARIANTS])) {
        const metadata = writes.some(file => file.path === 'tileset.json') ? jsonAt('tileset.json')
          : registrationJson(game, dir + '/tileset.json')
        const path = dir + '/' + TILESET_VARIANTS
        validateTilesetVariants(metadata, () => {
          const next = writes.find(file => file.path === TILESET_VARIANTS)
          return next ? readImage(next.bytes, path) : readImage(registrationBytes(game, path), path)
        })
      }
      if (sprite?.kind === 'item' && publishing) validatePublishedItem()
      if (spriteInfo && sprite?.kind !== 'item') {
        for (const file of keptOutputs) {
          const path = dir + '/' + file.path
          if (file.path === spriteInfo) {
            const problem = spriteOutputProblem(registrationJson(game, path))
            if (problem) throw new Error(`${path}: ${problem}`)
          }
          if (file.path !== spriteName) continue
          const installed = readImage(registrationBytes(game, path), path)
          const image = images.get(char)!
          if (installed.width !== image.width || installed.height !== image.height) {
            throw new Error(`게임 PNG와 새 설정의 크기가 다릅니다: ${path}`)
          }
        }
      }
      let changesManualFrames = false
      for (const [motion, image] of images) {
        const frames = targetMotions[motion]
        const path = motion + '.png'
        const installing = adoptions.has(path) || writes.some(file => file.path === path)
        const direction = directionMotions.get(motion)
        if (direction && frames === undefined && installing) {
          const values = autoValues(image)
          record.assetJsonFields.push(...autoFields(motion, values))
          changedMotions[motion] = { ...values, of: '기준그림', dir: direction }
          continue
        }
        if (!isRecord(frames)) throw new Error(`게임의 프레임 설정을 확인하세요: ${layoutPath} · motions.${motion}`)
        if (direction && publishing) {
          const base = readImage(publishedBytes('기준그림.png'), dir + '/기준그림.png')
          const drawn = readImage(publishedBytes(path), dir + '/' + path)
          if (base.width !== drawn.width || base.height !== drawn.height) {
            throw new Error(`${path}의 크기가 기준 그림과 다릅니다.`)
          }
        }
        let frameFields = record.assetJsonFields.filter(field => field.motion === motion)
        const replacedPicture = usesOutputChoices && replacements.has(path)
        if (replacedPicture && !frameFields.length) {
          frameFields = automaticFrameFields(game, maker, dir, [path], readMakerManifest)
          record.assetJsonFields.push(...frameFields)
        }
        const { values, stillAutomatic, frames: nextFrames } =
          nextFrameSettings(motion, frames, image, installing && replacedPicture, frameFields)
        if (installing) {
          validateFrames(motion, nextFrames, image, layoutPath)
          if (AUTO_FRAME_FIELDS.some(field => frames[field] !== nextFrames[field])) {
            changedMotions[motion] = nextFrames
            const dimensions = `${motion} ${frames.frameWidth}×${frames.frameHeight} → ${values.frameWidth}×${values.frameHeight}`
            if (!stillAutomatic) changesManualFrames = true
            frameChanges.push(stillAutomatic ? dimensions : `${dimensions} · 프레임 수 ${frames.frameCount} → ${values.frameCount}`)
          }
        } else if (publishing && kind !== 'material') {
          const installed = readImage(registrationBytes(game, dir + '/' + path), dir + '/' + path)
          validateFrames(motion, frames, installed, layoutPath)
        }
        if (!stillAutomatic || Object.hasOwn(changedMotions, motion)) {
          record.assetJsonFields = record.assetJsonFields.filter(field => field.motion !== motion)
          if (stillAutomatic) record.assetJsonFields.push(...autoFields(motion, values))
        }
      }
      if (spec.kind === 'material' && publishing) {
        const metadata = publishedBytes('material.json')
        const settings: unknown = metadata && JSON.parse(metadata.toString('utf8'))
        const path = dir + '/tiles.png'
        const image = readImage(publishedBytes('tiles.png'), path)
        if (!isMaterialSettings(settings) || !readMaterialOutput(settings, settings) ||
            image.width !== settings.tileSize * settings.variants || image.height !== settings.tileSize) {
          throw new Error(`게임에 남길 PNG와 재질 설정의 크기가 다릅니다: ${path}, ${dir}/material.json`)
        }
        validateFrames('tiles', changedMotions.tiles ?? targetMotions.tiles, image, layoutPath)
      }
      const weaponChanged = kind === 'character' && (targetLayout.swapWeapon === true) !== swapWeapon
      const basisFrames = changedMotions['기준그림'] ?? targetMotions['기준그림']
      let handChanged = false
      if (sourceRigHand && isRecord(basisFrames) && shouldWriteRestRigHand(basisFrames, writes.some(file => file.path === CHARACTER_RIG))) {
        const bytes = publishedBytes(CHARACTER_RIG)
        const hand = bytes && restRigHand(JSON.parse(bytes.toString('utf8')), Number(basisFrames.frameWidth), Number(basisFrames.frameHeight))
        handChanged = !!hand && !isDeepStrictEqual(basisFrames.hand, hand)
        if (handChanged) changedMotions['기준그림'] = { ...basisFrames, hand }
      }
      const directionsChanged = directions && !isDeepStrictEqual(targetLayout.directions, directions.layout)
      if (directionsChanged) {
        const installedMotions = readAssetLayout(registrationPath(game, dir).path).motions
        const sheets = new Set(characterMotionSheets(game, dir))
        preview.directionMotionNotice = missingMotionDirectionsNotice(
          Object.entries(installedMotions).filter(([name]) => sheets.has(name)).map(([name, motion]) => ({ name, ...motion })),
          directions.layout
        )
      }
      if (weaponChanged || directionsChanged || Object.keys(changedMotions).length) {
        const nextLayout = { ...targetLayout, ...(directionsChanged ? { directions: directions.layout } : {}),
          motions: { ...targetMotions, ...changedMotions } }
        if (weaponChanged) Object.assign(nextLayout, { swapWeapon: swapWeapon ? true : undefined })
        write('asset.json', checked.get(layoutPath)!, registrationJsonBytes(nextLayout))
        const frameDetail = `${changesManualFrames ? '프레임 설정 변경' : '자동 프레임 설정 갱신'} · ${frameChanges.join(', ')}`
        const updates = [
          weaponChanged || handChanged ? '무기 방식과 기준 그림의 손 정보 갱신' : '',
          directionsChanged ? '방향 세트 갱신' : '',
          frameChanges.length ? frameDetail : '',
        ]
        preview.files.push({ path: 'asset.json', detail: updates.filter(Boolean).join(' · ') })
      }
      if (selectedFiles) for (const { path, bytes } of writes) {
        const selection = preview.fileChoices!.files.find(file => file.path === path)
        const allowed = selection ? decisions[path] === 'replace' && (bytes === null) === !!selection.removes
          : bytes !== null && reviewedWrites.has(path)
        if (!allowed) throw new Error(`등록 미리보기에 없는 파일 변경입니다. 다시 확인하세요: ${dir}/${path}`)
      }
      if (preview.state !== 'repair') {
        if (writes.length === 0 && gameChanges.length && !choosingKeep) {
          throw new Error(gameChanges.map(file => `${detail[file.state]}: ${dir}/${file.path}`).join('\n'))
        }
        const changes = publishing || writes.length > 0 || record.assetJsonFields.length !== previous.assetJsonFields.length
        preview.state = changes ? 'update' : 'current'
        showMissingCharacterPoses()
        if (!changes) return { preview }
      }
    }
    if (adopting) {
      const reason = '새 제작본과 일치하는 게임 파일은 그대로 두고 등록 기록에 인수합니다.'
      preview.reason = preview.reason ? `${preview.reason} ${reason}` : reason
    }
    if (preview.replacesReferencedPose) {
      const reason = preview.choicePaths
        ? '아래 두 선택 모두 누락된 기존 자세에 새 PNG를 연결합니다.'
        : '새 PNG를 넣으면 이 경로를 쓰는 기존 자세의 그림이 바뀝니다.'
      preview.reason = preview.reason ? `${preview.reason} ${reason}` : reason
    }
    if (replacingPreserved) {
      preview.replacesPreserved = true
      const reason = preview.choicePaths
        ? '아래 경로의 게임 파일을 그대로 두거나, 보관한 뒤 새 제작본으로 교체할 수 있습니다.'
        : `현재 게임 파일을 보관한 뒤 제작본으로 교체합니다: ${preview.files.filter(file => file.detail === '게임 파일 보관 후 교체').map(file => file.path).join(', ')}`
      preview.reason = preview.reason ? `${preview.reason} ${reason}` : reason
    }
    if (spec.kind === 'map' && preview.state !== 'migrate' && (writes.length > 0 || adopting || removedPictures)) {
      const path = maker + '/05-map/placement.json'
      let bytes: Buffer | null = null
      let working: unknown
      try {
        bytes = registrationBytes(game, path)
        working = bytes && JSON.parse(bytes.toString('utf8'))
      } catch { /* The placement may have been damaged since the version check. */ }
      const placement = readRoomMapOutput(working, spec.map)
      if (mapVersions?.checks.get(path) !== (bytes === null ? null : sha256(bytes))) {
        throw new Error('작업 배치가 바뀌었습니다. 등록 미리보기를 다시 확인하세요.')
      }
      if (!placement || placement.version === 1 || !isRecord(working) || working.passCheck !== undefined) {
        return { preview: { ...preview, state: 'blocked', reason: '방 편집에서 지형의 통행 확인을 먼저 마치세요.',
          nextAction: 'review-room-passage' } }
      }
      if (roomMap && !isDeepStrictEqual(placement.pass, roomMap.pass)) {
        throw new Error(`${ROOM_OUTPUT_OLD} 확인한 통행을 제작본에 반영하세요.`)
      }
      if (removedPictures && !isDeepStrictEqual(placement.pictures ?? [], roomMap?.pictures ?? [])) {
        throw new Error(`${ROOM_OUTPUT_OLD} 지금 방 그림을 제작본에 반영하세요.`)
      }
      if (preview.state !== 'repair' && roomMap && (placement.version !== roomMap.version || (placement.brightness ?? 100) !== (roomMap.brightness ?? 100) || placement.backdrop !== roomMap.backdrop ||
          !isDeepStrictEqual(mapHeight(placement), mapHeight(roomMap)))) {
        throw new Error(`${ROOM_OUTPUT_OLD} 방의 높이와 밝기를 제작본에 반영하세요.`)
      }
      checked.set(path, bytes === null ? null : sha256(bytes))
    }
    if (partsCharacter && previous && writes.some(file => file.path.startsWith('06-parts/layers/'))) {
      const motions = existingCharacterMotions()
      if (motions.length) preview.partMotionNotice = `이미 만든 동작 ${motions.join(', ')}에는 바뀐 부위가 반영되지 않습니다. 반영하려면 그 동작을 다시 만드세요.`
    }
    return finish()
  } catch (error) {
    return { preview: { ...preview, state: 'blocked', reason: errorMessage(error) } }
  }
}
