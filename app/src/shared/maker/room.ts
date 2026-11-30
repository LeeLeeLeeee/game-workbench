import { mapCanvas, mapCellKey, mapCellPosition, mapTileHeight, mergeTerrainCells, writeMapOutput, type MapFix, type MapPass, type MapSettings, type MapV2 } from './map'
import type { CollisionBox, PropLight } from './prop'
import type { Point } from './projection'
import { compositeRoomImage, roomImage, type RoomImage, type RoomTiles } from './roomGround'
import { usedWallNames, type RoomWallSets } from './roomWalls'


export type RoomPlacement = MapV2 & {
  passCheck?: 'needed'; terrainEdits?: MapFix['terrain']; terrainMigratedFrom?: string; terrainMigrationCount?: number
  unusedTilesets?: string[]; nextOrder?: number; wallPieceOverrides?: Point[]
}

export interface RoomPropImage { image: RoomImage; footprint: Point; anchor: Point; collision?: CollisionBox; folder?: string; displayName?: string; exitFrame?: boolean; light?: PropLight }
export interface RoomActorImage {
  image: RoomImage; anchor: Point; file: string; displayName?: string
  visibleBounds: { left: number; right: number; height: number } | null
}
export interface RoomScene { path: string; version: number; revision: string; content?: string }
export type RoomSceneResult = { ok: true; scene: RoomScene } | { ok: false; message: string }
export type RoomItem = { kind: 'prop' | 'actor'; index: number }
export interface MapMaterialBlocker { name: string; message: string; pending?: true }
export interface RoomMaterialChange { kind: 'tileset' | 'wall' | 'prop'; name: string; displayName?: string; needsCheck?: true }

export function roomMapMaterials(settings: MapSettings, room: Pick<RoomPlacement, 'tilesets' | 'walls' | 'unusedTilesets'>): MapSettings {
  return {
    ...settings,
    tilesets: [...new Set([
      ...settings.tilesets.filter((name) => !room.unusedTilesets?.includes(name)),
      ...room.tilesets.map(({ name }) => name)
    ])],
    wallSets: [...new Set([...(settings.wallSets ?? []), ...usedWallNames(room.walls)])]
  }
}

export interface RoomRegistrationMigration {
  state: 'migrate'
  dir: string
  files: { path: string; detail: string }[]
  approval?: string
}

export type RoomOpen = RoomSnapshot | { readOnly: string; originalPreview: string | null }

export interface RoomSnapshot {
  revision: string
  settings: MapSettings
  placement: RoomPlacement
  characterReferenceHeight?: number
  registered: boolean
  registrationMigration?: RoomRegistrationMigration
  changedMaterials?: RoomMaterialChange[]
  materialBlockers?: MapMaterialBlocker[]
  inGame: boolean
  legacyGameDifference?: string
  tiles: Record<string, RoomTiles>
  unlinked: string[]
  tilesetReviews: string[]
  props: Record<string, RoomPropImage>
  actors: Record<string, RoomActorImage>
  wallSets: RoomWallSets
  scene: RoomScene | null
  sceneCurrent: boolean
  viewport: Point
  warnings: string[]
  drafts: string[]
  recovery?: { draft: string; conflicts: RoomConflict[] }
  originalPreview: string | null
  wallSetProblems: string[]
  originalPreviewMatchesPlacement: boolean
  originalGround: RoomImage | null
}

export interface RoomDraft { base: RoomPlacement; placement: RoomPlacement }
export type RoomConflict = { id: string } & (
  | { kind: 'terrain'; x: number; y: number; saved: string; mine: string }
  | { kind: 'pass'; x: number; y: number; saved: MapPass | null; mine: MapPass | null }
  | { kind: 'wall'; x: number; y: number; saved: string | null; mine: string | null }
  | { kind: 'placement'; name: string; saved: string; mine: string }
  | { kind: 'prop'; name: string; base: Point; saved: Point | null; mine: Point }
)
export type RoomRecoveryChoice = { revision: string; id: string; use: 'saved' | 'mine' }
export type RoomDraftResult = { ok: true; path: string } | { ok: false; message: string }

export type RoomSave = { ok: true; revision: string } | { ok: false; message: string; draft: string }

export function roomSceneLayout(map: RoomPlacement): string {
  const layout: unknown[] = [map.size, map.tileSize, map.view, map.terrain, map.terrains, map.tilesets,
    map.walls, map.wallPieces, map.wallSets, map.props, map.actors, map.feet, map.exits, map.pass]
  // Rooms at the default brightness keep the layout key their scenes were made with.
  if ((map.brightness ?? 100) !== 100) layout.push({ brightness: map.brightness })
  return JSON.stringify(layout)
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
  const { terrainEdits, terrainMigratedFrom, terrainMigrationCount, nextOrder, wallPieceOverrides, ...map } = source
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

export function roomCellFoot(map: Pick<MapV2, 'view' | 'size' | 'tileSize'>, [x, y]: Point): Point {
  const w = map.tileSize
  if (map.view === 'quarter') return [Math.round((x - y + map.size[1]) * w / 2), Math.round((x + y + 1) * w / 4)]
  return [Math.round((x + 0.5) * w), Math.round((y + (map.view === 'side' ? 1 : 0.5)) * w)]
}

export function roomPropFoot(map: RoomPlacement, [x, y]: Point, [cols, rows]: Point): Point {
  const w = map.tileSize, h = mapTileHeight(map)
  if (map.view !== 'quarter') return [x * w + Math.floor(cols * w / 2), (y + rows) * h]
  return [
    Math.round((x - y + map.size[1] - rows) * w / 2 + Math.floor(Math.ceil((cols + rows) * w / 2) / 2)),
    Math.round((x + y + cols + rows) * h / 2)
  ]
}

export function roomActorFoot(map: RoomPlacement, asset: string, fallback: Point): Point {
  return Object.hasOwn(map.feet, asset) ? map.feet[asset] : fallback
}

export function roomNextOrder(map: RoomPlacement): number {
  return Math.max(map.nextOrder ?? 0,
    1 + Math.max(-1, ...map.props.map((prop, index) => prop.order ?? index), ...map.actors.map((actor) => actor.order)))
}

/** Keep deleted placements' orders reserved across saves and undo. */
export function keepRoomOrder(previous: RoomPlacement, next: RoomPlacement): RoomPlacement {
  const nextOrder = roomNextOrder(previous)
  return nextOrder > roomNextOrder(next) ? { ...next, nextOrder } : next
}

const sprite = (prop: Pick<RoomPropImage, 'image' | 'collision'>, at: Point, anchor: Point, scale: number,
  order: number, layer: number, kind: RoomItem['kind'] | 'exit' | 'wall', index: number) => ({
  x: Math.round(at[0] - anchor[0] * scale), y: Math.round(at[1] - anchor[1] * scale),
  sortY: at[1], at, order, layer, prop, scale, kind, index,
  width: Math.max(1, Math.round(prop.image.width * scale)), height: Math.max(1, Math.round(prop.image.height * scale))
})

export function roomWallSprites(map: Pick<MapV2, 'view' | 'size' | 'tileSize' | 'walls' | 'wallPieces'>, sets: RoomWallSets) {
  const result: ReturnType<typeof sprite>[] = []
  if (map.view !== 'quarter') return result
  map.walls.forEach((row, y) => row.forEach((key, x) => {
    if (key === null) return
    const [name, level] = key.split(':')
    if (!Object.hasOwn(sets, name)) return
    const set = sets[name]
    const image = (level === 'low' ? set.low : set.high)[map.wallPieces[y][x]]
    if (!image) return
    const at = roomCellFoot(map, [x, y])
    const [left, top] = mapCellPosition(map, x, y)
    const height = level === 'low' ? set.lowHeight : set.height
    result.push(sprite({ image }, at, [at[0] - left, at[1] - top + height], 1, -1, 0, 'wall', y * map.size[0] + x))
  }))
  return result
}

/** The loader inserts the wall layer before placements at equal Y. */
export function roomSprites(map: RoomPlacement, props: RoomSnapshot['props'], actors: RoomSnapshot['actors'] = {},
  openExits = false, walls: ReturnType<typeof roomWallSprites> = []) {
  const side = map.view === 'side'
  const placed = [...walls, ...map.props.flatMap((entry, index) => {
    const prop = Object.hasOwn(props, entry.name) ? props[entry.name] : undefined
    if (!prop) return []
    const [x, y] = roomPropFoot(map, [entry.x, entry.y], prop.footprint)
    const [dx, dy] = entry.offset ?? [0, 0]
    return [sprite(prop, [x + dx, y + dy], prop.anchor, entry.scale ?? 1, entry.order ?? index,
      side ? (entry.front ? 1 : -2) : 0, 'prop', index)]
  })]
  map.actors.forEach((entry, index) => {
    const actor = Object.hasOwn(actors, entry.asset) ? actors[entry.asset] : undefined
    if (actor) placed.push(sprite(actor, entry.at, roomActorFoot(map, entry.asset, actor.anchor), entry.scale, entry.order, 0, 'actor', index))
  })
  map.exits.forEach((exit, index) => {
    const name = (openExits ? exit.openFrame ?? exit.frame : exit.frame) ?? ''
    if (!Object.hasOwn(props, name)) return
    const prop = props[name]
    placed.push(sprite(prop, roomCellFoot(map, exit.cell), prop.anchor, 1, Infinity, side ? -1 : 0, 'exit', index))
  })
  return placed.sort((a, b) => a.layer - b.layer || (side ? 0 : a.sortY - b.sortY) || a.order - b.order)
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
