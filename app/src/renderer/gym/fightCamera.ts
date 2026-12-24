import type { ArenaShape, ArenaState } from '../../shared/arena'
import type { MotionView } from '../../shared/types'
import type { Backdrop } from '../assets/character/stagePicture'
import { bodyFrame, type ArenaPicture } from './arenaPicture'
import { reachOf } from './fightReach'

// 저장한 싸움의 화면: how far the stage goes in, the same for the whole fight.

export interface Bounds { left: number; top: number; right: number; bottom: number }
export interface FightExtent {
  /** Where the attacker, the reach, the shots and everyone they ever touch pass, in both fights. */
  main: Bounds
  /** The others, by id: nothing ever reaches them. */
  rest: ReadonlyMap<string, Bounds>
}
export interface FightCamera { x: number; y: number; width: number; height: number; zoom: number
  /** Who would be cut off by the edge, and is left out of the picture instead. */
  hidden: ReadonlySet<string> }
export interface FightLook { extent: FightExtent; room: Backdrop | null; /** Where the room's floor lies: the height the attacker starts at. */ floor: number; home: number }

/** Screen pixels kept free: over the figures for the hit points, under them for the reach. */
export const FIGHT_MARGIN = { side: 24, top: 52, bottom: 36 }

const union = (a: Bounds, b: Bounds): Bounds => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) })
const inside = (a: Bounds, b: Bounds): boolean => a.left >= b.left && a.top >= b.top && a.right <= b.right && a.bottom <= b.bottom
export function shapeBounds(shape: ArenaShape): Bounds {
  if (shape.kind === 'circle') return { left: shape.x - shape.radius, right: shape.x + shape.radius, top: shape.y - shape.radius, bottom: shape.y + shape.radius }
  const xs = shape.corners.map(({ x }) => x), ys = shape.corners.map(({ y }) => y)
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
}

const drawn = new WeakMap<ImageBitmap, Bounds>()
/** The part of a frame any cut of the motion draws on, in sheet pixels. */
function drawnPart(bitmap: ImageBitmap, { frameWidth, frameHeight }: MotionView['sheet']): Bounds {
  const known = drawn.get(bitmap)
  if (known) return known
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
  const part = { left: frameWidth, top: frameHeight, right: 0, bottom: 0 }
  if (ctx) {
    ctx.drawImage(bitmap, 0, 0)
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    for (let y = 0; y < frameHeight; y++) for (let x = 0; x < bitmap.width; x++) {
      if (!data[(y * bitmap.width + x) * 4 + 3]) continue
      const at = x % frameWidth
      part.left = Math.min(part.left, at); part.right = Math.max(part.right, at + 1); part.top = Math.min(part.top, y); part.bottom = Math.max(part.bottom, y + 1)
    }
  }
  const found = part.right > part.left ? part : { left: 0, top: 0, right: frameWidth, bottom: frameHeight }
  drawn.set(bitmap, found)
  return found
}

/** A figure around its feet, whichever way it looks. */
function figure(parts: readonly [MotionView | null, ImageBitmap | null | undefined][], scale: number): Bounds {
  return parts.flatMap(([motion, bitmap]) => {
    if (!motion || !bitmap) return []
    const part = drawnPart(bitmap, motion.sheet), { left, top } = bodyFrame(motion, scale, true)
    const reach = Math.max(left - part.left * scale, part.right * scale - left)
    return [{ left: -reach, right: reach, top: part.top * scale - top, bottom: part.bottom * scale - top }]
  }).reduce(union, { left: -8, right: 8, top: -16, bottom: 0 })
}

/** Canvas pixels to a map pixel at which no sheet pixel of these figures is lost: at least two, and even, so that two pixels always fill one 64-bit number. */
export function compareScale(scales: readonly number[]): number {
  return Math.max(2, 2 * Math.ceil(1 / Math.min(...scales) / 2))
}

const at = ({ x, y }: { x: number; y: number }, box: Bounds): Bounds => ({ left: x + box.left, right: x + box.right, top: y + box.top, bottom: y + box.bottom })

export function fightExtent(pictures: readonly ArenaPicture[]): FightExtent {
  const touched = new Set(pictures.flatMap(({ replay }) => (replay.at(-1)?.events ?? []).flatMap(({ target }) => target === undefined ? [] : [target])))
  let main: Bounds | null = null
  const rest = new Map<string, Bounds>()
  for (const { replay, bundle: { skill }, view, attack, attackImage, idle, idleImage, victim, targetImage, target, targetImages, scale } of pictures) {
    const attacker = figure([[attack, attackImage], [idle, idleImage]], scale.attacker)
    const other = figure([[victim, targetImage], ...(target?.motions ?? []).map((motion): [MotionView, ImageBitmap | undefined] => [motion, targetImages.get(motion.name)])], scale.target)
    const add = (box: Bounds): void => { main = main ? union(main, box) : box }
    for (const state of replay) {
      add(at(state, attacker))
      const reach = reachOf(skill, state, view)
      if (reach?.shape) add(shapeBounds(reach.shape))
      for (const shot of state.shots) add(at(shot, { left: -8, right: 8, top: -8, bottom: 8 }))
      for (const one of state.targets) {
        const box = at(one, other)
        if (touched.has(one.id)) { add(box); continue }
        const known = rest.get(one.id)
        rest.set(one.id, known ? union(known, box) : box)
      }
    }
  }
  return { main: main ?? { left: 0, top: 0, right: 1, bottom: 1 }, rest }
}

/** The closest view of a stage of this size that holds the fight; `pixels`: screen pixels to a CSS pixel. */
export function fightCamera({ main, rest }: FightExtent, size: { width: number; height: number }, pixels: number): FightCamera {
  const { side, top, bottom } = FIGHT_MARGIN
  const zoomOf = (box: Bounds): number => {
    const fit = Math.min((size.width - side * 2) / (box.right - box.left), (size.height - top - bottom) / (box.bottom - box.top))
    return fit >= 1 ? Math.floor(fit * pixels) / pixels : Math.max(0.1, fit)
  }
  // Who stands higher must leave the hit points over the others' heads free.
  const clear = (one: Bounds, zoom: number): boolean => one.top >= main.top || one.bottom <= main.top - top / zoom
  const everyone = [...rest.values()].filter((one) => clear(one, zoomOf(main))).reduce(union, main), all = zoomOf(everyone) === zoomOf(main), box = all ? everyone : main, zoom = zoomOf(box)
  const width = size.width / zoom, height = size.height / zoom, step = zoom * pixels
  const x = Math.round(((box.left + box.right - width) / 2) * step) / step, y = Math.round((box.bottom + bottom / zoom - height) * step) / step
  const seen = { left: x, top: y, right: x + width, bottom: y + height }
  return { x, y, width, height, zoom, hidden: new Set([...rest].filter(([, one]) => !inside(one, seen) || !clear(one, zoom)).map(([id]) => id)) }
}

/** What the camera shows of a moment: nobody it leaves out, and no body box it would cut. */
export function seenState(state: ArenaState, camera: FightCamera): ArenaState {
  if (!camera.hidden.size) return state
  const seen = { left: camera.x, top: camera.y, right: camera.x + camera.width, bottom: camera.y + camera.height }
  return { ...state, targets: state.targets.filter(({ id }) => !camera.hidden.has(id)), hurtShapes: state.hurtShapes?.filter((shape) => inside(shapeBounds(shape), seen)) }
}
