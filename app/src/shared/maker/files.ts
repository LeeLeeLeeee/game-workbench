// File contract under <game>/art/make/ (architecture §4). Each file has one writer; the agent's tools read the same
// shapes (fixtures in tests/unit/fixtures/maker). parse* take what JSON.parse returned and give the shape or Problems.
import { ART_STYLE_AXES, ART_STYLE_AXIS_IDS, ART_STYLE_IDS, type ArtStyleAxis, type ArtStyleId, type ArtStyleOverrides } from './artStyles'
import type { IkChain, Point, SideBone, SideRest, SideSkeleton, Slot } from './projection'
import { fail, ok, type Result } from './result'
import {
  BODY_KINDS,
  BONE_GROUPS,
  BONE_SIDES,
  validateSkeleton,
  withBoneDefaults,
  type BodyKind,
  type Pose,
  type Skeleton,
  type StoredBone,
  type StoredSkeleton
} from './skeleton3d'
import { CAMERA_VIEW_IDS, ITEM_SIZES, isReadyAssetKind, kindOf, validTileSize, type CameraView, type GameMakeFile, type ItemSize, type ReadyAssetKind } from './kinds'
import { isPropFix, isPropSettings, type PropFix, type PropSettings } from './prop'
import { isMaterialFix, isMaterialSettings, type MaterialFix, type MaterialSettings } from './material'
import { isTilesetFix, isTilesetSettings, type TilesetFix, type TilesetSettings } from './tileset'
import { isMapFix, isMapSettings, type MapFix, type MapSettings } from './map'
import { ALL_STEP_IDS, SUPPORTED_STEP_ORDERS, STEP_STATES, stepById, type FixType, type StepId, type StepState } from './steps'
import { TEMPLATE_IDS } from './templates'
import { roundHalfUp, type Quat, type Vec3 } from './vec3'

export type Light = 'top-left' | 'top' | 'top-right'
export type Outline = 'darkest' | 'hue-dark' | 'none'
export const LIGHTS: readonly Light[] = ['top-left', 'top', 'top-right']
export const OUTLINES: readonly Outline[] = ['darkest', 'hue-dark', 'none']

/** What the user decides on the 기준 screen. */
export interface Criteria {
  /** Logical pixel cells written into the image_gen prompt. Default = the skeleton canvas. */
  grid: { cols: number; rows: number }
  /** file: .gpl relative to the game folder; colors: the actual colours, lowercase `#rrggbb`. */
  palette: { file: string | null; colors: string[] }
  light: Light
  outline: Outline
  /** Optional for existing version-1 specs. null = no added style concept. */
  artStyle?: ArtStyleId | null
  /** Legacy values retained when reading old specs; no longer used in generation requests. */
  artStyleOverrides?: ArtStyleOverrides
  description: string
  /** '오른손 녹슨 칼', … */
  equipment: string[]
  /** Details that must survive every step. */
  mustKeep: string[]
}

/** spec.json — app only. */
interface SpecBase {
  version: 1
  char: string
  /** ISO. */
  createdAt: string
  criteria: Criteria
}

export interface CharacterSpecFile extends SpecBase {
  /** Missing on old character files. New files always write it. */
  kind?: 'character'
  skeleton: Skeleton
}

export interface ItemSettings {
  size: ItemSize
  held: boolean
}

export interface ItemSpecFile extends SpecBase {
  kind: 'item'
  item: ItemSettings
}

export interface SpecByKind {
  character: CharacterSpecFile
  item: ItemSpecFile
  prop: PropSpecFile
  material: MaterialSpecFile
  tileset: TilesetSpecFile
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
}
export type SpecFile = SpecByKind[ReadyAssetKind]

/** The lookup and argument share the same kind; legacy specs select the character entry. */
export function forSpec<T>(spec: SpecFile, handlers: { [K in ReadyAssetKind]: (spec: SpecByKind[K]) => T }): T {
  const handle = handlers[kindOf(spec)] as (spec: SpecFile) => T
  return handle(spec)
}

/** A skeleton.json bone: rig.json's {name, parent, pivot}, plus its flesh and the part its pixels join. */
export interface SkeletonFileBone extends Pick<SideBone, 'name' | 'parent' | 'pivot' | 'part'> {
  /** Flesh half-thickness, whole px. */
  radius: number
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
  /** The camera used for this request; absent on old requests. */
  view?: CameraView
  steps: ManifestStep[]
}

export type DecisionKind = 'confirm' | 'redo' | 'pick' | 'fix'
export type FixEdits = { joints: Record<string, Point> } | { cells: Point[]; part: string } | { grip: Point } | PropFix | MaterialFix | TilesetFix | MapFix

export interface Decision {
  /** 'd1', 'd2' … */
  id: string
  step: StepId
  kind: DecisionKind
  /** Required for redo. */
  reason: string | null
  /** pick: the chosen candidate, relative to the character folder. */
  choice: string | null
  at: string
  /** fix only; logical pixel coordinates. Missing on old decisions. */
  edits?: FixEdits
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
}

export interface StepRecord {
  state: StepState
  /** From 1; +1 per redo. */
  attempt: number
  startedAt: string | null
  endedAt: string | null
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

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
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
    isObj(v) && Object.values(v).every(g)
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
    isObj(v) && badFields(v, fields).length === 0

const VERSION = oneOf([1] as const)
const isArtStyleOverrides = (v: unknown): v is ArtStyleOverrides =>
  isObj(v) && Object.entries(v).every(([key, value]) =>
    ART_STYLE_AXIS_IDS.includes(key as ArtStyleAxis) && ART_STYLE_AXES[key as ArtStyleAxis].options.some((o) => o.id === value)
  )
const isPoint = pair(isInt, isInt)
const isStepId = oneOf(ALL_STEP_IDS)
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNum)
/** A turn: four numbers of unit length (a saved one is rounded to 6 decimals, so within 1e-3), never [0, 0, 0, 0]. */
const isQuat = (v: unknown): v is Quat =>
  Array.isArray(v) && v.length === 4 && v.every(isNum) && Math.abs(Math.hypot(v[0], v[1], v[2], v[3]) - 1) <= 1e-3

/** radius and partOf may be missing (files from before them); withFilledSkeleton fills them. */
const isSkeleton = shape<StoredSkeleton>({
  body: oneOf(BODY_KINDS),
  from: shape<Skeleton['from']>({ template: oneOf(TEMPLATE_IDS), preset: nullable(isStr) }),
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
  startedAt: nullable(isStr),
  endedAt: nullable(isStr),
  handled: arrayOf(isStr),
  outputs: arrayOf(shape<StepOutput>({ file: isStr, label: isStr })),
  candidates: arrayOf(isStr),
  checks: arrayOf(shape<StepCheck>({ id: isStr, ok: isBool, detail: isStr, severity: optional(oneOf(['pass', 'warning', 'fail'] as const)) })),
  message: nullable(isStr),
  inputs: optional(recordOf(isStr))
})

const isSteps = (v: unknown): v is Record<string, StepRecord> =>
  isObj(v) && Object.keys(v).length > 0 && Object.entries(v).every(([id, record]) => isStepId(id) && isStepRecord(record))

/** Fixes are deliberately step-specific; old confirm/redo/pick records need no new fields. */
export function isFixEdits(step: StepId, v: unknown): v is FixEdits {
  if (!isObj(v)) return false
  const fix = stepById(step).fix
  return fix !== null && FIX_PARSERS[fix](v)
}

const FIX_PARSERS: Record<FixType, (v: Record<string, unknown>) => boolean> = {
  joints: (v) => Object.keys(v).length === 1 && recordOf(isPoint)(v.joints) && Object.keys(v.joints).length > 0,
  cells: (v) => Object.keys(v).length === 2 && arrayOf(isPoint)(v.cells) && v.cells.length > 0 && isStr(v.part) && v.part.trim().length > 0,
  grip: (v) => Object.keys(v).length === 1 && isPoint(v.grip),
  prop: isPropFix,
  material: isMaterialFix,
  tileset: isTilesetFix,
  map: isMapFix
}

const isDecision: Guard<Decision> = (v): v is Decision => {
  if (!shape<Decision>({
    id: isStr, step: isStepId, kind: oneOf(['confirm', 'redo', 'pick', 'fix'] as const),
    reason: nullable(isStr), choice: nullable(isStr), at: isStr,
    edits: optional((edits): edits is FixEdits => isObj(v) && isStepId(v.step) && isFixEdits(v.step, edits))
  })(v)) return false
  return v.kind === 'fix' ? isFixEdits(v.step, v.edits) && v.choice === null : v.edits === undefined
}

function parseFile<T>(v: unknown, fields: Fields<T>): Result<T> {
  if (!isObj(v)) return fail([{ field: '', message: '파일 내용이 JSON 객체가 아닙니다.' }])
  if (isNum(v.version) && v.version > 1) return fail([{ field: 'version', message: '이 앱보다 새 형식입니다. 앱을 새로 받습니다.' }])
  if (shape(fields)(v)) return ok(v)
  return fail(badFields(v, fields).map((field) => ({ field, message: `${field} 값이 없거나 형식이 틀립니다.` })))
}

// ───────────────────────── parse / to ─────────────────────────

const isCriteria = shape<Criteria>({
  grid: shape<Criteria['grid']>({ cols: isInt, rows: isInt }),
  palette: shape<Criteria['palette']>({ file: nullable(isStr), colors: arrayOf(isStr) }),
  light: oneOf(LIGHTS),
  outline: oneOf(OUTLINES),
  artStyle: optional(nullable(oneOf(ART_STYLE_IDS))),
  artStyleOverrides: optional(isArtStyleOverrides),
  description: isStr,
  equipment: arrayOf(isStr),
  mustKeep: arrayOf(isStr)
})

const specFields = { version: VERSION, char: isStr, createdAt: isStr, criteria: isCriteria }
export const SPEC_PARSERS: { [K in ReadyAssetKind]: (v: unknown) => Result<SpecByKind[K]> } = {
  character: (v: unknown): Result<CharacterSpecFile> => withSkeleton(parseFile<Stored<CharacterSpecFile>>(v, {
    ...specFields, kind: optional(oneOf(['character'] as const)), skeleton: isSkeleton
  })),
  item: (v: unknown): Result<ItemSpecFile> => parseFile<ItemSpecFile>(v, {
    ...specFields, kind: oneOf(['item'] as const), item: shape<ItemSettings>({ size: oneOf(ITEM_SIZES), held: isBool })
  }),
  prop: (v: unknown): Result<PropSpecFile> => parseFile<PropSpecFile>(v, {
    ...specFields, kind: oneOf(['prop'] as const), prop: isPropSettings
  }),
  material: (v: unknown): Result<MaterialSpecFile> => parseFile<MaterialSpecFile>(v, {
    ...specFields, kind: oneOf(['material'] as const), material: isMaterialSettings
  }),
  tileset: (v: unknown): Result<TilesetSpecFile> => parseFile<TilesetSpecFile>(v, {
    ...specFields, kind: oneOf(['tileset'] as const), tileset: (settings: unknown) => isTilesetSettings(settings, true)
  }),
  map: (v: unknown): Result<MapSpecFile> => parseFile<MapSpecFile>(v, {
    ...specFields, kind: oneOf(['map'] as const), map: isMapSettings
  })
}

export function parseSpec(v: unknown): Result<SpecFile> {
  const kind = isObj(v) ? v.kind ?? 'character' : 'character'
  if (!isReadyAssetKind(kind)) return fail([{ field: 'kind', message: '아직 만들 수 없는 종류입니다.' }])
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
    bones: arrayOf(shape<SkeletonFileBone>({ name: isStr, parent: nullable(isStr), pivot: isPoint, radius: isInt, part: isStr })),
    ik: recordOf(shape<IkChain>({ bones: pair(isStr, isStr), end: isPoint, bend: oneOf([1, -1] as const) })),
    slots: arrayOf(shape<Slot>({ name: isStr, bone: isStr, part: nullable(isStr), bones: arrayOf(isStr) })),
    rest: shape<SideRest>({ pivots: recordOf(isPoint), ends: recordOf(isPoint) })
  })

export function parseManifest(v: unknown): Result<ManifestFile> {
  const result = parseFile<ManifestFile>(v, {
    version: VERSION,
    char: isStr,
    createdAt: isStr,
    specSha256: isStr,
    view: optional(oneOf(CAMERA_VIEW_IDS)),
    steps: arrayOf(shape<ManifestStep>({ id: isStepId, file: isStr, gate: isBool, outDir: isStr }))
  })
  if (!result.ok) return result
  const ids = result.value.steps.map((s) => s.id)
  if (SUPPORTED_STEP_ORDERS.some((steps) => steps.length === ids.length && steps.every((s, i) => s.id === ids[i]))) return result
  return fail([{ field: 'steps', message: '저장한 요청의 단계 목록을 읽을 수 없습니다.' }])
}

export const parseDecisions = (v: unknown): Result<DecisionsFile> =>
  parseFile<DecisionsFile>(v, {
    version: VERSION,
    char: isStr,
    decisions: arrayOf(isDecision)
  })

export const parseStatus = (v: unknown): Result<StatusFile> =>
  parseFile<StatusFile>(v, { version: VERSION, char: isStr, manifestSha256: isStr, updatedAt: isStr, steps: isSteps })

/** Shape only: a listed preset can be broken, and its card shows why (§3-10). */
export const parsePresetShape = (v: unknown): Result<PresetFile> =>
  withFilledSkeleton(parseFile<Stored<PresetFile>>(v, { version: VERSION, name: isStr, label: isStr, skeleton: isSkeleton }))

export const parsePreset = (v: unknown): Result<PresetFile> => withSkeleton(parsePresetShape(v))

export const parseGameMake = (v: unknown): Result<GameMakeFile> => parseFile<GameMakeFile>(v, { version: VERSION, view: oneOf(CAMERA_VIEW_IDS), tileSize: optional(validTileSize) })

export const parsePose = (v: unknown): Result<PoseFile> =>
  parseFile<PoseFile>(v, { version: VERSION, name: isStr, label: isStr, body: oneOf(BODY_KINDS), pose: recordOf(isQuat) })

export function toSkeletonFile(char: string, side: SideSkeleton): SkeletonFile {
  return {
    version: 1,
    char,
    body: side.body,
    canvas: side.canvas,
    ground_y: side.groundY,
    height: side.height,
    bones: side.bones.map(({ name, parent, pivot, radius, part }) => ({ name, parent, pivot, radius: roundHalfUp(radius), part })),
    ik: side.ik,
    slots: side.slots,
    rest: side.rest
  }
}

export const emptyDecisions = (char: string): DecisionsFile => ({ version: 1, char, decisions: [] })
