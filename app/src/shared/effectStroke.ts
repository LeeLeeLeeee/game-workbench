import type { PaintPixel } from './effectPixels'
import { PATH_MAX_MS, PATH_MAX_POINTS, pathPixelColumn, pathPointAt, type PathPoint, type TimedPoint } from './paths'

const PATH_ID = /^[a-z][a-z0-9-]{0,47}$/

export interface StrokeParams {
  color: string
  lifeMs: number
  drawMs: number
  /** 굵기(칸). */
  width: number
  /** 머리 뒤로 남는 꼬리 길이(ms). */
  tailMs: number
}

/**
 * 경로 선이 그리는 선의 사본. 층이 경로 판을 가리키는 순간의 점을 실어, 그리기와 보내기가 경로 파일 없이 됩니다
 * (game-workbench `SkillPathLink`가 경로 사본을 싣는 것과 같음).
 */
export type StrokeTrace =
  | { kind: 'timed'; points: TimedPoint[]; heightPx?: number }
  | { kind: 'shape'; closed: boolean; points: PathPoint[] }

export interface StrokeBody {
  style: 'stroke'
  path: { pathId: string; revision: number }
  trace: StrokeTrace
  params: StrokeParams
}

const HEX = /^#[0-9a-f]{6}$/

export const STROKE_LIMITS = {
  lifeMs: { min: 20, max: 20_000 },
  drawMs: { min: 20, max: PATH_MAX_MS },
  width: { min: 1, max: 16 },
  tailMs: { min: 0, max: 2000 }
} as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
const isPixel = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 4096

/** 층 JSON에서 「경로 선」 몸을 읽습니다. 문제는 `out`에 「params.…」처럼 적습니다. */
export function readStroke(source: Record<string, unknown>, out: string[]): StrokeBody {
  const problems: string[] = []
  const ref = isRecord(source.path) ? source.path : {}
  const pathId = typeof ref.pathId === 'string' && PATH_ID.test(ref.pathId) ? ref.pathId : ''
  if (!pathId) problems.push('path.pathId: 경로 ID가 필요합니다')
  const revision = isInt(ref.revision, 1, Number.MAX_SAFE_INTEGER) ? ref.revision : 1
  if (!isInt(ref.revision, 1, Number.MAX_SAFE_INTEGER)) problems.push('path.revision: 1 이상 정수여야 합니다')

  const rawTrace = isRecord(source.trace) ? source.trace : {}
  const rawPoints = Array.isArray(rawTrace.points) ? rawTrace.points : []
  if (rawPoints.length < 2 || rawPoints.length > PATH_MAX_POINTS) problems.push(`trace.points: 점 2–${PATH_MAX_POINTS}개가 필요합니다`)
  const points = rawPoints.map((p) => isRecord(p) && isPixel(p.x) && isPixel(p.y) ? p : (problems.push('trace.points: x, y가 -4096–4096 숫자여야 합니다'), { x: 0, y: 0 }))
  let trace: StrokeTrace
  if (rawTrace.kind === 'timed') {
    const timed = points.map((p) => ({ x: p.x as number, y: p.y as number, tMs: isInt(p.tMs, 0, PATH_MAX_MS) ? p.tMs : -1 }))
    if (timed[0]?.tMs !== 0 || timed.some((p, i) => p.tMs < 0 || (i > 0 && p.tMs <= timed[i - 1].tMs)))
      problems.push('trace.points: 첫 시각은 0이고 이후 시각은 순서대로 증가해야 합니다')
    const heightPx = rawTrace.heightPx
    if (heightPx !== undefined && !isInt(heightPx, 1, 4096)) problems.push('trace.heightPx: 1–4096 정수여야 합니다')
    trace = { kind: 'timed', points: timed, ...(isInt(heightPx, 1, 4096) ? { heightPx } : {}) }
  } else if (rawTrace.kind === 'shape') {
    if (rawTrace.closed !== undefined && typeof rawTrace.closed !== 'boolean') problems.push('trace.closed: 참/거짓이어야 합니다')
    trace = { kind: 'shape', closed: rawTrace.closed === true, points: points.map((p) => ({ x: p.x as number, y: p.y as number })) }
  } else {
    problems.push('trace.kind: timed / shape 중 하나여야 합니다')
    trace = { kind: 'shape', closed: false, points: [] }
  }

  const raw = isRecord(source.params) ? source.params : {}
  const int = (key: keyof typeof STROKE_LIMITS): number => {
    const { min, max } = STROKE_LIMITS[key]
    if (isInt(raw[key], min, max)) return raw[key]
    problems.push(`params.${key}: ${min}–${max} 정수여야 합니다`)
    return min
  }
  const color = typeof raw.color === 'string' && HEX.test(raw.color) ? raw.color : (problems.push('params.color: #rrggbb 색이어야 합니다'), '#ffffff')
  const params: StrokeParams = { color, lifeMs: int('lifeMs'), drawMs: int('drawMs'), width: int('width'), tailMs: int('tailMs') }
  if (params.drawMs > params.lifeMs) problems.push('params: 그려 나가는 시간은 전체 시간보다 길 수 없습니다')
  if (trace.kind === 'timed' && trace.points.length && params.drawMs !== trace.points.at(-1)!.tMs)
    problems.push('params.drawMs: 시간 있는 경로는 경로 길이와 같아야 합니다')
  out.push(...problems)
  return { style: 'stroke', path: { pathId, revision }, trace, params }
}

/** 이펙트 모양을 그려 나가는 시계: 길이에 비례해 `drawMs` 동안. 닫힌 선은 처음 점으로 돌아옵니다. */
export function shapeClock(points: readonly PathPoint[], closed: boolean, drawMs: number): TimedPoint[] {
  const all = closed ? [...points, points[0]] : [...points]
  const lengths = [0]
  for (let i = 1; i < all.length; i++) lengths.push(lengths[i - 1] + Math.hypot(all[i].x - all[i - 1].x, all[i].y - all[i - 1].y))
  const total = lengths.at(-1)! || 1
  return all.map((p, i) => ({ x: p.x, y: p.y, tMs: lengths[i] / total * drawMs }))
}

/**
 * 시각 `age`에 칠할 칸과 진하기(0–1). 칸은 붙는 점을 0으로 한 정수 칸이고, `flip`이면 0번 칸 앞 경계로 뒤집습니다.
 * 같은 칸은 가장 진한 값 하나만 남깁니다(game-workbench 붓과 같음).
 */
export function strokeCells(body: Pick<StrokeBody, 'trace' | 'params'>, age: number, scale = 1, flip = false): Map<string, { x: number; y: number; alpha: number }> {
  const cells = new Map<string, { x: number; y: number; alpha: number }>()
  const { trace, params } = body
  if (age < 0 || age >= params.lifeMs || trace.points.length < 2) return cells
  const timed = trace.kind === 'timed' ? trace.points : shapeClock(trace.points, trace.closed, params.drawMs)
  const head = Math.min(age, params.drawMs)
  const opacity = age <= params.drawMs ? 1 : 1 - (age - params.drawMs) / Math.max(1, params.lifeMs - params.drawMs)
  if (opacity <= 0) return cells
  const tail = trace.kind === 'timed' ? params.tailMs : Number.POSITIVE_INFINITY
  const reach = Math.max(0, params.width / 2)
  const span = Math.ceil(reach)
  const place = (p: PathPoint): PathPoint => ({ x: p.x * scale, y: p.y * scale })

  function mark(p: PathPoint, strength: number): void {
    const x = pathPixelColumn(p.x, false)
    const y = pathPixelColumn(p.y, false)
    const radius = reach * strength
    const alpha = Math.round(255 * strength * opacity)
    if (alpha <= 0) return
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue
        const cx = flip ? -(x + dx) - 1 : x + dx
        const key = cx + ',' + (y + dy)
        const old = cells.get(key)
        if (old && old.alpha >= alpha) continue
        cells.set(key, { x: cx, y: y + dy, alpha })
      }
    }
  }

  const from = Number.isFinite(tail) ? Math.max(0, head - tail) : 0
  const stamps = [from, ...timed.filter((p) => p.tMs > from && p.tMs < head).map((p) => p.tMs), head]
  for (let i = 1; i < stamps.length; i++) {
    const ta = stamps[i - 1]
    const tb = stamps[i]
    const a = place(pathPointAt(timed, ta))
    const b = place(pathPointAt(timed, tb))
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)))
    for (let step = 0; step < steps; step++) {
      const k = step / steps
      const strength = Number.isFinite(tail) ? (tail > 0 ? 1 - (head - ta - (tb - ta) * k) / tail : 0) : 1
      if (strength > 0) mark({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, strength)
    }
  }
  mark(place(pathPointAt(timed, head)), 1)
  for (const cell of cells.values()) cell.alpha /= 255
  return cells
}

/** `paintMaterial`의 「경로 선」 갈래. `color`, `alpha`는 층의 색 변화와 투명도 곡선(있으면). */
export function paintStroke(body: StrokeBody, age: number, origin: PathPoint, scale: number, flip: boolean,
  color: string | undefined, alpha: number | undefined, paint: PaintPixel): void {
  const ink = color ?? body.params.color
  const ox = Math.round(origin.x)
  const oy = Math.round(origin.y)
  for (const cell of strokeCells(body, age, scale, flip).values()) paint(ox + cell.x, oy + cell.y, 1, 1, ink, (alpha ?? 1) * cell.alpha)
}
