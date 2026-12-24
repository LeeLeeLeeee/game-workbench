import type { SpriteSheet } from '../../../shared/types'
import type { StageBody } from '../../../shared/stageFight'
import type { Picture, StageLayout } from './stagePicture'

// Where the feet of a walk stood on the stage: green when the foot stays there over the next cuts, red as far as it slid.

export type Sole = readonly [from: number, to: number]
export interface Footprint { from: number; to: number; /** How far the foot slid when a cut changed, in px. */ slip: number; since: number }
/** `down`: the feet on the floor in the cut on show, each with its print. */
export interface Treads { prints: Footprint[]; cut: string; down: { print: Footprint; at: Sole }[] }

const SOLE_ROWS = 3
const LASTS_MS = 4500
const FADES_MS = 1200
/** What still counts as standing still, in px. */
const STEADY = 2

export const noTreads = (): Treads => ({ prints: [], cut: '', down: [] })

/** The painted stretches of the lowest rows, for every frame. `row` is the one the feet stand on. */
export function solesOf(data: Uint8ClampedArray | null, width: number, { frameWidth, frameCount }: Pick<SpriteSheet, 'frameWidth' | 'frameCount'>, row: number): Sole[][] {
  const stands = (x: number): boolean => Array.from({ length: SOLE_ROWS }, (_, up) => ((row - up) * width + x) * 4 + 3).some((at) => (data?.[at] ?? 0) > 127)
  return Array.from({ length: frameCount }, (_, frame) => {
    const soles: Sole[] = []
    let from = -1
    for (let x = 0; x <= frameWidth; x++) {
      const on = x < frameWidth && stands(frame * frameWidth + x)
      if (on && from < 0) from = x
      if (on || from < 0) continue
      if (x - from > 1) soles.push([from, x])
      from = -1
    }
    return soles
  })
}

/** How far a foot moved from one stretch of the floor to the other: a lifted heel or toe moves only one end. */
const moved = (from: Sole, to: Sole): number => {
  const ends = [to[0] - from[0], to[1] - from[1]]
  return Math.abs(ends[0]) <= Math.abs(ends[1]) ? ends[0] : ends[1]
}

/** Looks at the feet whenever the walk shows another cut. */
export function tread(treads: Treads, body: StageBody, { state, art, frame }: Picture, scale: number, now: number): void {
  if (treads.prints.length && now - treads.prints[0].since > LASTS_MS) treads.prints.shift()
  const cut = state === 'move' ? `${body.facing}:${frame}:${art.motion.name}` : ''
  if (cut === treads.cut) return
  const before = cut.split(':')[0] === treads.cut.split(':')[0] ? treads.down : []
  treads.cut = cut
  const middle = Math.floor(art.motion.sheet.frameWidth / 2)
  const feet = cut ? art.soles[frame] ?? [] : []
  treads.down = feet.map((sole) => {
    const ends = sole.map((x) => body.x + body.facing * (x - middle) * scale)
    const at: Sole = [Math.min(...ends), Math.max(...ends)]
    // A foot that still covers part of its print is the same step.
    const [same] = before.filter((foot) => foot.at[0] < at[1] && at[0] < foot.at[1]).sort((a, b) => Math.abs(moved(a.at, at)) - Math.abs(moved(b.at, at)))
    const print = same?.print ?? { from: at[0], to: at[1], slip: 0, since: now }
    const slip = same ? moved(same.at, at) : 0
    if (Math.abs(slip) > Math.abs(print.slip)) print.slip = slip
    if (!same) treads.prints.push(print)
    return { print, at }
  })
}

export function drawTreads(ctx: CanvasRenderingContext2D, { prints }: Treads, { floor, zoom }: StageLayout, camera: number, now: number): void {
  ctx.save()
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  for (const { from, to, slip, since } of prints) {
    const x = from * zoom - camera, wide = (to - from) * zoom, slid = Math.round(slip), bad = Math.abs(slid) > STEADY
    ctx.globalAlpha = Math.max(0, Math.min(1, (LASTS_MS - (now - since)) / FADES_MS))
    ctx.fillStyle = bad ? '#e6e8eb' : '#5fd48a'
    ctx.beginPath()
    ctx.roundRect(x, floor + 2, wide, 6, 3)
    ctx.fill()
    if (!bad) continue
    const long = Math.abs(slip) * zoom, start = slip < 0 ? x - long : x + wide
    ctx.fillStyle = '#ff5a4d'
    ctx.fillRect(start, floor + 1, long, 9)
    ctx.fillStyle = '#ff9a8f'
    ctx.fillText(`${Math.abs(slid)}px`, start + long / 2, floor + 22)
  }
  ctx.restore()
}
