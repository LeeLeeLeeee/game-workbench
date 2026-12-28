import { smoothSheet } from '../sprite'
import type { Backdrop } from './stagePicture'

// What 「뛰어 보기」 draws over its room: the way of a jump, how far it goes, and where a press is still taken.

export const JUMP_COLORS = { top: '#ec7a55', late: '#81c2fa', early: '#c8a2ff', low: '#f2c94c' } as const
const NIGHT = '#0b0f15'

/** From where the feet leave the floor: x along the way, y down, in px of the game. One point for each millisecond. */
export type JumpPath = readonly (readonly [number, number])[]
/** Px of the room to px of the screen. */
export interface JumpView { width: number; height: number; zoom: number; x: (x: number) => number; y: (y: number) => number }

export function drawJumpRoom(ctx: CanvasRenderingContext2D, view: JumpView, tile: number, pass: readonly string[], picture: { backdrop: Backdrop; left: number; top: number } | null): void {
  const { width, height, zoom } = view
  ctx.fillStyle = picture ? `rgb(${picture.backdrop.edge.join(',')})` : NIGHT
  ctx.fillRect(0, 0, width, height)
  if (picture) {
    const { bitmap } = picture.backdrop
    ctx.imageSmoothingEnabled = zoom < 1
    smoothSheet(ctx, picture.backdrop)
    ctx.globalAlpha = 0.6
    ctx.drawImage(bitmap, view.x(picture.left), view.y(picture.top), bitmap.width * zoom, bitmap.height * zoom)
    ctx.globalAlpha = 1
    return
  }
  ctx.fillStyle = '#2b3746'
  pass.forEach((row, y) => [...row].forEach((cell, x) => {
    if (cell !== '.') ctx.fillRect(view.x(x * tile), view.y(y * tile), Math.ceil(tile * zoom), Math.ceil(tile * zoom))
  }))
}

function strokePath(ctx: CanvasRenderingContext2D, points: readonly (readonly [number, number])[], color: string, wide: number, dash: number[] = []): void {
  ctx.beginPath()
  points.forEach(([x, y]) => ctx.lineTo(x, y))
  ctx.setLineDash([])
  ctx.strokeStyle = '#000a'
  ctx.lineWidth = wide + 3
  ctx.stroke()
  ctx.setLineDash(dash)
  ctx.strokeStyle = color
  ctx.lineWidth = wide
  ctx.stroke()
  ctx.setLineDash([])
}

/** Every few points are enough to look round. */
const onScreen = (path: JumpPath, view: JumpView, from: { x: number; y: number }, way: number): [number, number][] =>
  path.filter((_, index) => index % 6 === 0 || index === path.length - 1).map(([x, y]) => [view.x(from.x + way * x), view.y(from.y + y)])

export interface JumpMarks {
  from: { x: number; y: number; way: 1 | -1 }
  jump: JumpPath
  /** The highest point of `jump`. */
  top: readonly [number, number]
  tap: JumpPath | null
  landing: JumpPath | null
  earlyMs?: number
  /** Past every open end: the way down on which a press still jumps. */
  late: { path: JumpPath; ends: readonly { x: number; y: number; way: 1 | -1 }[] } | null
  trail: readonly (readonly [number, number])[]
}

export function drawJump(ctx: CanvasRenderingContext2D, view: JumpView, tile: number, { from, jump, landing, top, tap, earlyMs, late, trail }: JumpMarks): void {
  const { zoom } = view, x = (along: number): number => view.x(from.x + from.way * along), floor = view.y(from.y)
  const far = jump.at(-1)?.[0] ?? 0
  const end = landing?.at(-1)
  if (earlyMs && landing && end) {
    const windowPath = landing.slice(-earlyMs - 1), early = windowPath[0]
    strokePath(ctx, onScreen(windowPath, view, from, from.way), JUMP_COLORS.early, 7)
    const left = Math.min(x(early[0]), x(end[0])) - 26, wide = Math.abs(x(end[0]) - x(early[0])) + 52, y = view.y(from.y + early[1])
    ctx.fillStyle = `${JUMP_COLORS.early}40`
    ctx.fillRect(left, y, wide, view.y(from.y + end[1]) - y)
    ctx.fillStyle = JUMP_COLORS.early
    ctx.fillRect(left, y - 1, wide, 3)
  }
  for (const end of late?.ends ?? []) strokePath(ctx, onScreen(late?.path ?? [], view, end, end.way), JUMP_COLORS.late, 7)
  if (trail.length > 1) {
    ctx.strokeStyle = '#ffffff55'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (const [tx, ty] of trail) ctx.lineTo(view.x(tx), view.y(ty))
    ctx.stroke()
  }
  strokePath(ctx, onScreen(jump, view, from, from.way), '#ffffff45', 2.5, [7, 5])
  if (landing) strokePath(ctx, onScreen(landing, view, from, from.way), '#fff', 2.5, [7, 5])
  if (tap) strokePath(ctx, onScreen(tap, view, from, from.way), JUMP_COLORS.low, 2.5, [7, 5])
  // A mark for every cell up, and one for every cell along.
  ctx.strokeStyle = '#ffffff90'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(x(top[0]), floor)
  ctx.lineTo(x(top[0]), view.y(from.y + top[1]) + 12)
  for (let up = tile; up < -top[1]; up += tile) { ctx.moveTo(x(top[0]) - 6, floor - up * zoom); ctx.lineTo(x(top[0]) + 6, floor - up * zoom) }
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.fillRect(Math.min(x(0), x(far)), floor + 10, Math.abs(x(far) - x(0)), 2)
  for (let along = tile; along < far; along += tile) ctx.fillRect(x(along) - 1, floor + 6, 2, 8)
  if (!end) return
  const foot = view.y(from.y + end[1])
  ctx.beginPath()
  ctx.moveTo(x(end[0]), foot)
  ctx.lineTo(x(end[0]) - 8, foot + 12)
  ctx.lineTo(x(end[0]) + 8, foot + 12)
  ctx.fill()
}

const TEXT_FONT = '600 12px system-ui, sans-serif'
export const TEXT_HEIGHT = 22
export function textWidth(ctx: CanvasRenderingContext2D, text: string): number {
  ctx.font = TEXT_FONT
  return Math.ceil(ctx.measureText(text).width) + 14
}
/** `at`: its middle. */
export function drawText(ctx: CanvasRenderingContext2D, text: string, [x, y]: readonly [number, number], color: string, alpha = 1): void {
  const wide = textWidth(ctx, text)
  ctx.globalAlpha = alpha
  ctx.fillStyle = '#000d'
  ctx.beginPath()
  ctx.roundRect(x - wide / 2, y - TEXT_HEIGHT / 2, wide, TEXT_HEIGHT, 5)
  ctx.fill()
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y + 0.5)
  ctx.globalAlpha = 1
}
