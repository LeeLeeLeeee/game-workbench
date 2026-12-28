import { COMBAT_FLOOR, type CombatView } from '../../../shared/play/types'
import type { GifFrame, GifResult } from '../../../shared/gif'
import type { Backdrop } from '../../assets/character/stagePicture'
import type { GifJob } from './gifWorker'
import { drawFight, type Camera, type Cast, type EffectSpot } from './skillPicture'
import { clockPast, HOME, stateAt, timeOfClock, type Fight } from './skillFight'

// The cast as a GIF: drawn anew at one screen pixel per game pixel, as the game draws it.

/** The stage's own night color. */
const PLAIN = '#0b0f15'
const STEP_MS = 10, SHORTEST_MS = 20
/** Effects may reach this far over the bodies; a larger one is cut off. */
const MOST_UP = 240

/** What the picture has to hold, in game pixels from the attacker's feet. */
export interface Extent { up: number; down: number; across: number; half: number }

export function gifCamera({ up, down, across, half }: Extent, spots: readonly EffectSpot[], view: CombatView): Camera {
  const effects = Math.max(0, ...spots.map(({ y, box }) => COMBAT_FLOOR - y - box.y))
  const high = Math.ceil(Math.max(up + 16, Math.min(MOST_UP, effects)))
  const home = Math.ceil(Math.max(across * 0.3, half + 20))
  return { width: home + Math.ceil(across), height: high + Math.ceil(down) + (view === 'side' ? 20 : 12), floor: high, zoom: 1, home, origin: HOME }
}

/** One moment. A room keeps its own colors, not darkened as on the stage: no new ones come in. The shadows are the room's also when it is left out. */
export function drawGif(ctx: CanvasRenderingContext2D, cast: Cast, time: number, camera: Camera, room: Backdrop | null, targetLeft: boolean, flatShadows?: boolean): void {
  const { width, height, floor, home } = camera
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = room ? `rgb(${room.edge.join(',')})` : PLAIN
  ctx.fillRect(0, 0, width, height)
  if (room) ctx.drawImage(room.bitmap, Math.round(home - room.at[0]), Math.round(floor - room.at[1]))
  drawFight(ctx, cast, time, camera, { flatShadows, testAt: null, targetLeft, asGame: true })
}

export interface Span { from: number; to: number }

/** The part of the fight between two moments of the cast's clock. */
export function spanTimes(fight: Fight, lead: number, { from, to }: Span): Span {
  return { from: from <= -lead ? 0 : timeOfClock(fight, from), to: to >= endClock(fight, lead) ? fight.length : timeOfClock(fight, to) }
}
/** The cast's clock when all is over: shots land and statuses end after the recovery. */
export const endClock = (fight: Fight, lead: number): number => Math.round(clockPast(fight, stateAt(fight.states, fight.length), lead))

/** Where an end of the range may be: the edges of the cuts, the recovery's end, and when all is over. */
export function rangeStops(lead: number, starts: readonly number[], recovered: number, end: number): number[] {
  return [...new Set([-lead, ...starts, recovered, end])].filter((at) => at >= -lead && at <= end).sort((a, b) => a - b)
}
const nearest = (stops: readonly number[], at: number): number => stops.reduce((best, one, index) => Math.abs(one - at) < Math.abs(stops[best] - at) ? index : best, 0)
/** The end pulled to `at`, on a stop and never past the other end. */
export function pullStop(stops: readonly number[], span: Span, end: keyof Span, at: number): Span {
  const other = nearest(stops, span[end === 'from' ? 'to' : 'from']), here = nearest(stops, at)
  return { ...span, [end]: stops[end === 'from' ? Math.min(here, other - 1) : Math.max(here, other + 1)] }
}
/** The kept range on the stops there are now: the cast may have changed since. */
export function onStops(stops: readonly number[], span: Span): Span {
  const from = Math.min(nearest(stops, span.from), stops.length - 2)
  return { from: stops[from], to: stops[Math.max(from + 1, nearest(stops, span.to))] }
}

/**
 * The moments to draw and how long each stays. The stage moves by time, not by cuts, so it is looked at every 10ms; a new
 * picture waits until the one before has had its 20ms, the shortest that viewers play as written.
 */
export class FrameTimer<T> {
  readonly frames: { picture: T; at: number; ms: number }[] = []
  constructor(private readonly same: (a: T, b: T) => boolean) {}
  see(at: number, picture: T): void {
    const last = this.frames.at(-1)
    if (last && (at - last.at < SHORTEST_MS || this.same(last.picture, picture))) return
    if (last) last.ms = at - last.at
    this.frames.push({ picture, at, ms: 0 })
  }
  end(at: number): void {
    const last = this.frames.at(-1)
    if (!last) return
    last.ms = at - last.at
    if (last.ms >= SHORTEST_MS || this.frames.length < 2) return
    this.frames.pop()
    this.frames[this.frames.length - 1].ms += last.ms
  }
}

const samePixels = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => {
  const left = new Uint32Array(a.buffer), right = new Uint32Array(b.buffer)
  return left.every((pixel, index) => pixel === right[index])
}

export interface GifCut extends GifFrame { rgba: Uint8ClampedArray; /** The moment of the fight it shows. */ at: number }

/** Draws the range a little at a time, so the window stays quick. Null once stopped. */
export async function gifFrames(draw: (ctx: CanvasRenderingContext2D, time: number) => void, camera: Camera, { from, to }: Span, stopped: () => boolean): Promise<GifCut[] | null> {
  const canvas = document.createElement('canvas')
  canvas.width = camera.width
  canvas.height = camera.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const timer = new FrameTimer(samePixels)
  let rested = performance.now()
  for (let at = from; at < to; at += STEP_MS) {
    draw(ctx, at)
    timer.see(at, ctx.getImageData(0, 0, camera.width, camera.height).data)
    if (performance.now() - rested < 12) continue
    await new Promise((resolve) => setTimeout(resolve))
    if (stopped()) return null
    rested = performance.now()
  }
  timer.end(to)
  return timer.frames.map(({ picture, at, ms }) => ({ rgba: picture, at, ms }))
}

/** Null once it was stopped; the work ends with it. */
export function encodeAway({ width, height }: Camera, frames: readonly GifCut[], scale: GifJob['scale'], stop: AbortSignal): Promise<GifResult | null> {
  if (stop.aborted) return Promise.resolve(null)
  const worker = new Worker(new URL('./gifWorker.ts', import.meta.url), { type: 'module' })
  return new Promise<GifResult | null>((resolve, reject) => {
    stop.addEventListener('abort', () => resolve(null), { once: true })
    worker.onmessage = ({ data }: MessageEvent<GifResult>) => resolve(data)
    worker.onerror = ({ message }) => reject(new Error(message || 'GIF를 만들지 못했습니다.'))
    const job: GifJob = { size: { width, height }, frames: frames.map(({ rgba, ms }) => ({ rgba, ms })), scale }
    worker.postMessage(job)
  }).finally(() => worker.terminate())
}
