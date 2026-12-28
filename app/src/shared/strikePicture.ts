import type { CharacterView, DirectionId, MotionView } from './contracts/assets'
import { directionChoice, idleMotion } from './motionUse'
import { MAX_BOX, type CombatBox } from './play/types'

export interface CutPixels {
  width: number
  height: number
  feet: number
  data: Uint8Array | Uint8ClampedArray
}
export interface Tip { left: number; right: number; top: number; bottom: number }

export const angles = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: -135, n: -90, ne: -45 }
export const horizontal = (dir: DirectionId) => dir !== 's' && dir !== 'n'

/** Squared Euclidean distance to the standing silhouette, aligned at the feet.
 * First find the nearest filled row in each column. Each column then contributes
 * a parabola d² + (x-column)² along the row. Keep only the lowest segments. */
function outlineDistance(hit: CutPixels, idle: CutPixels, stride: number) {
  const { width, height, feet } = hit
  const distance = new Float64Array(stride * (height + 2)).fill(Infinity)
  const dx = Math.round((idle.width - width) / 2), dy = Math.round(idle.feet - feet)
  for (let x = 0; x < width; x++) {
    if (x + dx < 0 || x + dx >= idle.width) continue
    let last = -Infinity
    for (let y = 0; y < height; y++) {
      if (idle.data[((y + dy) * idle.width + x + dx) * 4 + 3] >= 128) last = y
      distance[(y + 1) * stride + x + 1] = (y - last) ** 2
    }
    last = Infinity
    for (let y = height - 1; y >= 0; y--) {
      const i = (y + 1) * stride + x + 1
      if (!distance[i]) last = y
      distance[i] = Math.min(distance[i], (y - last) ** 2)
    }
  }
  const columns = new Int32Array(width), starts = new Float64Array(width)
  for (let y = 0; y < height; y++) {
    const start = (y + 1) * stride + 1
    const row = distance.slice(start, start + width)
    let last = -1
    for (let x = 0; x < width; x++) {
      if (!Number.isFinite(row[x])) continue
      let cross = -Infinity
      while (last >= 0) {
        const c = columns[last]
        cross = (row[x] + x * x - row[c] - c * c) / (2 * (x - c))
        if (cross > starts[last]) break
        last--
      }
      columns[++last] = x
      starts[last] = cross
    }
    if (last < 0) continue
    let segment = 0
    for (let x = 0; x < width; x++) {
      while (segment < last && starts[segment + 1] <= x) segment++
      const c = columns[segment]
      distance[start + x] = row[c] + (x - c) ** 2
    }
  }
  return distance
}

export function weaponTip(hit: CutPixels, idle: CutPixels, scale: number, dir: DirectionId = 'e', side = false): Tip | undefined {
  const { width, height, feet, data } = hit
  const stride = width + 2
  const distance = outlineDistance(hit, idle, stride)
  // A trailing leg can move farther than the fist. Only measure the attacking side.
  const facing = horizontal(dir) ? Math.sign(Math.cos(angles[dir] * Math.PI / 180)) : 0
  const behind = (j: number) => (j % width + 0.5 - width / 2) * facing < 0
  let far = 0, back = 0, head = height
  for (let j = 0; j < width * height; j++) {
    if (data[j * 4 + 3] < 128) continue
    const row = Math.floor(j / width), d = distance[j + 2 * row + stride + 1]
    head = Math.min(head, row)
    if (behind(j)) back = Math.max(back, d)
    else far = Math.max(far, d)
  }
  if (!Number.isFinite(far) || far < 4) return
  // One connected tip, so an isolated moving foot or stray pixel doesn't enlarge the box.
  const mask = new Uint8Array(distance.length)
  for (let j = 0; j < width * height; j++) {
    const i = j + 2 * Math.floor(j / width) + stride + 1
    if (distance[i] >= far * 0.6 ** 2 && data[j * 4 + 3] >= 128 && !behind(j)) mask[i] = 1
  }
  const neighbours = [-stride - 1, -stride, -stride + 1, -1, 1, stride - 1, stride, stride + 1]
  let largest = 1, bounds: Tip | undefined
  let selected: number[] = []
  const queue: number[] = []
  for (let start = mask.indexOf(1); start !== -1; start = mask.indexOf(1, start + 1)) {
    queue.length = 0
    queue.push(start)
    mask[start] = 0
    let l = width, r = 0, t = height, b = 0
    for (const i of queue) {
      const x = i % stride - 1, y = Math.floor(i / stride) - 1
      l = Math.min(l, x)
      r = Math.max(r, x + 1)
      t = Math.min(t, y)
      b = Math.max(b, y + 1)
      for (const step of neighbours) {
        if (!mask[i + step]) continue
        mask[i + step] = 0
        queue.push(i + step)
      }
    }
    if (queue.length <= largest) continue
    largest = queue.length
    if (side) selected = queue.slice()
    bounds = { left: l, right: r, top: t, bottom: b }
  }
  if (!bounds) return
  // A weapon swung behind or overhead leaves only the stepping foot in front. That foot is not the strike.
  if (back > far * 2 && bounds.top - feet > (head - feet) / 4) return
  let { left, right, top, bottom } = bounds
  if (side) {
    // The distance mask locates the end, but can clip a glove. Trace its soft edges
    // from the selected pixels. Ignore long unbroken runs leading back into the arm.
    const pad = Math.ceil(Math.max(right - left, bottom - top) / 2) + 1
    const { left: x0, right: x1, top: y0, bottom: y1 } = bounds
    const edge = (i: number, step: number) => {
      if (mask[i + step]) return
      for (let j = i; ; j += step) {
        const x = j % stride - 1, y = Math.floor(j / stride) - 1
        if (x < 0 || x >= width || y < 0 || y >= height || data[(y * width + x) * 4 + 3] < 16) return j - step
        if (x < x0 - pad || x >= x1 + pad || y < y0 - pad || y >= y1 + pad || behind(y * width + x)) return
      }
    }
    for (const i of selected) mask[i] = 1
    // Complete the vertical runs first so the horizontal ones include the glove’s shoulders.
    for (const step of [-stride, stride, -1, 1]) for (const i of selected) {
      const end = edge(i, step)
      if (end === undefined || end === i) continue
      const x = end % stride - 1, y = Math.floor(end / stride) - 1
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + 1)
      for (let j = end; !mask[j]; j -= step) {
        mask[j] = 1
        if (Math.abs(step) === stride) selected.push(j)
      }
    }
  }
  return { left: (left - width / 2) * scale, right: (right - width / 2) * scale, top: (top - feet) * scale, bottom: (bottom - feet) * scale }
}

export type ReadCut = (motion: MotionView, cut: number) => CutPixels | undefined
export interface StrikePicture { dir: DirectionId; motion: MotionView; tip?: Tip }

function mirrored(cut: CutPixels): CutPixels {
  const { width, height } = cut
  const from = new Uint32Array(cut.data.slice().buffer), to = new Uint32Array(from.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) to[y * width + x] = from[(y + 1) * width - 1 - x]
  return { ...cut, data: new Uint8Array(to.buffer) }
}

/** `side`: a side room only shows the right-facing picture and mirrors it, and its distance is read as drawn. */
export function strikePictures(actor: CharacterView, attack: MotionView, cut: number, read: ReadCut, sidesOnly = false, side = false): StrikePicture[] {
  const { motions, directions } = actor
  const base = motions.find(m => m.name === attack.of) ?? attack
  const dirs: DirectionId[] = !directions ? ['e'] : side ? [directions.set === 'quarter' ? 'se' : 'e'] : directions.set === 'quarter' ? ['se', 'ne', 'nw', 'sw'] : ['s', 'e', 'n', 'w']
  return dirs.flatMap(dir => {
    if (sidesOnly && !horizontal(dir)) return []
    const choice = directions && directionChoice(motions, base, directions, dir, false)
    if (choice && choice.source !== dir) return []
    const motion = choice?.motion ?? base
    if (cut >= motion.sheet.frameCount) return []
    const plain = idleMotion(motions)
    const stand = plain && directions ? directionChoice(motions.filter(m => !m.unregistered), plain, directions, dir, true) : plain && { motion: plain, flip: false }
    const hit = read(motion, cut), pose = stand && read(stand.motion, 0)
    const still = pose && stand.flip ? mirrored(pose) : pose
    const tip = hit && still && weaponTip(hit, still, actor.gameScale ?? 1, dir, side)
    return [{ dir: side ? 'e' : dir, motion, tip }]
  })
}

/** Screen height is not floor distance. Only use the horizontal component, including on diagonal views. */
export function strikeReach(pictures: StrikePicture[]): { start: number; end: number } | undefined {
  const ranges = pictures.flatMap(({ dir, tip }) => {
    if (!tip || !horizontal(dir)) return []
    const cos = Math.cos(angles[dir] * Math.PI / 180)
    const a = tip.left / cos, b = tip.right / cos
    if (Math.max(a, b) < 4) return []
    return [{ start: Math.min(a, b), end: Math.max(a, b) }]
  })
  if (!ranges.length) return
  return { start: Math.max(2, Math.floor(Math.min(...ranges.map(r => r.start)))), end: Math.ceil(Math.max(...ranges.map(r => r.end))) }
}

export function forwardBox(box: CombatBox, reach: { start: number; end: number }, head: boolean): CombatBox {
  const x = Math.min(MAX_BOX, head ? reach.start : 2)
  return { ...box, x, width: Math.max(1, Math.min(MAX_BOX, reach.end - x)) }
}

/** The same rectangle rotates in every direction. Keep both edges and cover the centre line. */
export function centeredBand(box: CombatBox, lateral?: number): CombatBox {
  const half = Math.min(MAX_BOX / 2, Math.max(-box.y, box.y + box.height, lateral === undefined ? 0 : Math.round(Math.abs(lateral)) + 1))
  return { ...box, y: -half, height: 2 * half }
}

/** A first box can still use the side silhouettes when there is no distinct tip. */
export function firstStrikeBox(actor: CharacterView, motion: MotionView, cut: number, read: ReadCut, fallback: CombatBox): CombatBox {
  if (!actor.directions) return fallback
  let edge = 0
  const pictures = strikePictures(actor, motion, cut, (m, frame) => {
    const pixels = read(m, frame)
    if (!pixels || !(m.name === motion.name || m.of === motion.name)) return pixels
    const { width, height, data } = pixels
    const sign = (m.dir ?? actor.directions?.base)?.endsWith('w') ? -1 : 1
    for (let i = 0; i < width * height; i++) {
      if (data[4 * i + 3] >= 128) edge = Math.max(edge, (i % width + 0.5 - width / 2) * sign + 0.5)
    }
    return pixels
  }, true)
  const reach = strikeReach(pictures)
  if (reach) return forwardBox(fallback, { ...reach, end: Math.max(14, reach.end) }, false)
  return edge ? forwardBox(fallback, { start: 2, end: Math.max(14, Math.ceil(edge * (actor.gameScale ?? 1))) }, false) : fallback
}

export interface WeaponPick { dir: DirectionId; x: number; y: number }

/** A click on the front/back picture tells us the lateral position, never the height above the floor. */
export function pickedBox(box: CombatBox, reach: { start: number; end: number }, pick: WeaponPick, top: boolean, head: boolean): CombatBox {
  const { dir, x, y } = pick
  const angle = angles[dir] * Math.PI / 180
  const radius = Math.max(3, Math.round((reach.end - reach.start) / 2))
  const side = top && !horizontal(dir)
  if (top && !head) {
    const band = centeredBand(box, side ? x : undefined)
    const end = Math.max(box.x + box.width, reach.end, side ? 0 : Math.round(x / Math.cos(angle)) + radius)
    return forwardBox(band, { ...reach, end }, false)
  }
  const center = side ? -x * Math.sign(Math.sin(angle)) : top ? 0 : y
  const depth = Math.max(radius, top ? Math.round(Math.abs(center)) + 1 : 0)
  const band = { ...box, y: Math.max(-MAX_BOX, Math.min(MAX_BOX, Math.round(center) - depth)), height: Math.min(MAX_BOX, depth * 2) }
  if (side) return forwardBox(band, reach, head)
  const forward = x / Math.cos(angle)
  const start = Math.max(2, Math.round(forward) - radius)
  return forwardBox(band, { start, end: Math.max(start + 1, Math.round(forward) + radius) }, head)
}
