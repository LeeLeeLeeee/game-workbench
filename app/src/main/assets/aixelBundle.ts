import { isGameScale, type DirectionId } from '../../shared/contracts/assets'
import { type Dirent, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { aixelUuid } from './aixelIdentity'
import { readKindBundle } from './aixelKindBundle'
import { isAixelTileKind, readTileBundle } from './aixelTileBundle'
import { AIXEL_SET_PHASES, type AixelAssetKind, type AixelSetPhases } from '../../shared/aixelImport'
import { readRoomPicture } from './mapPictures'
import { readUiSet } from './uiParts'
import { parseAixelRig } from './aixelMetadata'
import { productionMotion, readAixelLayout } from './aixelMerge'
import { readBundleTrail } from './aixelTrail'
import { isGroundY, parseProductionPalette, readAssetLayout } from './layout'
import { contractPathProblem, readImage, registrationBytes, registrationJson, safeRegistrationPath } from './registrationOutput'
import { validHash } from './registrationState'

export { aixelUuid, aixelAssetName, aixelEffectName } from './aixelIdentity'

/** The export.json versions this importer reads; the library list shows only these. v3 is a character with a 모형 motion, v4 one with a snake's or a walker's pictures. */
export const aixelBundleVersion = (value: unknown): value is 1 | 2 | 3 | 4 => value === 1 || value === 2 || value === 3 || value === 4
export const aixelBundleKind = (version: unknown, kind: unknown): kind is AixelAssetKind =>
  aixelBundleVersion(version) && (kind === 'character' || version === 2 && (kind === 'item' || kind === 'prop' || kind === 'effect' || kind === 'effect-set' || kind === 'background' || kind === 'ui' || isAixelTileKind(kind)))
export const aixelEdition = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
export const aixelMotionName = (name: unknown): name is string =>
  safeRegistrationPath(name) && name === name.normalize('NFC') && !name.includes('/') &&
  !name.startsWith('.') && !/_(n|albedo)$/i.test(name)

/** Bundles written before exportedAt used the manifest's file time. */
export function aixelBundleExportedAt(folder: string, exportedAt: unknown): string | null {
  if (exportedAt !== undefined) {
    return typeof exportedAt === 'string' && Number.isFinite(Date.parse(exportedAt)) ? exportedAt : null
  }
  try {
    return statSync(join(folder, 'export.json')).mtime.toISOString()
  } catch {
    return null
  }
}

/** The kinds aixel can send to a game other than the one they were made for. */
const PER_GAME: readonly unknown[] = ['character', 'prop', 'item', 'material', 'tileset', 'wall', 'background', 'effect', 'effect-set', 'ui']
export const sentPerGame = (kind: unknown): boolean => PER_GAME.includes(kind)

const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

/** A dedicated bundle can replace the legacy row only when the list can display it. */
export function listedBundle(raw: unknown, assetId: string, gameId?: string) {
  if (!isRecord(raw) || !aixelBundleKind(raw.version, raw.kind) || !nonempty(raw.libraryId) ||
      !aixelUuid(raw.assetId) || raw.assetId !== assetId || !aixelEdition(raw.exportVersion) ||
      !nonempty(raw.name) || !isRecord(raw.files)) return
  const target = raw.targetProfile
  const targetProfile = gameId && sentPerGame(raw.kind) && isRecord(target) && target.gameId === gameId && aixelEdition(target.version)
    ? { gameId, version: target.version } : undefined
  if (gameId ? !targetProfile : target !== undefined) return
  return { kind: raw.kind, libraryId: raw.libraryId, assetId, exportVersion: raw.exportVersion,
    name: raw.name, files: raw.files, profile: raw.profile, exportedAt: raw.exportedAt, doorSet: raw.doorSet, targetProfile }
}

// While aixel swaps folders, the last published bundle can be in .old-*.
// Ignore unfinished .tmp-* folders and any backup superseded by a normal folder.
export function interruptedBundles(library: string, gameId: string) {
  const root = join(library, 'exports-by-game', gameId)
  const backups = new Map<string, { folder: string; version: number }>()
  let entries: Dirent[]
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return backups
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^\.old-[a-f0-9]{8}$/.test(entry.name)) continue
    try {
      const raw = registrationJson(library, 'exports-by-game/' + gameId + '/' + entry.name + '/export.json')
      if (!isRecord(raw) || !aixelUuid(raw.assetId)) continue
      const bundle = listedBundle(raw, raw.assetId, gameId)
      if (!bundle || existsSync(join(root, bundle.assetId)) || (backups.get(bundle.assetId)?.version ?? 0) >= bundle.exportVersion) continue
      const info = registrationJson(library, 'library.json')
      if (!isRecord(info) || info.libraryId !== bundle.libraryId) continue
      backups.set(bundle.assetId, { folder: join(root, entry.name), version: bundle.exportVersion })
    } catch {
      // A successful swap also removes the temporary folder.
    }
  }
  return backups
}

export function motionIds(raw: unknown, { lock = false, requireBasis = true } = {}) {
  if (!isRecord(raw) || (requireBasis && !Object.hasOwn(raw, '기준그림'))) throw new Error('기준 그림의 motionId가 필요합니다.')
  const ids = new Set<string>()
  const spellings = new Set<string>()
  return new Map(Object.entries(raw).map(([name, motion]) => {
    const id = lock ? motion : isRecord(motion) ? motion.motionId : undefined
    const spelling = name.toLowerCase()
    if (!aixelMotionName(name) || !aixelUuid(id) || ids.has(id) || spellings.has(spelling)) {
      throw new Error(`동작 이름과 motionId를 확인하세요. ${name}`)
    }
    ids.add(id)
    spellings.add(spelling)
    return [name, id]
  }))
}

/** Bundle v2 names every cut of a motion sheet in PNG order. Unique within the motion. */
export function aixelCutIds(raw: unknown, count: number): string[] | undefined {
  if (!Array.isArray(raw) || raw.length !== count || !raw.every(nonempty) || new Set(raw).size !== raw.length) return undefined
  return raw
}

/**
 * aixel fitted this character by its body plan's game size — its side `measure` (키 or 몸길이) is `times` the
 * game's person height. Absent in every bundle before it and in every other character.
 */
export interface AixelBodySize { measure: 'height' | 'length'; times: number }

function parseBodySize(raw: unknown): AixelBodySize | null {
  if (raw === undefined) return null
  if (!isRecord(raw) || (raw.measure !== 'height' && raw.measure !== 'length') ||
      typeof raw.times !== 'number' || !Number.isFinite(raw.times) || raw.times <= 0) {
    throw new Error('export.json의 bodySize(잴 곳과 사람 키의 배수)를 확인하세요.')
  }
  return { measure: raw.measure, times: raw.times }
}

function readBackgroundLayers(folder: string, value: unknown, width: number, height: number) {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length < 2 || value.length > 5) throw new Error('배경 겹 수를 확인하세요.')
  const ids = new Set<string>()
  return (value as unknown[]).map((row, order) => {
    if (!isRecord(row)) throw new Error('배경 겹 정보를 확인하세요.')
    const { id, file, name, front, repeat, speed } = row
    if (typeof id !== 'string' || !/^[a-z][a-z0-9_-]{0,47}$/.test(id) || ids.has(id) ||
        file !== `layer-${id}.png` || typeof file !== 'string' || !nonempty(name) ||
        (repeat !== undefined && repeat !== 'x') || (front !== undefined && typeof front !== 'boolean') ||
        (front ? order === 0 || order !== value.length - 1 : order >= 4) ||
        typeof speed !== 'number' || !(speed >= (front ? 1 : 0) && speed <= (front ? 2.5 : 1))) throw new Error('배경 겹의 이름, 순서와 빠르기를 확인하세요.')
    ids.add(id)
    const bytes = registrationBytes(folder, file)
    if (!bytes || sha256(bytes) !== row.sha256) throw new Error(`${file}의 SHA-256이 묶음과 다릅니다.`)
    const { image } = readRoomPicture(bytes, file)
    if (image.width !== width || image.height !== height) throw new Error('배경과 겹 크기가 다릅니다.')
    return { id, name, bytes, speed, repeat: repeat === 'x', front: front === true }
  })
}

function readBasicBundle(folder: string, manifest = registrationJson(folder, 'export.json')) {
  if (!isRecord(manifest) || !aixelBundleVersion(manifest.version)) {
    throw new Error('export.json의 묶음 형식은 v1, v2, v3이나 v4여야 합니다.')
  }
  if (!aixelBundleKind(manifest.version, manifest.kind) ||
      !nonempty(manifest.libraryId) || !aixelUuid(manifest.assetId) || !aixelEdition(manifest.exportVersion) || !nonempty(manifest.name)) {
    throw new Error('export.json에서 지원하는 묶음의 종류, 출처와 이름을 확인하세요.')
  }
  const rig = parseAixelRig(manifest.rig)
  if (!rig) throw new Error('export.json의 리그 요약을 확인하세요.')
  const target = manifest.targetProfile
  if (target !== undefined && (!sentPerGame(manifest.kind) || !isRecord(target) || !nonempty(target.gameId) || !aixelEdition(target.version))) {
    throw new Error('export.json의 받는 게임 ID와 판을 확인하세요.')
  }
  const canHaveHeight = !!target || (manifest.kind === 'character' && isRecord(manifest.profile))
  if (canHaveHeight && manifest.creationHeight !== undefined && !isGameScale(manifest.creationHeight)) {
    throw new Error('제작 당시 사람 기준 키를 확인하세요.')
  }
  const camera = manifest.targetCamera
  if (camera !== undefined && (!target || (camera !== 'side' && camera !== 'top-down' && camera !== 'quarter'))) {
    throw new Error('export.json의 받는 게임 시점을 확인하세요.')
  }
  const sourceCamera = manifest.sourceCamera
  if (sourceCamera !== undefined && (!camera || (sourceCamera !== 'side' && sourceCamera !== 'top-down' && sourceCamera !== 'quarter'))) {
    throw new Error('export.json의 캐릭터 시점을 확인하세요.')
  }
  const configuration = manifest.rigConfiguration
  if (configuration !== undefined && (manifest.kind !== 'character' || !aixelEdition(configuration))) {
    throw new Error('export.json의 몸 설정 번호를 확인하세요.')
  }
  const destination = {
    ...(target && { targetProfile: { gameId: target.gameId, version: target.version } }),
    ...(camera && { targetCamera: camera, sourceCamera: sourceCamera ?? camera }),
    ...(canHaveHeight && isGameScale(manifest.creationHeight) && { creationHeight: manifest.creationHeight }),
    ...(configuration && { rigConfiguration: configuration })
  }
  const profile = manifest.profile
  if (profile !== null && (!isRecord(profile) || !nonempty(profile.gameId) || !aixelEdition(profile.version))) {
    throw new Error('export.json의 게임 프로필 ID와 판을 확인하세요.')
  }
  if (!isRecord(manifest.files) || !validHash(manifest.files['asset.json'])) throw new Error('export.json에 asset.json의 SHA-256이 필요합니다.')
  const files = manifest.files
  function read(path: string) {
    if (!Object.hasOwn(files, path) || !validHash(files[path])) throw new Error(`export.json에서 파일의 SHA-256을 확인하세요. ${path}`)
    const bytes = registrationBytes(folder, path)
    if (!bytes || sha256(bytes) !== files[path]) throw new Error(`${path}의 SHA-256이 묶음과 다릅니다.`)
    return bytes
  }
  const kind = manifest.kind
  if (kind === 'effect-set') throw new Error('효과 묶음 속에는 이펙트만 넣을 수 있습니다.')
  const source = { type: 'asset-tool', libraryId: manifest.libraryId, assetId: manifest.assetId, exportVersion: manifest.exportVersion } as const
  const profileRef = profile === null ? null : { gameId: profile.gameId, version: profile.version }
  const exportedAt = aixelBundleExportedAt(folder, manifest.exportedAt)
  // bodySize only when the bundle has one, so every bundle before it keeps its hash.
  const bodySize = parseBodySize(manifest.bodySize)
  const common = { name: manifest.name.trim(), exportedAt, source, rig, profile: profileRef, ...destination, ...(bodySize ? { bodySize } : {}) }
  const layout = read('asset.json')
  if (kind !== 'character') {
    if (rig.body !== null || rig.weaponPart || rig.hasPartRig ||
        !isRecord(manifest.motions) || Object.keys(manifest.motions).length) {
      throw new Error('캐릭터 이외 묶음은 동작과 리그를 담을 수 없습니다.')
    }
    function kindHashes(inputs: ReadonlyMap<string, Buffer>) {
      const hashes = Object.fromEntries(['asset.json', ...inputs.keys()].sort().map(path => [path, String(files[path])]))
      if (Object.keys(files).length !== Object.keys(hashes).length) throw new Error('export.json에서 종류에 맞는 파일 목록을 확인하세요.')
      return hashes
    }
    if (isAixelTileKind(kind)) {
      if (manifest.madeFor !== undefined) throw new Error('자세를 맞춘 캐릭터는 아이템에만 적으세요.')
      const data = readTileBundle(kind, layout, manifest.materials, read)
      const hashes = kindHashes(data.inputs)
      const hash = sha256(JSON.stringify({ ...common, exportedAt: undefined, kind, hashes, materials: data.materials }))
      return { ...common, ...data, hash, hashes }
    }
    if (kind === 'background') {
      const raw: unknown = JSON.parse(layout.toString('utf8'))
      if (!isRecord(raw) || raw.version !== 1 || raw.kind !== kind || manifest.madeFor !== undefined) throw new Error('asset.json의 배경 종류를 확인하세요.')
      const picture = read('background.png')
      const { image: { width, height } } = readRoomPicture(picture, 'background.png')
      const inputs = new Map([['background.png', picture]])
      const hashes = kindHashes(inputs)
      const hash = sha256(JSON.stringify({ ...common, exportedAt: undefined, kind, hashes }))
      const layers = readBackgroundLayers(folder, raw.layers, width, height)
      return { ...common, kind, picture, ...(layers && { layers }), ...(raw.pixel === true && { pixel: true as const }), width, height, inputs, hash, hashes }
    }
    if (kind === 'ui') {
      if (manifest.madeFor !== undefined) throw new Error('자세를 맞춘 캐릭터는 아이템에만 적으세요.')
      const { parts, display, pictures: inputs } = readUiSet(layout, read)
      const hashes = kindHashes(inputs)
      const hash = sha256(JSON.stringify({ ...common, exportedAt: undefined, kind, hashes }))
      return { ...common, kind, parts, ...(display && { display }), layout, inputs, hash, hashes }
    }
    const data = readKindBundle(kind, layout, manifest.madeFor, read)
    const hashes = kindHashes(data.inputs)
    const hash = sha256(JSON.stringify({ ...common, exportedAt: undefined, kind, hashes, madeFor: data.kind === 'item' ? data.madeFor : null }))
    return { ...common, ...data, hash, hashes }
  }
  const ids = motionIds(manifest.motions)
  const raw = readAixelLayout(layout)
  if (raw.display !== undefined && raw.display !== 'pixel' && raw.display !== 'smooth') {
    throw new Error('asset.json의 display에는 pixel 또는 smooth만 쓸 수 있어요.')
  }
  if (raw.kind !== 'character' || Object.keys(raw.motions).length !== ids.size ||
      [...ids.keys()].some(name => !Object.hasOwn(raw.motions, name))) {
    throw new Error('asset.json과 export.json의 캐릭터 동작 목록이 달라요.')
  }
  const palette = parseProductionPalette(raw.palette)
  if (raw.palette !== undefined && !palette) throw new Error('asset.json의 제작 팔레트를 확인하세요.')
  // A 모형 only comes marked in v3, so an older importer cannot take it for a drawn picture.
  const models = Object.values(raw.motions).filter(motion => motion.pictureSource !== undefined).length
  if (manifest.version === 3 ? !models : models) throw new Error('모형 표시는 모형 동작이 든 v3 묶음에만 있어야 합니다.')
  if (raw.motions.기준그림.pictureSource !== undefined || isRecord(raw.directions) && raw.directions.pictureSources !== undefined) {
    throw new Error('기준 그림이 모형인 캐릭터는 아직 가져올 수 없습니다. aixel에서 기준 그림을 확정한 뒤 보내세요.')
  }
  if (manifest.version === 1 && raw.directions !== undefined) throw new Error('방향 그림 목록은 v2 묶음에만 넣을 수 있습니다.')
  const { directions, portrait } = readAssetLayout(folder, layout)
  if (raw.directions !== undefined && !directions) throw new Error('asset.json의 방향 목록을 확인하세요.')

  const inputs = new Map<string, Buffer>()
  const motions = new Map([...ids].map(([name, id]) => {
    const path = `${name}.png`
    const motion = productionMotion(name, raw.motions[name])
    const png = read(path)
    const { width, height } = readImage(png, path)
    if (motion.frameWidth * motion.frameCount !== width || motion.frameHeight !== height ||
        (name === '기준그림' && motion.frameCount !== 1)) {
      throw new Error(`asset.json의 ${name} 프레임 수와 크기가 PNG와 일치해야 합니다.`)
    }
    inputs.set(path, png)
    const entry = isRecord(manifest.motions) ? manifest.motions[name] : undefined
    const cutIds = manifest.version !== 1 ? aixelCutIds(isRecord(entry) ? entry.cutIds : undefined, motion.frameCount) : null
    if (cutIds === undefined) throw new Error(`export.json의 ${name} 동작 cutIds를 확인하세요. 컷 수만큼 서로 다른 ID가 PNG 순서로 있어야 합니다.`)
    return [name, { id, path, motion, cutIds }]
  }))
  for (const { motion } of motions.values()) {
    if (motion.of && !motions.has(motion.of)) throw new Error(`방향 동작의 원본이 묶음에 없습니다. ${motion.of}`)
    if (!motion.keyPoses) continue
    // A key-pose PNG belongs to the bundle even when its path is under references/.
    const file = motion.keyPoses.file.normalize('NFC')
    if (!safeRegistrationPath(file) || contractPathProblem(file) || /_(n|albedo)\.png$/i.test(file) ||
        file.split('/')[0].toLowerCase() === '06-parts') {
      throw new Error(`자세 그림의 경로를 확인하세요. ${file}`)
    }
    motion.keyPoses.file = file
    if (inputs.has(file)) continue
    const bytes = read(file)
    readImage(bytes, file)
    inputs.set(file, bytes)
  }
  const directionPictures = new Map<string, { direction: DirectionId; groundY?: number }>()
  let baseRow: number | undefined
  if (directions) {
    if (directions.drawn[0] !== directions.base) throw new Error('asset.json의 방향 목록에서 기준 방향을 먼저 적으세요.')
    const base = motions.get('기준그림')!.motion
    const ground = isRecord(raw.directions) && isRecord(raw.directions.groundY) ? raw.directions.groundY : {}
    const baseY = ground[directions.base]
    if (isGroundY(baseY, base.frameHeight)) baseRow = baseY
    for (const direction of directions.drawn) {
      if (direction === directions.base) continue
      const path = `기준그림-${direction}.png`
      const png = read(path)
      const { width, height } = readImage(png, path)
      if (width !== base.frameWidth || height !== base.frameHeight) throw new Error(`기준 그림과 방향 그림의 크기가 다릅니다. ${path}`)
      inputs.set(path, png)
      const groundY = ground[direction]
      directionPictures.set(path, { direction, ...(isGroundY(groundY, height) ? { groundY } : {}) })
    }
  }
  const trail = readBundleTrail(manifest.version, raw.trail, read)
  for (const [path, bytes] of trail?.pictures ?? []) {
    if (inputs.has(path)) throw new Error(`뱀이나 보행의 부위 그림과 이름이 같은 동작이나 자세 그림이 있습니다. ${path}`)
    inputs.set(path, bytes)
  }
  const inputPaths = ['asset.json', ...[...inputs.keys()].sort()]
  if (Object.keys(files).length !== inputPaths.length ||
      new Set(inputPaths.map(path => path.normalize('NFC').toLowerCase())).size !== inputPaths.length) {
    throw new Error('export.json에서 등록할 파일 목록과 중복 이름을 확인하세요.')
  }

  const goal = manifest.goal === 'stand' || manifest.goal === 'move' ? manifest.goal : null
  const bakedShadow = manifest.shadow === 'baked'
  const basis = motions.get('기준그림')!.motion
  // With a baked shadow the motion records where it was placed. The direction row may include a low weapon tip.
  const baseDirectionGroundY = bakedShadow ? basis.directionGroundY ?? baseRow : baseRow ?? basis.directionGroundY
  const rigY = basis.partRig?.groundY
  const groundY = isGroundY(rigY, basis.frameHeight) ? rigY : baseDirectionGroundY
  const motionRefs = Object.fromEntries([...ids].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, motionId]) => [name, { motionId }]))
  const hashes = Object.fromEntries(inputPaths.map(path => [path, String(files[path])]))
  const cutIds = manifest.version !== 1
    ? Object.fromEntries([...motions].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, { cutIds }]) => [name, cutIds]))
    : null
  // Keep the first format's digest so games can recognize a bundle that they already installed. v2 adds its cut IDs.
  // A changed body size is different content under the same edition.
  const hash = sha256(JSON.stringify({ source, name: manifest.name, motions: motionRefs, rig, profile: profileRef, ...destination, files: hashes,
    ...('bodySize' in common ? { bodySize: common.bodySize } : {}),
    ...(cutIds ? { cutIds } : {}) }))
  // The creation height informs first-install suggestions. Keep the digest used by existing registrations.
  const personHeight = isRecord(manifest.bodySize) ? manifest.bodySize.personHeight : undefined
  return { ...common, kind, hash, hashes, inputs, motions, palette, portrait, directions, directionPictures, baseDirectionGroundY, cutIds,
    trail: trail?.trail ?? null, goal, bakedShadow, smooth: raw.display === 'smooth', groundY, bodyPersonHeight: isGameScale(personHeight) ? personHeight : null }
}

/** Identify the publication even when a later content check fails. */
export function aixelBundleHeader(folder: string, manifest: unknown) {
  if (!isRecord(manifest) || !nonempty(manifest.libraryId) || !aixelUuid(manifest.assetId) ||
      !aixelEdition(manifest.exportVersion)) return null
  const source = { type: 'asset-tool', libraryId: manifest.libraryId, assetId: manifest.assetId, exportVersion: manifest.exportVersion } as const
  const kind = aixelBundleKind(manifest.version, manifest.kind) ? manifest.kind : null
  const name = nonempty(manifest.name) ? manifest.name : null
  return { source, kind, name, exportedAt: aixelBundleExportedAt(folder, manifest.exportedAt) }
}

export function readAixelBundle(folder: string, manifest: unknown = registrationJson(folder, 'export.json')) {
  if (!isRecord(manifest) || manifest.kind !== 'effect-set') return readBasicBundle(folder, manifest)
  const { version, assetId, libraryId, exportVersion, name, files } = manifest
  const rig = parseAixelRig(manifest.rig)
  if (version !== 2 || !aixelUuid(assetId) || !nonempty(libraryId) || !aixelEdition(exportVersion) || !nonempty(name) ||
      !rig || rig.body !== null || rig.weaponPart || rig.hasPartRig || manifest.profile !== null ||
      !isRecord(manifest.motions) || Object.keys(manifest.motions).length || !isRecord(files)) {
    throw new Error('스킬 그림 묶음의 export.json을 확인하세요.')
  }
  const target = manifest.targetProfile
  if (target !== undefined && (!isRecord(target) || !nonempty(target.gameId) || !aixelEdition(target.version))) {
    throw new Error('export.json의 받는 게임 ID와 판을 확인하세요.')
  }
  const destination = target ? { targetProfile: { gameId: target.gameId, version: target.version } } : {}
  const manifestFiles = files
  const hashes: Record<string, string> = {}
  function read(path: string) {
    const hash = manifestFiles[path]
    const bytes = registrationBytes(folder, path)
    if (!bytes || !validHash(hash) || sha256(bytes) !== hash) throw new Error(`${path}의 SHA-256이 묶음과 다릅니다.`)
    hashes[path] = hash
    return bytes
  }
  const layout: unknown = JSON.parse(read('asset.json').toString('utf8'))
  const raw: unknown = JSON.parse(read('set.json').toString('utf8'))
  if (!isRecord(layout) || layout.version !== 1 || layout.kind !== 'effect-set' ||
      !isRecord(raw) || raw.version !== 1 || !isRecord(raw.phases) || Object.keys(raw.phases).length !== AIXEL_SET_PHASES.length) {
    throw new Error('스킬 그림 묶음의 asset.json과 set.json을 확인하세요.')
  }
  const phases: AixelSetPhases = { cast: null, travel: null, hit: null, end: null }
  const members = new Map<string, { folder: string; effect: Extract<ReturnType<typeof readBasicBundle>, { kind: 'effect' }> }>()
  for (const phase of AIXEL_SET_PHASES) {
    const id = raw.phases[phase]
    if (id === null) continue
    if (!aixelUuid(id) || id === assetId) throw new Error('스킬 그림 묶음의 이펙트 ID를 확인하세요.')
    phases[phase] = id
    if (members.has(id)) continue
    const prefix = 'effects/' + id
    const childFolder = join(folder, prefix)
    const child: unknown = JSON.parse(read(prefix + '/export.json').toString('utf8'))
    const effect = readBasicBundle(childFolder, child)
    if (effect.kind !== 'effect' || effect.source.assetId !== id || effect.source.libraryId !== libraryId ||
        (target && (effect.targetProfile ?? effect.profile)?.gameId !== target.gameId)) {
      throw new Error('스킬 그림 묶음과 이펙트의 출처를 확인하세요.')
    }
    for (const path of Object.keys(effect.hashes)) read(prefix + '/' + path)
    members.set(id, { folder: childFolder, effect })
  }
  if (!members.size || Object.keys(files).length !== Object.keys(hashes).length) {
    throw new Error('스킬 그림 묶음에 들어 있는 이펙트와 파일 목록을 확인하세요.')
  }
  const source = { type: 'asset-tool', libraryId, assetId, exportVersion } as const
  const hash = sha256(JSON.stringify({ source, name: name.trim(), hashes, ...destination }))
  return { kind: 'effect-set' as const, name: name.trim(), source, exportedAt: aixelBundleExportedAt(folder, manifest.exportedAt),
    profile: null, ...destination, phases, members, hash }
}

export type AixelBundle = ReturnType<typeof readAixelBundle>
