import type { ActionResult } from '../contracts/shell'
import { mapCanvas, mapCellKey, mapTileHeight, mergeTerrainCells, writeMapOutput, type MapFix, type MapSettings, type MapV2 } from './map'
import type { Point } from './projection'
import { compositeRoomImage, roomImage, type RoomImage, type RoomTiles } from './roomGround'

export const roomRegistrationBlocked = '이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다'

export type RoomPlacement = MapV2 & {
  passCheck?: 'needed'; terrainEdits?: MapFix['terrain']; terrainMigratedFrom?: string; terrainMigrationCount?: number
}

export interface RoomPropImage { image: RoomImage; footprint: Point; anchor: Point }
export interface RoomSnapshot {
  revision: string
  settings: MapSettings
  placement: RoomPlacement
  registered: boolean
  inGame: boolean
  tiles: Record<string, RoomTiles>
  unlinked: string[]
  props: Record<string, RoomPropImage>
  warnings: string[]
  drafts: string[]
  originalPreview: string | null
  originalGround: RoomImage | null
}

export interface RoomDraft { base: RoomPlacement; placement: RoomPlacement }
export type RoomDraftResult = { ok: true; path: string } | { ok: false; message: string }

export type RoomSave = { ok: true; revision: string } | { ok: false; message: string; draft: string }

export interface RoomApi {
  makerRoomOpen(gameId: string, room: string, draft?: string): Promise<RoomSnapshot>
  makerRoomCreate(gameId: string, source: string, room: string, size: Point): Promise<ActionResult>
  makerRoomSave(gameId: string, room: string, session: string, revision: string, placement: RoomPlacement, confirm: boolean): Promise<RoomSave>
  makerRoomDraft(gameId: string, room: string, session: string, placement: RoomPlacement | null, base: RoomPlacement): RoomDraftResult
  makerRoomPublish(gameId: string, room: string, revision: string): Promise<ActionResult>
}

export const roomFootprints = (props: RoomSnapshot['props']): Record<string, Point> =>
  Object.fromEntries(Object.entries(props).map(([name, prop]) => [name, prop.footprint]))

export function emptyRoom(source: RoomPlacement, size: Point): RoomPlacement {
  const counts = new Map<string, number>()
  for (const row of source.terrain) for (const id of row) counts.set(id, (counts.get(id) ?? 0) + 1)
  const walk = source.terrains.filter((terrain) => terrain.pass === 'walk')
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
  const fill = walk[0]
  if (!fill) throw new Error('걸을 수 있는 지형이 필요합니다. 원래 방의 지형 통행을 먼저 정하세요.')
  const [cols, rows] = size
  const grid = <T>(value: T): T[][] => Array.from({ length: rows }, () => Array<T>(cols).fill(value))
  const { terrainEdits, terrainMigratedFrom, terrainMigrationCount, ...map } = source
  return writeMapOutput({
    ...map, size, terrain: grid(fill.id), props: [], walls: grid(null), wallPieces: grid(-1),
    actors: [], feet: {}, exits: [], passEdits: [], missingTilesets: [], junctions: 0,
    preview: { size: mapCanvas({ ...source, size }), origin: [0, 0] }
  }, {})
}

export function paintRoomTerrain(room: RoomPlacement, cells: Point[], terrain: string): RoomPlacement {
  const previous = room.terrainEdits ?? []
  const recorded = new Map(previous.map((cell) => [mapCellKey(cell), cell.terrain]))
  const touched = cells.map(([x, y]) => ({ x, y, terrain }))
    .filter((cell) => room.terrain[cell.y][cell.x] !== terrain || recorded.get(mapCellKey(cell)) !== terrain)
  if (!touched.length) return room
  const rows = room.terrain.slice()
  for (const y of new Set(touched.map((cell) => cell.y))) rows[y] = rows[y].slice()
  for (const { x, y } of touched) rows[y][x] = terrain
  return { ...room, terrain: rows, terrainEdits: mergeTerrainCells(previous, touched) }
}

/** Same footprint, anchor, scaling and paint order as Python's map preview. */
export function roomSprites(map: RoomPlacement, props: RoomSnapshot['props']) {
  const w = map.tileSize, h = mapTileHeight(map)
  return map.props.flatMap((placed, index) => {
    const prop = props[placed.name]
    if (!prop) return []
    const { x, y, scale = 1, offset: [dx, dy] = [0, 0], order = index } = placed
    const [cols, rows] = prop.footprint, [ax, ay] = prop.anchor
    const targetX = map.view === 'quarter'
      ? (x - y + map.size[1] - rows) * w / 2 + Math.floor(Math.ceil((cols + rows) * w / 2) / 2)
      : x * w + Math.floor(cols * w / 2)
    const targetY = map.view === 'quarter' ? (x + y + cols + rows) * h / 2 : (y + rows) * h
    return [{
      x: Math.round(Math.round(targetX - ax) + dx + ax * (1 - scale)),
      y: Math.round(Math.round(targetY - ay) + dy + ay * (1 - scale)),
      sortY: Math.round(targetY - ay) + ay + dy,
      layer: map.view === 'side' && placed.front ? 1 : 0, order, prop,
      width: Math.max(1, Math.round(prop.image.width * scale)), height: Math.max(1, Math.round(prop.image.height * scale))
    }]
  }).sort((a, b) => a.layer - b.layer || a.sortY - b.sortY || a.order - b.order)
}

export function roomPreview(ground: RoomImage, sprites: ReturnType<typeof roomSprites>) {
  if (!sprites.length) return { image: ground, geometry: { size: [ground.width, ground.height] as Point, origin: [0, 0] as Point } }
  const left = Math.min(0, ...sprites.map((p) => p.x)), top = Math.min(0, ...sprites.map((p) => p.y))
  const width = Math.max(ground.width, ...sprites.map((p) => p.x + p.width)) - left
  const height = Math.max(ground.height, ...sprites.map((p) => p.y + p.height)) - top
  const image = roomImage(width, height)
  compositeRoomImage(image, ground, -left, -top)
  for (const { prop, x, y, width, height } of sprites) {
    const source = prop.image
    const sprite = source.width === width && source.height === height ? source : roomImage(width, height)
    if (sprite !== source) {
      for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) {
        const i = (Math.floor((dy + 0.5) * source.height / height) * source.width + Math.floor((dx + 0.5) * source.width / width)) * 4
        sprite.data.set(source.data.subarray(i, i + 4), (dy * width + dx) * 4)
      }
    }
    compositeRoomImage(image, sprite, x - left, y - top)
  }
  return { image, geometry: { size: [width, height] as Point, origin: [-left, -top] as Point } }
}
