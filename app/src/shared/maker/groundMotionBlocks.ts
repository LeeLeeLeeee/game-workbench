import { unprojectHeight } from './heightGeometry'
import { mapTileHeight, type MapSettings, type MapV3 } from './map'
import type { RoomImage, RoomTiles, RoomTileFrame } from './roomGround'

export interface GroundMotion {
  version: 1
  file: 'map-ground-motion.png'
  block: [number, number]
  groups: {
    tileset: string
    durations: number[]
    rows: [number, number]
    places: [number, number, number][]
  }[]
}

type Bounds = [number, number, number, number]
export type MotionOverlapCell = { cell: [number, number]; tilesets: string[] }

const alphaShift = new Uint8Array(Uint32Array.of(255).buffer)[0] === 255 ? 24 : 0
const pixels = ({ data }: RoomImage): Uint32Array =>
  data.byteOffset % 4 === 0 ? new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
    : new Uint32Array(Uint8Array.from(data).buffer)
const sameRow = (a: Uint32Array, b: Uint32Array): boolean => a.every((pixel, i) => pixel === b[i])

function addRow(rows: Uint32Array[], matching: Map<number, number[]>, sequence: Uint32Array): number {
  let hash = 0
  for (const pixel of sequence) hash = Math.imul(hash ^ pixel, 16777619)
  const candidates = matching.get(hash) ?? []
  const found = candidates.find(index => sameRow(sequence, rows[index]))
  if (found !== undefined) return found
  const index = rows.push(sequence) - 1
  candidates.push(index)
  matching.set(hash, candidates)
  return index
}

/** Mirrors tools/map/map_geometry.py::render_ground_motion. */
export function buildGroundMotion(settings: MapSettings, map: Partial<Pick<MapV3, 'heights' | 'stairs' | 'terrainOrder'>>,
  animated: RoomTiles[], used: Map<RoomTiles, Bounds>, ground: RoomImage,
  draw: (bounds: Bounds, set: RoomTiles, frame: RoomTileFrame) => RoomImage, blocks = new Map<number, Uint8Array>()) {
  const { width, height } = ground
  const basePixels = pixels(ground)
  const w = settings.tileSize, h = mapTileHeight(settings), area = w * h
  const motion: GroundMotion = { version: 1, file: 'map-ground-motion.png', block: [w, h], groups: [] }
  const rows: Uint32Array[] = []
  const hasHeight = settings.view === 'quarter' && (map.heights || map.stairs?.length)
  const stairs = new Set(map.stairs?.map(({ cell }) => cell.join()))
  let maxCuts = 0

  for (const set of animated) {
    const bounds = used.get(set)
    if (!bounds || !set.motion) continue
    const [left, top, right, bottom] = bounds
    const cropWidth = right - left
    const { cuts, durations } = set.motion
    const frames = cuts.slice(1).map(frame => pixels(draw(bounds, set, frame)))
    const places: [number, number, number][] = []
    const firstRow = rows.length
    const matching = new Map<number, number[]>()
    for (let y = Math.floor(top / h) * h; y < bottom; y += h) {
      for (let x = Math.floor(left / w) * w; x < right; x += w) {
        let sequence: Uint32Array | undefined
        for (let py = Math.max(y, top); py < Math.min(y + h, bottom, height); py++) {
          for (let px = Math.max(x, left); px < Math.min(x + w, right, width); px++) {
            const i = py * width + px
            const offset = (py - y) * w + px - x
            if (ground.data[i * 4 + 3] !== 255) continue
            const original = basePixels[i]
            const local = (py - top) * cropWidth + px - left
            if (!frames.some((frame) => frame[local] !== original)) continue
            if (frames.some((frame) => ((frame[local] >>> alphaShift) & 255) !== 255)) continue
            if (hasHeight) {
              const [u, v] = unprojectHeight(settings, [px + 0.5, py + 0.5]).map(Math.floor)
              if (Number(map.heights?.[v]?.[u] ?? 0) > 0 || stairs.has(u + ',' + v)) continue
            }
            sequence ??= new Uint32Array(area * cuts.length)
            sequence[offset] = original
            frames.forEach((frame, k) => { sequence![area * (k + 1) + offset] = frame[local] })
          }
        }
        if (!sequence) continue
        places.push([x, y, addRow(rows, matching, sequence) - firstRow])
      }
    }
    if (!places.length) continue
    motion.groups.push({ tileset: set.name ?? '', durations, rows: [firstRow, rows.length - firstRow], places })
    maxCuts = Math.max(maxCuts, cuts.length)
  }
  let count = 0
  const [cols, cellRows] = settings.size
  const affected = new Map<number, Set<string>>()
  if (map.terrainOrder && motion.groups.length > 1) {
    // Nonzero in the first cut means the final composite actually changes and stays opaque.
    // Compare only blocks placed by multiple groups. Rows can be shared by unrelated places.
    const prior = new Map<number, Uint32Array[]>()
    for (const group of motion.groups) for (const [x, y, index] of group.places) {
      const key = y * width + x
      const sequence = rows[group.rows[0] + index]
      const previous = prior.get(key)
      if (!previous) {
        prior.set(key, [sequence])
        continue
      }
      let mask = blocks.get(key)
      for (let i = 0; i < area; i++) {
        if (!sequence[i] || mask?.[i] || !previous.some(row => row[i])) continue
        if (!mask) blocks.set(key, mask = new Uint8Array(area))
        mask[i] = 1
        count++
      }
      previous.push(sequence)
    }
  }

  if (count) {
    const raw = rows.splice(0)
    maxCuts = 0
    motion.groups = motion.groups.filter(group => {
      const matching = new Map<number, number[]>()
      const start = rows.length
      group.places = group.places.filter(place => {
        const [x, y, index] = place
        const mask = blocks.get(y * width + x)
        let sequence = raw[group.rows[0] + index]
        if (mask) {
          sequence = sequence.slice()
          for (let i = 0; i < area; i++) {
            if (!mask[i] || !sequence[i]) continue
            for (let j = i; j < sequence.length; j += area) sequence[j] = 0
            const px = x + i % w + 0.5, py = y + Math.floor(i / w) + 0.5
            const [u, v] = settings.view === 'quarter' ? unprojectHeight(settings, [px, py]) : [px / w, py / h]
            const cell = Math.min(cellRows - 1, Math.max(0, Math.floor(v))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(u)))
            let names = affected.get(cell)
            if (!names) affected.set(cell, names = new Set())
            names.add(group.tileset)
          }
          if (!sequence.subarray(0, area).some(Boolean)) return false
        }
        place[2] = addRow(rows, matching, sequence) - start
        return true
      })
      group.rows = [start, rows.length - start]
      if (group.places.length) maxCuts = Math.max(maxCuts, group.durations.length)
      return group.places.length > 0
    })
  }
  const cells = count ? [...affected].sort(([a], [b]) => a - b).map(([cell, names]): MotionOverlapCell => ({
    cell: [cell % cols, Math.floor(cell / cols)], tilesets: [...names]
  })) : undefined
  if (!motion.groups.length) return { value: null, count, cells }
  const image = { width: w * maxCuts, height: h * rows.length, data: new Uint8Array(area * maxCuts * rows.length * 4) }
  const atlas = pixels(image)
  rows.forEach((sequence, row) => {
    for (let k = 0; k < sequence.length / area; k++) {
      for (let y = 0; y < h; y++) {
        const offset = k * area + y * w
        atlas.set(sequence.subarray(offset, offset + w), (row * h + y) * image.width + k * w)
      }
    }
  })
  return { value: { image, motion }, count, cells }
}
