import { isMarkupRef, type MarkupRef } from './markupRef'
import { isWallSettings, type WallSettings } from './wall'
// File contract under <game>/art/make/ (architecture §4). Each file has one writer; the agent's tools read the same
// shapes (fixtures in tests/unit/fixtures/maker). parse* take what JSON.parse returned and give the shape or Problems.
import { WEAPON_POSES, type WeaponPose } from '../weapon'
import { isRecord } from '../validators'
import { ART_STYLE_AXES, ART_STYLE_AXIS_IDS, ART_STYLE_IDS, type ArtStyleAxis, type ArtStyleId, type ArtStyleOverrides } from './artStyles'
import type { IkChain, Point, SideBone, SideRest, SideSkeleton, Slot } from './projection'
import { fail, ok, type Problem, type Result } from './result'
import {
  BODY_KINDS,
  BONE_GROUPS,
  BONE_NAME,
  BONE_SIDES,
  validateSkeleton,
  withBoneDefaults,
  type BodyKind,
  type BoneGroup,
  type BoneSide,
  type Pose,
  type Skeleton,
  type StoredBone,
  type StoredSkeleton
} from './skeleton3d'
import { CAMERA_VIEW_IDS, DEFAULT_TILE_SIZE, ITEM_SIZES, characterHeightProblem, isReadyAssetKind, kindOf, validCharacterHeightRatio, validHumanHeight, validTileSize, type CameraView, type GameMakeFile, type ItemSize, type ReadyAssetKind } from './kinds'
import { isPropFix, isPropSettings, type PropFix, type PropSettings } from './prop'
import { isMaterialFix, isMaterialSettings, type MaterialFix, type MaterialSettings } from './material'
import { isTilesetFix, isTilesetSettings, type TilesetFix, type TilesetSettings } from './tileset'
import { isMapFix, isMapSettings, isRoomSize, type MapFix, type MapSettings } from './map'
import { isRoomDoodleAttachment, isRoomDoodleRef, type RoomDoodleAttachment, type RoomDoodleRef } from './roomDoodle'
import { ALL_STEP_IDS, FAILURE_CAUSES, OLD_REQUEST, OLD_SPLIT_STEP, SUPPORTED_STEP_ORDERS, STEP_STATES, stepById, type FailureCause, type FixType, type StepId, type StepState } from './steps'
import type { QuarterCharacterGeometry } from './stickFigure'
import { TEMPLATE_IDS } from './templates'
import { roundHalfUp, type Quat, type Vec3 } from './vec3'

export type Light = 'top-left' | 'top' | 'top-right'
export type Outline = 'darkest' | 'hue-dark' | 'none'
export const LIGHTS: readonly Light[] = ['top-left', 'top', 'top-right']
export const OUTLINES: readonly Outline[] = ['darkest', 'hue-dark', 'none']
/** 보는 방향 of a character's 01 design: 옆모습 or 3/4. */
export type CharacterCameraView = 'side' | 'front' | 'three-quarter'
export const CHARACTER_VIEWS: readonly CharacterCameraView[] = ['side', 'front', 'three-quarter']

/** A detail that must survive every step, with the request palette colour it is drawn in (null = none chosen). */
export interface MustKeep {
  text: string
  color: string | null
}

/** What the user decides on the 기준 screen. */
export interface Criteria {
  /** Logical pixel cells written into the image_gen prompt. Default = the skeleton canvas. */
  grid: { cols: number; rows: number }
  /** file: .gpl relative to the game folder; colors: the actual colours, lowercase `#rrggbb`. */
  palette: { file: string | null; colors: string[]; fromDesign?: boolean }
  light: Light
  outline: Outline
  /** Optional for existing version-1 specs. null = no added style concept. */
  artStyle?: ArtStyleId | null
  /** Legacy values retained when reading old specs; no longer used in generation requests. */
  artStyleOverrides?: ArtStyleOverrides
  description: string
  /** '오른손 녹슨 칼', … */
  equipment: string[]
  /** Details that must survive every step. Old files list plain strings: they are read as `{ text, color: null }`. */
  mustKeep: MustKeep[]
}

/** A 기준 change: only the fields given, and in grid only the side given, go over the saved 기준 (saveCriteria). */
export type CriteriaPatch = Partial<Omit<Criteria, 'grid'>> & { grid?: Partial<Criteria['grid']> }

export function patchCriteria(base: Criteria, patch: CriteriaPatch): Criteria {
  return { ...base, ...patch, grid: { ...base.grid, ...patch.grid } }
}

/** spec.json — app only. */
interface SpecBase {
  version: 1
  char: string
  /** ISO. */
  createdAt: string
  criteria: Criteria
  /**
   * 그림체 참고: a registered asset of the same game (its folder name). 요청 저장 copies its confirmed picture to
   * `style-ref.png`, which the 01 prompt names as a style-only reference. Missing or null = none.
   */
  styleRef?: string | null
}

export const DIRECTION_SETS = ['top-down', 'quarter'] as const
export interface DirectionOptions { set: typeof DIRECTION_SETS[number] }

export interface CharacterSpecFile extends SpecBase {
  /** Missing on old character files. New files always write it. */
  kind?: 'character'
  skeleton: Skeleton
  /**
   * 부위로 움직일 캐릭터: true lists 05-joints and 06-parts in the request; false finishes and registers once the pixel
   * picture (04-touch) is confirmed. Missing (files from before it) = true.
   */
  parts?: boolean
  /** The requested leg count for pixel checks. Empty uses the skeleton. */
  legCount?: number | null
  agyCandidates?: boolean
  /** 보는 방향 of the 01 design. Missing (files from before it) = side; a character with parts is always drawn from the side. */
  view?: CharacterCameraView
  weapon?: WeaponMode
  directions?: DirectionOptions
  sketchSha256?: string
}

/** The request options outside 기준 that the UI sets (spec.json top level); a field left out keeps its saved value. */
export const WEAPON_MODES = ['none', 'part', 'item'] as const
export type WeaponMode = typeof WEAPON_MODES[number]

export interface SpecOptions {
  weapon?: WeaponMode
  /** Characters only. */
  parts?: boolean
  /** Characters only. Null uses the skeleton. */
  legCount?: number | null
  /** Characters only. */
  agyCandidates?: boolean
  /** Characters only. */
  view?: CharacterCameraView
  directions?: DirectionOptions | null
  styleRef?: string | null
  /** Character drafts only. A PNG data URL; null clears it. */
  sketch?: string | null
}

export interface ItemSettings {
  size: ItemSize
  held: boolean
  madeFor?: string
}

export interface ItemSpecFile extends SpecBase {
  kind: 'item'
  item: ItemSettings
}

export interface WallSpecFile extends SpecBase {
  kind: 'wall'
  wall: WallSettings
}

export interface SpecByKind {
  character: CharacterSpecFile
  item: ItemSpecFile
  prop: PropSpecFile
  material: MaterialSpecFile
  tileset: TilesetSpecFile
  wall: WallSpecFile
  map: MapSpecFile
}
export interface PropSpecFile extends SpecBase {
  kind: 'prop'
  prop: PropSettings
}
export interface MaterialSpecFile extends SpecBase {
  kind: 'material'
  material: MaterialSettings
}
export interface TilesetSpecFile extends SpecBase {
  kind: 'tileset'
  tileset: TilesetSettings
}
export interface MapSpecFile extends SpecBase {
  kind: 'map'
  map: MapSettings
  roomDoodle?: RoomDoodleRef
}
export type SpecFile = SpecByKind[ReadyAssetKind]

/** The lookup and argument share the same kind; legacy specs select the character entry. */
export function forSpec<T>(spec: SpecFile, handlers: { [K in ReadyAssetKind]: (spec: SpecByKind[K]) => T }): T {
  const handle = handlers[kindOf(spec)] as (spec: SpecFile) => T
  return handle(spec)
}

/**
 * A skeleton.json bone: rig.json's {name, parent, pivot}, plus its flesh, the part its pixels join, and its side and group
 * so the tools need not guess them from the name. Files written before side and group are still read (both left out).
 */
export interface SkeletonFileBone extends Pick<SideBone, 'name' | 'parent' | 'pivot' | 'part'> {
  /** Flesh half-thickness, whole px. */
  radius: number
  side?: BoneSide
  group?: BoneGroup
}

/**
 * skeleton.json — app only, the side view (projectSide) as sent. bones / ik / slots keep the keys and meaning of rig2d.py's
 * rig.json and add their own (radius, part, slot bones); rest is the unposed view 05's stand preview turns to.
 */
export interface SkeletonFile {
  version: 1
  char: string
  body: BodyKind
  /** [w, h]. */
  canvas: Point
  ground_y: number
  /** Top joint above the ground, px: the height the 01 prompt asks for and 02 checks. */
  height: number
  /** Parents first; pivot = the joint pixel in the reference (assembly) pose. A girdle may sit on its parent's pixel. */
  bones: SkeletonFileBone[]
  ik: Record<string, IkChain>
  /** One per part, back to front; the 05 step names the parts after these and cuts each from its `bones`. */
  slots: Slot[]
  rest: SideRest
  quarter?: QuarterCharacterGeometry
}

export interface ManifestStep {
  id: StepId
  file: string
  gate: boolean
  outDir: string
}

/** requests/manifest.json — app only. The agent reads it first. */
export interface ManifestFile {
  version: 1
  char: string
  createdAt: string
  /** sha256 of spec.json as sent. */
  specSha256: string
  sketchRefSha256?: string
  roomDoodleEditable?: boolean
  roomDoodleDraft?: RoomDoodleRef
  roomDoodle?: RoomDoodleAttachment
  /** The camera used for this request; absent on old requests. */
  view?: CameraView
  tileSize?: number
  weaponTargetLength?: number
  steps: ManifestStep[]
}

export type DecisionKind = 'confirm' | 'redo' | 'pick' | 'fix'
/**
 * A joint added or removed on the 관절 stage (2026-11-18), in picture pixels. The app applies them in order to the side view
 * and rewrites skeleton.json (spec.json stays as sent); an added joint is its own part.
 */
/** 관절 stage joint edits. join (2026-11-18): the part of bone `name` joins part `into` (null = the bone gets its own part again). */
export type BoneOp = { op: 'add'; name: string; parent: string; pivot: Point; end: Point } | { op: 'remove'; name: string }
  | { op: 'join'; name: string; into: string | null }
/** 부위 고치기 (2026-11-18): cells handed to one part; several parts go in one fix. */
/** A move names its destination. For an erasure, part is the layer covering the selected crumbs. */
export interface PartMove {
  part: string
  cells: Point[]
  eraseHidden?: true
  clearHidden?: { part: string; cells: Point[] }[]
}
export type FixEdits = { joints: Record<string, Point>; bones?: BoneOp[] } | { cells: Point[]; part: string } | { moves: PartMove[] } | { grip: Point } | { poses: Partial<Record<WeaponPose, Point>> } | PropFix | MaterialFix | TilesetFix | MapFix

export interface Decision {
  /** 'd1', 'd2' … */
  id: string
  step: StepId
  kind: DecisionKind
  /** Required for redo and for a pick that accepts a visual exclusion. */
  reason: string | null
  /** pick: the chosen candidate, relative to the character folder. */
  choice: string | null
  fromRejected?: true
  at: string
  /** fix only; logical pixel coordinates. Missing on old decisions. */
  edits?: FixEdits
  /**
   * redo of the first step only (2026-11-22): the user changed the skeleton after the start. The app saved spec.json,
   * skeleton.json and the requests again; status.py takes the new requests (manifest) for this decision while its
   * specSha256 is the manifest's, and the redo starts again from the design. Joint edits before it no longer apply.
   */
  skeletonChange?: { specSha256: string }
  roomDoodleManifestSha256?: string
  discardPlacement?: boolean
  resumeTouch?: boolean
  markup?: MarkupRef
}

/** decisions.json — app only, append only. */
export interface DecisionsFile {
  version: 1
  char: string
  decisions: Decision[]
}

export interface StepOutput {
  /** Relative to the character folder. */
  file: string
  label: string
}

export interface StepCheck {
  id: string
  ok: boolean
  detail: string
  /** New quality checks only. Old false checks remain review notes. */
  severity?: 'pass' | 'warning' | 'fail'
  /** 01's checks: the candidate it checked, relative to the asset folder (U-format). */
  candidate?: string
  /** Where a failure is, when the check can point at it (U-format): a tileset's tiles and colours. Old checks have none. */
  issues?: CheckIssue[]
  /** Top-left pixel coordinates reported by the 04 quality checks. */
  cells?: Point[]
  /** Number of locations before the 04 quality check caps the coordinate list. */
  cellCount?: number
  /** Number of remaining flaws in a pose or direction check. */
  count?: number
}

/** One place a check failed on (docs/design/app-update/notes/U-format.md). */
export interface CheckIssue {
  /** From 0; -1 is a 47-tile set's separate lower tile. */
  tile: number
  /** `#rrggbb` of the pixels it judged; missing when only the tile is known. */
  color?: string
  /** The material the check read that colour as; missing for unclassified colours and alpha checks. */
  material?: 'upper' | 'lower'
}

export interface StepRecord {
  state: StepState
  /** From 1; +1 per redo. */
  attempt: number
  failureCount?: number
  startedAt: string | null
  endedAt: string | null
  /** The app appended this step to a completed, registered job. */
  attached?: boolean
  /** Decision ids this step processed. */
  handled: string[]
  outputs: StepOutput[]
  /** Files to pick from (01). */
  candidates: string[]
  checks: StepCheck[]
  /** Why it failed, or what to tell the user. */
  message: string | null
  /** The input files the step finished from, relative to the character folder → sha256; /make stops when one changed. */
  inputs?: Record<string, string>
  workPngSha256?: Record<string, string>
  tileTransformDecision?: string
  /** A failed step's kind of failure; missing = design (the redo goes back to 디자인). */
  cause?: FailureCause | null
  /** A failed step's diagnosis, a .md relative to the character folder. */
  diagnosis?: string | null
  terrainRecovery?: { id: string; message: string }
  placementRecovery?: { step: StepId; message: string; backup: string | null }
  placementDraft?: {
    decision: string
    cells: MapFix['terrain']
    props?: (MapFix['props'][number] & { source: { name: string; x: number; y: number } | null })[]
  }
}

/** status.json — agent only. */
export interface StatusFile {
  version: 1
  char: string
  /** Which request set it ran. */
  manifestSha256: string
  updatedAt: string
  steps: Record<string, StepRecord>
}

/**
 * <candidate without .png>.preview.json — the agent's dry run of 02 on one 01 candidate (`pixel.py D --preview`). Kinds
 * without a height leave height and targetHeight null; fits covers their size checks. block = the grid cell in source px.
 */
export interface CandidatePreview {
  version: 1
  ok: boolean
  height: number | null
  targetHeight: number | null
  block: [number, number] | null
  fits: boolean
  /** Korean sentences. */
  problems: string[]
  /** For materials, the recovered grid before and after any reduction to the requested size. */
  drawnSize?: [number, number]
  logicalSize?: [number, number]
  notice?: string
  /** How much finer than the target the design was drawn (recovered ÷ target rows); missing in old previews. */
  density?: { target: number; recovered: number; ratio: number; warning: boolean } | null
  /** Share of lone cells and mean cells per colour cluster in the recovered picture; missing in old previews. */
  clusters?: { isolated: number; mean: number; warning: boolean } | null
  /** The dry run's checks with where they failed (U-format); missing in old previews. */
  checks?: StepCheck[]
  wallOutline?: { file?: string; repairable: boolean }
  /** Source pixel rectangle (x, y, width, height) used to sample the quarter-view floor. */
  mapBoundary?: {
    box: [number, number, number, number]
    method: 'rim' | 'front' | 'manual'
    size: Point
    source: { file: string; sha256: string }
  }
}

/** 그림체 참고 copied in by 요청 저장 (spec.styleRef), relative to the asset folder; gen.sh attaches it after the kind's reference. */
export const STYLE_REF_FILE = 'style-ref.png'
export const SKETCH_REF_FILE = 'sketch-ref.png'
export const SKETCH_MAX_SIDE = 512
export const SKETCH_MAX_BYTES = 1024 * 1024
export const sketchPath = (sha256: string): string => `.sketch/${sha256}.png`
export const isSketchHash = (v: unknown): v is string => isStr(v) && /^[0-9a-f]{64}$/.test(v)

/** The preview file beside a candidate (`01-design/design-v1.main.png` → `01-design/design-v1.main.preview.json`). */
export const previewFile = (candidate: string): string => `${candidate.replace(/\.png$/i, '')}.preview.json`

/** _presets/<name>.json — app only. */
export interface PresetFile {
  version: 1
  /** Same rule as a character name. */
  name: string
  /** '키 큰 고블린'. */
  label: string
  /** The whole 3D skeleton. */
  skeleton: Skeleton
}

/** _presets/poses/<name>.json — app only: 내 자세, the turns of a skeleton's bones by name. */
export interface PoseFile {
  version: 1
  /** pose_ + 8 hex of the label, so saving the same label again replaces it. */
  name: string
  /** '칼 들고 달리기'. */
  label: string
  /** Only skeletons of this body take it. */
  body: BodyKind
  pose: Pose
}

// ───────────────────────── Guards ─────────────────────────

type Guard<T> = (v: unknown) => v is T
type Fields<T> = { [K in keyof T]-?: Guard<T[K]> }

const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isInt = (v: unknown): v is number => Number.isInteger(v)
const isBool = (v: unknown): v is boolean => typeof v === 'boolean'
const nullable =
  <T>(g: Guard<T>): Guard<T | null> =>
  (v): v is T | null =>
    v === null || g(v)
const optional =
  <T>(g: Guard<T>): Guard<T | undefined> =>
  (v): v is T | undefined =>
    v === undefined || g(v)
const oneOf =
  <T>(values: readonly T[]): Guard<T> =>
  (v): v is T =>
    values.some((x) => x === v)
const arrayOf =
  <T>(g: Guard<T>): Guard<T[]> =>
  (v): v is T[] =>
    Array.isArray(v) && v.every(g)
const recordOf =
  <T>(g: Guard<T>): Guard<Record<string, T>> =>
  (v): v is Record<string, T> =>
    isRecord(v) && Object.values(v).every(g)
const pair =
  <A, B>(a: Guard<A>, b: Guard<B>): Guard<[A, B]> =>
  (v): v is [A, B] =>
    Array.isArray(v) && v.length === 2 && a(v[0]) && b(v[1])

function badFields<T>(v: Record<string, unknown>, fields: Fields<T>): string[] {
  return (Object.keys(fields) as (keyof T & string)[]).filter((k) => !fields[k](v[k]))
}

const shape =
  <T>(fields: Fields<T>): Guard<T> =>
  (v): v is T =>
    isRecord(v) && badFields(v, fields).length === 0

const VERSION = oneOf([1] as const)
/**
 * A check's required fields stay strict; its optional `candidate` and `issues` (U-format) only point at where it failed,
 * so a malformed one is left out by cleanCheck instead of making the whole record unreadable (U2 review P2-2).
 */
const isStepCheck = shape<StepCheck>({ id: isStr, ok: isBool, detail: isStr, severity: optional(oneOf(['pass', 'warning', 'fail'] as const)),
  candidate: (_v): _v is string | undefined => true, issues: (_v): _v is CheckIssue[] | undefined => true,
  cells: (_v): _v is Point[] | undefined => true, cellCount: (_v): _v is number | undefined => true,
  count: (_v): _v is number | undefined => true })

/** One issue's valid parts: no tile (from 0, or -1) leaves nothing; a wrong colour or material leaves the tile. */
function cleanIssue(v: unknown): CheckIssue | null {
  if (!isRecord(v) || !isInt(v.tile) || v.tile < -1) return null
  return { tile: v.tile, ...(isStr(v.color) && /^#[0-9a-f]{6}$/i.test(v.color) ? { color: v.color } : {}),
    ...(v.material === 'upper' || v.material === 'lower' ? { material: v.material } : {}) }
}

/** A parsed check with only the valid parts of its optional fields. */
function cleanCheck(check: StepCheck): StepCheck {
  // isStepCheck let these through unchecked: read them as the unknown JSON they are.
  const { candidate, issues, cells, cellCount, count, ...rest } = check as Omit<StepCheck, 'candidate' | 'issues' | 'cells' | 'cellCount' | 'count'>
    & { candidate?: unknown; issues?: unknown; cells?: unknown; cellCount?: unknown; count?: unknown }
  const kept = Array.isArray(issues) ? issues.map(cleanIssue).filter((i): i is CheckIssue => i !== null) : []
  const points = Array.isArray(cells) ? cells.filter(isPoint).filter(([x, y]) => Number.isSafeInteger(x) && Number.isSafeInteger(y) && x >= 0 && y >= 0) : []
  return { ...rest, ...(isStr(candidate) ? { candidate } : {}), ...(kept.length > 0 ? { issues: kept } : {}),
    ...(points.length > 0 ? { cells: points } : {}),
    ...(typeof cellCount === 'number' && Number.isSafeInteger(cellCount) && cellCount >= points.length ? { cellCount } : {}),
    ...(typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? { count } : {}) }
}
const isArtStyleOverrides = (v: unknown): v is ArtStyleOverrides =>
  isRecord(v) && Object.entries(v).every(([key, value]) =>
    ART_STYLE_AXIS_IDS.includes(key as ArtStyleAxis) && ART_STYLE_AXES[key as ArtStyleAxis].options.some((o) => o.id === value)
  )
const isPoint = pair(isInt, isInt)
const isBoneName = (v: unknown): v is string => isStr(v) && BONE_NAME.test(v)
const isBoneOp = (v: unknown): v is BoneOp => isRecord(v) && (v.op === 'remove'
  ? Object.keys(v).length === 2 && isBoneName(v.name)
  : v.op === 'join'
    ? Object.keys(v).length === 3 && isBoneName(v.name) && (v.into === null || isBoneName(v.into))
    : v.op === 'add' && Object.keys(v).length === 5 && isBoneName(v.name) && isBoneName(v.parent) && isPoint(v.pivot) && isPoint(v.end))
const isStepId = oneOf(ALL_STEP_IDS)
const isPartMove = (v: Record<string, unknown>): v is Record<string, unknown> & { cells: Point[]; part: string } =>
  arrayOf(isPoint)(v.cells) && v.cells.length > 0 && isStr(v.part) && v.part.trim().length > 0

function isRecordedPartMove(v: unknown): boolean {
  if (!isRecord(v) || !isPartMove(v) || Object.keys(v).some((k) => !['part', 'cells', 'eraseHidden', 'clearHidden'].includes(k))) return false
  if ('eraseHidden' in v && v.eraseHidden !== true) return false
  if (!('clearHidden' in v)) return true
  const cells = new Set(v.cells.map((cell) => cell.join(',')))
  return Array.isArray(v.clearHidden) && v.clearHidden.length > 0 && v.clearHidden.every((entry: unknown) =>
    isRecord(entry) && Object.keys(entry).length === 2 && isPartMove(entry) && entry.part !== v.part
    && entry.cells.every((cell) => cells.has(cell.join(','))))
}
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNum)
/** A turn: four numbers of unit length (a saved one is rounded to 6 decimals, so within 1e-3), never [0, 0, 0, 0]. */
const isQuat = (v: unknown): v is Quat =>
  Array.isArray(v) && v.length === 4 && v.every(isNum) && Math.abs(Math.hypot(v[0], v[1], v[2], v[3]) - 1) <= 1e-3

/** radius and partOf may be missing (files from before them); withFilledSkeleton fills them. */
const isSkeleton = shape<StoredSkeleton>({
  body: oneOf(BODY_KINDS),
  from: shape<Skeleton['from']>({ template: oneOf(TEMPLATE_IDS), preset: nullable(isStr), humanHeight: optional(validHumanHeight) }),
  bones: arrayOf(
    shape<StoredBone>({
      name: isStr,
      parent: nullable(isStr),
      head: isVec3,
      tail: isVec3,
      connected: isBool,
      side: oneOf(BONE_SIDES),
      group: oneOf(BONE_GROUPS),
      radius: optional(isNum),
      partOf: optional(nullable(isStr))
    })
  ),
  pose: recordOf(isQuat)
})

type Stored<T extends { skeleton: Skeleton }> = Omit<T, 'skeleton'> & { skeleton: StoredSkeleton }
type Filled<T extends { skeleton: StoredSkeleton }> = Omit<T, 'skeleton'> & { skeleton: Skeleton }

function withFilledSkeleton<T extends { skeleton: StoredSkeleton }>(r: Result<T>): Result<Filled<T>> {
  return r.ok ? ok({ ...r.value, skeleton: withBoneDefaults(r.value.skeleton) }) : fail(r.problems)
}

/** A skeleton of the right shape can still break its invariants; such a file is refused too. */
function withSkeleton<T extends { skeleton: StoredSkeleton }>(stored: Result<T>): Result<Filled<T>> {
  const r = withFilledSkeleton(stored)
  if (!r.ok) return r
  const { broken } = validateSkeleton(r.value.skeleton)
  return broken.length === 0 ? r : fail(broken.map((p) => ({ field: 'skeleton', message: p.message })))
}

const isStepRecord = shape<StepRecord>({
  state: oneOf(STEP_STATES),
  attempt: isInt,
  failureCount: optional(isInt),
  startedAt: nullable(isStr),
  endedAt: nullable(isStr),
  attached: optional(isBool),
  handled: arrayOf(isStr),
  outputs: arrayOf(shape<StepOutput>({ file: isStr, label: isStr })),
  candidates: arrayOf(isStr),
  checks: arrayOf(isStepCheck),
  message: nullable(isStr),
  inputs: optional(recordOf(isStr)),
  workPngSha256: optional(recordOf(isStr)),
  tileTransformDecision: optional(isStr),
  cause: optional(nullable(oneOf(FAILURE_CAUSES))),
  diagnosis: optional(nullable(isStr)),
  terrainRecovery: optional(shape<NonNullable<StepRecord['terrainRecovery']>>({ id: isStr, message: isStr })),
  placementRecovery: optional(shape<NonNullable<StepRecord['placementRecovery']>>({ step: isStepId, message: isStr, backup: nullable(isStr) })),
  placementDraft: optional((v: unknown): v is NonNullable<StepRecord['placementDraft']> =>
    isRecord(v) && isStr(v.decision) && isMapFix({ terrain: v.cells, props: v.props ?? [] }) &&
    (v.props === undefined || arrayOf((p: unknown): p is NonNullable<NonNullable<StepRecord['placementDraft']>['props']>[number] =>
      isRecord(p) && (p.source === null || (isRecord(p.source) && isStr(p.source.name) &&
        isInt(p.source.x) && isInt(p.source.y))))(v.props)))
})

const isSteps = (v: unknown): v is Record<string, StepRecord> =>
  isRecord(v) && Object.keys(v).length > 0 && Object.entries(v).every(([id, record]) => isStepId(id) && isStepRecord(record))

/** Fixes are deliberately step-specific; old confirm/redo/pick records need no new fields. */
export function isFixEdits(step: StepId, v: unknown): v is FixEdits {
  if (!isRecord(v)) return false
  const fix = stepById(step).fix
  return fix !== null && FIX_PARSERS[fix](v)
}

const FIX_PARSERS: Record<FixType, (v: Record<string, unknown>) => boolean> = {
  joints: (v) => {
    if (!recordOf(isPoint)(v.joints) || !Object.keys(v).every((k) => k === 'joints' || k === 'bones')) return false
    if (v.bones === undefined) return Object.keys(v.joints).length > 0
    return arrayOf(isBoneOp)(v.bones) && v.bones.length > 0
  },
  cells: (v) => 'moves' in v
    ? Object.keys(v).length === 1 && Array.isArray(v.moves) && v.moves.length > 0 && v.moves.every(isRecordedPartMove)
    : Object.keys(v).length === 2 && isPartMove(v),
  grip: (v) => Object.keys(v).length === 1 && isPoint(v.grip),
  poses: (v) => Object.keys(v).length === 1 && isRecord(v.poses) && Object.keys(v.poses).length > 0
    && Object.entries(v.poses).every(([pose, point]) => WEAPON_POSES.some((name) => name === pose) && isPoint(point)),
  prop: isPropFix,
  material: isMaterialFix,
  tileset: isTilesetFix,
  map: isMapFix
}

const isDecision: Guard<Decision> = (v): v is Decision => {
  if (!shape<Decision>({
    id: isStr, step: isStepId, kind: oneOf(['confirm', 'redo', 'pick', 'fix'] as const),
    reason: nullable(isStr), choice: nullable(isStr), at: isStr,
    fromRejected: optional((flag): flag is true => flag === true),
    edits: optional((edits): edits is FixEdits => isRecord(v) && isStepId(v.step) && isFixEdits(v.step, edits)),
    skeletonChange: optional(shape<NonNullable<Decision['skeletonChange']>>({ specSha256: isStr })),
    roomDoodleManifestSha256: optional(isSketchHash),
    discardPlacement: optional(isBool), resumeTouch: optional(isBool), markup: optional(isMarkupRef)
  })(v)) return false
  if (v.fromRejected && (v.kind !== 'pick' || v.step !== '01-design' || !v.choice || !v.reason?.trim())) return false
  if ((v.skeletonChange !== undefined || v.discardPlacement !== undefined) && v.kind !== 'redo') return false
  if (v.markup !== undefined && (v.kind !== 'redo' || !(v.step === '01-design' || v.step === '04-touch') ||
      v.skeletonChange !== undefined || v.resumeTouch !== undefined)) return false
  if (v.roomDoodleManifestSha256 !== undefined && (v.kind !== 'redo' || v.step !== '01-design')) return false
  if (v.resumeTouch !== undefined && (v.kind !== 'redo' || v.step !== '04-touch')) return false
  return v.kind === 'fix' ? isFixEdits(v.step, v.edits) && v.choice === null : v.edits === undefined
}

function parseFile<T>(v: unknown, fields: Fields<T>): Result<T> {
  if (!isRecord(v)) return fail([{ field: '', message: '파일 내용이 JSON 객체가 아닙니다.' }])
  if (isNum(v.version) && v.version > 1) return fail([{ field: 'version', message: '이 앱보다 새 형식입니다. 앱을 새로 받습니다.' }])
  if (shape(fields)(v)) return ok(v)
  return fail(badFields(v, fields).map((field) => ({ field, message: `${field} 값이 없거나 형식이 틀립니다.` })))
}

// ───────────────────────── parse / to ─────────────────────────

const isCriteria = shape<Criteria>({
  grid: shape<Criteria['grid']>({ cols: isInt, rows: isInt }),
  palette: shape<Criteria['palette']>({ file: nullable(isStr), colors: arrayOf(isStr), fromDesign: optional(isBool) }),
  light: oneOf(LIGHTS),
  outline: oneOf(OUTLINES),
  artStyle: optional(nullable(oneOf(ART_STYLE_IDS))),
  artStyleOverrides: optional(isArtStyleOverrides),
  description: isStr,
  equipment: arrayOf(isStr),
  mustKeep: arrayOf(shape<MustKeep>({ text: isStr, color: nullable(isStr) }))
})

/** An old spec's plain mustKeep strings as `{ text, color: null }`, so the shape check sees one form; the file is not rewritten. */
function upgradeMustKeep(v: unknown): unknown {
  if (!isRecord(v) || !isRecord(v.criteria) || !Array.isArray(v.criteria.mustKeep)) return v
  const mustKeep: unknown[] = v.criteria.mustKeep.map((item: unknown) => (isStr(item) ? { text: item, color: null } : item))
  return { ...v, criteria: { ...v.criteria, mustKeep } }
}

/** A registered asset's folder name: plain, so it can never name a path outside the asset folder. */
export const isStyleRef = (v: unknown): v is string => isStr(v) && v.length > 0 && v.length <= 128 && v !== '.' && v !== '..' && !/[\\/\u0000]/.test(v)

export const isLegCount = (v: unknown): v is number => isInt(v) && Number.isSafeInteger(v) && v >= 0

const specFields = { version: VERSION, char: isStr, createdAt: isStr, criteria: isCriteria, styleRef: optional(nullable(isStyleRef)) }
export const SPEC_PARSERS: { [K in ReadyAssetKind]: (v: unknown) => Result<SpecByKind[K]> } = {
  character: (v: unknown): Result<CharacterSpecFile> => withSkeleton(parseFile<Stored<CharacterSpecFile>>(upgradeMustKeep(v), {
    ...specFields, kind: optional(oneOf(['character'] as const)), skeleton: isSkeleton, parts: optional(isBool), agyCandidates: optional(isBool), view: optional(oneOf(CHARACTER_VIEWS)),
    legCount: optional(nullable(isLegCount)), weapon: optional(oneOf(WEAPON_MODES)), directions: optional(shape<DirectionOptions>({ set: oneOf(DIRECTION_SETS) })), sketchSha256: optional(isSketchHash)
  })),
  item: (v: unknown): Result<ItemSpecFile> => parseFile<ItemSpecFile>(upgradeMustKeep(v), {
    ...specFields, kind: oneOf(['item'] as const), item: shape<ItemSettings>({ size: oneOf(ITEM_SIZES), held: isBool, madeFor: optional(isStyleRef) })
  }),
  prop: (v: unknown): Result<PropSpecFile> => parseFile<PropSpecFile>(upgradeMustKeep(v), {
    ...specFields, kind: oneOf(['prop'] as const), prop: isPropSettings
  }),
  material: (v: unknown): Result<MaterialSpecFile> => parseFile<MaterialSpecFile>(upgradeMustKeep(v), {
    ...specFields, kind: oneOf(['material'] as const), material: isMaterialSettings
  }),
  tileset: (v: unknown): Result<TilesetSpecFile> => parseFile<TilesetSpecFile>(upgradeMustKeep(v), {
    ...specFields, kind: oneOf(['tileset'] as const), tileset: (settings: unknown) => isTilesetSettings(settings, true)
  }),
  wall: (v: unknown): Result<WallSpecFile> => parseFile<WallSpecFile>(upgradeMustKeep(v), {
    ...specFields, kind: oneOf(['wall'] as const), wall: isWallSettings
  }),
  map: (v: unknown): Result<MapSpecFile> => parseFile<MapSpecFile>(upgradeMustKeep(v), {
    ...specFields, kind: oneOf(['map'] as const), map: isMapSettings, roomDoodle: optional(isRoomDoodleRef)
  })
}

export function parseSpec(v: unknown): Result<SpecFile> {
  const kind = isRecord(v) ? v.kind ?? 'character' : 'character'
  if (!isReadyAssetKind(kind)) return fail([{ field: 'kind', message: '아직 만들 수 없는 종류입니다.' }])
  if (kind !== 'character' && isRecord(v) && v.sketchSha256 !== undefined) {
    return fail([{ field: 'sketchSha256', message: '내 그림은 캐릭터에만 붙일 수 있습니다.' }])
  }
  return SPEC_PARSERS[kind](v)
}

export const parseSkeleton = (v: unknown): Result<SkeletonFile> =>
  parseFile<SkeletonFile>(v, {
    version: VERSION,
    char: isStr,
    body: oneOf(BODY_KINDS),
    canvas: isPoint,
    ground_y: isInt,
    height: isInt,
    bones: arrayOf(
      shape<SkeletonFileBone>({ name: isStr, parent: nullable(isStr), pivot: isPoint, radius: isInt, part: isStr, side: optional(oneOf(BONE_SIDES)), group: optional(oneOf(BONE_GROUPS)) })
    ),
    ik: recordOf(shape<IkChain>({ bones: pair(isStr, isStr), end: isPoint, bend: oneOf([1, -1] as const) })),
    slots: arrayOf(shape<Slot>({ name: isStr, bone: isStr, part: nullable(isStr), bones: arrayOf(isStr) })),
    rest: shape<SideRest>({ pivots: recordOf(isPoint), ends: recordOf(isPoint) }),
    quarter: optional(shape<QuarterCharacterGeometry>({
      canvas: isPoint,
      bounds: (v): v is QuarterCharacterGeometry['bounds'] => Array.isArray(v) && v.length === 4 && v.every(isInt),
      feet: arrayOf(isPoint),
      tileSize: validTileSize
    }))
  })

/** A file of the old 05-split request names that step: refused as a whole, before its shape is read. */
const OLD_SPLIT: Problem = { field: 'steps', message: OLD_REQUEST }
const namesOldSplit = (items: unknown, at: (item: Record<string, unknown>) => unknown): boolean =>
  Array.isArray(items) && items.some((item) => isRecord(item) && at(item) === OLD_SPLIT_STEP)

export function parseManifest(v: unknown): Result<ManifestFile> {
  if (isRecord(v) && namesOldSplit(v.steps, (s) => s.id)) return fail([OLD_SPLIT])
  const result = parseFile<ManifestFile>(v, {
    version: VERSION,
    char: isStr,
    createdAt: isStr,
    specSha256: isStr,
    sketchRefSha256: optional(isSketchHash),
    roomDoodleEditable: optional(isBool),
    roomDoodleDraft: optional(isRoomDoodleRef),
    roomDoodle: optional(isRoomDoodleAttachment),
    view: optional(oneOf(CAMERA_VIEW_IDS)),
    tileSize: optional(validTileSize),
    weaponTargetLength: optional(isInt),
    steps: arrayOf(shape<ManifestStep>({ id: isStepId, file: isStr, gate: isBool, outDir: isStr }))
  })
  if (!result.ok) return result
  const ids = result.value.steps.map((s) => s.id)
  if (SUPPORTED_STEP_ORDERS.some((steps) => steps.length === ids.length && steps.every((s, i) => s.id === ids[i]))) return result
  return fail([{ field: 'steps', message: '저장한 요청의 단계 목록을 읽을 수 없습니다.' }])
}

export function parseDecisions(v: unknown): Result<DecisionsFile> {
  if (isRecord(v) && namesOldSplit(v.decisions, (d) => d.step)) return fail([OLD_SPLIT])
  return parseFile<DecisionsFile>(v, {
    version: VERSION,
    char: isStr,
    decisions: arrayOf(isDecision)
  })
}

export function parseStatus(v: unknown): Result<StatusFile> {
  if (isRecord(v) && isRecord(v.steps) && Object.hasOwn(v.steps, OLD_SPLIT_STEP)) return fail([OLD_SPLIT])
  const r = parseFile<StatusFile>(v, { version: VERSION, char: isStr, manifestSha256: isStr, updatedAt: isStr, steps: isSteps })
  if (!r.ok) return r
  const steps = Object.fromEntries(Object.entries(r.value.steps).map(([id, step]) => [id, { ...step, checks: step.checks.map(cleanCheck) }]))
  return { ok: true, value: { ...r.value, steps } }
}

type MapBoundary = NonNullable<CandidatePreview['mapBoundary']>
const isMapBoundaryBox = (v: unknown): v is MapBoundary['box'] => {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(isNum)) return false
  const [x, y, w, h] = v
  return x >= 0 && y >= -2 && w > 0 && h > 0 && Math.abs(w / h / 2 - 1) <= .1
}

const isCandidatePreview = shape<CandidatePreview>({
  version: VERSION,
  ok: isBool,
  height: nullable(isInt),
  targetHeight: nullable(isInt),
  block: nullable(pair(isNum, isNum)),
  fits: isBool,
  problems: arrayOf(isStr),
  drawnSize: optional(pair(isInt, isInt)),
  logicalSize: optional(pair(isInt, isInt)),
  notice: optional(isStr),
  density: optional(nullable(shape<NonNullable<CandidatePreview['density']>>({ target: isNum, recovered: isNum, ratio: isNum, warning: isBool }))),
  clusters: optional(nullable(shape<NonNullable<CandidatePreview['clusters']>>({ isolated: isNum, mean: isNum, warning: isBool }))),
  checks: optional(arrayOf(isStepCheck)),
  wallOutline: optional(shape<NonNullable<CandidatePreview['wallOutline']>>({ file: optional(isStr), repairable: isBool })),
  mapBoundary: optional(shape<MapBoundary>({
    box: isMapBoundaryBox,
    method: oneOf(['rim', 'front', 'manual']),
    size: isRoomSize,
    source: shape<MapBoundary['source']>({ file: isStr, sha256: isSketchHash })
  }))
})

/** A candidate's preview.json as JSON.parse returned it; null when it is missing, newer or of another shape. */
/** A step's checks.json (01: every candidate's checks, by `candidate`): the readable checks, cleaned; [] for anything else. */
export const parseChecks = (v: unknown): StepCheck[] => Array.isArray(v) ? v.filter(isStepCheck).map(cleanCheck) : []

export const parseCandidatePreview = (v: unknown): CandidatePreview | null => {
  if (!isCandidatePreview(v)) return null
  return v.checks === undefined ? v : { ...v, checks: v.checks.map(cleanCheck) }
}

/** Shape only: a listed preset can be broken, and its card shows why (§3-10). */
export const parsePresetShape = (v: unknown): Result<PresetFile> =>
  withFilledSkeleton(parseFile<Stored<PresetFile>>(v, { version: VERSION, name: isStr, label: isStr, skeleton: isSkeleton }))

export const parsePreset = (v: unknown): Result<PresetFile> => withSkeleton(parsePresetShape(v))

export function parseGameMake(v: unknown): Result<GameMakeFile> {
  const file = parseFile<GameMakeFile>(v, {
    version: VERSION, view: oneOf(CAMERA_VIEW_IDS), tileSize: optional(validTileSize), characterHeightRatio: optional(validCharacterHeightRatio)
  })
  if (!file.ok || file.value.characterHeightRatio === undefined) return file
  const problem = characterHeightProblem(file.value.tileSize ?? DEFAULT_TILE_SIZE, file.value.characterHeightRatio)
  return problem === null ? file : fail([{ field: 'characterHeightRatio', message: problem }])
}

export const parsePose = (v: unknown): Result<PoseFile> =>
  parseFile<PoseFile>(v, { version: VERSION, name: isStr, label: isStr, body: oneOf(BODY_KINDS), pose: recordOf(isQuat) })

export function toSkeletonFile(char: string, side: SideSkeleton, quarter?: QuarterCharacterGeometry): SkeletonFile {
  return {
    version: 1,
    char,
    body: side.body,
    canvas: side.canvas,
    ground_y: side.groundY,
    height: side.height,
    bones: side.bones.map((b) => ({ name: b.name, parent: b.parent, pivot: b.pivot, radius: roundHalfUp(b.radius), part: b.part, side: b.side, group: b.group })),
    ik: side.ik,
    slots: side.slots,
    rest: side.rest,
    ...(quarter === undefined ? {} : { quarter })
  }
}

export const emptyDecisions = (char: string): DecisionsFile => ({ version: 1, char, decisions: [] })
