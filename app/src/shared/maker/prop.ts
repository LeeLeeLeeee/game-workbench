// Prop coordinates are canvas-edge coordinates: the bottom edge is y = canvas height.
import { CAMERA_VIEW_IDS, validTileSize, type CameraView } from './kinds'
import type { Point } from './projection'
import lightRules from './roomLightRules.json'
import { EXIT_SIDES as EXIT_SIDE_VALUES, type ExitSide } from './topWalls'
import { ASSET_NAME } from '../validators'

export const PROP_LAYER_API = 1
export const GROUND_MOTION_API = 1
export const PROP_LAYER_MANIFEST = 'layers/layers.json'
export function isPropLayerPath(path: string): boolean {
  return path === PROP_LAYER_MANIFEST || /^layers\/[a-z0-9-]{1,32}\.png$/.exec(path)?.[0] === path
}

/** The other looks a prop can change to in play (W159): opened, broken, turned over. One picture each. */
export const PROP_STATES = ['open', 'broken', 'flipped'] as const
export type PropState = typeof PROP_STATES[number]
/** 「…에 열린 그림이 없습니다」. */
export const PROP_STATE_NAMES: Record<PropState, string> = { open: '열린', broken: '부서진', flipped: '뒤집힌' }
export const propStateFile = (state: PropState): string => `states/${state}.png`
export const isPropStatePath = (path: string): boolean => PROP_STATES.some((state) => path === propStateFile(state))
/** The states a prop.json names; null when they are not written as agreed (export-bundle-spec.md 「소품의 상태 그림」). */
export function readPropStates(raw: Record<string, unknown>): PropState[] | null {
  if (raw.states === undefined) return []
  if (!object(raw.states) || raw.layers !== undefined || raw.exitFrame !== undefined) return null
  const entries = Object.entries(raw.states)
  return entries.length > 0 && entries.every(([state, value]) => isPropStatePath(`states/${state}.png`) &&
    object(value) && Object.keys(value).length === 1 && value.file === `states/${state}.png`)
    ? PROP_STATES.filter((state) => Object.hasOwn(raw.states as object, state)) : null
}
/** What makes a placed prop change in play, and what comes of it (map.json `props[].change`, W159). It never changes back. */
export interface PropChange {
  to: PropState
  /** 'use': ↑ or Z in front of it. 'hit': an attack. Missing: 'hit' to break it, else 'use'. */
  by?: 'use' | 'hit'
  /** What it withstands when hit, 1–99. Missing: 1. */
  hp?: number
  /** Passage once changed. Missing: 'walk' when broken, else as before. */
  pass?: 'walk' | 'block' | 'platform' | 'hazard'
  drop?: { asset: string; role?: 'key' }
}
/** What a prop with state pictures is given when it is newly placed. Props placed earlier never change by themselves. */
export const newPropChange = (states: readonly PropState[] | undefined): PropChange | undefined =>
  states?.length ? { to: states[0] } : undefined
/** A picture installed with a prop besides its own: a layer or a state. */
export const isPropPartPath = (path: string): boolean => isPropLayerPath(path) || isPropStatePath(path)

export type PropLightColor = keyof typeof lightRules.lightColors
export type PropLightRange = keyof typeof lightRules.lightRanges
/** A prop that gives off light (a candle, a torch). Quarter-view rooms light the floor, walls and actors around it. */
export interface PropLightSettings { color: PropLightColor; range: PropLightRange }
/** Finishing edits can keep the radius of a stored light outside the presets. */
export interface PropGlowSettings { color: PropLightColor; range: PropLightRange | number }
/** What prop.json stores: the light's color and radius, and where it shines from in the prop picture. */
export interface PropLight { color: string; radius: number; at: Point }
export const PROP_LIGHT_COLORS = Object.keys(lightRules.lightColors) as PropLightColor[]
export const PROP_LIGHT_RANGES = Object.keys(lightRules.lightRanges) as PropLightRange[]
export const PROP_LIGHT_COLOR_NAMES: Record<PropLightColor, string> = { warm: '따뜻한 색', white: '흰색' }
const RANGE_NAMES: Record<PropLightRange, string> = { small: '좁게', medium: '보통', large: '넓게' }
/** "보통 · 약 3칸": how far the light reaches in cells of this game, so the choice has a scale. */
export function propLightRangeLabel(range: PropLightRange, tileSize: number): string {
  return `${RANGE_NAMES[range]} · 약 ${Math.round(lightRules.lightRanges[range] / tileSize)}칸`
}
/** "빛 · 따뜻한 색 · 보통 · 약 3칸" for a stored light, or its raw values when they are not presets. */
export function propLightSummary(light: PropLight, tileSize: number): string {
  const settings = propLightSettings(light)
  return settings ? `빛 · ${PROP_LIGHT_COLOR_NAMES[settings.color]} · ${propLightRangeLabel(settings.range, tileSize)}` : `빛 · ${light.color} · ${light.radius}px`
}

export interface PropSettings {
  footprint: Point
  tileSize: number
  heightAllowance: number
  shadow: boolean
  exitFrame?: true
  light?: PropLightSettings
  /** Missing in old props, whose rectangular canvas must keep its original formula. */
  view?: CameraView
}

export interface CollisionBox { x: number; y: number; width: number; height: number }
/** `glow` turns the light on with these settings or off (null) in the finishing step; `light` moves its point. */
export interface PropFix { anchor?: Point; collision?: CollisionBox; light?: Point; glow?: PropGlowSettings | null }
export interface PropPlacement { footprint: Point; tileSize: number; anchor: Point; collision: CollisionBox }
export type FinishedPropSettings = Omit<PropSettings, 'light'> & { light?: PropGlowSettings }

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const propPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every(Number.isInteger)
export const isCollisionBox = (v: unknown): v is CollisionBox => object(v) && ['x', 'y', 'width', 'height'].every((k) => Number.isInteger(v[k])) && Object.keys(v).length === 4
export const isPropLightRadius = (v: unknown): v is number => typeof v === 'number' && v > 0 && v <= Number.MAX_SAFE_INTEGER
const isPresetRange = (v: unknown): v is PropLightRange => PROP_LIGHT_RANGES.some((range) => range === v)
const isPropGlowSettings = (v: unknown): v is PropGlowSettings => object(v) && Object.keys(v).length === 2 &&
  PROP_LIGHT_COLORS.some((color) => color === v.color) && (isPresetRange(v.range) || isPropLightRadius(v.range))
const isPropLightSettings = (v: unknown): v is PropLightSettings => isPropGlowSettings(v) && isPresetRange(v.range)
export const isPropLight = (v: unknown): v is PropLight => object(v) && typeof v.color === 'string' && /^#[0-9a-f]{6}$/i.test(v.color) &&
  isPropLightRadius(v.radius) && propPoint(v.at)
/** 「바닥 1×1칸 · 그림 16×48px」: the floor cells a prop stands on and the size of its picture (W60e). */
export const propSizeLabel = ([cols, rows]: Point, [width, height]: Point): string => `바닥 ${cols}×${rows}칸 · 그림 ${width}×${height}px`
export const isPropSettings = (v: unknown): v is PropSettings => object(v) && (v.light === undefined || isPropLightSettings(v.light)) && propPoint(v.footprint) && v.footprint.every((n) => n >= 1 && n <= 8) && validTileSize(v.tileSize) && typeof v.heightAllowance === 'number' && Number.isInteger(v.heightAllowance) && v.heightAllowance >= 0 && v.heightAllowance <= 8 && typeof v.shadow === 'boolean' && (v.exitFrame === undefined || (v.exitFrame === true && v.footprint.every((n) => n === 1))) && (v.view === undefined || CAMERA_VIEW_IDS.some((view) => view === v.view))
export const isPropFix = (v: unknown): v is PropFix => object(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => k === 'anchor' || k === 'collision' || k === 'light' || k === 'glow') && (v.anchor === undefined || propPoint(v.anchor)) && (v.collision === undefined || isCollisionBox(v.collision)) && (v.light === undefined || propPoint(v.light)) && (v.glow === undefined || v.glow === null || isPropGlowSettings(v.glow))

export function propCanvas(prop: FinishedPropSettings): Point {
  const [cols, rows] = prop.footprint
  if (prop.view === 'quarter') return [Math.ceil((cols + rows) * prop.tileSize / 2), Math.ceil((cols + rows) * prop.tileSize / 4 + prop.heightAllowance * prop.tileSize)]
  return [cols * prop.tileSize, (rows + prop.heightAllowance) * prop.tileSize]
}
export function defaultPropPlacement(prop: PropSettings): PropPlacement {
  const [width, height] = propCanvas(prop)
  const top = prop.heightAllowance * prop.tileSize
  return { footprint: prop.footprint, tileSize: prop.tileSize, anchor: [Math.floor(width / 2), height], collision: { x: 0, y: top, width, height: height - top } }
}

export function propFixProblem(prop: FinishedPropSettings, fix: PropFix): string | null {
  const [width, height] = propCanvas(prop)
  if (fix.anchor && (fix.anchor[0] < 0 || fix.anchor[0] > width || fix.anchor[1] < 0 || fix.anchor[1] > height)) return '기준점은 그림 안에 놓으세요.'
  const glow = fix.glow !== undefined ? fix.glow : prop.light
  if (fix.light && !glow) return '빛을 내는 소품만 빛 자리를 고칠 수 있습니다.'
  if (fix.light && (fix.light[0] < 0 || fix.light[0] > width || fix.light[1] < 0 || fix.light[1] > height)) return '빛 자리는 그림 안에 놓으세요.'
  const box = fix.collision
  if (box && (box.width < 1 || box.height < 1 || box.x < 0 || box.y < prop.heightAllowance * prop.tileSize || box.x + box.width > width || box.y + box.height > height)) return '부딪히는 영역은 차지하는 칸 안에 놓으세요.'
  return null
}

/** The light prop.json stores for these settings, shining from `at` in the prop picture. */
export function propLight(light: PropLightSettings, at: Point): PropLight {
  return { color: lightRules.lightColors[light.color], radius: lightRules.lightRanges[light.range], at }
}

function propLightPresets(light: PropLight) {
  return {
    color: PROP_LIGHT_COLORS.find((key) => lightRules.lightColors[key] === light.color.toLowerCase()),
    range: PROP_LIGHT_RANGES.find((key) => lightRules.lightRanges[key] === light.radius)
  }
}

/** The settings a stored light was made from, or null when its color or radius is not one of the presets. */
export function propLightSettings(light: PropLight): PropLightSettings | null {
  const { color, range } = propLightPresets(light)
  return color && range ? { color, range } : null
}

/**
 * The prop settings as the last finishing run made them. The finishing screen may have turned the light on or off
 * (`glow`), so the light in the saved prop.json counts over the request's setting; with no saved output the request decides.
 */
export function finishedPropSettings(prop: PropSettings, output: unknown): FinishedPropSettings {
  if (!object(output)) return prop
  const { light, ...rest } = prop
  if (!isPropLight(output.light)) return rest
  const { color, range } = propLightPresets(output.light)
  return { ...rest, light: { color: color ?? light?.color ?? 'warm', range: range ?? output.light.radius } }
}

/** W93 door frame fields of a `prop.json` with `exitFrame: true` (export-bundle-spec.md 「문틀 소품」). */
export type ExitFrameState = 'closed' | 'open' | 'locked'
/** `exitWallHeight` (W96): the frame of a quarter box wall at its full height or with the front walls low. */
export type ExitWallHeight = 'high' | 'low'
export interface ExitFrameFields { exitSide: ExitSide; exitState: ExitFrameState; exitSet: string; exitWallHeight?: ExitWallHeight }
const EXIT_SIDES: readonly unknown[] = EXIT_SIDE_VALUES
const EXIT_STATES: readonly unknown[] = ['closed', 'open', 'locked']

/**
 * The three fields together, `undefined` when none is there (an older frame the person picks by hand), `null` when only
 * some are there, one is wrong, or the prop is not a 1×1 door frame.
 */
export function readExitFrameFields(raw: Record<string, unknown>): ExitFrameFields | undefined | null {
  const { exitSide, exitState, exitSet, exitWallHeight } = raw
  if (exitSide === undefined && exitState === undefined && exitSet === undefined && exitWallHeight === undefined) return undefined
  if (raw.exitFrame !== true || !EXIT_SIDES.includes(exitSide) || !EXIT_STATES.includes(exitState) ||
      typeof exitSet !== 'string' || !ASSET_NAME.test(exitSet)) return null
  if (exitWallHeight !== undefined && ((exitWallHeight !== 'high' && exitWallHeight !== 'low') || raw.exitLayer !== undefined)) return null
  return { exitSide: exitSide as ExitSide, exitState: exitState as ExitFrameState, exitSet,
    ...(exitWallHeight !== undefined && { exitWallHeight: exitWallHeight as ExitWallHeight }) }
}
