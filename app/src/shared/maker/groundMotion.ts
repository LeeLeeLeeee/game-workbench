import { unprojectHeight } from './heightGeometry'
import { mapCanvas, mapTileHeight, type MapSettings, type MapV3 } from './map'
import { hasDesignBackground, renderRoomGround, roomImage, terrainOrder, type RoomImage, type RoomTiles } from './roomGround'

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

type GroundMap = Parameters<typeof renderRoomGround>[1] & Partial<Pick<MapV3, 'heights' | 'stairs'>>
type NamedTiles = RoomTiles & { name: string }

const alphaShift = new Uint8Array(Uint32Array.of(255).buffer)[0] === 255 ? 24 : 0
const pixels = ({ data }: RoomImage): Uint32Array =>
  data.byteOffset % 4 === 0 ? new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
    : new Uint32Array(Uint8Array.from(data).buffer)
const sameRow = (a: Uint32Array, b: Uint32Array): boolean => a.every((pixel, i) => pixel === b[i])

/** Mirrors tools/map/map_geometry.py::render_ground_motion. */
export function renderGroundMotion(settings: MapSettings, map: GroundMap, sets: readonly NamedTiles[],
  materials?: Readonly<Record<string, RoomImage>>, base?: RoomImage): { image: RoomImage; motion: GroundMotion } | null {
  const animated = sets.filter((set) => set.motion).sort((a, b) => terrainOrder(a.name, b.name))
  if (!animated.length || (settings.view === 'side' && hasDesignBackground(map.pictures))) return null
  const used = new Map<RoomTiles, [number, number, number, number]>()
  const hiddenPixels = new Map<RoomImage, Uint32Array>()
  const [canvasWidth, canvasHeight] = mapCanvas(settings)
  const motionOverlapPixels = map.terrainOrder ? new Uint8Array(canvasWidth * canvasHeight) : undefined
  const first = renderRoomGround(settings, map, sets, undefined, materials, { used, hiddenPixels, motionOverlapPixels }).image
  const ground = base && !base.floor ? base : first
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
    const frames = cuts.slice(1).map((frame) => pixels(renderRoomGround(settings, map, sets, undefined, materials,
      { bounds, cut: { set, frame }, hiddenPixels }).image))
    const places: [number, number, number][] = []
    const firstRow = rows.length
    const matching = new Map<number, number[]>()
    for (let y = Math.floor(top / h) * h; y < bottom; y += h) {
      for (let x = Math.floor(left / w) * w; x < right; x += w) {
        let sequence: Uint32Array | undefined
        for (let py = Math.max(y, top); py < Math.min(y + h, bottom, height); py++) {
          for (let px = Math.max(x, left); px < Math.min(x + w, right, width); px++) {
            const i = py * width + px
            if (motionOverlapPixels?.[i] || ground.data[i * 4 + 3] !== 255) continue
            const original = basePixels[i]
            const local = (py - top) * cropWidth + px - left
            if (!frames.some((frame) => frame[local] !== original)) continue
            if (frames.some((frame) => ((frame[local] >>> alphaShift) & 255) !== 255)) continue
            if (hasHeight) {
              const [u, v] = unprojectHeight(settings, [px + 0.5, py + 0.5]).map(Math.floor)
              if (Number(map.heights?.[v]?.[u] ?? 0) > 0 || stairs.has(u + ',' + v)) continue
            }
            sequence ??= new Uint32Array(area * cuts.length)
            const offset = (py - y) * w + px - x
            sequence[offset] = original
            frames.forEach((frame, k) => { sequence![area * (k + 1) + offset] = frame[local] })
          }
        }
        if (!sequence) continue
        let hash = 0
        for (const pixel of sequence) hash = Math.imul(hash ^ pixel, 16777619)
        const candidates = matching.get(hash) ?? []
        let row = candidates.find((candidate) => sameRow(sequence!, rows[candidate]))
        if (row === undefined) {
          row = rows.length
          rows.push(sequence)
          candidates.push(row)
          matching.set(hash, candidates)
        }
        places.push([x, y, row - firstRow])
      }
    }
    if (!places.length) continue
    motion.groups.push({ tileset: set.name, durations, rows: [firstRow, rows.length - firstRow], places })
    maxCuts = Math.max(maxCuts, cuts.length)
  }
  if (!motion.groups.length) return null

  const image = roomImage(w * maxCuts, h * rows.length)
  const atlas = pixels(image)
  rows.forEach((sequence, row) => {
    for (let k = 0; k < sequence.length / area; k++) {
      for (let y = 0; y < h; y++) {
        const offset = k * area + y * w
        atlas.set(sequence.subarray(offset, offset + w), (row * h + y) * image.width + k * w)
      }
    }
  })
  return { image, motion }
}
