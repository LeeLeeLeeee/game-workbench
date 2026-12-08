// Character maker use cases (architecture §2-1): one function per button. Read through the maker ports → call shared/maker →
// write through the ports. No electron, no node:fs, so the tests run these on an in-memory store.
import { HUMAN_CHECK_FILE, MAKER_HUMAN_CHECK_STAGES, readHumanCheck } from '../../shared/humanCheck'
import { PNG } from 'pngjs'
import { jsonBytes, sha256 } from '../infra/jsonStore'
import { pngThumbnail } from '../infra/pngThumb'
import type { TouchPatchRect } from '../../shared/contracts/maker'
import type { MarkupRef } from '../../shared/markup'
import {
  emptyDecisions,
  forSpec,
  isFixEdits,
  parseCandidatePreview,
  parseChecks,
  parseGameMake,
  parsePose,
  parsePreset,
  parseSkeleton,
  parseSpec,
  patchCriteria,
  previewFile,
  SKETCH_MAX_BYTES,
  SKETCH_MAX_SIDE,
  toSkeletonFile,
  type CandidatePreview,
  type StepCheck,
  type CriteriaPatch,
  type Decision,
  type DecisionsFile,
  type FixEdits,
  type CharacterSpecFile,
  type ItemSettings,
  type ManifestFile,
  type PoseFile,
  type PresetFile,
  type SpecFile,
  type SpecByKind,
  type SpecOptions
} from '../../shared/maker/files'
import * as Job from '../../shared/maker/job'
import { applyBoneOps, fixProblem, jointBoneOps, jointKeys, readRigParts } from '../../shared/maker/review'
import { DEFAULT_GAME_MAKE, DEFAULT_TILE_SIZE, hasOddQuarterTileSize, kindOf, QUARTER_TILE_SIZE_MESSAGE, singlePixelArt, type CameraView, type GameMakeFile, type ReadyAssetKind } from '../../shared/maker/kinds'
import { buildManifest, buildRequests, directionPrompt, magnification, mustKeepText, weaponTargetLength } from '../../shared/maker/requests'
import type { Problem, Result } from '../../shared/maker/result'
import { validateSkeleton, type Skeleton } from '../../shared/maker/skeleton3d'
import { CHAR_NAME, characterView, mustKeepProblem, newSpec, replaceItem, replaceMaterial, replaceTileset, replaceWall, replaceMap, replaceProp, replaceSkeleton, sendProblems, setCriteria, setOptions, sideOf, specFacts, type AssetSetup, type SpecStart } from '../../shared/maker/spec'
import { finishedPropSettings, isPropFix, propFixProblem, propReference, type PropSettings } from '../../shared/maker/prop'
import { isMaterialFix, materialEdges, readMaterialOutput, type MaterialSettings } from '../../shared/maker/material'
import { isTilesetFix, tilesetReference, tilesetScale, type FinishedMaterial, type TilesetSettings } from '../../shared/maker/tileset'
import { WALL_SETTINGS_MESSAGE, type WallSettings } from '../../shared/maker/wall'
import { wallReferences } from './wallReference'
import { isMapFix, MAP_ASSET_FIELDS, mapAssetChoices, mapFixProblem, readMapOutput, type MapSettings, type MapTerrain } from '../../shared/maker/map'
import { currentStage, makerStages } from '../../shared/maker/stages'
import { QUARTER_PARTS_MESSAGE, stepById, wantsParts, type StepId } from '../../shared/maker/steps'
import { WEAPON_POSES } from '../../shared/weapon'
import { directionGuide, directionInfo } from '../../shared/maker/directions'
import { characterReference, quarterCharacterReference, referencePixels } from '../../shared/maker/stickFigure'
import { isLimblessSkeleton } from '../../shared/maker/templates'
import { projectSide, turnedSkeleton, type SideSkeleton } from '../../shared/maker/projection'
import type { MakerActionResult, MakerDiagnosis, MakerRequestsView, MakerView, NewAssetDefaults, PresetView, SpriteSheet, StyleRefOption, TouchReview } from '../../shared/types'
import { listMapAssets, mapOutputMaterialBlockers, mapPureTiles, readAssetDisplayName, type MapAssetSources, type MapMaterialSources } from './mapAssetSources'
import type { CharacterRequestFiles, MakeAssetRepo, MakeLibraryRepo, MakeMediaPort, RoomDoodleFiles, StyleRefPort } from './ports'
import {
  canEditRoomDoodle, prepareRoomDoodle, readRoomDoodle, readRoomDoodleRequestFiles, resizeRoomDoodleForRequest, roomDoodleJson, roomDoodleProblem, ROOM_DOODLE_MAP_SPEC,
  writeRoomDoodleRequest
} from './roomDoodle'
import { reconcileRoomDoodle, roomDoodleTerrains } from '../../shared/maker/roomDoodle'

export { listMapAssets } from './mapAssetSources'
export type { MakeStore } from './ports'

type SpecWriter = Pick<MakeAssetRepo, 'readSpec' | 'readStatus' | 'writeSpec'>
type MakeProgressReader = Pick<MakeAssetRepo, 'readSpec' | 'readManifest' | 'readStatus' | 'readDecisions'>
type MakeDecisionWriter = MakeProgressReader & Pick<MakeAssetRepo, 'writeDecisions'>
type MaterialSources = Pick<MakeAssetRepo, 'listChars' | 'readSpec' | 'readStatus' | 'readJson'> & Pick<MakeMediaPort, 'readMaterialTile'>
type AssetSources = MapAssetSources & MaterialSources
type RequestChecks = AssetSources & Pick<MakeLibraryRepo, 'readPalette' | 'readGame'> & Pick<StyleRefPort, 'listStyleRefs'> & Pick<MakeMediaPort, 'readWeaponScale'>
type RequestPreviewStore = RequestChecks & Pick<MakeMediaPort, 'readSketch'>
  & Partial<Pick<RoomDoodleFiles, 'readRoomDoodleFile'>>
type RequestReferenceWriter = MaterialSources & Pick<MakeLibraryRepo, 'readGame'>
  & Pick<MakeMediaPort, 'readImage' | 'writeSkeleton' | 'writeDirectionRefs' | 'writeTileReferences'>
type RequestWriter = RequestPreviewStore & RequestReferenceWriter
  & Pick<MakeAssetRepo, 'writeSpec' | 'readDecisions' | 'writeDecisions' | 'specSha256' | 'writeRequests'>
  & Pick<StyleRefPort, 'readStyleRef' | 'writeStyleRef'> & Partial<RoomDoodleFiles>
type MakeViewStore = MakeProgressReader & RequestPreviewStore
  & Pick<MakeAssetRepo, 'specSha256' | 'listFiles' | 'readText'> & Pick<MakeMediaPort, 'readImage'>

const OK: MakerActionResult = { ok: true }
const MISSING: Problem = { field: 'char', message: '없는 에셋입니다.' }
const LOCKED: Problem = { field: 'char', message: '에이전트가 시작한 뒤에는 뼈대와 기준을 바꿀 수 없습니다.' }
const SKETCH_UNREADABLE: Problem = { field: 'sketch', message: '내 그림을 읽을 수 없거나 내용이 바뀌었습니다. 그림을 확인하고 앱에서 요청을 다시 저장하세요.' }
const SKETCH_REF_UNREADABLE: Problem = { field: 'sketch', message: '내 그림 첨부가 없거나 내용이 바뀌었습니다. requests/manifest.json의 sketchRefSha256과 일치하는 PNG를 sketch-ref.png로 복원하세요.' }
const isCharacterSpec = (spec: SpecFile): spec is CharacterSpecFile => spec.kind === undefined || spec.kind === 'character'
const TAKEN: Problem = { field: 'name', message: '이미 있는 이름입니다.' }

const refuse = (problems: Problem[]): Extract<MakerActionResult, { ok: false }> => ({ ok: false, problems })

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** An unreadable file or a bad name from the store becomes a problem to show instead of a rejected IPC call. */
function guarded(fn: () => MakerActionResult): MakerActionResult {
  try {
    return fn()
  } catch (e) {
    return refuse([{ field: 'file', message: messageOf(e) }])
  }
}

function specOrNull(store: Pick<MakeAssetRepo, 'readSpec'>, char: string): SpecFile | null {
  try {
    return store.readSpec(char)
  } catch {
    return null
  }
}

// ───────────────────────── 뼈대 · 기준 ─────────────────────────

/** `options`: 부위로 움직일 캐릭터, 보는 방향 and 그림체 참고 to write with it (saveOptions); left out = none written. */
export function createAsset(
  store: AssetSources & Pick<MakeAssetRepo, 'writeSpec'> & Pick<MakeLibraryRepo, 'readGame' | 'listPresets'>
    & Pick<StyleRefPort, 'listStyleRefs'>,
  char: string,
  start: SpecStart,
  now: string,
  options: SpecOptions = {}
): MakerActionResult {
  return guarded(() => {
    if (store.listChars().includes(char)) return refuse([{ ...TAKEN, field: 'char' }])
    if (options.sketch !== undefined) return refuse([{ field: 'sketch', message: '캐릭터 초안을 만든 뒤 내 그림을 저장하세요.' }])
    const styleProblem = styleRefProblem(store, options.styleRef)
    if (styleProblem !== null) return refuse([styleProblem])
    const game = getGameMake(store)
    if (start.kind === 'wall' && game.view !== 'quarter') return refuse([{ field: 'wall', message: WALL_SETTINGS_MESSAGE }])
    const snapshot = start.kind === 'wall'
      ? { ...start, wall: { ...start.wall, view: 'quarter' as const, tileSize: game.tileSize ?? DEFAULT_TILE_SIZE } }
      : 'kind' in start && start.kind === 'map'
      ? { ...start, map: { ...start.map, tileSize: game.tileSize ?? 16, view: game.view } }
      : 'kind' in start && start.kind === 'tileset'
      ? { ...start, tileset: { ...start.tileset, tileSize: game.tileSize ?? 16, view: game.view } }
      : 'kind' in start && start.kind === 'material'
      ? { ...start, material: { ...start.material, tileSize: game.tileSize ?? 16, view: game.view } }
      : 'kind' in start && start.kind === 'prop' ? { ...start, prop: { ...start.prop, view: game.view } } : start
    const humanHeight = game.characterHeightRatio === undefined ? undefined : (game.tileSize ?? DEFAULT_TILE_SIZE) * game.characterHeightRatio
    const spec = newSpec(char, snapshot, now, store.listPresets(), humanHeight)
    if (!spec.ok) return spec
    const creationOptions: SpecOptions = game.view === 'quarter' && 'skeleton' in spec.value && options.parts !== true
      ? { ...options, parts: options.parts === undefined ? false : options.parts, view: options.view === undefined ? 'three-quarter' : options.view }
      : options
    const optioned = setOptions(spec.value, creationOptions)
    if (!optioned.ok) return optioned
    const ready = tilesetPalette(store, optioned.value)
    if (!ready.ok) return ready
    store.writeSpec(char, ready.value)
    return OK
  })
}

export const createCharacter = createAsset

/**
 * Both 기준 saves. Refused once status.json exists: a rule across spec and job, so the use case keeps it (§1-4). The
 * input came over IPC, so it is parsed as part of spec.json first, then changed, and the result must read back too.
 * `input` is made from the spec read here, in the same call that writes it.
 */
function saveSpec(
  store: SpecWriter,
  char: string,
  input: (spec: SpecFile) => Pick<CharacterSpecFile, 'skeleton'> | Pick<SpecFile, 'criteria'> | { item: ItemSettings } | { prop: PropSettings } | { material: MaterialSettings } | { tileset: TilesetSettings } | { wall: WallSettings } | { map: MapSettings },
  change: (spec: SpecFile, checked: SpecFile) => Result<SpecFile>
): MakerActionResult {
  return guarded(() => {
    const spec = store.readSpec(char)
    if (spec === null) return refuse([MISSING])
    if (store.readStatus(char) !== null) return refuse([{ ...LOCKED, message: specFacts(spec).lockedMessage }])
    const checked = parseSpec({ ...spec, ...input(spec) })
    if (!checked.ok) return checked
    const next = change(spec, checked.value)
    if (!next.ok) return next
    const file = parseSpec(next.value)
    if (!file.ok) return file
    store.writeSpec(char, file.value)
    return OK
  })
}

export function saveSkeleton(store: SpecWriter & AssetSources, char: string, skeleton: Skeleton): MakerActionResult {
  return saveSetup(store, char, { kind: 'character', skeleton })
}

export function saveItem(store: SpecWriter & AssetSources, char: string, item: ItemSettings): MakerActionResult {
  return saveSetup(store, char, { kind: 'item', item })
}

const SETUP_SAVERS: { [K in ReadyAssetKind]: (spec: SpecByKind[K], checked: SpecByKind[K]) => Result<SpecByKind[K]> } = {
  character: (spec, checked) => replaceSkeleton(spec, checked.skeleton),
  item: (spec, checked) => replaceItem(spec, checked.item),
  prop: (spec, checked) => replaceProp(spec, checked.prop),
  material: (spec, checked) => replaceMaterial(spec, checked.material),
  tileset: (spec, checked) => replaceTileset(spec, checked.tileset),
  wall: (spec, checked) => replaceWall(spec, checked.wall),
  map: (spec, checked) => replaceMap(spec, checked.map)
}

export function saveSetup(store: SpecWriter & AssetSources, char: string, setup: AssetSetup): MakerActionResult {
  const { kind, ...input } = setup
  return saveSpec(store, char, () => input, (spec, checked) => {
    if (kindOf(spec) !== kind) return refuse([{ field: 'kind', message: '이 에셋의 설정이 아닙니다.' }])
    // Both specs were parsed with this asset's kind above.
    const change = SETUP_SAVERS[kind] as (spec: SpecFile, checked: SpecFile) => Result<SpecFile>
    const next = change(spec, checked)
    return next.ok ? tilesetPalette(store, next.value) : next
  })
}

/**
 * Only the fields in `patch` go over the 기준 on disk, read in this same call: what another window or an agent changed
 * meanwhile stays. A whole Criteria is a patch of every field. A patch with 꼭 남길 디테일 must keep a character's palette
 * colour among them (mustKeepProblem); other saves (설명, 팔레트 …) go through without it.
 */
export function saveCriteria(store: SpecWriter & AssetSources, char: string, patch: CriteriaPatch): MakerActionResult {
  return saveSpec(store, char, (spec) => ({ criteria: patchCriteria(spec.criteria, patch) }), (spec, checked) => {
    if (checked.kind === 'map') return tilesetPalette(store, checked)
    const next = setCriteria(spec, checked.criteria)
    if (!next.ok || patch.mustKeep === undefined) return next
    const problem = mustKeepProblem(next.value)
    return problem === null ? next : refuse([problem])
  })
}

/** Why styleRef cannot be used: it names no registered asset with a confirmed picture in this game. null = it can. */
function styleRefProblem(store: Pick<StyleRefPort, 'listStyleRefs'>, name: string | null | undefined): Problem | null {
  if (name === undefined || name === null) return null
  if (store.listStyleRefs().some((option) => option.name === name)) return null
  return { field: 'styleRef', message: `그림체 참고로 고른 에셋(${name})의 확정 그림을 이 게임에서 찾을 수 없습니다. 다시 고르거나 비우세요.` }
}

/** 그림체 참고 choices for the request screen. */
export function listStyleRefs(store: Pick<StyleRefPort, 'listStyleRefs'>): StyleRefOption[] {
  try {
    return store.listStyleRefs()
  } catch {
    return []
  }
}

/**
 * 부위로 움직일 캐릭터, 보는 방향 and 그림체 참고 (spec.json top level). Refused once status.json exists, like the 기준; styleRef must
 * be one of listStyleRefs. A change makes a saved request stale, so 요청 저장 copies the picture again.
 */
const PNG_DATA_PREFIX = 'data:image/png;base64,'
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function sketchBytes(image: unknown): Buffer | null {
  if (typeof image !== 'string' || !image.startsWith(PNG_DATA_PREFIX)) return null
  const data = image.slice(PNG_DATA_PREFIX.length)
  if (data.length > Math.ceil(SKETCH_MAX_BYTES / 3) * 4) return null
  const bytes = Buffer.from(data, 'base64')
  if (bytes.length < 33 || bytes.length > SKETCH_MAX_BYTES || bytes.toString('base64') !== data
    || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') return null
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  if (width < 1 || height < 1 || width > SKETCH_MAX_SIDE || height > SKETCH_MAX_SIDE) return null
  try {
    const { data } = PNG.sync.read(bytes)
    return data.some((channel, index) => index % 4 === 3 && channel !== 0) ? bytes : null
  } catch {
    return null
  }
}

export function saveOptions(store: SpecWriter & Pick<StyleRefPort, 'listStyleRefs'> & Pick<MakeMediaPort, 'writeSketch'>, char: string, options: SpecOptions): MakerActionResult {
  return guarded(() => {
    const spec = store.readSpec(char)
    if (spec === null) return refuse([MISSING])
    if (store.readStatus(char) !== null) return refuse([{ ...LOCKED, message: specFacts(spec).lockedMessage }])
    const next = setOptions(spec, options)
    if (!next.ok) return next
    const styleProblem = styleRefProblem(store, options.styleRef)
    if (styleProblem !== null) return refuse([styleProblem])
    const file = parseSpec(next.value)
    if (!file.ok) return file
    if (options.sketch !== undefined) {
      if (!isCharacterSpec(file.value)) return refuse([{ field: 'sketch', message: '내 그림은 캐릭터에만 붙일 수 있습니다.' }])
      if (options.sketch === null) {
        delete file.value.sketchSha256
      } else {
        const bytes = sketchBytes(options.sketch)
        if (bytes === null) return refuse([{ field: 'sketch', message: '내 그림은 512×512px, 1MiB 이하의 비어 있지 않은 PNG여야 합니다.' }])
        const digest = sha256(bytes)
        store.writeSketch(char, digest, bytes)
        file.value.sketchSha256 = digest
      }
    }
    store.writeSpec(char, file.value)
    return OK
  })
}

/** Finished materials only: an approved last step, matching metadata, and a readable first tile. */
export function listFinishedMaterials(store: MaterialSources): FinishedMaterial[] {
  return store.listChars().flatMap((name) => {
    try {
      const spec = store.readSpec(name)
      if (spec?.kind !== 'material' || store.readStatus(name)?.steps['05-material']?.state !== 'done') return []
      if (!readMaterialOutput(store.readJson(name, 'material.json'), spec.material)) return []
      const image = store.readMaterialTile(name, spec.material.tileSize)
      if (!image || spec.criteria.palette.colors.length < 2) return []
      return [{ name, displayName: readAssetDisplayName(store, name), tileSize: spec.material.tileSize, colors: spec.criteria.palette.colors, image }]
    } catch { return [] }
  })
}

function mapProblems(store: MapAssetSources, spec: SpecFile): Problem[] {
  if (spec.kind !== 'map') return []
  const requested = new Set(MAP_ASSET_FIELDS.flatMap(({ key }) => spec.map[key] ?? []))
  if (!requested.size) return []
  const makerNames = new Set(store.listChars())
  // Registered props without a maker folder are read from the registered folder (listMapAssets).
  const available = mapAssetChoices(listMapAssets(store, [...requested]), spec.map)
  const missing = MAP_ASSET_FIELDS.flatMap(({ key }) =>
    (spec.map[key] ?? []).filter((name) => !available[key].some((asset) => asset.name === name)))
  return missing.map((name) => ({ field: 'map', message: makerNames.has(name)
    ? `${name}을 다시 완성한 뒤 다시 요청하세요.`
    : `${name}이 없어 이 맵을 이어 만들 수 없습니다. 같은 이름으로 다시 만들어 완성하거나 새 맵을 만드세요.` }))
}

function tilesetProblems(store: MaterialSources, spec: SpecFile): Problem[] {
  if (spec.kind !== 'tileset') return []
  const materials = listFinishedMaterials(store)
  return [spec.tileset.upper, spec.tileset.lower].flatMap((choice): Problem[] => {
    if (choice.source !== 'asset') return []
    const found = materials.find((m) => m.name === choice.name && m.tileSize === spec.tileset.tileSize)
    if (!found) return [{ field: 'tileset', message: `${choice.name} 재질이 다시 제작 중이거나 삭제되었거나 크기가 다릅니다. 완성한 같은 크기의 재질을 다시 고르거나 말로 설명으로 바꿔 주세요.` }]
    return found.colors.every((color) => spec.criteria.palette.colors.includes(color)) ? [] : [{ field: 'criteria.palette', message: '고른 재질의 색을 팔레트에 포함하세요.' }]
  })
}

function tilesetPalette(store: AssetSources, spec: SpecFile): Result<SpecFile> {
  if (spec.kind === 'map') {
    const problems = mapProblems(store, spec)
    if (problems.length) return refuse(problems)
    const assets = listMapAssets(store)
    const terrains = new Map<string, MapTerrain>()
    for (const name of spec.map.tilesets) for (const terrain of assets.tilesets.find((a) => a.name === name)?.terrains ?? []) {
      if (!terrains.has(terrain.id)) terrains.set(terrain.id, terrain)
    }
    const colors = [...new Set([...spec.criteria.palette.colors, ...[...terrains.values()].map((t) => t.color)].map((color) => color.trim().toLowerCase()))]
    if (colors.length > 64) return refuse([{ field: 'criteria.palette', message: '고른 지형과 현재 팔레트의 색을 합치면 64색을 넘습니다. 팔레트를 줄여 주세요.' }])
    const palette = { file: spec.criteria.palette.file, colors }
    // A monochrome tileset can seed an incomplete draft; request saving still requires two colours.
    const next = setCriteria(spec, { ...spec.criteria, palette: { ...palette, colors: colors.length === 1 ? [] : colors } })
    if (!next.ok) return next
    return { ok: true, value: { ...next.value, criteria: { ...next.value.criteria, palette } } }
  }
  if (spec.kind !== 'tileset') return { ok: true, value: spec }
  const materials = listFinishedMaterials(store)
  const colors = [...spec.criteria.palette.colors]
  for (const choice of [spec.tileset.upper, spec.tileset.lower]) {
    if (choice.source !== 'asset') continue
    const found = materials.find((m) => m.name === choice.name && m.tileSize === spec.tileset.tileSize)
    if (!found) return refuse([{ field: 'tileset', message: `${choice.name} 재질이 다시 제작 중이거나 삭제되었거나 크기가 다릅니다. 완성한 같은 크기의 재질을 다시 고르거나 말로 설명으로 바꿔 주세요.` }])
    colors.push(...found.colors)
  }
  if (new Set(colors.map((color) => color.toLowerCase())).size > 64) return refuse([{ field: 'criteria.palette', message: '두 재질과 현재 팔레트의 색을 합치면 64색을 넘습니다. 색이 적은 재질을 고르거나 팔레트를 줄여 주세요.' }])
  return setCriteria(spec, { ...spec.criteria, palette: { file: spec.criteria.palette.file, colors } })
}

// ───────────────────────── 요청 ─────────────────────────

/**
 * sendProblems, plus a 팔레트 파일 that cannot be read: the requests would name it and tools/make/material.py would
 * quietly fall back to hue groups, losing the material names (steel, leather …) 03–05 use.
 */
function sendBlockers(store: RequestChecks, spec: SpecFile, camera: CameraView): Problem[] {
  const style = spec.kind === 'wall' ? null : styleRefProblem(store, spec.styleRef)
  const problems = [...sendProblems(spec), ...tilesetProblems(store, spec), ...mapProblems(store, spec), ...(style === null ? [] : [style])]
  if (camera === 'quarter' && 'skeleton' in spec && wantsParts(spec)) problems.push({ field: 'parts', message: QUARTER_PARTS_MESSAGE })
  if ('skeleton' in spec && spec.directions && spec.directions.set !== getGameMake(store).view) {
    problems.push({ field: 'directions', message: '게임 시점에 맞는 방향 세트를 고르거나 방향 만들기를 끄세요.' })
  }
  const file = spec.criteria.palette.file
  const read = file === null ? null : store.readPalette(file)
  if (read === null || read.ok) return problems
  return [...problems, { field: 'criteria.palette.file', message: `팔레트 파일(${file}): ${read.message} 경로를 고치거나 비웁니다.` }]
}

function verifiedSketch(store: Pick<MakeMediaPort, 'readSketch'>, char: string, digest: string | undefined, saved: boolean): Buffer | null {
  if (digest === undefined) return null
  const png = store.readSketch(char, saved ? undefined : digest)
  return png !== null && sha256(png) === digest ? png : null
}

const pngDataUrl = (png: Buffer): string => `data:image/png;base64,${png.toString('base64')}`

/** The preview uses saved attachments after the character has started. */
export function previewRequests(store: RequestPreviewStore & Pick<MakeAssetRepo, 'readStatus' | 'readManifest' | 'readText'> & Pick<MakeMediaPort, 'readImage'>, char: string): MakerRequestsView | null {
  const spec = specOrNull(store, char)
  if (spec === null) return null
  const weapon = spec.kind === 'item' ? spec.item.madeFor : undefined
  const started = ('skeleton' in spec || spec.kind === 'map' || weapon !== undefined) && store.readStatus(char) !== null
  const manifest = started ? store.readManifest(char) : null
  const camera = started ? manifest?.view ?? 'side' : requestCamera(store, spec)
  const { side } = specFacts(spec)
  const sketchHash = isCharacterSpec(spec) ? (started ? manifest?.sketchRefSha256 : spec.sketchSha256) : undefined
  const sketch = verifiedSketch(store, char, sketchHash, started)
  const problems = sendBlockers(store, spec, camera)
  if (sketchHash !== undefined && sketch === null) problems.push(started ? SKETCH_REF_UNREADABLE : SKETCH_UNREADABLE)
  const referenceImage = started && camera === 'quarter' ? store.readImage(char, 'skeleton-ref.png') : null
  const tile = manifest?.tileSize ?? requestTileSize(store)
  const savedSkeleton = referenceImage === null ? null : parseSkeleton(store.readJson(char, 'skeleton.json'))
  const savedGeometry = savedSkeleton?.ok ? savedSkeleton.value.quarter : undefined
  const quarter = side !== null && 'skeleton' in spec && camera === 'quarter' && savedGeometry === undefined
    ? quarterCharacterReference(spec.skeleton, side, tile)
    : undefined
  const reference = (referenceImage === null ? quarter?.figure : undefined) ?? (side !== null && 'skeleton' in spec && camera !== 'quarter' && isLimblessSkeleton(spec.skeleton)
    ? characterReference(spec.skeleton, side, camera, tile)
    : undefined)
  const assets = spec.kind === 'map' ? listMapAssets(store) : undefined
  let doodle: ReturnType<typeof prepareRoomDoodle> = null
  let layout: Pick<NonNullable<ReturnType<typeof prepareRoomDoodle>>, 'attachment' | 'image'> | undefined
  try {
    const { readRoomDoodleFile } = store
    if (readRoomDoodleFile && spec.kind === 'map' && assets) {
      if (started) {
        const attachment = manifest?.roomDoodle
        if (attachment) {
          const { image } = readRoomDoodleRequestFiles({ readRoomDoodleFile }, char, attachment)
          layout = { attachment, image }
        }
      } else {
        doodle = prepareRoomDoodle({ readRoomDoodleFile }, char, spec, assets)
        layout = doodle ?? undefined
      }
    }
  } catch (error) {
    problems.push(roomDoodleProblem(messageOf(error)))
  }
  const scale = !started && weapon ? store.readWeaponScale?.(weapon) : undefined
  const requests = buildRequests(spec, side, undefined, camera, assets, savedGeometry ?? quarter?.geometry, doodle ?? undefined, scale)
  if (started && (camera === 'quarter' || spec.kind === 'map' || weapon !== undefined)) {
    for (const step of requests.steps) {
      const saved = store.readText(char, step.file, 64_000)
      if (saved !== null) step.markdown = saved.text
    }
  }
  return {
    requests,
    problems,
    ...(sketch === null ? {} : { sketchImage: pngDataUrl(sketch) }),
    ...(layout === undefined ? {} : { roomDoodle: { attachment: layout.attachment, layoutImage: pngDataUrl(layout.image) } }),
    ...(reference === undefined ? {} : { reference }),
    ...(referenceImage === null ? {} : { referenceImage })
  }
}

const requestCamera = (store: Pick<MakeLibraryRepo, 'readGame'>, spec: SpecFile): CameraView => {
  if (spec.kind === 'prop' && spec.prop.view) return spec.prop.view
  if (spec.kind === 'wall') return spec.wall.view
  if (spec.kind === 'tileset') return spec.tileset.view
  if (spec.kind === 'map') return spec.map.view
  if (spec.kind === 'material' && spec.material.view) return spec.material.view
  const view = getGameMake(store).view
  return 'skeleton' in spec && view === 'top-down' ? 'side' : view
}

const requestTileSize = (store: Pick<MakeLibraryRepo, 'readGame'>): number => getGameMake(store).tileSize ?? DEFAULT_TILE_SIZE

const REQUEST_REFERENCES: { [K in ReadyAssetKind]: (spec: SpecByKind[K]) => (store: RequestReferenceWriter) => () => void } = {
  character: () => () => () => {},
  item: () => () => () => {},
  prop: (spec) => (store) => () => store.writeDirectionRefs(spec.char, [{ file: 'prop-ref.png', ref: propReference(spec.prop, getGameMake(store).view) }], magnification(spec.criteria.grid)),
  material: () => () => () => {},
  map: (spec) => (store) => () => {
    const tiles = new Map<string, PNG>()
    for (const name of spec.map.tilesets) {
      const source = store.readSpec(name)
      if (source?.kind !== 'tileset') continue
      for (const { terrain, tile } of mapPureTiles(store, name, source.tileset)) if (!tiles.has(terrain.id)) tiles.set(terrain.id, tile)
    }
    if (!tiles.size) return
    const [first] = tiles.values()
    const strip = new PNG({ width: first.width * tiles.size, height: first.height })
    let x = 0
    for (const tile of tiles.values()) { PNG.bitblt(tile, strip, 0, 0, tile.width, tile.height, x, 0); x += tile.width }
    store.writeTileReferences(spec.char, [{ file: 'terrain-ref.png', image: `data:image/png;base64,${PNG.sync.write(strip).toString('base64')}` }], 4)
  },
  wall: (spec) => (store) => () => store.writeTileReferences(spec.char, wallReferences(spec.wall), Math.max(1, Math.floor(1024 / Math.max(spec.criteria.grid.cols, spec.criteria.grid.rows)))),
  tileset: (spec) => (store) => () => {
    const scale = tilesetScale(spec.tileset)
    store.writeDirectionRefs(spec.char, [{ file: 'tileset-ref.png', ref: tilesetReference(spec.tileset) }], scale)
    const materials = listFinishedMaterials(store)
    const refs = (['upper', 'lower'] as const).flatMap((part) => {
      const choice = spec.tileset[part]
      if (choice.source !== 'asset') return []
      const found = materials.find((m) => m.name === choice.name)
      if (!found) throw new Error('고른 재질의 완성 그림을 찾을 수 없습니다.')
      return [{ file: `${part}-ref.png`, image: found.image }]
    })
    store.writeTileReferences(spec.char, refs, scale)
  }
}

/**
 * 요청 저장: decisions.json and requests/. Character requests also write the skeleton and its reference picture; every
 * kind writes style-ref.png from spec.styleRef (or removes an old one). Never status.json.
 */
export function sendToAgent(store: RequestWriter, char: string, now: string): MakerActionResult {
  return guarded(() => {
    const saved = store.readSpec(char)
    if (saved === null) return refuse([MISSING])
    if (store.readStatus(char) !== null) return refuse([{ ...LOCKED, message: specFacts(saved).lockedMessage }])
    const ready = saved.kind === 'map' ? tilesetPalette(store, saved) : { ok: true as const, value: saved }
    if (!ready.ok) return ready
    return writeRequestFiles(store, char, ready.value, now)
  })
}

function characterRequest(char: string, spec: CharacterSpecFile, now: string, camera: CameraView, tile: number, specHash: string): CharacterRequestFiles {
  const skeleton = camera !== 'quarter' && characterView(spec) === 'front'
    ? turnedSkeleton(spec.skeleton, -90) : spec.skeleton
  const side = skeleton === spec.skeleton ? sideOf(spec) : projectSide(skeleton)
  const quarter = camera === 'quarter' ? quarterCharacterReference(spec.skeleton, side, tile) : undefined
  const set = buildRequests(spec, side, undefined, camera, undefined, quarter?.geometry)
  const markdown = Object.fromEntries(set.steps.map(step => [step.file, step.markdown]))
  const directions = directionInfo(spec)?.draw ?? []
  if (directions.length > 0) {
    markdown['requests/directions.json'] = JSON.stringify(Object.fromEntries(directions.map(id => [id, directionPrompt(spec, id)])), null, 2)
  }
  return {
    skeleton: toSkeletonFile(char, side, quarter?.geometry),
    reference: quarter?.figure ?? characterReference(skeleton, side, camera, tile),
    scale: magnification(spec.criteria.grid),
    directions: directions.map(id => ({ file: `07-directions/ref-${id}.png`, ref: directionGuide(spec, id, tile) })),
    markdown,
    manifest: buildManifest(set, now, specHash, camera === 'side' ? undefined : camera, quarter?.geometry.tileSize, spec.sketchSha256)
  }
}

export function pixelRequestMarkdown(spec: CharacterSpecFile, manifest: ManifestFile): string | undefined {
  const pixel = manifest.steps.find(step => step.id === '02-pixel')
  if (!pixel) return undefined
  const request = characterRequest(spec.char, spec, manifest.createdAt, manifest.view ?? 'side', manifest.tileSize ?? DEFAULT_TILE_SIZE, manifest.specSha256)
  return request.markdown[pixel.file]
}

function requestStyle(store: Pick<StyleRefPort, 'readStyleRef'>, styleName: string | null | undefined): Result<string | null> {
  const image = styleName ? store.readStyleRef(styleName) : null
  if (styleName && image === null) return refuse([{ field: 'styleRef',
    message: `그림체 참고로 고른 에셋(${styleName})의 확정 그림을 읽을 수 없습니다. 다시 고르거나 비우세요.` }])
  return { ok: true, value: image }
}

/** decisions.json, the reference pictures, style-ref.png and requests/ for `spec`; spec.json is written already. */
function writeRequestFiles(
  store: RequestWriter, char: string, spec: SpecFile, now: string,
  camera = requestCamera(store, spec), tile = requestTileSize(store),
  sketch = verifiedSketch(store, char, isCharacterSpec(spec) ? spec.sketchSha256 : undefined, false)
): MakerActionResult {
  const problems = sendBlockers(store, spec, camera)
  const sketchHash = isCharacterSpec(spec) ? spec.sketchSha256 : undefined
  if (sketchHash !== undefined && sketch === null) problems.push(SKETCH_UNREADABLE)
  if (problems.length > 0) return refuse(problems)
  const style = requestStyle(store, spec.kind === 'wall' ? null : spec.styleRef)
  if (!style.ok) return style
  if (isCharacterSpec(spec)) {
    const files = characterRequest(char, spec, now, camera, tile, store.specSha256(char))
    store.writeSkeleton(char, files.skeleton, files.reference, files.scale)
    store.writeDecisions(char, store.readDecisions(char))
    store.writeStyleRef(char, style.value)
    if (files.directions.length > 0) store.writeDirectionRefs(char, files.directions, files.scale)
    store.writeRequests(char, files.manifest, files.markdown, sketch)
    return OK
  }
  const assets = spec.kind === 'map' ? listMapAssets(store) : undefined
  const { readRoomDoodleFile, writeRoomDoodleFile, nextRoomDoodleRevision } = store
  const editable = spec.kind === 'map' && readRoomDoodleFile && writeRoomDoodleFile
  if (editable && spec.kind === 'map' && assets && nextRoomDoodleRevision) {
    spec = resizeRoomDoodleForRequest({ readRoomDoodleFile, writeRoomDoodleFile, nextRoomDoodleRevision }, char, spec, assets)
  }
  const doodle = editable && spec.kind === 'map' && assets
    ? prepareRoomDoodle({ readRoomDoodleFile }, char, spec, assets) : null
  const scale = spec.kind === 'item' && spec.item.madeFor ? store.readWeaponScale?.(spec.item.madeFor) : undefined
  const set = buildRequests(spec, null, undefined, camera, assets, undefined, doodle ?? undefined, scale)
  // The manifest is written last (writeRequests): the agent never sees requests without their pictures.
  // The agent reads decisions.json too; write it so it exists from the first /make.
  if (spec.kind === 'map') store.writeSpec(char, spec)
  store.writeDecisions(char, store.readDecisions(char))
  forSpec(spec, REQUEST_REFERENCES)(store)()
  store.writeStyleRef(char, style.value)
  const markdown = Object.fromEntries(set.steps.map(step => [step.file, step.markdown]))
  const manifest = buildManifest(set, now, store.specSha256(char), camera)
  if (spec.kind === 'item' && scale) manifest.weaponTargetLength = weaponTargetLength(spec, scale)
  if (editable && spec.kind === 'map') {
    writeRoomDoodleFile(char, ROOM_DOODLE_MAP_SPEC, readRoomDoodleFile(char, 'spec.json'))
    manifest.roomDoodleEditable = true
    if (spec.roomDoodle) manifest.roomDoodleDraft = spec.roomDoodle
    if (doodle) {
      writeRoomDoodleRequest({ writeRoomDoodleFile }, char, doodle)
      manifest.roomDoodle = doodle.attachment
    }
  }
  store.writeRequests(char, manifest, markdown)
  return OK
}

/**
 * 뼈대 고치기 (2026-11-22): the skeleton changed after the start. spec.json, skeleton.json, skeleton-ref.png and the
 * requests are written again as for a new request, then a redo of the first step that names the new spec.json's hash
 * (Job.requestSkeletonChange): the agent starts again from the design, every earlier result goes to its _attempt-<n>.
 * Refused while a step runs or a decision waits; the IPC handler also refuses while an agent run is on or queued.
 */
export function changeSkeleton(store: RequestPreviewStore & MakeProgressReader & Pick<MakeAssetRepo, 'writeSkeletonChange'> &
    Pick<StyleRefPort, 'readStyleRef'>, char: string, skeleton: Skeleton, reason: string, now: string): MakerActionResult {
  return guarded(() => {
    const spec = store.readSpec(char)
    if (spec === null) return refuse([MISSING])
    const manifest = store.readManifest(char)
    const job = Job.mergeJob(manifest, store.readStatus(char), store.readDecisions(char), now, spec)
    const why = Job.skeletonChangeRefusal(job)
    if (why !== null) return refuse([{ field: 'skeleton', message: why }])
    const checked = parseSpec({ ...spec, skeleton })
    if (!checked.ok) return checked
    if (!isCharacterSpec(checked.value)) return refuse([{ field: 'kind', message: '캐릭터만 뼈대를 고칠 수 있습니다.' }])
    const next = replaceSkeleton(checked.value, checked.value.skeleton)
    if (!next.ok) return next
    const file = parseSpec(next.value)
    if (!file.ok) return file
    if (!isCharacterSpec(file.value)) return refuse([{ field: 'kind', message: '캐릭터만 뼈대를 고칠 수 있습니다.' }])
    const camera = manifest?.view ?? 'side'
    const blockers = sendBlockers(store, file.value, camera)
    if (blockers.length > 0) return refuse(blockers)
    const sketchHash = file.value.sketchSha256
    const sketch = verifiedSketch(store, char, manifest?.sketchRefSha256, true)
    if (sketchHash !== manifest?.sketchRefSha256 || (sketchHash !== undefined && sketch === null)) return refuse([SKETCH_REF_UNREADABLE])
    const style = requestStyle(store, file.value.styleRef)
    if (!style.ok) return style
    const bytes = jsonBytes(file.value)
    const digest = sha256(bytes)
    const files = characterRequest(char, file.value, now, camera, manifest?.tileSize ?? requestTileSize(store), digest)
    const decisions = Job.requestSkeletonChange(job, reason, now, digest)
    if (!decisions.ok) return decisions
    store.writeSkeletonChange(char, { ...files, spec: bytes, styleImage: style.value, sketch, decisions: decisions.value })
    return OK
  })
}

// ───────────────────────── 진행 ─────────────────────────

export function readProgress(store: MakeProgressReader, char: string, now: string): Job.MakeJob {
  return Job.mergeJob(store.readManifest(char), store.readStatus(char), store.readDecisions(char), now, store.readSpec(char) ?? 'character')
}

/** Save the new decision after validating it against the current job. */
function decide(store: MakeDecisionWriter, char: string, now: string, make: (job: Job.MakeJob) => Result<DecisionsFile>,
  write = (file: DecisionsFile) => store.writeDecisions(char, file)): MakerActionResult {
  return guarded(() => {
    if (store.readSpec(char) === null) return refuse([MISSING])
    const next = make(readProgress(store, char, now))
    if (!next.ok) return next
    write(next.value)
    return OK
  })
}

export function confirmGate(store: MakeDecisionWriter & MapMaterialSources, char: string, step: StepId, now: string, reason = '', prepare?: () => void): MakerActionResult {
  return decide(store, char, now, (job) => {
    if (step === '05-map') {
      const spec = store.readSpec(char)
      if (spec?.kind === 'map') {
        const blockers = mapOutputMaterialBlockers(store, char, spec.map)
        if (blockers.length) return refuse(blockers.map(({ message }) => ({ field: step, message })))
      }
    }
    const next = Job.confirmGate(job, step, now, reason)
    if (next.ok) prepare?.()
    return next
  })
}

export function requestRedo(store: MakeDecisionWriter, char: string, step: StepId, reason: string, now: string, discardPlacement?: boolean, markup?: MarkupRef): MakerActionResult {
  return decide(store, char, now, (job) => Job.requestRedo(job, step, reason, now, discardPlacement, markup))
}

/** An explicit 01 redo can publish a new draft before any candidate has been picked. */
export function redoRoomDoodle(
  store: MakeDecisionWriter & RequestWriter & RoomDoodleFiles, char: string, step: StepId,
  reason: string, now: string, discardPlacement?: boolean, agentBusy = false
): MakerActionResult {
  if (step !== '01-design') return requestRedo(store, char, step, reason, now, discardPlacement)
  return guarded(() => {
    const spec = store.readSpec(char)
    const manifest = spec?.kind === 'map' ? store.readManifest(char) : null
    const status = manifest?.roomDoodleEditable ? store.readStatus(char) : null
    if (spec?.kind !== 'map' || !manifest?.roomDoodleEditable ||
        !canEditRoomDoodle(manifest, status, store.readDecisions(char)) ||
        (spec.roomDoodle?.revision === manifest.roomDoodleDraft?.revision &&
         spec.roomDoodle?.sha256 === manifest.roomDoodleDraft?.sha256)) {
      return requestRedo(store, char, step, reason, now, discardPlacement)
    }
    if (agentBusy) return refuse([roomDoodleProblem('에이전트 작업이 끝나거나 대기를 취소한 뒤 다시 요청하세요.')])
    const next = Job.requestRedo(readProgress(store, char, now), step, reason, now, discardPlacement)
    if (!next.ok) return next
    const assets = listMapAssets(store)
    const doodle = prepareRoomDoodle(store, char, spec, assets)
    const { roomDoodle: oldAttachment, roomDoodleDraft: oldDraft, ...unchanged } = manifest
    const updated = {
      ...unchanged,
      ...(spec.roomDoodle ? { roomDoodleDraft: spec.roomDoodle } : {}),
      ...(doodle ? { roomDoodle: doodle.attachment } : {})
    }
    const updatedBytes = roomDoodleJson(updated)
    const decision = next.value.decisions.at(-1)
    if (!decision) throw new Error('다시 요청을 만들 수 없습니다.')
    decision.roomDoodleManifestSha256 = sha256(updatedBytes)

    const set = buildRequests(spec, null, undefined, spec.map.view, assets, undefined, doodle ?? undefined)
    const paths = set.steps.filter(({ step }) => step === '01-design' || step === '05-map')
    const previous = paths.map(({ file }) => ({ file, bytes: store.readRoomDoodleFile(char, file) }))
    const manifestPath = 'requests/manifest.json'
    const previousManifest = store.readRoomDoodleFile(char, manifestPath)
    if (doodle) writeRoomDoodleRequest(store, char, doodle)
    const written: typeof previous = []
    try {
      for (const [i, { file, markdown }] of paths.entries()) {
        store.writeRoomDoodleFile(char, file, Buffer.from(markdown))
        written.push(previous[i])
      }
      store.writeRoomDoodleFile(char, manifestPath, updatedBytes)
      written.push({ file: manifestPath, bytes: previousManifest })
      store.writeDecisions(char, next.value)
    } catch (error) {
      for (const { file, bytes } of written.reverse()) store.writeRoomDoodleFile(char, file, bytes)
      throw error
    }
    return OK
  })
}

export function requestFix(
  store: MakeDecisionWriter & Pick<MakeAssetRepo, 'readJson'> & Pick<MakeMediaPort, 'writeSkeleton'>,
  char: string,
  step: StepId,
  edits: FixEdits,
  reason: string,
  now: string
): MakerActionResult {
  const result = decide(store, char, now, (job) => {
    if (!isFixEdits(step, edits)) return { ok: false, problems: [{ field: 'edits', message: '고칠 위치를 먼저 표시하세요.' }] }
    const spec = store.readSpec(char)
    if (spec === null) return { ok: false, problems: [MISSING] }
    const problem = forSpec(spec, FIX_PROBLEMS)(store, edits)
    if (problem !== null) return { ok: false, problems: [{ field: 'edits', message: problem }] }
    return Job.requestFix(job, step, edits, reason, now)
  })
  if (!result.ok || !('joints' in edits) || edits.bones === undefined) return result
  // Joints added or removed on the 관절 stage: skeleton.json follows decisions.json (written just now), spec.json stays as sent.
  return guarded(() => {
    const spec = store.readSpec(char)
    const sent = spec === null ? null : specFacts(spec).side
    if (spec === null || sent === null) return OK
    const side = currentSide(sent, store.readDecisions(char).decisions)
    store.writeSkeleton(char, toSkeletonFile(char, side), referencePixels(side), magnification(spec.criteria.grid))
    return OK
  })
}

/**
 * The side view the agent works from (skeleton.json): the request's, with the joints the 관절 stage added or removed
 * since the skeleton last changed (뼈대 고치기: the new skeleton is the base, earlier joint edits were on the old one).
 */
function currentSide(side: SideSkeleton, decisions: readonly Decision[]): SideSkeleton {
  const since = decisions.slice(decisions.findLastIndex((d) => d.skeletonChange !== undefined) + 1)
  const after = applyBoneOps(side, jointBoneOps(since))
  return typeof after === 'string' ? side : after
}

const FIX_PROBLEMS: { [K in ReadyAssetKind]: (spec: SpecByKind[K]) => (store: Pick<MakeAssetRepo, 'readDecisions' | 'readJson'>, edits: FixEdits) => string | null } = {
  character: (spec) => (store, edits) => {
    if (!('joints' in edits) && !('cells' in edits) && !('moves' in edits)) return '캐릭터의 수정 위치가 아닙니다.'
    const current = currentSide(sideOf(spec), store.readDecisions(spec.char).decisions)
    const sk = 'joints' in edits && edits.bones !== undefined ? applyBoneOps(current, edits.bones) : current
    if (typeof sk === 'string') return sk
    if (spec.weapon === 'item' && sk.bones.some((bone) => bone.group === 'weapon')) return '바꿔 끼우는 무기에는 무기 뼈를 붙이지 않습니다.'
    return fixProblem(edits, sk.canvas, jointKeys(sk), readRigParts(store.readJson(spec.char, '06-parts/rig.json')) ?? [])
  },
  item: (spec) => (_store, edits) => {
    if ('poses' in edits) {
      return spec.item.madeFor && Object.values(edits.poses).every((point) => point?.every((n) => n >= 0 && n < spec.item.size))
        ? null : '잡는 점을 각 자세 그림 안에 놓아 주세요.'
    }
    if (!spec.item.held || !('grip' in edits)) return '손에 드는 아이템만 잡는 점을 고칠 수 있습니다.'
    return edits.grip.every((n) => n >= 0 && n < spec.item.size) ? null : '잡는 점을 그림 안에 놓아 주세요.'
  },
  prop: (spec) => (store, edits) => isPropFix(edits) ? propFixProblem(finishedPropSettings(spec.prop, store.readJson(spec.char, 'prop.json')), edits) : '프롭의 기준점과 영역을 표시하세요.',
  material: (spec) => (_store, edits) => isMaterialFix(edits) && edits.edges.every((edge) => materialEdges(spec.material.repeat).includes(edge)) ? null : '반복 방향에 맞는 이음새를 표시하세요.',
  map: (spec) => (store, edits) => isMapFix(edits) ? mapFixProblem(spec.map, readMapOutput(store.readJson(spec.char, 'map.json'), spec.map), edits) : '맵의 칸이나 프롭을 표시하세요.',
  tileset: (spec) => (_store, edits) => isTilesetFix(edits, spec.tileset) ? null : '그림 안의 타일을 표시하세요.',
  wall: () => () => '픽셀 그림을 다시 요청해 벽 조각을 고치세요.'
}

export function pickCandidate(store: MakeDecisionWriter & Pick<MakeAssetRepo, 'readJson' | 'listFiles'>, char: string, step: StepId, choice: string, now: string, fromRejected?: true, write?: (file: DecisionsFile) => void): MakerActionResult {
  return decide(store, char, now, (job) => {
    if (!fromRejected) return Job.pickCandidate(job, step, choice, now)
    const files = store.listFiles(char, '01-design')
    const reason = Job.designReadyForRejectedPick(job) && files.includes(choice) && designCandidateFile(choice, files)
      ? visualPickReason(parseCandidatePreview(readJson(store, char, previewFile(choice))), designChecks(store, char).filter(c => c.candidate === choice))
      : null
    if (!reason) return refuse([{ field: 'choice', message: '지금 이 후보를 고를 수 없습니다. 후보를 다시 확인하세요.' }])
    return Job.pickCandidate(job, step, choice, now, reason)
  }, write)
}

/** The detail pane; null when the character has no readable spec.json. */
export function getMake(store: MakeViewStore, char: string, now: string): Omit<MakerView, 'runCommands'> | null {
  const spec = specOrNull(store, char)
  if (spec === null) return null
  let job: Job.MakeJob
  let fileProblem: string | null = null
  let stale = false
  let camera: CameraView = 'side'
  let sketchHash: string | undefined
  let roomDoodleEditable = false
  try {
    job = readProgress(store, char, now)
    const manifest = store.readManifest(char)
    camera = job.started && 'skeleton' in spec ? manifest?.view ?? 'side' : requestCamera(store, spec)
    const cameraChanged = (manifest?.view ?? 'side') !== camera
    const tileChanged = 'skeleton' in spec && camera === 'quarter' && manifest?.tileSize !== requestTileSize(store)
    stale = job.sent && !job.started && job.broken === null && (manifest?.specSha256 !== store.specSha256(char) || cameraChanged || tileChanged)
    const hint = cameraChanged ? '시점이 바뀌었습니다. 요청을 다시 저장하세요.'
      : tileChanged ? '한 칸 크기가 바뀌었습니다. 요청을 다시 저장하세요.' : specFacts(spec).staleHint
    if (stale) job = { ...job, hint }
    if (spec.kind === 'map') {
      roomDoodleEditable = canEditRoomDoodle(manifest, store.readStatus(char), store.readDecisions(char))
    }
    if (job.started && isCharacterSpec(spec)) sketchHash = manifest?.sketchRefSha256
  } catch (e) {
    fileProblem = messageOf(e)
    job = Job.mergeJob(null, null, emptyDecisions(char), now, spec)
  }
  let roomDoodleUsable = false
  const { readRoomDoodleFile } = store
  if (spec.kind === 'map' && spec.roomDoodle && readRoomDoodleFile) {
    const draft = readRoomDoodle({ ...store, readRoomDoodleFile }, char, 'draft')
    if (draft.ok && draft.value) {
      const terrains = roomDoodleTerrains(spec.map.tilesets, listMapAssets(store).tilesets, spec.criteria.palette.colors)
      roomDoodleUsable = reconcileRoomDoodle(draft.value.doodle, spec.map, terrains).request !== null
    }
  }
  const side = specFacts(spec).side
  const pixel = job.steps.find((s) => s.id === '02-pixel')
  return {
    char,
    dir: `art/make/${char}`,
    spec,
    camera,
    skeleton: side === null ? null : currentSide(side, job.decisions),
    locked: job.started || fileProblem !== null,
    stale,
    sendProblems: sendBlockers(store, spec, camera),
    command: Job.makeCommand(char),
    job,
    fileProblem,
    ...(spec.kind === 'map' && spec.roomDoodle ? { roomDoodle: { ...spec.roomDoodle, usable: roomDoodleUsable } } : {}),
    ...(roomDoodleEditable ? { roomDoodleEditable } : {}),
    ...designTries(store, char, job, isCharacterSpec(spec) && spec.agyCandidates === true),
    workingStage: workingStage(store, char, job, now),
    diagnoses: stepDiagnoses(store, char, job),
    humanCheck: isCharacterSpec(spec) ? makerHumanChecks(store, char, job) : undefined,
    pixelDesign: (pixel?.state === 'needs_review' || pixel?.state === 'done') && singlePixelArt(job.kind)
      ? comparisonDesign(job, (dir) => assetFiles(store, char, dir)) : null,
    touchReview: touchReview(store, char, spec, job, sketchHash)
  }
}

function makerHumanChecks(store: MakeViewStore, char: string, job: Job.MakeJob): MakerView['humanCheck'] {
  const checks: NonNullable<MakerView['humanCheck']> = {}
  for (const stage of MAKER_HUMAN_CHECK_STAGES) {
    const step = job.steps.find(s => s.id === stage)
    if (step?.state !== 'needs_review' && step?.state !== 'done') continue
    const file = `${stage}/${HUMAN_CHECK_FILE}`
    try {
      if (!store.listFiles(char, stage).includes(file)) continue
      const raw = store.readJson(char, file)
      checks[stage] = raw === null ? { items: [], stale: false, problem: 'JSON으로 읽을 수 없습니다.' }
        : readHumanCheck(raw, stage, path => {
          try {
            const data = store.readImage(char, path)
            if (data === null) return undefined
            const bytes = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')
            const { width, height } = PNG.sync.read(bytes)
            return { sha256: sha256(bytes), width, height }
          } catch { return undefined }
        }, { candidates: step.candidates })
    } catch (error) {
      checks[stage] = { items: [], stale: false, problem: messageOf(error) }
    }
  }
  return checks
}

/** status.py archives the contents of a step under its old attempt number, including its review/ folder. */
function workingStage(store: Pick<MakeAssetRepo, 'listFiles' | 'readJson'>, char: string, job: Job.MakeJob, now: string): MakerView['workingStage'] {
  const stages = makerStages(job, now)
  const stage = currentStage(stages)
  if (!stage.step || !['running', 'agent_turn', 'before_run', 'stale'].includes(stage.state)) return null
  const step = stage.step.id
  const directions = step === '07-directions' ? readJson(store, char, 'requests/directions.json') : null
  const expected = step === '06-poses' ? WEAPON_POSES : isRecord(directions) ? Object.keys(directions) : []
  const base: { step: StepId; progress?: string } = { step }
  if (expected.length > 0) {
    const generated = new Set(store.listFiles(char, `${step}/sources`).map(file => /\/([^/]+)-v\d+\.json$/.exec(file)?.[1]))
    const count = expected.filter(id => generated.has(id)).length
    base.progress = `${step === '06-poses' ? '자세' : '방향'} ${expected.length}개 중 ${count}개`
  }
  const index = stages.indexOf(stage)
  const label = `${index + 1} ${stage.label}`
  const decision = job.decisions.at(-1)
  const requested = job.steps.find((s) => s.id === decision?.step && stage.steps.includes(s.id))
  if (requested && decision && (decision.kind === 'redo' || decision.kind === 'fix')) {
    const pending = requested.waiting?.id === decision.id
    // prepare resets later steps too. A redo after the final confirmation compares against the touched picture.
    const previousDecision = job.decisions.at(-2)
    const afterCompletion = pending ? job.steps.every((s) => s.state === 'done')
      : previousDecision?.kind === 'confirm' && previousDecision.step === job.steps.at(-1)?.id
    const touch = requested.id === '02-pixel' && afterCompletion ? job.steps.find((s) => s.id === '04-touch') : undefined
    const source = touch ?? requested
    const keptTouch = Boolean(touch || (source.id === '04-touch' && (decision.markup || decision.resumeTouch)))
    const sameAttempt = pending || decision.resumeTouch
    const attempt = source.attempt - (sameAttempt ? 0 : 1)
    const currentPicture = keptTouch ? store.listFiles(char, '04-touch').find((f) => f === '04-touch/base.png')
      : source.outputs.find((output) => /\.png$/i.test(output.file))?.file ?? source.candidates[0]
    const file = sameAttempt ? currentPicture : archivedPicture(store, char, job, source.id, attempt)
    return { ...base, redo: { label, reason: decision.reason }, picture: file ? { file, caption: `지난 시도 · ${label} ${attempt}번째 · ${keptTouch ? '고치기 전 손질본' : '고치기 전 그림'}` } : null }
  }
  const beforeTouch = '03-clean/clean.png'
  if (stage.step.id === '04-touch' && stage.step.state === 'running' && stage.step.attempt === 1 && store.listFiles(char, '03-clean').includes(beforeTouch)) {
    return { ...base, redo: null, picture: { file: beforeTouch, caption: '진행 중 · 손질 전' } }
  }
  const previous = stages[index - 1]
  const prior = previous?.step
  const picked = previous?.id === 'design' ? job.decisions.findLast((d) => d.kind === 'pick' && d.step === '01-design')?.choice : null
  const file = picked ?? prior?.outputs.find((o) => /\.png$/i.test(o.file))?.file
  return { ...base, redo: null, picture: file ? { file, caption: `앞 단계에서 확정한 그림 · ${index} ${previous.label}` } : null }
}

function archivedPicture(store: Pick<MakeAssetRepo, 'listFiles'>, char: string, job: Job.MakeJob, step: StepId, attempt: number): string | undefined {
  if (attempt < 1) return undefined
  const dir = `${step}/_attempt-${attempt}`
  if (step === '05-joints') return store.listFiles(char, `${dir}/review`).find((f) => /\/joints[^/]*\.png$/i.test(f))
  if (step === '07-directions') return store.listFiles(char, `${dir}/review`).find((f) => f === `${dir}/review/directions.png`)
  if (step === '05-wall') return store.listFiles(char, `${dir}/review`).find((f) => f === `${dir}/review/room.png`)
  const files = store.listFiles(char, dir)
  if (step === '01-design') {
    const picked = job.decisions.findLast((d) => d.step === step && d.kind === 'pick')?.choice?.split('/').at(-1)
    return files.find((f) => f === `${dir}/${picked}`) ?? files.find((f) => /\/design-[^/]+\.main\.png$/i.test(f))
      ?? files.find((f) => /\/design-[^/.]+\.png$/i.test(f))
  }
  const names = {
    '02-pixel': 'pixel.png', '03-clean': 'clean.png', '04-touch': 'base.png', '06-parts': 'recompose.png',
    '06-poses': `${char}.poses.png`, '05-item': `${char}.png`, '05-prop': `${char}.png`, '05-map': 'map-preview.png', '05-material': 'tiles.png', '05-tileset': 'tiles.png'
  }
  return files.find((f) => f === `${dir}/${names[step]}`)
}

/** Characters of a diagnosis the view carries; the file has the rest. */
export const DIAGNOSIS_MAX = 4000

function candidatePreview(store: Pick<MakeAssetRepo, 'readJson'> & Pick<MakeMediaPort, 'readImage'>, char: string, file: string): CandidatePreview | null {
  const report = parseCandidatePreview(readJson(store, char, previewFile(file)))
  if (!report?.mapBoundary) return report
  const { mapBoundary, ...preview } = report
  if (mapBoundary.source.file !== file) return preview
  const image = readImage(store, char, file)
  if (!image?.startsWith(PNG_DATA_PREFIX)) return preview
  return sha256(Buffer.from(image.slice(PNG_DATA_PREFIX.length), 'base64')) === mapBoundary.source.sha256 ? report : preview
}

function designCandidateFile(file: string, files: readonly string[]): boolean {
  return /^01-design\/design-v[1-9]\d*(?:\.main)?\.png$/.test(file) && !files.includes(file.replace(/\.png$/, '.main.png'))
}

function designChecks(store: Pick<MakeAssetRepo, 'readJson'>, char: string): StepCheck[] {
  return parseChecks(readJson(store, char, '01-design/checks.json')).filter(c => !c.ok)
}

function visualPickReason(preview: CandidatePreview | null, checks: readonly StepCheck[]): string | null {
  const failures = checks.filter(c => c.severity !== 'warning')
  if (!preview?.ok || !preview.fits || failures.length !== 1 || failures[0].id !== 'visualExclusion') return null
  return failures[0].detail.trim() || null
}

/** The review uses the current step folder. Earlier attempts live in their own subdirectories. */
function designTries(store: Pick<MakeAssetRepo, 'readJson' | 'listFiles'> & Pick<MakeMediaPort, 'readImage'>, char: string, job: Job.MakeJob, agyCandidates: boolean): Pick<MakerView, 'previews' | 'rejected' | 'rejectedChecks' | 'rejectedPickReasons' | 'designSheet' | 'agyDesignSheet' | 'designSources' | 'designFiles'> {
  const design = job.steps.find((s) => s.id === '01-design')
  const candidates = design?.candidates ?? []
  const previews = Object.fromEntries(candidates.map(file => [file, candidatePreview(store, char, file)]))
  const rejected: string[] = []
  const rejectedChecks: Record<string, StepCheck[]> = {}
  const rejectedPickReasons: Record<string, string> = {}
  const designSources: MakerView['designSources'] = agyCandidates && design?.attempt === 1 ? {} : undefined
  const sheetPattern = /^01-design\/sheet-v[1-9]\d*\.png$/
  const sheetSource = (sheet: string): 'codex' | 'agy' => {
    const record = readJson(store, char, sheet.replace(/\.png$/, '.json'))
    return record !== null && typeof record === 'object' && 'tool' in record &&
      typeof record.tool === 'string' && record.tool.startsWith('agy ') ? 'agy' : 'codex'
  }
  const recordSource = (file: string): void => {
    if (!designSources) return
    const crop = file.endsWith('.main.png') ? readJson(store, char, file.replace(/\.png$/, '.json')) : null
    designSources[file] = crop !== null && typeof crop === 'object' && 'sheet' in crop &&
      typeof crop.sheet === 'string' && sheetPattern.test(crop.sheet) ? sheetSource(crop.sheet) : 'codex'
  }
  candidates.forEach(recordSource)
  if (design?.state !== 'failed' && design?.state !== 'needs_review') return { previews, rejected, rejectedChecks, designSources }

  const checks = designChecks(store, char)
  const files = store.listFiles(char, '01-design')
  const designFiles = job.kind === 'material' || job.kind === 'tileset'
    ? files.filter(file => /^01-design\/design-v[1-9]\d*\.png$/.test(file)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    : undefined
  const canPick = Job.designReadyForRejectedPick(job)
  for (const file of files) {
    if (!/\.png$/i.test(file) || candidates.includes(file)) continue
    if (job.kind === 'character' && !designCandidateFile(file, files)) continue
    const failures = checks.filter(c => c.candidate === file)
    const preview = candidatePreview(store, char, file)
    if (job.kind === 'material' && designFiles?.includes(file)) previews[file] = preview
    if (preview?.ok !== false && failures.length === 0 && !(job.kind === 'character' && file.endsWith('.main.png'))) continue
    rejected.push(file)
    recordSource(file)
    previews[file] = preview
    if (failures.length) rejectedChecks[file] = failures
    const reason = canPick && designCandidateFile(file, files) ? visualPickReason(preview, failures) : null
    if (reason) rejectedPickReasons[file] = reason
  }
  const sheets = job.kind === 'character' && candidates.length + rejected.length === 0
    ? files.filter(file => sheetPattern.test(file)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    : []
  const designSheet = designSources ? sheets.find(file => sheetSource(file) === 'codex') : sheets[0]
  const agyDesignSheet = designSources ? sheets.find(file => sheetSource(file) === 'agy') : undefined
  return { previews, rejected, rejectedChecks, rejectedPickReasons, designSheet, agyDesignSheet, designSources,
    designFiles }
}

function stepDiagnoses(store: Pick<MakeAssetRepo, 'readText'>, char: string, job: Job.MakeJob): Partial<Record<StepId, MakerDiagnosis>> {
  return Object.fromEntries(job.steps.flatMap((s) => {
    if (s.diagnosis === null) return []
    let read: { text: string; truncated: boolean } | null = null
    try {
      read = store.readText(char, s.diagnosis, DIAGNOSIS_MAX)
    } catch { /* An unreadable diagnosis still names its file. */ }
    return [[s.id, { file: s.diagnosis, text: read?.text ?? null, truncated: read?.truncated ?? false }]]
  }))
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function assetFiles(store: Pick<MakeAssetRepo, 'listFiles'>, char: string, dir: string): string[] {
  try {
    return store.listFiles(char, dir)
  } catch {
    return []
  }
}

function existingPicture(file: string, files: (dir: string) => string[]): string | null {
  const slash = file.lastIndexOf('/')
  return slash >= 0 && files(file.slice(0, slash)).includes(file) ? file : null
}

function comparisonDesign(job: Job.MakeJob, files: (dir: string) => string[]): string | null {
  const picked = job.decisions.filter((d) => d.step === '01-design' && d.kind === 'pick').at(-1)?.choice
    ?? job.steps.find((s) => s.id === '01-design')?.outputs.find((o) => /\.png$/i.test(o.file))?.file
  if (picked === undefined || !/\.png$/i.test(picked)) return null
  const main = /\.main\.png$/i.test(picked) ? picked : picked.replace(/\.png$/i, '.main.png')
  return existingPicture(main, files) ?? (main === picked ? null : existingPicture(picked, files))
}

/**
 * 픽셀 그림 확정's comparison once 04 has a result: the picked design (its sheet's main sprite when there is one), 02, 04
 * and 04's review pictures, the hand-changed cells and what must survive.
 */
function touchReview(store: Pick<MakeAssetRepo, 'listFiles' | 'readJson'> & Pick<MakeMediaPort, 'readSketch'>,
  char: string, spec: SpecFile, job: Job.MakeJob, sketchHash: string | undefined): TouchReview | null {
  const touch = job.steps.find((s) => s.id === '04-touch')
  if (touch === undefined || touch.state === 'pending' || touch.state === 'running') return null
  const files = (dir: string): string[] => assetFiles(store, char, dir)
  const has = (file: string): string | null => existingPicture(file, files)
  const patchList = readJson(store, char, '04-touch/patches.json')
  const patches = isRecord(patchList) && Array.isArray(patchList.patches) ? patchList.patches : []
  const reasons = new Map<string, Map<number, Set<number>>>()
  const allCells = new Set<string>()
  for (const patch of patches) {
    if (!isRecord(patch)) continue
    const reason = typeof patch.reason === 'string' && patch.reason.trim() !== '' ? patch.reason.trim() : '이유 없음'
    touchPatchCells(patch, (x, y) => {
      const rows = reasons.get(reason) ?? new Map<number, Set<number>>()
      const row = rows.get(y) ?? new Set<number>()
      row.add(x)
      rows.set(y, row)
      reasons.set(reason, rows)
      allCells.add(`${x},${y}`)
    })
  }
  const resample = readJson(store, char, '02-pixel/resample.json')
  const pixelHeight = isRecord(resample) && typeof resample.actualHeight === 'number' && resample.actualHeight > 0 ? resample.actualHeight : undefined
  const review = isRecord(resample) && Array.isArray(resample.mustReview) ? resample.mustReview.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []
  const sketch = verifiedSketch(store, char, sketchHash, true)
  return {
    design: comparisonDesign(job, files),
    ...(sketch === null ? {} : { sketchImage: pngDataUrl(sketch) }),
    pixel: has('02-pixel/pixel.png'),
    ...(pixelHeight === undefined ? {} : { pixelHeight }),
    base: has('04-touch/base.png'),
    ...(spec.kind === 'wall' && has('04-touch/review/room.png') !== null ? { room: '04-touch/review/room.png' } : {}),
    comparisons: files('04-touch/review').filter((f) => /^04-touch\/review\/base-[^/]*\.png$/i.test(f)),
    patches: { count: allCells.size, reasons: [...reasons].map(([reason, rows]) => {
      const regions = touchPatchRegions(rows)
      return { reason, count: regions.reduce((count, region) => count + region.width, 0), regions }
    }) },
    mustKeep: review.length > 0 ? review : spec.criteria.mustKeep.map(mustKeepText)
  }
}

function touchPatchCells(patch: Record<string, unknown>, add: (x: number, y: number) => void): void {
  const isCoordinate = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
  const { x, y, region, mask } = patch
  if (isCoordinate(x) && isCoordinate(y)) {
    add(x, y)
    return
  }
  if (!Array.isArray(region) || region.length !== 4 || typeof mask !== 'string') return
  const [left, top, width, height]: unknown[] = region
  if (!isCoordinate(left) || !isCoordinate(top) || !isCoordinate(width) || !isCoordinate(height) || width === 0 || height === 0) return
  const area = width * height
  const bytes = Buffer.from(mask, 'base64')
  if (!Number.isSafeInteger(area) || bytes.length < Math.ceil(area / 8)) return
  // touch.py uses np.packbits: each byte starts with its highest bit, and its last byte may be padded.
  for (let bit = 0; bit < area; bit++) {
    if (bytes[Math.floor(bit / 8)] & (0x80 >> (bit % 8))) add(left + bit % width, top + Math.floor(bit / width))
  }
}

function touchPatchRegions(rows: Map<number, Set<number>>): TouchPatchRect[] {
  const regions: TouchPatchRect[] = []
  for (const [y, row] of [...rows].sort(([a], [b]) => a - b)) {
    for (const x of [...row].sort((a, b) => a - b)) {
      const last = regions.at(-1)
      if (last?.y === y && last.x + last.width === x) last.width++
      else regions.push({ x, y, width: 1, height: 1 })
    }
  }
  return regions
}

/** Prefer the latest actual result over a design sheet; send at most 64×64 pixels over IPC. */
/** 에셋 목록's card picture of a made asset: its latest result or candidate, at most 64 px. */
export function makeThumb(store: MakeViewStore, char: string, now: string): SpriteSheet | null {
  const view = getMake(store, char, now)
  return view === null ? null : makeThumbnail(store, char, view.job)
}

function makeThumbnail(store: Pick<MakeMediaPort, 'readImage'>, char: string, job: Job.MakeJob): SpriteSheet | null {
  const files = job.steps.slice().reverse().flatMap((step) => [...step.outputs.map((output) => output.file), ...step.candidates])
  for (const file of files) {
    if (!file.endsWith('.png') || file.includes('/review/')) continue
    const image = readImage(store, char, file)
    if (image === null) continue
    try {
      const source = PNG.sync.read(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'))
      return pngThumbnail(source, source.width, source.height)
    } catch {
      // A missing or partially written result must not hide the asset or its earlier thumbnail.
      continue
    }
  }
  return null
}

export function readImage(store: Pick<MakeMediaPort, 'readImage'>, char: string, relPath: string): string | null {
  try {
    return store.readImage(char, relPath)
  } catch {
    return null
  }
}

export function readJson(store: Pick<MakeAssetRepo, 'readJson'>, char: string, relPath: string): unknown {
  try {
    return store.readJson(char, relPath)
  } catch {
    return null
  }
}

// ───────────────────────── 내 뼈대 ─────────────────────────

/** Saved skeleton cards with their broken problems (a broken one cannot be picked). */
export function listPresets(store: Pick<MakeLibraryRepo, 'listPresets'>): PresetView[] {
  return store.listPresets().map((p) => ({
    name: p.name,
    label: p.label,
    body: p.skeleton.body,
    skeleton: p.skeleton,
    problems: validateSkeleton(p.skeleton).broken
  }))
}

/** 뼈대로 저장. */
export function savePreset(store: Pick<MakeLibraryRepo, 'writePreset'>, preset: Omit<PresetFile, 'version'>): MakerActionResult {
  return guarded(() => {
    if (!CHAR_NAME.test(preset.name)) {
      return refuse([{ field: 'name', message: '이름은 영어 소문자로 시작하고 소문자·숫자·밑줄(_)만 써서 2–32자로 짓습니다.' }])
    }
    const label = preset.label.trim()
    if (label === '') return refuse([{ field: 'label', message: '뼈대 이름을 적습니다.' }])
    // Shape and broken rules, as a preset file is read back.
    const file = parsePreset({ version: 1, name: preset.name, label, skeleton: preset.skeleton })
    if (!file.ok) return file
    // A name already there is this character's own skeleton saved before: it is replaced.
    store.writePreset(file.value)
    return OK
  })
}

/** The game's view: _game.json, or the side view when it was never set. */
/**
 * 새 에셋's starting 그림체와 색: the latest made asset with a palette in this game ("지난번에 쓴 값"), else the game's
 * palette file (`gamePalette`, game settings), else nothing chosen yet.
 */
export function newAssetDefaults(
  store: Pick<MakeAssetRepo, 'listChars' | 'readSpec'> & Pick<MakeLibraryRepo, 'readGame' | 'readPalette'>,
  gamePalette: string | null,
  displayName: (char: string) => string | null
): NewAssetDefaults {
  const game = getGameMake(store)
  const base = {
    view: game.view, tileSize: game.tileSize ?? DEFAULT_TILE_SIZE,
    ...(game.characterHeightRatio === undefined ? {} : { characterHeightRatio: game.characterHeightRatio })
  }
  const latest = store.listChars().flatMap((char) => {
    const spec = specOrNull(store, char)
    return spec !== null && spec.criteria.palette.colors.length >= 2 ? [spec] : []
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  if (latest) {
    const { palette, artStyle, outline } = latest.criteria
    return { ...base, palette, artStyle: artStyle ?? null, outline: kindOf(latest) === 'character' || kindOf(latest) === 'item' || kindOf(latest) === 'prop' ? outline : 'darkest', from: { kind: 'make', title: displayName(latest.char) } }
  }
  const read = gamePalette === null ? null : store.readPalette(gamePalette)
  if (read?.ok) return { ...base, palette: { file: gamePalette, colors: read.colors }, artStyle: null, outline: 'darkest', from: { kind: 'game' } }
  return { ...base, palette: null, artStyle: null, outline: 'darkest', from: null }
}

export function getGameMake(store: Pick<MakeLibraryRepo, 'readGame'>): GameMakeFile {
  return store.readGame() ?? DEFAULT_GAME_MAKE
}

/** New settings must have an even quarter tile size. The reader also accepts old odd sizes. */
export function saveGameMake(store: Pick<MakeLibraryRepo, 'readGame' | 'writeGame'>, view: CameraView, tileSize?: number, heightRatio?: number | null): MakerActionResult {
  return guarded(() => {
    const { characterHeightRatio, ...current } = getGameMake(store)
    const ratio = heightRatio === undefined ? characterHeightRatio : heightRatio
    const file = parseGameMake({ ...current, version: 1, view, ...(tileSize === undefined ? {} : { tileSize }), ...(ratio == null ? {} : { characterHeightRatio: ratio }) })
    if (!file.ok) return file
    if (hasOddQuarterTileSize(file.value.view, file.value.tileSize ?? DEFAULT_TILE_SIZE)) {
      return refuse([{ field: 'tileSize', message: QUARTER_TILE_SIZE_MESSAGE }])
    }
    store.writeGame(file.value)
    return OK
  })
}

/** pose_ + 8 hex of the label (FNV-1a): the same label saves over its file, any other gets its own. */
function poseName(label: string): string {
  let h = 0x811c9dc5
  for (const ch of label) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 0x01000193) >>> 0
  return `pose_${h.toString(16).padStart(8, '0')}`
}

/** 내 자세, sorted by label. */
export function listPoses(store: Pick<MakeLibraryRepo, 'listPoses'>): PoseFile[] {
  return [...store.listPoses()].sort((a, b) => a.label.localeCompare(b.label))
}

/**
 * 내 자세로 저장: the pose's turns under a label, for skeletons of the same body. The same label and body replaces its
 * file; any other pose keeps its own (a hash that lands on another pose's name takes the next free `_<n>`).
 */
export function savePose(store: Pick<MakeLibraryRepo, 'listPoses' | 'writePose'>, pose: Omit<PoseFile, 'version' | 'name'>): MakerActionResult {
  return guarded(() => {
    const label = pose.label.trim()
    if (label === '' || label.length > 40) return refuse([{ field: 'label', message: '자세 이름을 1–40자로 적습니다.' }])
    const saved = store.listPoses()
    const same = saved.find((p) => p.label === label && p.body === pose.body)
    const base = poseName(`${pose.body}:${label}`)
    const taken = new Set(saved.filter((p) => p !== same).map((p) => p.name))
    let name = same?.name ?? base
    for (let n = 2; taken.has(name); n++) name = `${base}_${n}`
    const file = parsePose({ version: 1, name, label, body: pose.body, pose: pose.pose })
    if (!file.ok) return file
    store.writePose(file.value)
    return OK
  })
}

export function directionAttachmentProblem(
  store: Pick<MakeLibraryRepo, 'readGame'>, spec: CharacterSpecFile, manifest: ManifestFile
): string | null {
  if (spec.directions !== undefined) return '이미 방향 세트가 있습니다.'
  const { view } = getGameMake(store)
  if (view === 'side') return '옆모습 게임은 방향 세트를 쓰지 않습니다.'
  if (view === 'quarter' && wantsParts(spec)) return '쿼터뷰의 부위 캐릭터는 방향 세트를 붙일 수 없습니다.'
  if ((manifest.view ?? 'side') !== requestCamera(store, spec)) return '제작할 때와 게임 시점이 달라 방향 세트를 붙일 수 없습니다.'
  return null
}

export function attachDirections(store: Pick<MakeLibraryRepo, 'readGame'>, spec: CharacterSpecFile, manifest: ManifestFile) {
  const view = getGameMake(store).view
  if (view === 'side') throw new Error('옆모습 게임은 방향 세트를 쓰지 않습니다.')
  const next: CharacterSpecFile = { ...spec, directions: { set: view } }
  const side = sideOf(next)
  if (side === null) throw new Error('캐릭터 뼈대를 읽을 수 없습니다.')
  const tile = manifest.tileSize ?? requestTileSize(store)
  const quarter = view === 'quarter' ? quarterCharacterReference(next.skeleton, side, tile).geometry : undefined
  const request = buildRequests(next, side, [stepById('07-directions')], manifest.view ?? 'side', undefined, quarter)
  const draw = directionInfo(next)!.draw
  return {
    spec: next,
    request,
    prompts: Object.fromEntries(draw.map(id => [id, directionPrompt(next, id)])),
    references: draw.map(id => ({ path: `07-directions/ref-${id}.png`, figure: directionGuide(next, id, tile) })),
    scale: magnification(next.criteria.grid)
  }
}
