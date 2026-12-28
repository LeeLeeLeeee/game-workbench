import { roomActorFoot, standLines, type RoomPlacement, type RoomSnapshot, type roomSprites } from './room'
import { roomImage, type RoomImage } from './roomGround'

// Match character_shadow.gd and map.gd. Measure each source picture once, even while dragging a group.
const measurements = new WeakMap<RoomImage, ReturnType<typeof measure>>()
function measure({ data, width, height }: RoomImage) {
  let end = 0, top = height, left = width, right = -1, soft = false
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const alpha = data[(y * width + x) * 4 + 3]
    if (!alpha) continue
    soft = (end === y + 1 && soft) || alpha < 255
    end = y + 1
    top = Math.min(top, y)
    left = Math.min(left, x)
    right = Math.max(right, x)
  }
  let first = width, last = -1
  for (let y = end - Math.ceil((end - top) / 4); y < end; y++) for (let x = left; x <= right; x++) {
    if (!data[(y * width + x) * 4 + 3]) continue
    first = Math.min(first, x)
    last = Math.max(last, x)
  }
  return { width: right - left + 1, height: end - top, end, soft, feet: last - first + 1 }
}

function measured(image: RoomImage) {
  const body = measurements.get(image) ?? measure(image)
  measurements.set(image, body)
  return body
}

const actorRadius = (feet: number) => Math.max(4, Math.round(feet * 0.6))

// Hoppers and quadrupeds can extend beyond the pivot, even with gaps between their feet.
export function standingShadow(image: RoomImage, cx: number, cy: number, hop: boolean) {
  const { end, height } = measured(image)
  let left = image.width, right = -1
  for (let y = Math.max(0, cy - Math.ceil(height / 20)); y < end; y++) for (let x = 0; x < image.width; x++) {
    if (image.data[(y * image.width + x) * 4 + 3] < 64) continue
    left = Math.min(left, x)
    right = Math.max(right, x)
  }
  if (right < left) return
  if (!hop) {
    // The pivot is the middle of the paws, so what reaches further on one side is a tail or a scarf.
    const half = Math.min(cx - left, right + 1 - cx)
    if (half <= 0) return
    left = cx - half
    right = cx + half - 1
  }
  const depth = Math.max(0, end - cy)
  const y = hop ? depth / 2 : 0
  const rx = actorRadius((right - left + 1) * (hop ? 1 : 1.2))
  const ry = Math.max(2, Math.round(rx * 0.28), Math.round((depth - y) * 1.4))
  return { x: (left + right + 1) / 2 - cx, y, rx, ry: hop ? Math.min(ry, Math.floor(rx * 0.7)) : ry }
}

// A lantern may reach the floor too. Keep only the nearest painted run on each side of the pivot.
function smoothRadius(image: RoomImage, cx: number, cy: number) {
  const { end, height, feet, width } = measured(image)
  const depth = Math.max(0, end - cy)
  const band = Math.ceil(height / 20)
  const fallback = actorRadius(feet)
  const old = { rx: fallback, ry: Math.max(2, Math.round(fallback * 0.28)) }
  if (cy - end > band || depth > height / 4) return old
  const top = Math.max(end - height, end - depth - band)
  function edge(start: number, step: number) {
    let last = -1
    for (let x = start; x >= 0 && x < image.width; x += step) {
      let y = top
      while (y < end && image.data[(y * image.width + x) * 4 + 3] < 64) y++
      if (y === end && last !== -1) break
      if (y < end) last = x
    }
    return last
  }
  const left = edge(cx - 1, -1), right = edge(cx, 1)
  if (left < 0 || right < 0 || right - left + 1 >= width) return old
  const rx = actorRadius((right - left + 1) * 1.2)
  return { rx, ry: Math.max(2, Math.round(rx * 0.28), Math.round(depth * 1.4)) }
}

const smoothFeet = new WeakMap<RoomImage, { cx: number; cy: number; rx: number; ry: number }>()
export function smoothShadowRadius(image: RoomImage, cx: number, cy: number) {
  const saved = smoothFeet.get(image)
  if (saved && saved.cx === cx && saved.cy === cy) return saved
  const radius = { cx, cy, ...smoothRadius(image, Math.trunc(cx), Math.trunc(cy)) }
  smoothFeet.set(image, radius)
  return radius
}

/** Collision and route widths still use the original lower quarter, even with shadows hidden. */
export function actorShadowWidth(image: RoomImage, scale: number) {
  return Math.round(2 * actorRadius(measured(image).feet) * scale)
}

const ellipses = new Map<string, RoomImage>()
// Average the covered width at four heights per pixel, matching character_shadow.gd.
function smoothEllipse(rx: number, ry: number) {
  const image = roomImage(rx * 2, ry * 2)
  for (let y = 0; y < ry; y++) {
    const spans = [0.125, 0.375, 0.625, 0.875].map(offset => rx * Math.sqrt(1 - ((y + offset) / ry) ** 2))
    for (let x = 0; x < spans[0]; x++) {
      const fill = spans.reduce((sum, half) => sum + Math.min(1, Math.max(0, half - x)), 0)
      const alpha = Math.round(102 * fill / 4)
      for (const row of [ry - 1 - y, ry + y]) {
        image.data[(row * image.width + rx - 1 - x) * 4 + 3] = alpha
        image.data[(row * image.width + rx + x) * 4 + 3] = alpha
      }
    }
  }
  return image
}

function ellipse(rx: number, ry: number, smooth = false) {
  const key = rx + ',' + ry + (smooth ? 's' : '')
  const cached = ellipses.get(key)
  if (cached) return cached
  if (smooth) {
    const image = smoothEllipse(rx, ry)
    ellipses.set(key, image)
    return image
  }
  const image = roomImage(2 * rx, 2 * ry)
  for (let y = 0; y < 2 * ry; y++) {
    const half = Math.round(rx * Math.sqrt(1 - ((y + 0.5) / ry - 1) ** 2))
    for (let x = rx - half; x < rx + half; x++) image.data[(y * image.width + x) * 4 + 3] = 102
  }
  ellipses.set(key, image)
  return image
}

/** Match character_shadow.gd after scaling to game pixels. */
export function flatShadowHeight(rx: number, ry: number) {
  return Math.min(ry, Math.max(1, Math.floor(rx * 0.4)))
}

/** Whether the flat option changes anything here: pixel art keeps its shadow, and needs no newer add-on for it. */
export const flattensShadows = (map: Pick<RoomPlacement, 'view' | 'footShadows' | 'flatShadows' | 'actors'>, actors: RoomSnapshot['actors']): boolean =>
  map.view === 'top-down' && !!map.footShadows && !!map.flatShadows &&
  map.actors.some(({ asset, noFootShadow }) => !noFootShadow && actors[asset]?.display === 'smooth' && !actors[asset].skipShadow)

export function roomFootShadow(map: RoomPlacement, room: Pick<RoomSnapshot, 'actors' | 'props'>,
  { kind, index, at, screenAt, scale }: ReturnType<typeof roomSprites>[number], ground: RoomImage) {
  if (kind !== 'actor' && kind !== 'prop') return null
  const actor = kind === 'actor'
  const mark = actor ? map.actors[index] : map.props[index]
  if (mark.noFootShadow) return null
  const person = actor ? room.actors[map.actors[index].asset] : undefined
  const prop = actor ? undefined : room.props[map.props[index].name]
  if (map.footShadows === undefined ? !person?.shadow : !map.footShadows || (person ?? prop)?.skipShadow) return null
  if (actor && at !== map.actors[index].at) return null // A hand attached to this body.
  const source = person ?? prop
  if (!source || prop?.exitFrame) return null
  const body = measured(source.image)
  const tile = map.tileSize
  const [x, y] = screenAt
  let floor = y
  let stand: ReturnType<typeof standLines>[number] | undefined
  if (prop) {
    const flat = map.view === 'quarter' ? (prop.footprint[0] + prop.footprint[1]) * tile / 4 : tile / 2
    if (map.view === 'top-down' && body.height <= prop.footprint[1] * tile && body.width >= prop.footprint[0] * tile - 2) return null
    const gap = prop.anchor[1] - body.end
    if ((body.soft && prop.display !== 'smooth') || body.height <= Math.max(flat, body.width / 2) || gap < 0 || gap > 2) return null
    if (map.view !== 'side' && (map.props[index].offset?.[1] ?? 0) < 0) return null
  }
  if (map.view === 'side') {
    let row = Math.max(0, Math.ceil(y / tile - 0.0001))
    const col = Math.floor(x / tile)
    while (row < map.size[1] && !['#', '='].includes(map.pass[row][col])) row++
    floor = row * tile
    // Only people rest on a line; a prop keeps to the cells, as in map.gd's _on_floor. Saved feet are the line's whole pixel.
    if (actor) for (const line of standLines(map, room.props)) {
      if (x < line[0] || x >= line[1] || Math.floor(line[2]) < y || line[2] >= floor) continue
      stand = line
      floor = Math.round(line[2])
    }
    if ((row === map.size[1] && !stand) || (prop && floor !== y)) return null
  }
  const smooth = person?.display === 'smooth'
  const shape = map.view !== 'side' && map.shadowLift && person?.shadowShapes && !Object.hasOwn(map.feet, map.actors[index].asset) ? person.shadowShapes.base : undefined
  const radius = shape ?? (smooth ? smoothShadowRadius(person.image, ...roomActorFoot(map, map.actors[index].asset, person.anchor)) : null)
  const rx = actor ? radius?.rx ?? actorRadius(body.feet) : Math.max(2, Math.round(body.feet * 0.6))
  const ry = radius?.ry ?? Math.max(actor ? 2 : 1, Math.round(rx * (actor ? 0.28 : 0.25)))
  const w = Math.max(1, Math.round(rx * scale)), height = Math.max(1, Math.round(ry * scale))
  const h = smooth && map.view === 'top-down' && map.flatShadows ? flatShadowHeight(w, height) : height
  if (map.view === 'side' && map.footShadows) {
    const left = Math.round(x) - w
    const image = roomImage(2 * w, h)
    const mask = ellipse(w, h, smooth)
    for (let j = 0; j < h; j++) for (let i = 0; i < 2 * w; i++) {
      const px = left + i, py = floor + j
      if (stand) {
        if (px < stand[0] || px >= stand[1]) continue
      } else if (!['#', '='].includes(map.pass[Math.floor(py / tile)]?.[Math.floor(px / tile)])) continue
      else if (ground.data[(py * ground.width + px) * 4 + 3] !== 255) continue
      image.data[(j * 2 * w + i) * 4 + 3] = mask.data[((h + j) * 2 * w + i) * 4 + 3]
    }
    return { image, x: left, y: floor, width: 2 * w, height: h }
  }
  if (smooth) {
    const dx = (shape?.x ?? 0) * (map.actors[index].facing === 'left' ? -scale : scale)
    return { image: ellipse(w, h, true), x: Math.round(x + dx) - w, y: Math.round(floor + (shape?.y ?? 0) * scale) - h, width: 2 * w, height: 2 * h }
  }
  return { image: ellipse(rx, ry), x: Math.round(x - rx * scale), y: Math.round(floor - ry * scale),
    width: Math.round(2 * rx * scale), height: Math.round(2 * ry * scale) }
}
