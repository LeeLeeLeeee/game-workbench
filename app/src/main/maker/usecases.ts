// Character maker use cases (architecture §2-1): one function per button. Read through MakeStore → call shared/maker →
// write through MakeStore. No electron, no node:fs, so the tests run these on an in-memory store.
import { PNG } from 'pngjs'
import {
  emptyDecisions,
  forSpec,
  isFixEdits,
  parseGameMake,
  parsePose,
  parsePreset,
  parseSpec,
  toSkeletonFile,
  type Criteria,
  type DecisionsFile,
  type FixEdits,
  type CharacterSpecFile,
  type ItemSettings,
  type ManifestFile,
  type PoseFile,
  type PresetFile,
  type SkeletonFile,
  type SpecFile,
  type SpecByKind,
  type StatusFile
} from '../../shared/maker/files'
import * as Job from '../../shared/maker/job'
import { fixProblem, jointKeys, readRigParts } from '../../shared/maker/review'
import { DEFAULT_GAME_MAKE, kindOf, type CameraView, type GameMakeFile, type ReadyAssetKind } from '../../shared/maker/kinds'
import { DIRECTIONS, buildManifest, buildRequests, directionRefFile, directionSide, magnification } from '../../shared/maker/requests'
import type { Problem, Result } from '../../shared/maker/result'
import { validateSkeleton, type Skeleton } from '../../shared/maker/skeleton3d'
import { CHAR_NAME, newSpec, replaceItem, replaceMaterial, replaceTileset, replaceMap, replaceProp, replaceSkeleton, sendProblems, setCriteria, sideOf, specFacts, type AssetSetup, type SpecStart } from '../../shared/maker/spec'
import { isPropFix, propCanvas, propFixProblem, propReference, type PropSettings } from '../../shared/maker/prop'
import { isMaterialFix, materialEdges, readMaterialOutput, type MaterialSettings } from '../../shared/maker/material'
import { isTilesetFix, readTilesetOutput, tileDimensions, tilesetReference, tilesetScale, type FinishedMaterial, type TilesetSettings } from '../../shared/maker/tileset'
import { isMapFix, mapFixProblem, readMapOutput, type MapAssets, type MapSettings, type MapTerrain } from '../../shared/maker/map'
import type { StepId } from '../../shared/maker/steps'
import { currentStage, makerStages, STAGE_STATES, STAGE_TIERS } from '../../shared/maker/stages'
import { referencePixels, type ReferenceFigure } from '../../shared/maker/stickFigure'
import { templateById } from '../../shared/maker/templates'
import type { MakeListRow, MakerActionResult, MakerRequestsView, MakerView, PaletteReadResult, PresetView, SpriteSheet } from '../../shared/types'

/**
 * Files under <game>/art/make/. Every read* returns null when the file is missing and throws an Error whose message is
 * shown as is (`status.json: 이 앱보다 새 형식입니다. …`) when it cannot be read. The agent's files are only read.
 */
export interface MakeStore {
  /** Character folders, sorted (never `_presets`). */
  listChars(): string[]
  readSpec(char: string): SpecFile | null
  writeSpec(char: string, spec: SpecFile): void
  /** sha256 of spec.json as written (manifest specSha256; the agent compares it before it starts). */
  specSha256(char: string): string
  /** skeleton.json and skeleton-ref.png, the stick figure magnified `scale` times. */
  writeSkeleton(char: string, skeleton: SkeletonFile, ref: ReferenceFigure, scale: number): void
  readManifest(char: string): ManifestFile | null
  /** markdown: file relative to the character folder (`requests/01-design.md`) → text. The manifest is written last. */
  writeRequests(char: string, manifest: ManifestFile, markdown: Record<string, string>): void
  /** 8방향 reference pictures: file relative to the character folder (`requests/directions/e.png`), magnified `scale` times. */
  writeDirectionRefs(char: string, refs: { file: string; ref: ReferenceFigure }[], scale: number): void
  readMaterialTile(char: string, tileSize: number): string | null
  writeTileReferences(char: string, refs: { file: string; image: string }[], scale: number): void
  readStatus(char: string): StatusFile | null
  /** Empty when missing. */
  readDecisions(char: string): DecisionsFile
  writeDecisions(char: string, file: DecisionsFile): void
  /** Presets of the right shape, sorted by name; a broken skeleton is listed too (listPresets shows why). */
  listPresets(): PresetFile[]
  writePreset(preset: PresetFile): void
  /** _game.json (the game's view); null when missing. */
  readGame(): GameMakeFile | null
  writeGame(file: GameMakeFile): void
  /** 내 자세 of the right shape (_presets/poses/), sorted by file name. */
  listPoses(): PoseFile[]
  writePose(pose: PoseFile): void
  /** A PNG under the character folder as a data URL; null when missing or outside the folder. */
  readImage(char: string, relPath: string): string | null
  /** A read-only JSON file inside the character folder; callers narrow its shape. */
  readJson(char: string, relPath: string): unknown
  /** 기준 › 팔레트 파일, relative to the game folder (makerReadPalette). */
  readPalette(file: string): PaletteReadResult
}

const OK: MakerActionResult = { ok: true }
const MISSING: Problem = { field: 'char', message: '없는 에셋입니다.' }
const LOCKED: Problem = { field: 'char', message: '에이전트가 시작한 뒤에는 뼈대와 기준을 바꿀 수 없습니다.' }
const TAKEN: Problem = { field: 'name', message: '이미 있는 이름입니다.' }
const STALE = '저장한 뒤 뼈대나 기준이 바뀌었습니다. 요청을 다시 저장하세요.'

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

function specOrNull(store: MakeStore, char: string): SpecFile | null {
  try {
    return store.readSpec(char)
  } catch {
    return null
  }
}

// ───────────────────────── 뼈대 · 기준 ─────────────────────────

export function createAsset(store: MakeStore, char: string, start: SpecStart, now: string): MakerActionResult {
  return guarded(() => {
    if (store.listChars().includes(char)) return refuse([{ ...TAKEN, field: 'char' }])
    const game = getGameMake(store)
    const snapshot = 'kind' in start && start.kind === 'map'
      ? { ...start, map: { ...start.map, tileSize: game.tileSize ?? 16, view: game.view } }
      : 'kind' in start && start.kind === 'tileset'
      ? { ...start, tileset: { ...start.tileset, tileSize: game.tileSize ?? 16, view: game.view } }
      : 'kind' in start && start.kind === 'material'
      ? { ...start, material: { ...start.material, tileSize: game.tileSize ?? 16, view: game.view } }
      : 'kind' in start && start.kind === 'prop' ? { ...start, prop: { ...start.prop, view: game.view } } : start
    const spec = newSpec(char, snapshot, now, store.listPresets())
    if (!spec.ok) return spec
    const ready = tilesetPalette(store, spec.value)
    if (!ready.ok) return ready
    store.writeSpec(char, ready.value)
    return OK
  })
}

export const createCharacter = createAsset

/**
 * Both 기준 saves. Refused once status.json exists: a rule across spec and job, so the use case keeps it (§1-4). The
 * input came over IPC, so it is parsed as part of spec.json first, then changed, and the result must read back too.
 */
function saveSpec(
  store: MakeStore,
  char: string,
  input: Pick<CharacterSpecFile, 'skeleton'> | Pick<SpecFile, 'criteria'> | { item: ItemSettings } | { prop: PropSettings } | { material: MaterialSettings } | { tileset: TilesetSettings } | { map: MapSettings },
  change: (spec: SpecFile, checked: SpecFile) => Result<SpecFile>
): MakerActionResult {
  return guarded(() => {
    const spec = store.readSpec(char)
    if (spec === null) return refuse([MISSING])
    if (store.readStatus(char) !== null) return refuse([{ ...LOCKED, message: specFacts(spec).lockedMessage }])
    const checked = parseSpec({ ...spec, ...input })
    if (!checked.ok) return checked
    const next = change(spec, checked.value)
    if (!next.ok) return next
    const file = parseSpec(next.value)
    if (!file.ok) return file
    store.writeSpec(char, file.value)
    return OK
  })
}

export function saveSkeleton(store: MakeStore, char: string, skeleton: Skeleton): MakerActionResult {
  return saveSetup(store, char, { kind: 'character', skeleton })
}

export function saveItem(store: MakeStore, char: string, item: ItemSettings): MakerActionResult {
  return saveSetup(store, char, { kind: 'item', item })
}

const SETUP_SAVERS: { [K in ReadyAssetKind]: (spec: SpecByKind[K], checked: SpecByKind[K]) => Result<SpecByKind[K]> } = {
  character: (spec, checked) => replaceSkeleton(spec, checked.skeleton),
  item: (spec, checked) => replaceItem(spec, checked.item),
  prop: (spec, checked) => replaceProp(spec, checked.prop),
  material: (spec, checked) => replaceMaterial(spec, checked.material),
  tileset: (spec, checked) => replaceTileset(spec, checked.tileset),
  map: (spec, checked) => replaceMap(spec, checked.map)
}

export function saveSetup(store: MakeStore, char: string, setup: AssetSetup): MakerActionResult {
  const { kind, ...input } = setup
  return saveSpec(store, char, input, (spec, checked) => {
    if (kindOf(spec) !== kind) return refuse([{ field: 'kind', message: '이 에셋의 설정이 아닙니다.' }])
    // Both specs were parsed with this asset's kind above.
    const change = SETUP_SAVERS[kind] as (spec: SpecFile, checked: SpecFile) => Result<SpecFile>
    const next = change(spec, checked)
    return next.ok ? tilesetPalette(store, next.value) : next
  })
}

export function saveCriteria(store: MakeStore, char: string, criteria: Criteria): MakerActionResult {
  return saveSpec(store, char, { criteria }, (spec, checked) => {
    if (checked.kind === 'map') return tilesetPalette(store, checked)
    return setCriteria(spec, checked.criteria)
  })
}

/** Finished materials only: an approved last step, matching metadata, and a readable first tile. */
export function listFinishedMaterials(store: MakeStore): FinishedMaterial[] {
  return store.listChars().flatMap((name) => {
    try {
      const spec = store.readSpec(name)
      if (spec?.kind !== 'material' || store.readStatus(name)?.steps['05-material']?.state !== 'done') return []
      if (!readMaterialOutput(store.readJson(name, 'material.json'), spec.material)) return []
      const image = store.readMaterialTile(name, spec.material.tileSize)
      if (!image || spec.criteria.palette.colors.length < 2) return []
      return [{ name, tileSize: spec.material.tileSize, colors: spec.criteria.palette.colors, image }]
    } catch { return [] }
  })
}

/** The same pure tiles and opaque-pixel means used by map.py, including rounding ties to even. */
function mapPureTiles(store: MakeStore, name: string, settings: TilesetSettings): { terrain: MapTerrain; tile: PNG }[] {
  const read = (file: string): PNG => {
    const image = store.readImage(name, file)
    if (!image) throw new Error(`${name}을 다시 완성한 뒤 다시 요청하세요.`)
    return PNG.sync.read(Buffer.from(image.split(',')[1], 'base64'))
  }
  const atlas = read('tiles.png')
  const [w, h] = tileDimensions(settings)
  return (['upper', 'lower'] as const).map((part) => {
    const index = part === 'upper' ? settings.layout - 1 : 0
    const tile = new PNG({ width: w, height: h })
    const source = part === 'lower' && settings.layout === 47 ? read('lower.png') : atlas
    PNG.bitblt(source, tile, source === atlas ? index % 8 * w : 0, source === atlas ? Math.floor(index / 8) * h : 0, w, h, 0, 0)
    const sums = [0, 0, 0]
    let count = 0
    for (let i = 0; i < tile.data.length; i += 4) {
      if (tile.data[i + 3] !== 255) continue
      for (let c = 0; c < 3; c++) sums[c] += tile.data[i + c]
      count++
    }
    if (!count) throw new Error(`${name}의 재질 색을 읽을 수 없습니다.`)
    const color = '#' + sums.map((sum) => {
      const mean = sum / count, low = Math.floor(mean)
      const value = mean - low === 0.5 ? low + low % 2 : Math.round(mean)
      return value.toString(16).padStart(2, '0')
    }).join('')
    const choice = settings[part]
    const label = choice.source === 'asset' ? choice.name : choice.description.trim()
    return { tile, terrain: { id: `${choice.source === 'asset' ? 'asset' : 'words'}:${label}`, name: label, color } }
  })
}

/** Same-game, approved resources only; metadata and images must still be readable. */
export function listMapAssets(store: MakeStore): MapAssets {
  const result: MapAssets = { tilesets: [], props: [] }
  const imageMatches = (name: string, file: string, size: readonly number[]): boolean => {
    const image = store.readImage(name, file)
    if (!image) return false
    const png = PNG.sync.read(Buffer.from(image.split(',')[1], 'base64'))
    return png.width === size[0] && png.height === size[1]
  }
  for (const name of store.listChars()) {
    try {
      const spec = store.readSpec(name)
      if (!spec) continue
      const steps = store.readStatus(name)?.steps
      if (spec.kind === 'tileset' && steps?.['05-tileset']?.state === 'done' && readTilesetOutput(store.readJson(name, 'tileset.json'), spec.tileset)) {
        const [w, h] = tileDimensions(spec.tileset)
        if (!imageMatches(name, 'tiles.png', [w * 8, Math.ceil(spec.tileset.layout / 8) * h]) || (spec.tileset.layout === 47 && !imageMatches(name, 'lower.png', [w, h]))) continue
        const describe = (key: 'upper' | 'lower'): string => {
          const choice = spec.tileset[key]
          return choice.source === 'words' ? choice.description : store.readSpec(choice.name)?.criteria.description || choice.name
        }
        result.tilesets.push({ name, settings: spec.tileset, description: spec.criteria.description, upperDescription: describe('upper'), lowerDescription: describe('lower'), terrains: mapPureTiles(store, name, spec.tileset).map((t) => t.terrain) })
      }
      if (spec.kind !== 'prop' || steps?.['05-prop']?.state !== 'done' || !imageMatches(name, `${name}.png`, propCanvas(spec.prop))) continue
      const data = store.readJson(name, 'prop.json')
      if (typeof data !== 'object' || data === null || !('anchor' in data) || !('collision' in data) || !('tileSize' in data) || data.tileSize !== spec.prop.tileSize || !('footprint' in data) || !Array.isArray(data.footprint) || data.footprint.join() !== spec.prop.footprint.join()) continue
      const placement = { anchor: data.anchor, collision: data.collision }
      if (!isPropFix(placement) || propFixProblem(spec.prop, placement)) continue
      result.props.push({ name, description: spec.criteria.description, tileSize: spec.prop.tileSize, view: spec.prop.view ?? 'side' })
    } catch { /* Broken resources cannot be selected. */ }
  }
  return result
}

function mapProblems(store: MakeStore, spec: SpecFile): Problem[] {
  if (spec.kind !== 'map') return []
  const assets = listMapAssets(store)
  const s = spec.map
  const missing = [...s.tilesets.filter((name) => !assets.tilesets.some((a) => a.name === name && a.settings.tileSize === s.tileSize && a.settings.view === s.view)),
    ...s.props.filter((name) => !assets.props.some((a) => a.name === name && a.tileSize === s.tileSize && a.view === s.view))]
  return missing.map((name) => ({ field: 'map', message: store.listChars().includes(name)
    ? `${name}을 다시 완성한 뒤 다시 요청하세요.`
    : `${name}이 없어 이 맵을 이어 만들 수 없습니다. 같은 이름으로 다시 만들어 완성하거나 새 맵을 만드세요.` }))
}

function tilesetProblems(store: MakeStore, spec: SpecFile): Problem[] {
  if (spec.kind !== 'tileset') return []
  const materials = listFinishedMaterials(store)
  return [spec.tileset.upper, spec.tileset.lower].flatMap((choice): Problem[] => {
    if (choice.source !== 'asset') return []
    const found = materials.find((m) => m.name === choice.name && m.tileSize === spec.tileset.tileSize)
    if (!found) return [{ field: 'tileset', message: `${choice.name} 재질이 다시 제작 중이거나 삭제되었거나 크기가 다릅니다. 완성한 같은 크기의 재질을 다시 고르거나 말로 설명으로 바꿔 주세요.` }]
    return found.colors.every((color) => spec.criteria.palette.colors.includes(color)) ? [] : [{ field: 'criteria.palette', message: '고른 재질의 색을 팔레트에 포함하세요.' }]
  })
}

function tilesetPalette(store: MakeStore, spec: SpecFile): Result<SpecFile> {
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
function sendBlockers(store: MakeStore, spec: SpecFile): Problem[] {
  const problems = [...sendProblems(spec), ...tilesetProblems(store, spec), ...mapProblems(store, spec)]
  const file = spec.criteria.palette.file
  const read = file === null ? null : store.readPalette(file)
  if (read === null || read.ok) return problems
  return [...problems, { field: 'criteria.palette.file', message: `팔레트 파일(${file}): ${read.message} 경로를 고치거나 비웁니다.` }]
}

/** The request markdown from the saved spec; nothing is written. */
export function previewRequests(store: MakeStore, char: string): MakerRequestsView | null {
  const spec = specOrNull(store, char)
  if (spec === null) return null
  return { requests: buildRequests(spec, specFacts(spec).side, undefined, requestCamera(store, spec), spec.kind === 'map' ? listMapAssets(store) : undefined), problems: sendBlockers(store, spec) }
}

const requestCamera = (store: MakeStore, spec: SpecFile): CameraView => {
  if (spec.kind === 'prop' && spec.prop.view) return spec.prop.view
  if (spec.kind === 'tileset') return spec.tileset.view
  if (spec.kind === 'map') return spec.map.view
  if (spec.kind === 'material' && spec.material.view) return spec.material.view
  return getGameMake(store).view
}

const REQUEST_REFERENCES: { [K in ReadyAssetKind]: (spec: SpecByKind[K]) => (store: MakeStore) => () => void } = {
  character: (spec) => (store) => {
    const side = sideOf(spec)
    const scale = magnification(spec.criteria.grid)
    store.writeSkeleton(spec.char, toSkeletonFile(spec.char, side), referencePixels(side), scale)
    return () => store.writeDirectionRefs(spec.char, DIRECTIONS.map((d) => ({ file: directionRefFile(d.id), ref: referencePixels(directionSide(spec, d)) })), scale)
  },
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

/** 요청 저장: decisions.json and requests/. Character requests also write skeleton and direction references. Never status.json. */
export function sendToAgent(store: MakeStore, char: string, now: string): MakerActionResult {
  return guarded(() => {
    const saved = store.readSpec(char)
    if (saved === null) return refuse([MISSING])
    if (store.readStatus(char) !== null) return refuse([{ ...LOCKED, message: specFacts(saved).lockedMessage }])
    const ready = saved.kind === 'map' ? tilesetPalette(store, saved) : { ok: true as const, value: saved }
    if (!ready.ok) return ready
    const spec = ready.value
    const problems = sendBlockers(store, spec)
    if (problems.length > 0) return refuse(problems)
    const camera = requestCamera(store, spec)
    const set = buildRequests(spec, specFacts(spec).side, undefined, camera, spec.kind === 'map' ? listMapAssets(store) : undefined)
    const writeDirections = forSpec(spec, REQUEST_REFERENCES)(store)
    // The manifest is written last (writeRequests): the agent never sees requests without their pictures.
    // The agent reads decisions.json too; write it so it exists from the first /make.
    if (spec.kind === 'map') store.writeSpec(char, spec)
    store.writeDecisions(char, store.readDecisions(char))
    writeDirections()
    const markdown = Object.fromEntries([...set.steps.map((s) => [s.file, s.markdown]), ...(set.directions === null ? [] : [[set.directions.file, set.directions.markdown]])])
    store.writeRequests(char, buildManifest(set, now, store.specSha256(char), CAMERA_REQUESTS[kindOf(spec)] ? camera : undefined), markdown)
    return OK
  })
}

const CAMERA_REQUESTS: Record<ReadyAssetKind, boolean> = { character: false, item: true, prop: true, material: true, tileset: true, map: true }

// ───────────────────────── 진행 ─────────────────────────

export function readProgress(store: MakeStore, char: string, now: string): Job.MakeJob {
  return Job.mergeJob(store.readManifest(char), store.readStatus(char), store.readDecisions(char), now, store.readSpec(char) ?? 'character')
}

/** Appends the decision `make` returns to decisions.json. status.json stays the agent's. */
function decide(store: MakeStore, char: string, now: string, make: (job: Job.MakeJob) => Result<DecisionsFile>): MakerActionResult {
  return guarded(() => {
    if (store.readSpec(char) === null) return refuse([MISSING])
    const next = make(readProgress(store, char, now))
    if (!next.ok) return next
    store.writeDecisions(char, next.value)
    return OK
  })
}

export function confirmGate(store: MakeStore, char: string, step: StepId, now: string, reason = ''): MakerActionResult {
  return decide(store, char, now, (job) => Job.confirmGate(job, step, now, reason))
}

export function requestRedo(store: MakeStore, char: string, step: StepId, reason: string, now: string): MakerActionResult {
  return decide(store, char, now, (job) => Job.requestRedo(job, step, reason, now))
}

export function requestFix(store: MakeStore, char: string, step: StepId, edits: FixEdits, reason: string, now: string): MakerActionResult {
  return decide(store, char, now, (job) => {
    if (!isFixEdits(step, edits)) return { ok: false, problems: [{ field: 'edits', message: '고칠 위치를 먼저 표시하세요.' }] }
    const spec = store.readSpec(char)
    if (spec === null) return { ok: false, problems: [MISSING] }
    const problem = forSpec(spec, FIX_PROBLEMS)(store, edits)
    if (problem !== null) return { ok: false, problems: [{ field: 'edits', message: problem }] }
    return Job.requestFix(job, step, edits, reason, now)
  })
}

const FIX_PROBLEMS: { [K in ReadyAssetKind]: (spec: SpecByKind[K]) => (store: MakeStore, edits: FixEdits) => string | null } = {
  character: (spec) => (store, edits) => {
    if (!('joints' in edits) && !('cells' in edits)) return '캐릭터의 수정 위치가 아닙니다.'
    const sk = sideOf(spec)
    return fixProblem(edits, sk.canvas, jointKeys(sk), readRigParts(store.readJson(spec.char, '06-parts/rig.json')) ?? [])
  },
  item: (spec) => (_store, edits) => {
    if (!spec.item.held || !('grip' in edits)) return '손에 드는 아이템만 잡는 점을 고칠 수 있습니다.'
    return edits.grip.every((n) => n >= 0 && n < spec.item.size) ? null : '잡는 점을 그림 안에 놓아 주세요.'
  },
  prop: (spec) => (_store, edits) => isPropFix(edits) ? propFixProblem(spec.prop, edits) : '프롭의 기준점과 영역을 표시하세요.',
  material: (spec) => (_store, edits) => isMaterialFix(edits) && edits.edges.every((edge) => materialEdges(spec.material.repeat).includes(edge)) ? null : '반복 방향에 맞는 이음새를 표시하세요.',
  map: (spec) => (store, edits) => isMapFix(edits) ? mapFixProblem(spec.map, readMapOutput(store.readJson(spec.char, 'map.json'), spec.map), edits) : '맵의 칸이나 프롭을 표시하세요.',
  tileset: (spec) => (_store, edits) => isTilesetFix(edits) && edits.tiles.every((i) => i >= (spec.tileset.layout === 47 ? -1 : 0) && i < spec.tileset.layout) ? null : '그림 안의 타일을 표시하세요.'
}

export function pickCandidate(store: MakeStore, char: string, step: StepId, choice: string, now: string): MakerActionResult {
  return decide(store, char, now, (job) => Job.pickCandidate(job, step, choice, now))
}

/** The detail pane; null when the character has no readable spec.json. */
export function getMake(store: MakeStore, char: string, now: string): Omit<MakerView, 'runCommands'> | null {
  const spec = specOrNull(store, char)
  if (spec === null) return null
  let job: Job.MakeJob
  let fileProblem: string | null = null
  let stale = false
  try {
    job = readProgress(store, char, now)
    const manifest = store.readManifest(char)
    const cameraChanged = CAMERA_REQUESTS[kindOf(spec)] && (manifest?.view ?? 'side') !== requestCamera(store, spec)
    stale = job.sent && !job.started && job.broken === null && (manifest?.specSha256 !== store.specSha256(char) || cameraChanged)
    if (stale) job = { ...job, hint: cameraChanged ? '시점이 바뀌었습니다. 요청을 다시 저장하세요.' : specFacts(spec).staleHint }
  } catch (e) {
    fileProblem = messageOf(e)
    job = Job.mergeJob(null, null, emptyDecisions(char), now, spec)
  }
  return {
    char,
    dir: `art/make/${char}`,
    spec,
    skeleton: specFacts(spec).side,
    locked: job.started || fileProblem !== null,
    stale,
    sendProblems: sendBlockers(store, spec),
    command: Job.makeCommand(char),
    job,
    fileProblem
  }
}

function rowStatus({ job, fileProblem, stale }: Pick<MakerView, 'job' | 'fileProblem' | 'stale'>, now: string): Pick<MakeListRow, 'badge' | 'sub' | 'state'> {
  const odd = fileProblem ?? job.broken
  if (odd !== null) return { state: 'attention', badge: { text: '기록 이상', tier: 'attention' }, sub: '제작 화면에서 자세히를 확인하세요' }
  if (!job.sent) return { state: 'draft', badge: { text: '저장 전', tier: 'notyet' }, sub: '기준을 정하는 중' }
  if (stale) return { state: 'attention', badge: { text: '기준 바뀜', tier: 'attention' }, sub: '요청을 다시 저장하세요' }
  const stage = currentStage(makerStages(job, now))
  const text = STAGE_STATES[stage.state]
  const state = stage.state === 'review' ? 'review' : stage.state === 'done' ? 'ready' : ['failed', 'stale'].includes(stage.state) ? 'attention' : 'active'
  return { state, badge: { text, tier: STAGE_TIERS[stage.state] }, sub: `${stage.label} · ${text}` }
}

/** Prefer the latest actual result over a design sheet; send at most 64×64 pixels over IPC. */
function makeThumbnail(store: MakeStore, char: string, job: Job.MakeJob): SpriteSheet | null {
  const files = job.steps.slice().reverse().flatMap((step) => [...step.outputs.map((output) => output.file), ...step.candidates])
  for (const file of files) {
    if (!file.endsWith('.png') || file.includes('/review/')) continue
    const image = readImage(store, char, file)
    if (image === null) continue
    try {
      const source = PNG.sync.read(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'))
      const scale = Math.min(1, 64 / Math.max(source.width, source.height))
      const width = Math.max(1, Math.round(source.width * scale))
      const height = Math.max(1, Math.round(source.height * scale))
      const thumb = new PNG({ width, height })
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const from = (Math.floor(y / scale) * source.width + Math.floor(x / scale)) * 4
          source.data.copy(thumb.data, (y * width + x) * 4, from, from + 4)
        }
      }
      return { image: `data:image/png;base64,${PNG.sync.write(thumb).toString('base64')}`, sheetWidth: width, sheetHeight: height, frameWidth: width, frameHeight: height, frameCount: 1 }
    } catch {
      // A missing or partially written result must not hide the asset or its earlier thumbnail.
      continue
    }
  }
  return null
}

/** Folders without a readable spec.json are left out. */
export function listMakes(store: MakeStore, now: string): MakeListRow[] {
  return store.listChars().flatMap((char) => {
    const view = getMake(store, char, now)
    if (view === null) return []
    const label = specFacts(view.spec).listLabel
    return [{ char, kind: kindOf(view.spec), templateLabel: label, ...rowStatus(view, now), thumb: makeThumbnail(store, char, view.job) }]
  })
}

export function readImage(store: MakeStore, char: string, relPath: string): string | null {
  try {
    return store.readImage(char, relPath)
  } catch {
    return null
  }
}

export function readJson(store: MakeStore, char: string, relPath: string): unknown {
  try {
    return store.readJson(char, relPath)
  } catch {
    return null
  }
}

// ───────────────────────── 내 뼈대 ─────────────────────────

/** Saved skeleton cards with their broken problems (a broken one cannot be picked). */
export function listPresets(store: MakeStore): PresetView[] {
  return store.listPresets().map((p) => ({
    name: p.name,
    label: p.label,
    body: p.skeleton.body,
    skeleton: p.skeleton,
    problems: validateSkeleton(p.skeleton).broken
  }))
}

/** 뼈대로 저장. */
export function savePreset(store: MakeStore, preset: Omit<PresetFile, 'version'>): MakerActionResult {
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
export function getGameMake(store: MakeStore): GameMakeFile {
  return store.readGame() ?? DEFAULT_GAME_MAKE
}

/** 이 게임의 시점. */
export function saveGameMake(store: MakeStore, view: CameraView, tileSize?: number): MakerActionResult {
  return guarded(() => {
    const file = parseGameMake({ ...getGameMake(store), version: 1, view, ...(tileSize === undefined ? {} : { tileSize }) })
    if (!file.ok) return file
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
export function listPoses(store: MakeStore): PoseFile[] {
  return [...store.listPoses()].sort((a, b) => a.label.localeCompare(b.label))
}

/**
 * 내 자세로 저장: the pose's turns under a label, for skeletons of the same body. The same label and body replaces its
 * file; any other pose keeps its own (a hash that lands on another pose's name takes the next free `_<n>`).
 */
export function savePose(store: MakeStore, pose: Omit<PoseFile, 'version' | 'name'>): MakerActionResult {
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
