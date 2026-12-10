import { z } from 'zod'
import type { CombatView } from './combat'
import { PLAY_ID } from './validators'

export const PATH_MAX_POINTS = 1024
export const PATH_MAX_MS = 10_000
export const PATH_VIEWS = ['side', 'quarter', 'top-down'] as const
export const PATH_ANCHORS = ['actorFeet', 'canvasCenter'] as const
export type PathView = typeof PATH_VIEWS[number]
export type PathAnchor = typeof PATH_ANCHORS[number]

export function normalizeMeaning(value: string): string {
  return value.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ').replace(/\p{Cc}/gu, '').trim()
}

const size = z.int().min(1).max(4096)
const pixel = z.number().min(-4096).max(4096)
const point = z.strictObject({ x: pixel, y: pixel })
const timedPoint = point.extend({ tMs: z.int().min(0).max(PATH_MAX_MS) })
const head = {
  version: z.literal(1),
  id: z.string().regex(PLAY_ID),
  revision: z.int().min(1),
  name: z.string().refine((value) => !!value.trim() && [...value].length <= 40, '이름은 1–40자로 적어 주세요.'),
  createdAt: z.iso.datetime(),
  view: z.enum(PATH_VIEWS),
  meaning: z.string().refine((value) => value === normalizeMeaning(value) && value.length > 0 && [...value].length <= 300,
    '선의 뜻을 1–300자로 적어 주세요.'),
  // Paths are drawn in aixel (M33e): weaponTip, effectShape, projectile. `bodyMotion` (몸이 움직이는 길) is no longer
  // offered (M35c) but an old revision that names it still reads.
  preset: z.enum(['weaponTip', 'effectShape', 'projectile', 'bodyMotion']).optional(),
  anchor: z.enum(PATH_ANCHORS),
  backdrop: z.strictObject({ width: size, height: size, characterId: z.string().min(1).optional(), heightPx: size.optional() })
}

const pathSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...head, kind: z.literal('timed'), points: timedPoint.array().min(2).max(PATH_MAX_POINTS) }),
  z.strictObject({ ...head, kind: z.literal('shape'), closed: z.boolean().optional(), points: point.array().min(2).max(PATH_MAX_POINTS) })
]).superRefine((value, ctx) => {
  const distinct = new Set(value.points.map(({ x, y }) => x + ',' + y)).size
  if (distinct < (value.kind === 'shape' && value.closed ? 3 : 2))
    ctx.addIssue({ code: 'custom', path: ['points'], message: '서로 다른 위치를 더 그려 주세요.' })
  if (value.kind === 'timed' && (value.points[0]?.tMs !== 0 || value.points.some((p, i) => i > 0 && p.tMs <= value.points[i - 1].tMs)))
    ctx.addIssue({ code: 'custom', path: ['points'], message: '첫 시각은 0이고 이후 시각은 순서대로 증가해야 합니다.' })
})

export type PathRevision = z.infer<typeof pathSchema>
export type TimedPath = Extract<PathRevision, { kind: 'timed' }>
export type PathPoint = z.infer<typeof point>
export type TimedPoint = z.infer<typeof timedPoint>
export type PathRef = Pick<PathRevision, 'id' | 'revision'>
export type PathSaveBase = PathRef & { latestRevision?: number }
export type PathDraft = Omit<TimedPath, 'version' | 'id' | 'revision' | 'createdAt'>
export type PathResult<T> = { ok: true; value: T } | { ok: false; message: string }
export type PathSnapshot = { path: PathRevision; sha256: string }
export type PathListing = { revisions: (PathRef & { name: string })[]; problems: string[] }

function check<T>(schema: z.ZodType<T>, value: unknown): PathResult<T> {
  const result = schema.safeParse(value)
  return result.success ? { ok: true, value: result.data } : {
    ok: false, message: result.error.issues.map(({ path, message }) => {
      if (path.length === 1 && (path[0] === 'name' || path[0] === 'meaning')) return message
      return [path.join('.'), message].filter(Boolean).join(' · ')
    }).join(' / ')
  }
}

export const parsePath = (value: unknown): PathResult<PathRevision> => check(pathSchema, value)
export function pathValue<T>(result: PathResult<T>): T {
  if (!result.ok) throw new Error(result.message)
  return result.value
}

const placementSchema = z.strictObject({
  targetHeightPx: size.optional(), scale: z.number().min(0.01).max(16), offsetX: pixel, offsetY: pixel
})

export type PathPlacement = z.infer<typeof placementSchema>
export const DEFAULT_PATH_PLACEMENT: PathPlacement = { scale: 1, offsetX: 0, offsetY: 0 }

const sourceSchema = z.strictObject({
  path: pathSchema, sha256: z.string().regex(/^[a-f0-9]{64}$/), placement: placementSchema
})
export type PathSource = z.infer<typeof sourceSchema>
export const parsePathSource = (value: unknown): PathResult<PathSource> => check(sourceSchema, value)
export const parsePlacement = (value: unknown): PathResult<PathPlacement> => check(placementSchema, value)

const skillPathLinkSchema = sourceSchema.extend({ version: z.literal(1), startFrame: z.int().min(0) })
  .refine(({ path }) => isSkillGuidePath(path), '발을 기준으로 그린 옆모습의 시간 있는 경로를 골라 주세요.')

export type SkillPathLink = z.infer<typeof skillPathLinkSchema>
export type SkillPathLinkEntry = { link: SkillPathLink; original: boolean }
export type SkillPathLinkEdit = { ref: PathRef; sha256: string; startFrame: number; placement: PathPlacement }
export const parseSkillPathLink = (value: unknown): PathResult<SkillPathLink> => check(skillPathLinkSchema, value)

export function isSkillGuidePath(path: PathRevision): path is TimedPath {
  return path.kind === 'timed' && path.view === 'side' && path.anchor === 'actorFeet'
}

export function skillPathRange(path: TimedPath, start: number, motionEnd: number): { end: number; clipped: number } {
  const end = start + path.points.at(-1)!.tMs
  return { end: Math.min(end, motionEnd), clipped: Math.max(0, end - motionEnd) }
}

export function pathScale(path: PathRevision, placement: PathPlacement): number {
  const source = path.backdrop.heightPx
  return placement.scale * (source && placement.targetHeightPx ? placement.targetHeightPx / source : 1)
}

export function placePathPoint(point: PathPoint, path: PathRevision, placement: PathPlacement, left = false): PathPoint {
  const scale = pathScale(path, placement)
  const x = point.x * scale + placement.offsetX
  return { x: left ? -x : x, y: point.y * scale + placement.offsetY }
}

/** Mirror a pixel column around the integer boundary before column 0 (effect strokes from aixel use it, M35a). */
export function pathPixelColumn(x: number, left: boolean): number {
  const column = Math.floor(x + 0.5)
  return left ? -column - 1 : column
}

export const PATH_VIEW_NOTICE ='전투 시점과 제작 시점이 모두 옆모습인 게임에서 옆모습 경로를 적용할 수 있습니다.'

export function pathGameView(combatView: CombatView | undefined, productionView: PathView): PathView {
  return combatView === 'top' ? 'top-down' : productionView
}

export function pathPointAt(points: readonly TimedPoint[], tMs: number): PathPoint {
  const last = points.length - 1
  if (tMs <= points[0].tMs) return points[0]
  if (tMs >= points[last].tMs) return points[last]
  let lo = 0
  let hi = last
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (points[mid].tMs <= tMs) lo = mid
    else hi = mid
  }
  const a = points[lo]
  const b = points[hi]
  const fraction = (tMs - a.tMs) / (b.tMs - a.tMs)
  return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction }
}
