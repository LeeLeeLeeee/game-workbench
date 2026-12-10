// Prop coordinates are canvas-edge coordinates: the bottom edge is y = canvas height.
import { CAMERA_VIEW_IDS, validTileSize, type CameraView } from './kinds'
import type { Point } from './projection'
import type { ReferenceFigure, RefPixel } from './stickFigure'
import lightRules from './roomLightRules.json'

export const PROP_LAYER_API = 1
export const GROUND_MOTION_API = 1
export const PROP_LAYER_MANIFEST = 'layers/layers.json'
export function isPropLayerPath(path: string): boolean {
  return path === PROP_LAYER_MANIFEST || /^layers\/[a-z0-9-]{1,32}\.png$/.exec(path)?.[0] === path
}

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
  if (fix.light && !glow) return '빛을 내는 프롭만 빛 자리를 고칠 수 있습니다.'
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

/** True-scale 2:1 footprint for new quarter props; preserve the fitted guide for old rectangular canvases. */
export function propDiamond(prop: PropSettings): Point[] {
  const [width, height] = propCanvas(prop)
  const [cols, rows] = prop.footprint
  if (prop.view === 'quarter') {
    const unit = prop.tileSize / 2
    const x = (width - (cols + rows) * unit) / 2 + rows * unit
    const y = height - (cols + rows) * unit / 2
    return [[x, y], [x + cols * unit, y + cols * unit / 2], [x + (cols - rows) * unit, height], [x - rows * unit, y + rows * unit / 2]]
  }
  const unit = Math.min((width - 2) / (cols + rows), (rows * prop.tileSize - 2) * 2 / (cols + rows))
  const x = (width - (cols + rows) * unit) / 2 + rows * unit
  const y = height - 1 - (cols + rows) * unit / 2
  return [[x, y], [x + cols * unit, y + cols * unit / 2], [x + (cols - rows) * unit, height - 1], [x - rows * unit, y + rows * unit / 2]]
}

/** Shared by the setup preview and the PNG attached to 01; no DOM or PNG dependency. */
export function propReference(prop: PropSettings, view: CameraView): ReferenceFigure {
  const [width, height] = propCanvas(prop)
  const pixels = new Map<string, RefPixel>()
  const line = (a: Point, b: Point, tone: RefPixel['tone']): void => {
    let [x, y] = a.map(Math.round)
    const [endX, endY] = b.map(Math.round)
    const dx = Math.abs(endX - x), dy = -Math.abs(endY - y)
    const sx = x < endX ? 1 : -1, sy = y < endY ? 1 : -1
    let error = dx + dy
    for (;;) {
      if (x >= 0 && x < width && y >= 0 && y < height) pixels.set(`${x},${y}`, { x, y, tone })
      if (x === endX && y === endY) break
      const twice = error * 2
      if (twice >= dy) { error += dy; x += sx }
      if (twice <= dx) { error += dx; y += sy }
    }
  }
  const top = prop.heightAllowance * prop.tileSize
  for (let x = 0; x < width; x += prop.tileSize) line([x, top], [x, height - 1], 'flesh_near')
  for (let y = top; y < height; y += prop.tileSize) line([0, y], [width - 1, y], 'flesh_near')
  if ((prop.view ?? view) === 'quarter') {
    const diamond = propDiamond(prop)
    diamond.forEach((point, i) => line(point, diamond[(i + 1) % 4], 'weapon'))
  } else {
    const box: Point[] = [[0, top], [width - 1, top], [width - 1, height - 1], [0, height - 1]]
    box.forEach((point, i) => line(point, box[(i + 1) % 4], 'weapon'))
  }
  line([0, height - 1], [width - 1, height - 1], 'joint')
  return { width, height, pixels: [...pixels.values()].sort((a, b) => a.y - b.y || a.x - b.x) }
}
