import { placedFootprint } from './propFootprint'
import { STANDIN_ENEMY, STANDIN_HERO, STANDIN_ITEM } from './standin'
import { readTerrainDetailEdits, type TerrainDetailEdits } from './terrainDetail'
import { quarterBoxGeometry } from './quarterBoxWalls'
import { BOX_WALL_ROLES } from './boxWalls'
import heightRules from './heightRules.json'
import { readFighterValues, type FighterValues } from '../characterSettings'
import { isRoomMusic, type RoomMusic } from '../motionSounds'
import { ASSET_NAME, HEX_COLOR, PLAY_ID, isRecord, readDisplay, type DisplaySpec } from '../validators'
import { CAMERA_VIEW_IDS, hasOddQuarterTileSize, validFloorThickness, validTileSize, type CameraView } from './kinds'
import type { MapCompatibility } from './mapCompatibility'
import type { Point } from './projection'
import { PROP_STATES, type PropChange, type PropState } from './prop'
import { isQuarterSides, type QuarterSides, type TilesetSettings } from './tileset'
import { readHeightFaceColors, readMapHeight, withoutMapHeight, type MapHeight } from './roomHeight'

export interface QuarterFloor { thickness: number; styles: Record<string, QuarterSides> }
export interface MapSettings { size: Point; tileSize: number; view: CameraView; floorThickness?: number; tilesets: string[]; wallSets?: string[]; props: string[]; description: string }
interface MapAssetChoice { name: string; displayName: string; description: string; image: string }
interface MapMaterialChoice extends MapAssetChoice { pending?: boolean }
export interface MapAssets {
  tilesets: (MapMaterialChoice & { settings: TilesetSettings; upperName: string; lowerName: string; upperDescription: string; lowerDescription: string; terrains?: MapTerrain[]; lowerEmpty?: boolean })[]
  materials?: { name: string; displayName: string; tileSize: number; image?: string }[]
  wallSets?: (MapMaterialChoice & { tileSize: number; view: CameraView; installed?: boolean })[]
  /**
   * `view: null` is a registered prop without a maker folder (an aixel prop): registered props keep no view (aixel contract
   * 6-4), so it fits any map of its tile size, as in the room editor.
   */
  props: (MapAssetChoice & { tileSize: number; view: CameraView | null; footprint: Point })[]
}
export const MAP_ASSET_FIELDS = [
  { key: 'tilesets', label: '타일셋' }, { key: 'wallSets', label: '벽 세트' }, { key: 'props', label: '소품' }
] as const
export function mapAssetChoices(assets: MapAssets, map: MapSettings) {
  return {
    tilesets: assets.tilesets.filter((asset) => fitsMap(asset.settings, map)),
    wallSets: (assets.wallSets ?? []).filter((asset) => fitsMap(asset, map)),
    props: assets.props.filter((asset) => asset.view === null ? asset.tileSize === map.tileSize : fitsMap({ ...asset, view: asset.view }, map))
  }
}
/** 'hazard': walkable ground that sends the player back in play, painted with the room editor's pass brush. */
export type MapPass = 'walk' | 'block' | 'platform' | 'hazard'
export type MapFacing = 'left' | 'right'
export interface MapTerrain { id: string; name: string; color: string; pass?: MapPass; slip?: number; draw?: boolean; label?: string; material?: string }
export interface TerrainReviewSettings {
  styles: { id: string; label: string; pass: MapPass; hazard?: true; material?: string }[]
  links: { name: string; upper: string; lower: string | null }[]
}
export function readTerrainReviewSettings(raw: unknown, terrains: readonly MapTerrain[], view: CameraView): TerrainReviewSettings | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.styles) || !Array.isArray(raw.links)) return undefined
  const ids = new Set(terrains.map((entry) => entry.id))
  const styles: TerrainReviewSettings['styles'] = [], links: TerrainReviewSettings['links'] = []
  for (const entry of raw.styles as unknown[]) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !ids.has(entry.id) || !mapTerrainLabel(entry.label)
        || !(entry.pass === 'walk' || entry.pass === 'block' || (view === 'side' && entry.pass === 'platform'))
        || (entry.material !== undefined && (typeof entry.material !== 'string' || !ASSET_NAME.test(entry.material)))
        || styles.some(({ id }) => id === entry.id)) return undefined
    styles.push({ id: entry.id, label: entry.label, pass: entry.pass, ...(entry.pass === 'walk' && entry.hazard === true && { hazard: true as const }), ...(entry.material ? { material: entry.material } : {}) })
  }
  for (const entry of raw.links as unknown[]) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || !ASSET_NAME.test(entry.name)
        || typeof entry.upper !== 'string' || !ids.has(entry.upper)
        || (entry.lower !== null && (typeof entry.lower !== 'string' || !ids.has(entry.lower) || entry.upper === entry.lower))
        || links.some(({ name }) => name === entry.name)) return undefined
    links.push({ name: entry.name, upper: entry.upper, lower: entry.lower })
  }
  return { styles, links }
}

/** facing 'left': the picture mirrored about its anchor, like a character's 「보는 쪽」; missing looks as drawn. */
export interface MapProp {
  /** Quarter left only. True exchanges the axes, false acknowledges the original cells. */
  swapFootprint?: boolean
  /** Side platform only. [left, right exclusive, top] in the original picture, before scale or flip. */
  standLine?: [number, number, number]
  blockBy?: 'collision'; noFootShadow?: true; name: string; x: number; y: number; pass?: MapPass; offset?: Point; scale?: number; order?: number; front?: boolean; facing?: MapFacing; change?: PropChange; timedChange?: PropChange & { seconds: number } }
export interface MapPicture extends DisplaySpec {
  /** Source of one independently placed copy. Only layered pictures move as a group. */
  singleBackground?: { slot?: string; libraryId: string; assetId: string; exportVersion: number; name: string }
  background?: { assetId: string; exportVersion: number; layer: string }
  id: string; file: string; at: Point; layer: 'back' | 'front'; order: number; parallax?: number
  /** true: the room's brightness and lamps. false: stays as drawn. Missing (made before W159): brightness only. */
  lit?: boolean
  /** Picture RGB percentage before room lighting. Missing is 100. */
  brightness?: number
  /** Carried on sideways without end, both ways. */
  repeat?: 'x'
  /** The part of the file used, in its own pixels: [x, y, width, height]. `at` is where the part's corner goes. */
  crop?: [number, number, number, number]
  /** A prop with flowing layers, drawn in place of the file; the file stays for when they cannot be read. */
  prop?: string
}
/** How much faster than the room a front picture may pass. */
export const MAX_FRONT_PARALLAX = 2.5
export const DESIGN_BACKGROUND_ID = 'design-background'
// Imported file names collapse runs of punctuation to a single dash. Reserve --N for rebuilt designs.
export const isDesignBackground = (id: string): boolean => /^design-background(?:--[0-9]+)?$/.test(id)
export const mapPictureFile = (id: string): string => `pictures/${id}.png`
export const isMapPictureFile = (file: string): boolean =>
  file.startsWith('pictures/') && file.endsWith('.png') && PLAY_ID.test(file.slice('pictures/'.length, -'.png'.length))
/** Higher orders paint last. Equal orders keep the map's input order. */
export function roomPictureOrder<T extends Pick<MapPicture, 'order'>>(pictures: readonly T[]): T[] {
  return [...pictures].sort((a, b) => a.order - b.order)
}

export interface MapFix { terrain: { x: number; y: number; terrain: string }[]; props: { index: number; x: number; y: number }[] }
export interface TerrainClassification { tileset: string; token: string; cells: MapFix['terrain'] }

export const mapCellKey = ({ x, y }: { x: number; y: number }): string => `${x},${y}`

/** Last paint wins at each coordinate, matching map_terrain.merge_cells. */
export function mergeTerrainCells(previous: readonly MapFix['terrain'][number][], cells: readonly MapFix['terrain'][number][]): MapFix['terrain'] {
  return [...new Map([...previous, ...cells].map((cell) => [mapCellKey(cell), cell])).values()]
}

interface MapLayout {
  size: Point; tileSize: number; view: CameraView; terrain: string[][]; props: MapProp[]; terrains: MapTerrain[]
  missingTilesets: { a: string; b: string }[]; junctions: number
  preview: { size: Point; origin: Point }
}
/** exit is missing while the room is chosen but has no exit to arrive at yet; the first exit placed there takes it. */
export interface RoomExitLink { room: string; exit?: string; roomTitle?: string }
export interface MapExit {
  /** A looping sign on the floor, visible before the hero arrives. */
  markerEffect?: string
  arrival?: RoomArrival
  id: string
  cell: Point
  width?: number
  frame?: string
  openFrame?: string
  lockedFrame?: string
  /** Top-down only. Omit to keep the original cell-centre placement. */
  framePosition?: 'cell'
  /** Draw the exit's frames (closed, open, locked) mirrored about their anchor x, any view. Missing: as drawn. */
  frameFlip?: true
  link?: RoomExitLink
  /** More rooms this door may lead to besides `link`: a run keeps one of them all. */
  moreLinks?: { room: string; exit: string; roomTitle?: string }[]
  /** What going through this door gives, once a run. */
  reward?: { asset: string; role?: 'key' }
  /** When a closed exit opens in play: all enemies down, a placed prop used, or a key spent. */
  opens?: 'enemy-clear' | 'switch' | 'key' | 'task'
  /** With opens 'switch': the placed prop's order (its index when it has none), as map.gd numbers props. */
  switch?: number
  /** Side rooms: while closed it blocks the way over it too, up to the first blocked cell. Missing: only its own cell. */
  tall?: true
  /** Going through this door ends the game. Not with a link or a reward: a door that has both follows its link (`endsGame`). */
  end?: true
}


/** One way of a door besides `link`, up to this many: eight ways in all. */
export const MAX_MORE_LINKS = 7
/** Every way a door leads, the first one first. */
export const exitLinks = ({ link, moreLinks = [] }: Pick<MapExit, 'link' | 'moreLinks'>): RoomExitLink[] => link ? [link, ...moreLinks] : moreLinks
/** Whether going through this door ends the game. */
export const endsGame = (exit: Pick<MapExit, 'end' | 'link' | 'moreLinks'>): boolean => !!exit.end && !exitLinks(exit).length
/** Who can end the game by falling: a placed enemy or boss, not one that comes in from a spot. An older app keeps `end` on
 * another role, where it means nothing. */
export const canEndGame = (tag: string): boolean => tag === 'enemy' || tag === 'boss'
export const actorEndsGame = ({ tag, end }: { tag: string; end?: true }): boolean => !!end && canEndGame(tag)
/** Characters that come in one after another, the same one named as often as it comes. */
export interface RoomTask { fell?: number; seconds?: number; end: 'win' | 'lose' }
export interface MapSpawn {
  list: string[]
  gapMs: number
  nextWhenLeft?: number
  /** One-based, parallel to list. Keep the independent line only if editing the grid changes it. */
  waveNos?: number[]
  beforeWaves?: { list: string[]; nextWhenLeft?: number }
}
export const MAX_SPAWNS = 30
export const SPAWN_GAP = { min: 500, max: 8000, step: 500 } as const
export interface TalkAfter {
  hero?: { asset: string; idle?: string; move?: string }
  speakerIdle?: string
}

/** `face`: the character whose picture is the portrait. Missing shows the words only. */
export interface MapTalk {
  lines: string[]
  face?: string
  portrait?: 'large' | 'box'
  again?: 'off' | { line: string }
  lineMotions?: { line: string; motion: string | null; bubble?: true; heroMotion?: string; speakerMotion?: string; after?: TalkAfter }[]
}

// An older editor can change lines without changing lineMotions.
export function talkRows({ lines, lineMotions = [] }: MapTalk): NonNullable<MapTalk['lineMotions']> {
  let start = 0
  return lines.map(line => {
    const index = lineMotions.findIndex((row, i) => i >= start && row.line === line)
    if (index < 0) return { line, motion: null }
    start = index + 1
    return lineMotions[index]
  })
}
export const MAX_TALK_LINES = 20
export const MAX_TALK_LENGTH = 200
export const canTalk = (tag: string): boolean => !['player', 'enemy', 'boss', 'spawn'].includes(tag)
/** The characters a room needs pictures of: those placed, those that come in later and the portraits. */
export const roomActorNames = ({ actors = [] }: Partial<Pick<MapV2, 'actors'>>): Set<string> =>
  new Set(actors.flatMap(({ asset, spawn, talk }) => [asset, ...spawn?.list ?? [], ...talk?.face ? [talk.face] : []]))
/** A placed prop plays its motion or shows a state picture. No interaction, loot or switch. */
export interface RoomArrival { prop?: number; state?: PropState; sound?: string; effect?: string; hide?: true; hideMs?: number }
export const DEFAULT_HIDE_MS = 250
/**
 * Reach `area` with `count` items, or just reach it when `item` is null and `count` is zero. `area`: [x, y, width, height] in cells.
 * `prop`: the placed prop that moves then, by its order (its index when it has none), as an exit's `switch`. `sound`: heard then.
 * `collectedSound`: heard once when the count is first reached, instead of the room's `pickupSound`.
 */
export interface RoomGoal extends RoomArrival { item: string | null; count: number; area: [number, number, number, number]; showMs?: number; collectedSound?: RoomMusic }
export const MAX_GOAL_COUNT = 999
/** The items a room needs pictures of: those placed, those its doors and props give and the one its goal counts. */
export const roomItemNames = ({ items = [], exits = [], props = [], goal }: Partial<Pick<MapV2, 'items' | 'exits' | 'props' | 'goal'>>): Set<string> =>
  new Set([...items.map(({ asset }) => asset), ...goal?.item ? [goal.item] : [], ...exits.flatMap(({ reward }) => reward ? [reward.asset] : []),
    ...props.flatMap(({ timedChange, change = timedChange }) => change?.drop ? [change.drop.asset] : [])])

export type RoomEffect = { asset: string; at: Point; order: number; front: boolean; repeat: boolean } &
  ({ when: 'always' } | { when: 'near'; radius: number } | { when: 'prop'; prop: number })

export interface MapV2 extends MapLayout {
  version: 2 | 4
  tilesets: { name: string; upper: string; lower: string | null }[]
  terrainOrder?: string[]
  terrainDetailEdits?: TerrainDetailEdits
  wallSets: { name: string; height: number; lowHeight: number; shape?: 'box' }[]
  /** Quarter box sets only. Omitted means all four walls stay high. */
  lowFrontWalls?: boolean
  brightOutside?: boolean
  /** Omitted in older rooms, where only a character setting can enable a shadow. */
  footShadows?: boolean
  /** Side view only. Without it, keep the original pickup range. */
  touchPickup?: boolean
  /** Older rooms keep a fixed shadow. */
  shadowLift?: boolean
  /** Cap smooth top-down shadows independently of motion and height. */
  flatShadows?: boolean
  hazard?: { hero: number; enemy: 'fall'; effect?: string; sound?: string }
  walls: (string | null)[][]
  wallPieces: number[][]
  exits: MapExit[]
  /**
   * `facing` 'left' draws the picture mirrored. Missing means the picture as drawn (facing right).
   * `override`: this enemy's own values. Missing ones come from the character's settings.
   * `spawn`, only with the tag 'spawn': enemies come in here one after another; `asset` is then the first of them.
   * `talk`, not for the hero, enemies and bosses: what this character says.
   * `end`, only for an enemy or a boss: the game is won when this one falls.
   */
  actors: { noFootShadow?: true; noLaunch?: true; asset: string; at: Point; scale: number; tag: string; order: number; facing?: MapFacing; override?: FighterValues; trailCells?: number; lunge?: { turnMs?: number; warnMs: number; cells: number; stopPx?: number; motion?: string }; spawn?: MapSpawn; talk?: MapTalk; idleMotion?: string; end?: true }[]
  /** `pickup` false: a decoration, walked past and not counted. `still`: its picture without its own cuts. */
  effects?: RoomEffect[]
  items?: { asset: string; at: Point; order: number; role?: 'key'; pickup?: false; still?: true }[]
  goal?: RoomGoal
  task?: RoomTask
  waveWaitMs?: number[]
  feet: Record<string, Point>
  passEdits: { x: number; y: number; pass: MapPass }[]
  pass: string[]
  seed: number
  ground: { file: 'map-ground.png'; display?: 'smooth'; smoothOutside?: true; smoothCliff?: QuarterSides; size: Point; floor?: QuarterFloor; motion?: MapGroundMotion }
  /** Room brightness in percent (10–100). Missing means 100: Godot adds no CanvasModulate. */
  brightness?: number
  /** What fills the empty space, under the room's light. Missing: the game's own color, unlit. Top-down rooms are lit only with it. */
  backdrop?: string
  /** Where the hero starts again after passing it (feet, in pixels). One per room. */
  rest?: Point
  music?: RoomMusic
  /** Heard over and over, apart from the music. */
  ambience?: RoomMusic
  /** Heard once for each placed item the hero picks up. */
  pickupSound?: RoomMusic
  pictures?: MapPicture[]
}
/** Baked water blocks drawn over map-ground.png. One row per block, one column per cut. */
export const MAP_GROUND_MOTION = 'map-ground-motion.png'
export interface MapGroundMotion {
  version: 1
  file: typeof MAP_GROUND_MOTION
  block: Point
  groups: { tileset: string; durations: number[]; rows: [number, number]; places: [number, number, number][] }[]
}
export type MapV3 = Omit<MapV2, 'version'> & { version: 3 } & MapHeight
export type EditableMap = MapV2 | MapV3
export type MapOutput = (MapLayout & { version: 1 }) | EditableMap

/** Bresenham in map coordinates, including both ends of a pointer stroke. */
export function mapLine(from: Point, to: Point): Point[] {
  let [x, y] = from
  const dx = Math.abs(to[0] - x), dy = -Math.abs(to[1] - y)
  const sx = x < to[0] ? 1 : -1, sy = y < to[1] ? 1 : -1
  let error = dx + dy
  const cells: Point[] = []
  for (;;) {
    cells.push([x, y])
    if (x === to[0] && y === to[1]) return cells
    const twice = 2 * error
    if (twice >= dy) { error += dy; x += sx }
    if (twice <= dx) { error += dx; y += sy }
  }
}

/** The walking terrain that covers most cells, with terrain-list order breaking ties. */
export function baseWalkTerrain(terrain: readonly (readonly string[])[], terrains: readonly MapTerrain[]): MapTerrain | undefined {
  const counts = new Map<string, number>()
  for (const row of terrain) for (const id of row) counts.set(id, (counts.get(id) ?? 0) + 1)
  let base: MapTerrain | undefined
  for (const choice of terrains) {
    if (choice.pass !== 'walk') continue
    if (!base || (counts.get(choice.id) ?? 0) > (counts.get(base.id) ?? 0)) base = choice
  }
  return base
}

/** Plain base-terrain cells a quarter room's floor continues outside from, as map.gd's outside_cells. Empty: darker copies of the room instead. */
export function outsideCells({ size: [columns, rows], tileSize, terrain = [], terrains = [], heights }: {
  size: readonly number[]; tileSize: number; terrain?: readonly (readonly string[])[]; terrains?: readonly MapTerrain[]; heights?: readonly string[]
}): Point[] {
  const base = tileSize % 4 === 0 ? baseWalkTerrain(terrain, terrains)?.id : undefined
  if (!base) return []
  const cells: Point[] = []
  for (let y = 1; y < rows - 1; y++) for (let x = 1; x < columns - 1; x++) {
    if (heights?.length && heights[y]?.[x] !== '0') continue
    if ([-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => terrain[y + dy]?.[x + dx] === base))) cells.push([x, y])
  }
  return cells
}

export const mapTerrainName = (terrain: MapTerrain, index: number): string => terrain.label ?? (terrain.id.startsWith('color:') ? `색 ${index + 1}` : terrain.name)

/** 사용자가 붙인 지형 이름: 앞뒤 공백 없이 1–20자(코드 포인트). 공백 문자와 길이 세기는 tools/map/map_geometry.py terrain_label과 같습니다. */
export const MAP_TERRAIN_LABEL_MAX = 20
const LABEL_EDGE = /^[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$/gu
export const trimMapTerrainLabel = (text: string): string => text.replace(LABEL_EDGE, '')
export const mapTerrainLabel = (value: unknown): value is string => {
  if (typeof value !== 'string' || trimMapTerrainLabel(value) !== value) return false
  const length = [...value].length
  return length >= 1 && length <= MAP_TERRAIN_LABEL_MAX
}

export function mapTerrainsWithoutLabels(terrains: unknown): unknown {
  if (!Array.isArray(terrains)) return terrains
  return terrains.map((terrain: unknown) => {
    if (!isRecord(terrain)) return terrain
    const { label: _label, ...layout } = terrain
    return layout
  })
}

export function sameHiddenTerrains(before: readonly MapTerrain[], after: readonly MapTerrain[]): boolean {
  const hidden = (terrains: readonly MapTerrain[]) => new Set(terrains.filter(({ draw }) => draw === false).map(({ id }) => id))
  const previous = hidden(before)
  const current = hidden(after)
  return previous.size === current.size && [...previous].every((id) => current.has(id))
}

const integer = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const name = (v: unknown): v is string => typeof v === 'string' && ASSET_NAME.test(v)
const itemName = (v: unknown) => v === STANDIN_ITEM || name(v)
const exitLink = (v: unknown): v is RoomExitLink => isRecord(v) && name(v.room) &&
  (v.exit === undefined || (typeof v.exit === 'string' && v.exit.length > 0)) && (v.roomTitle === undefined || typeof v.roomTitle === 'string')
const moreLinks = (v: unknown, first: unknown): boolean => Array.isArray(v) && v.length > 0 && v.length <= MAX_MORE_LINKS &&
  v.every((link: unknown) => exitLink(link) && link.exit !== undefined) &&
  new Set([...(first ? [first] : []), ...v].map(({ room, exit }: RoomExitLink) => `${room}\n${exit}`)).size === v.length + (first ? 1 : 0)
const names = (v: unknown): v is string[] => Array.isArray(v) && v.every(name) && new Set(v).size === v.length
const point = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every(integer)

const pictureCrop = (v: unknown): v is [number, number, number, number] => Array.isArray(v) && v.length === 4 &&
  v.every((n) => integer(n) && n >= 0) && v[2] > 0 && v[3] > 0

export function readMapPictures(value: unknown): MapPicture[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value)) return null
  const pictures: MapPicture[] = []
  const slots = new Set<string>()
  const ids = new Set<string>()
  for (const entry of value as unknown[]) {
    if (!isRecord(entry)) return null
    const { id, file, at, layer, order, parallax, lit, brightness, repeat, crop, prop, background, singleBackground } = entry
    if (singleBackground !== undefined && (background !== undefined || prop !== undefined ||
        !isRecord(singleBackground) || typeof singleBackground.libraryId !== 'string' || !singleBackground.libraryId.trim() ||
        typeof singleBackground.assetId !== 'string' || !/^[0-9a-f-]{36}$/i.test(singleBackground.assetId) ||
        !integer(singleBackground.exportVersion) || singleBackground.exportVersion < 1 ||
        typeof singleBackground.name !== 'string' || !singleBackground.name.trim())) return null
    if (background !== undefined && (!isRecord(background) || typeof background.assetId !== 'string' ||
        !/^[0-9a-f-]{36}$/i.test(background.assetId) || !integer(background.exportVersion) || background.exportVersion < 1 ||
        typeof background.layer !== 'string' || !/^[a-z][a-z0-9_-]{0,47}$/.test(background.layer))) return null
    if (typeof id !== 'string' || !PLAY_ID.test(id) || ids.has(id) || file !== mapPictureFile(id) || !point(at) ||
        (layer !== 'back' && layer !== 'front') || !integer(order) || order < 0 || order > 3) return null
    if (parallax !== undefined && (typeof parallax !== 'number' || !Number.isFinite(parallax) ||
        parallax < 0 || parallax > (layer === 'front' ? MAX_FRONT_PARALLAX : 1))) return null
    if (lit !== undefined && typeof lit !== 'boolean') return null
    if (brightness !== undefined && (!integer(brightness) || brightness < 0 || brightness > 100)) return null
    if (repeat !== undefined && repeat !== 'x') return null
    if (crop !== undefined && (!pictureCrop(crop) || prop !== undefined)) return null
    if (prop !== undefined && !name(prop)) return null
    const problems: string[] = []
    const display = readDisplay(entry, problems, 'pictures.')
    if (problems.length) return null
    const slot = singleBackground?.slot ?? id
    if (typeof slot !== 'string' || !PLAY_ID.test(slot) || slots.has(slot)) return null
    slots.add(slot)
    ids.add(id)
    pictures.push({ id, file, at, ...display, layer, order,
      ...(singleBackground && { singleBackground: singleBackground as MapPicture['singleBackground'] }),
      ...(background && { background: background as MapPicture['background'] }), ...(parallax !== undefined && parallax !== 1 ? { parallax } : {}), ...(lit !== undefined && { lit }),
      ...(brightness !== undefined && brightness !== 100 && { brightness }),
      ...(repeat && { repeat }), ...(crop && { crop }), ...(prop && { prop }) })
  }
  return pictures
}
export const mapSizeProblem = (s: Pick<MapSettings, 'tileSize' | 'view'>): string | null => hasOddQuarterTileSize(s.view, s.tileSize) ? '쿼터뷰는 짝수 크기가 필요합니다. 게임 시점 옆의 한 칸 크기를 짝수로 바꿔 주세요.' : null
export const isRoomSize = (value: unknown): value is Point => point(value) && value.every((n) => n >= 8 && n <= 128)
/** A new room starts one game screen big, in whole cells (side 384×216 at 16px → 24×14). Quarter rooms keep their own default. */
export function screenRoomSize(view: CameraView, tileSize: number, screen: readonly [number, number]): Point | undefined {
  if (view === 'quarter' || !(tileSize > 0)) return undefined
  const cells = screen.map((pixels) => Math.min(128, Math.max(8, Math.ceil(pixels / tileSize))))
  return [cells[0], cells[1]]
}
/** Views with wall sets (top-down too; side view has none). */
export const wallView = (view: unknown): boolean => view === 'quarter' || view === 'top-down'
export const isMapSettings = (v: unknown): v is MapSettings => isRecord(v) && isRoomSize(v.size) && validTileSize(v.tileSize) && CAMERA_VIEW_IDS.some((view) => view === v.view) && !hasOddQuarterTileSize(v.view, v.tileSize) && names(v.tilesets) && (v.wallSets === undefined || (names(v.wallSets) && (wallView(v.view) || !v.wallSets.length))) && names(v.props) && typeof v.description === 'string' && v.description.length <= 2000
export function isMapFix(v: unknown): v is MapFix {
  if (!isRecord(v) || Object.keys(v).length !== 2 || !Array.isArray(v.terrain) || !Array.isArray(v.props) || v.terrain.length > 128 * 128 || v.props.length > 1024 || v.terrain.length + v.props.length === 0) return false
  return v.terrain.every((t: unknown) => isRecord(t) && integer(t.x) && integer(t.y) && t.x >= 0 && t.y >= 0 && typeof t.terrain === 'string' && t.terrain.length > 0)
    && v.props.every((p: unknown) => isRecord(p) && integer(p.index) && p.index >= 0 && integer(p.x) && integer(p.y) && p.x >= 0 && p.y >= 0)
    && new Set(v.terrain.map((t) => `${t.x},${t.y}`)).size === v.terrain.length && new Set(v.props.map((p) => p.index)).size === v.props.length
}

export const mapTileHeight = (s: Pick<MapSettings, 'view' | 'tileSize'>): number => s.view === 'quarter' ? s.tileSize / 2 : s.tileSize
export function mapCanvas(s: Pick<MapSettings, 'size' | 'view' | 'tileSize'>): Point {
  const [cols, rows] = s.size
  const h = mapTileHeight(s)
  return s.view === 'quarter' ? [Math.ceil((cols + rows) * s.tileSize / 2), Math.ceil((cols + rows) * h / 2)] : [cols * s.tileSize, rows * h]
}

export function roomDimensionLabel(map: Parameters<typeof mapCanvas>[0]): string {
  const [width, height] = mapCanvas(map)
  return `${map.size.join('×')}칸 / ${width}×${height}px`
}
/** Top-left of the tile's bounding box; quarter view uses the same diamond as tilesets. */
export const mapCellPosition = (s: Pick<MapSettings, 'size' | 'tileSize' | 'view'>, x: number, y: number): Point => s.view === 'quarter' ? [Math.round((x - y + s.size[1] - 1) * s.tileSize / 2), Math.round((x + y) * mapTileHeight(s) / 2)] : [x * s.tileSize, y * s.tileSize]

/** Wall and frame share a top-left. Round the floor first, even when T/4 is a half pixel. */
export function quarterBoxPositions(s: Pick<MapSettings, 'size' | 'tileSize'>, u: number, v: number) {
  const floor = mapCellPosition({ ...s, view: 'quarter' }, u, v)
  const wall: Point = [floor[0], floor[1] - quarterBoxGeometry(s.tileSize).highHeight]
  return { wall, frame: wall }
}

export function mapCellAt(s: Pick<MapSettings, 'size' | 'tileSize' | 'view'>, px: number, py: number): Point | null {
  const h = mapTileHeight(s)
  const u = s.view === 'quarter' ? px / s.tileSize - s.size[1] / 2 + py / h : px / s.tileSize
  const v = s.view === 'quarter' ? py / h - px / s.tileSize + s.size[1] / 2 : py / h
  const x = Math.floor(u), y = Math.floor(v)
  return x >= 0 && y >= 0 && x < s.size[0] && y < s.size[1] ? [x, y] : null
}

export function duplicateExitCells(exits: MapV2['exits']): MapV2['exits'][] {
  const byCell = new Map<string, MapV2['exits']>()
  for (const exit of exits) {
    const key = exit.cell.join()
    const group = byCell.get(key)
    if (group) group.push(exit)
    else byCell.set(key, [exit])
  }
  return [...byCell.values()].filter((group) => group.length > 1)
}

/** Editable layouts carry their size after the production request has been issued. */
export function roomMapSettings(settings: MapSettings, layout: unknown): MapSettings {
  return isRecord(layout) && (layout.version === 2 || layout.version === 3 || (layout.version === 4 && layout.view === 'side')) && isRoomSize(layout.size)
    ? { ...settings, size: layout.size } : settings
}

export function readRoomMapOutput(layout: unknown, settings: MapSettings, options?: { allowDuplicateExitCells: boolean }) {
  return readMapOutput(layout, roomMapSettings(settings, layout), options)
}

export function readMapOutput(v: unknown, s: MapSettings, options?: { allowDuplicateExitCells: boolean }): MapOutput | null {
  if (!isRecord(v) || (v.version !== 1 && v.version !== 2 && v.version !== 3 && !(v.version === 4 && v.view === 'side')) || !point(v.size) || v.size.join() !== s.size.join() || v.tileSize !== s.tileSize || v.view !== s.view || !Array.isArray(v.terrains) || !v.terrains.length) return null
  if (!v.terrains.every((t: unknown) => isRecord(t) && typeof t.id === 'string' && t.id.length > 0 && typeof t.name === 'string' && typeof t.color === 'string' && HEX_COLOR.test(t.color) && (t.label === undefined || mapTerrainLabel(t.label))
      && (t.material === undefined || (typeof t.material === 'string' && ASSET_NAME.test(t.material))))) return null
  const ids = new Set(v.terrains.map((t) => t.id as string))
  if (ids.size !== v.terrains.length || !Array.isArray(v.terrain) || v.terrain.length !== s.size[1] || !v.terrain.every((row: unknown) => Array.isArray(row) && row.length === s.size[0] && row.every((id) => typeof id === 'string' && ids.has(id)))) return null
  if (!Array.isArray(v.props) || v.props.length > 1024 || !v.props.every((p: unknown) => isRecord(p) && typeof p.name === 'string' && (v.version === 1 ? s.props.includes(p.name) : name(p.name)) && integer(p.x) && integer(p.y) && p.x >= 0 && p.y >= 0 && p.x < s.size[0] && p.y < s.size[1])) return null
  if (!Array.isArray(v.missingTilesets) || !v.missingTilesets.every((p: unknown) => isRecord(p) && typeof p.a === 'string' && ids.has(p.a) && typeof p.b === 'string' && ids.has(p.b)) || !integer(v.junctions) || v.junctions < 0) return null
  if (!isRecord(v.preview) || !point(v.preview.size) || !v.preview.size.every((n) => n > 0) || !point(v.preview.origin) || !v.preview.origin.every((n) => n >= 0)) return null
  if (v.version === 1 && v.lowFrontWalls !== undefined) return null
  if (v.version !== 1 && !validMapV2(v, s, ids, options?.allowDuplicateExitCells ?? false)) return null
  if (v.version === 3 && !readMapHeight(v, s)) return null
  // Leave older floor and wall shadow data out of the working placement.
  const { shadowPalette: _legacyPalette, wallShades: _legacyWallShades, heightFaceColors, autoHeightColors, terrainDetailEdits, ...map } = v
  const detailEdits = v.version === 1 ? undefined : readTerrainDetailEdits(terrainDetailEdits, s.size)
  if (detailEdits === null || (detailEdits && [...detailEdits.hidden ?? [], ...detailEdits.pinned ?? []].some(({ terrain }) => !ids.has(terrain)))) return null
  if (detailEdits) map.terrainDetailEdits = detailEdits
  const colors = v.version === 3 ? readHeightFaceColors(heightFaceColors) : undefined
  if (colors) map.heightFaceColors = colors
  if (v.version === 3 && autoHeightColors === true) map.autoHeightColors = true
  if (map.pictures === undefined) return map as unknown as MapOutput
  const pictures = v.version === 1 ? [] : readMapPictures(v.pictures)
  if (!pictures) return null
  const { pictures: _pictures, ...withoutPictures } = map
  return (pictures.length ? { ...withoutPictures, pictures } : withoutPictures) as unknown as MapOutput
}

function validArrival(v: Record<string, unknown>): boolean {
  return (v.prop === undefined || (integer(v.prop) && v.prop >= 0)) &&
    (v.state === undefined || (v.prop !== undefined && PROP_STATES.some(state => state === v.state))) &&
    (v.sound === undefined || (typeof v.sound === 'string' && PLAY_ID.test(v.sound))) &&
    (v.effect === undefined || (typeof v.effect === 'string' && PLAY_ID.test(v.effect))) &&
    (v.hide === undefined || v.hide === true) &&
    (v.hideMs === undefined || (v.hide === true && v.prop !== undefined && v.state === undefined && integer(v.hideMs) && v.hideMs > 0))
}

export function isRoomGoal(v: unknown, [cols, rows]: Point): v is RoomGoal {
  if (!isRecord(v) || !validArrival(v) || !integer(v.count)) return false
  if (v.item === null ? v.count !== 0 || v.collectedSound !== undefined : !itemName(v.item) || v.count < 1 || v.count > MAX_GOAL_COUNT) return false
  if (!Array.isArray(v.area) || v.area.length !== 4 || !v.area.every(integer)) return false
  const [x, y, width, height] = v.area as number[]
  return x >= 0 && y >= 0 && width >= 1 && height >= 1 && x + width <= cols && y + height <= rows &&
    (v.showMs === undefined || (integer(v.showMs) && v.showMs > 0 && v.showMs <= 10000)) &&
    (v.collectedSound === undefined || isRoomMusic(v.collectedSound))
}

function validOverride(value: unknown): boolean {
  const problems: string[] = []
  readFighterValues(value, problems)
  return problems.length === 0
}

function validMapV2(v: Record<string, unknown>, s: MapSettings, ids: Set<string>, allowDuplicateExitCells: boolean): boolean {
  const [w, h] = s.size
  const onMap = (x: unknown, y: unknown) => integer(x) && integer(y) && x >= 0 && y >= 0 && x < w && y < h
  const pass = (value: unknown) => value === 'walk' || value === 'block' || value === 'hazard' || (s.view === 'side' && value === 'platform')
  const scale = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0
  const reward = (value: unknown) => isRecord(value) && itemName(value.asset) && (value.role === undefined || value.role === 'key')
  const propChange = (value: unknown, timed = false) => isRecord(value) &&
    (timed ? integer(value.seconds) && value.seconds >= 2 && Number.isSafeInteger(value.seconds) && value.hp === undefined && value.by === undefined : value.seconds === undefined) && PROP_STATES.some((state) => state === value.to) &&
    (value.by === undefined || value.by === 'use' || value.by === 'hit') && (value.hp === undefined || (integer(value.hp) && value.hp >= 1 && value.hp <= 99)) &&
    (value.light === undefined || value.light === 'on' || value.light === 'off') &&
    (value.pass === undefined || pass(value.pass)) && (value.drop === undefined || reward(value.drop))
  const spawnBase = (value: unknown) => isRecord(value) && Array.isArray(value.list) && value.list.length >= 1 && value.list.length <= MAX_SPAWNS && value.list.every(name) &&
    (value.nextWhenLeft === undefined || (integer(value.nextWhenLeft) && value.nextWhenLeft >= 0))
  const spawnList = (value: unknown) => isRecord(value) && spawnBase(value) &&
    integer(value.gapMs) && value.gapMs >= SPAWN_GAP.min && value.gapMs <= SPAWN_GAP.max && value.gapMs % SPAWN_GAP.step === 0 &&
    (value.beforeWaves === undefined || spawnBase(value.beforeWaves)) &&
    (value.waveNos === undefined || (Array.isArray(value.waveNos) && value.waveNos.every(integer)))
  if (v.waveWaitMs !== undefined && (!Array.isArray(v.waveWaitMs) || !v.waveWaitMs.length ||
    !v.waveWaitMs.every(ms => integer(ms) && ms >= 0))) return false
  const motion = (value: unknown) => value === undefined || (typeof value === 'string' && !!value.trim())
  const after = (value: unknown) => isRecord(value) && motion(value.speakerIdle) &&
    (value.hero === undefined || (isRecord(value.hero) && name(value.hero.asset) && motion(value.hero.idle) && motion(value.hero.move)))
  const talk = (value: unknown) => isRecord(value) && Array.isArray(value.lines) && value.lines.length >= 1 && value.lines.length <= MAX_TALK_LINES &&
    value.lines.every((line) => typeof line === 'string' && line.trim() !== '' && line.length <= MAX_TALK_LENGTH) && (value.face === undefined || name(value.face)) &&
    (value.portrait === undefined || value.portrait === 'large' || value.portrait === 'box') &&
    (value.again === undefined || value.again === 'off' || (isRecord(value.again) && typeof value.again.line === 'string' &&
      !!value.again.line.trim() && value.again.line.length <= MAX_TALK_LENGTH)) &&
    (value.lineMotions === undefined || (Array.isArray(value.lineMotions) && value.lineMotions.length <= MAX_TALK_LINES &&
      value.lineMotions.every(row => isRecord(row) && typeof row.line === 'string' && row.line.length <= MAX_TALK_LENGTH && (row.bubble === undefined || row.bubble === true) &&
        motion(row.heroMotion) && motion(row.speakerMotion) && (row.after === undefined || after(row.after)) &&
        (row.motion === null || (typeof row.motion === 'string' && row.motion.trim() !== '')))))
  const order = (value: unknown) => integer(value) && value >= 0
  const grid = (value: unknown, cell: (value: unknown) => boolean) =>
    Array.isArray(value) && value.length === h && value.every((row: unknown) => Array.isArray(row) && row.length === w && row.every(cell))
  if (!Array.isArray(v.terrains) || !v.terrains.every((t) => pass(t.pass) && (t.draw === undefined || typeof t.draw === 'boolean') &&
    (t.slip === undefined || (integer(t.slip) && t.slip >= 0 && t.slip <= 100)))) return false
  if (v.terrainOrder !== undefined) {
    const hidden = new Set(v.terrains.filter((t) => t.draw === false).map((t) => t.id))
    if (!Array.isArray(v.terrainOrder) || v.terrainOrder.length !== ids.size || new Set(v.terrainOrder).size !== ids.size ||
      !v.terrainOrder.every((id: unknown, index) => typeof id === 'string' && ids.has(id) && hidden.has(id) === (index < hidden.size))) return false
  }
  if (!Array.isArray(v.props) || !v.props.every((p) => (p.pass === undefined || pass(p.pass)) && (p.offset === undefined || point(p.offset)) &&
    (p.scale === undefined || scale(p.scale)) && (p.order === undefined || order(p.order)) && (p.front === undefined || typeof p.front === 'boolean') &&
    (p.standLine === undefined || (v.version === 4 && p.pass === 'platform' && Array.isArray(p.standLine) && p.standLine.length === 3 &&
      p.standLine.every((n: unknown) => integer(n) && n >= 0 && n <= 65536) && p.standLine[0] < p.standLine[1] && p.standLine[2] < 65536)) &&
    (p.blockBy === undefined || p.blockBy === 'collision' && (p.pass ?? (s.view === 'side' ? undefined : 'block')) === 'block') &&
    (p.swapFootprint === undefined || (s.view === 'quarter' && p.facing === 'left' && typeof p.swapFootprint === 'boolean')) &&
    (p.noFootShadow === undefined || p.noFootShadow === true) &&
    (p.facing === undefined || p.facing === 'left' || p.facing === 'right') && (p.change === undefined || propChange(p.change)) &&
    (p.timedChange === undefined || propChange(p.timedChange, true)))) return false
  if (!Array.isArray(v.tilesets) || !v.tilesets.every((t: unknown) => isRecord(t) && name(t.name) && typeof t.upper === 'string' &&
    ids.has(t.upper) && (t.lower === null || (typeof t.lower === 'string' && ids.has(t.lower) && t.upper !== t.lower)))) return false
  if (!Array.isArray(v.wallSets) || !v.wallSets.every((t: unknown) => isRecord(t) && name(t.name) && integer(t.height) && integer(t.lowHeight) && t.lowHeight > 0 && t.height >= t.lowHeight)) return false
  if (v.hazard !== undefined && (!isRecord(v.hazard) || !validArrival(v.hazard) || !integer(v.hazard.hero) || v.hazard.hero < 0 || v.hazard.enemy !== 'fall')) return false
  if (v.footShadows !== undefined && typeof v.footShadows !== 'boolean') return false
  if (v.touchPickup !== undefined && typeof v.touchPickup !== 'boolean') return false
  if (v.shadowLift !== undefined && typeof v.shadowLift !== 'boolean') return false
  if (v.flatShadows !== undefined && typeof v.flatShadows !== 'boolean') return false
  if (v.brightOutside !== undefined && (s.view !== 'quarter' || typeof v.brightOutside !== 'boolean')) return false
  if (v.lowFrontWalls !== undefined && (s.view !== 'quarter' || typeof v.lowFrontWalls !== 'boolean')) return false
  const quarterBoxes = new Set<string>()
  const wallNames = new Set<string>()
  for (const set of v.wallSets) {
    if (wallNames.has(set.name) && (set.shape === 'box' || quarterBoxes.has(set.name))) return false
    wallNames.add(set.name)
    if (set.shape === undefined) {
      if (s.view === 'quarter') wallNames.add(`${set.name}:low`)
      continue
    }
    const { highHeight, lowHeight } = quarterBoxGeometry(s.tileSize)
    if (s.view !== 'quarter' || set.shape !== 'box' || set.height !== highHeight || set.lowHeight !== lowHeight) return false
    quarterBoxes.add(set.name)
  }
  if (!grid(v.walls, (wall) => wall === null || (wallView(s.view) && typeof wall === 'string' && wallNames.has(wall))) ||
    !grid(v.wallPieces, (piece) => integer(piece) && piece >= -1)) return false
  const walls = v.walls as MapV2['walls']
  const pieces = v.wallPieces as MapV2['wallPieces']
  const quarterBoxAt = (x: number, y: number) => quarterBoxes.has(walls[y][x] ?? '')
  if (quarterBoxes.size && pieces.some((row, y) => row.some((index, x) => index >= BOX_WALL_ROLES.length && quarterBoxAt(x, y)))) return false
  if (v.wallPieceOverrides !== undefined && (!Array.isArray(v.wallPieceOverrides) ||
    !v.wallPieceOverrides.every((cell: unknown) => point(cell) && onMap(...cell) && !quarterBoxAt(...cell)))) return false
  if (!Array.isArray(v.exits) || !v.exits.every((e: unknown) => isRecord(e) && typeof e.id === 'string' && e.id.length > 0 &&
    point(e.cell) && onMap(...e.cell) && (e.width === undefined || (integer(e.width) && e.width > 0)) &&
    (e.frame === undefined || name(e.frame)) && (e.openFrame === undefined || name(e.openFrame)) &&
    (e.lockedFrame === undefined || name(e.lockedFrame)) &&
    (e.framePosition === undefined || e.framePosition === 'cell') && (e.frameFlip === undefined || e.frameFlip === true) &&
    (e.opens === undefined || e.opens === 'enemy-clear' || e.opens === 'switch' || e.opens === 'key' || (e.opens === 'task' && v.task !== undefined)) &&
    (e.switch === undefined || (integer(e.switch) && e.switch >= 0)) && (e.tall === undefined || (e.tall === true && s.view === 'side')) &&
    (e.markerEffect === undefined || (typeof e.markerEffect === 'string' && PLAY_ID.test(e.markerEffect))) &&
    (e.arrival === undefined || (isRecord(e.arrival) && validArrival(e.arrival))) &&
    (e.link === undefined || exitLink(e.link)) &&
    (e.moreLinks === undefined || moreLinks(e.moreLinks, e.link)) &&
    (e.reward === undefined || reward(e.reward)) && (e.end === undefined || e.end === true)) ||
    new Set(v.exits.map((e) => e.id)).size !== v.exits.length ||
    (!allowDuplicateExitCells && duplicateExitCells(v.exits).length > 0)) return false
  if (!Array.isArray(v.actors) || !v.actors.every((a: unknown) => isRecord(a) &&
    (name(a.asset) || a.asset === STANDIN_HERO && a.tag === 'player' || a.asset === STANDIN_ENEMY && a.tag === 'enemy') &&
    point(a.at) && scale(a.scale) && typeof a.tag === 'string' && order(a.order) &&
    (a.noLaunch === undefined || a.noLaunch === true) && // An app from before it leaves it on through a change of role.
    (a.noFootShadow === undefined || a.noFootShadow === true) &&
    (a.facing === undefined || a.facing === 'left' || a.facing === 'right') && (a.override === undefined || validOverride(a.override)) &&
    (a.trailCells === undefined || (typeof a.trailCells === 'number' && a.trailCells >= 0.25 && a.trailCells <= 12)) &&
    (a.lunge === undefined || (isRecord(a.lunge) && integer(a.lunge.warnMs) && a.lunge.warnMs >= 100 && a.lunge.warnMs <= 3000 &&
      integer(a.lunge.cells) && a.lunge.cells >= 1 && a.lunge.cells <= 12 &&
      (a.lunge.turnMs === undefined || (integer(a.lunge.turnMs) && a.lunge.turnMs >= 100 && a.lunge.turnMs <= 60000)) &&
      (a.lunge.stopPx === undefined || (integer(a.lunge.stopPx) && a.lunge.stopPx >= 0)) &&
      (a.lunge.motion === undefined || (typeof a.lunge.motion === 'string' && !!a.lunge.motion.trim())))) &&
    (a.spawn === undefined || (a.tag === 'spawn' && spawnList(a.spawn))) &&
    (a.idleMotion === undefined || (canTalk(a.tag) && typeof a.idleMotion === 'string' && !!a.idleMotion.trim())) &&
    (a.talk === undefined || (canTalk(a.tag) && talk(a.talk))) && (a.end === undefined || a.end === true)) ||
    !isRecord(v.feet) || !Object.entries(v.feet).every(([asset, at]) => name(asset) && point(at))) return false
  if (v.effects !== undefined && (!Array.isArray(v.effects) ||
    !v.effects.every((e: unknown) => isRecord(e) && typeof e.asset === 'string' && PLAY_ID.test(e.asset) &&
      point(e.at) && order(e.order) && typeof e.front === 'boolean' && typeof e.repeat === 'boolean' &&
      (e.when === 'always' || (e.when === 'near' && integer(e.radius) && e.radius > 0) ||
        (e.when === 'prop' && order(e.prop)))))) return false
  if (v.items !== undefined && (!Array.isArray(v.items) ||
    !v.items.every((item: unknown) => isRecord(item) && itemName(item.asset) && point(item.at) && order(item.order) &&
      (item.role === undefined || item.role === 'key') && (item.pickup === undefined || item.pickup === false) &&
      (item.still === undefined || item.still === true)))) return false
  if (v.goal !== undefined && !isRoomGoal(v.goal, s.size)) return false
  if (v.task !== undefined) {
    if (!isRecord(v.task)) return false
    const { fell, seconds, end } = v.task
    if (fell === undefined && seconds === undefined) return false
    if (fell !== undefined && (!integer(fell) || fell < 1)) return false
    if (seconds !== undefined && (!integer(seconds) || seconds < 1)) return false
    if (end !== 'win' && !(end === 'lose' && fell && seconds)) return false
  }
  if (!Array.isArray(v.passEdits) || !v.passEdits.every((e: unknown) => isRecord(e) && onMap(e.x, e.y) && pass(e.pass))) return false
  if (v.brightness !== undefined && !(integer(v.brightness) && v.brightness >= 10 && v.brightness <= 100)) return false
  if (v.backdrop !== undefined && !(typeof v.backdrop === 'string' && /^#[0-9a-f]{6}$/.test(v.backdrop))) return false
  if (v.rest !== undefined && !point(v.rest)) return false
  if ([v.music, v.ambience, v.pickupSound].some((sound) => sound !== undefined && !isRoomMusic(sound))) return false
  const passPattern = s.view === 'side' ? /^[.#=!]+$/ : /^[.#!]+$/
  if (!Array.isArray(v.pass) || v.pass.length !== h || !v.pass.every((r: unknown) => typeof r === 'string' && r.length === w && passPattern.test(r))) return false
  if (!isRecord(v.ground)) return false
  const size = mapCanvas(s)
  if (v.ground.display !== undefined && (s.view !== 'quarter' || v.ground.display !== 'smooth')) return false
  if (v.ground.smoothCliff !== undefined && (v.ground.display !== 'smooth' || !isQuarterSides(v.ground.smoothCliff))) return false
  const floor = v.ground.floor
  if (floor !== undefined) {
    if (s.view !== 'quarter' || !isRecord(floor) || !validFloorThickness(floor.thickness) || floor.thickness === 0 ||
        !isRecord(floor.styles) || !Object.keys(floor.styles).length ||
        !Object.entries(floor.styles).every(([id, style]) => ids.has(id) && isQuarterSides(style))) return false
    size[1] += floor.thickness
  }
  return integer(v.seed) && v.ground.file === 'map-ground.png' && point(v.ground.size) && v.ground.size.join() === size.join() &&
    (v.ground.motion === undefined || readMapGroundMotion(v.ground.motion, s, v.tilesets.map((t) => t.name as string)) !== null)
}

/** Checks the M41 `ground.motion` table (contract 7-3). Returns null when any field breaks it. */
export function readMapGroundMotion(v: unknown, s: Pick<MapSettings, 'size' | 'view' | 'tileSize'>, tilesets: readonly string[]): MapGroundMotion | null {
  if (!isRecord(v) || Object.keys(v).some((key) => !['version', 'file', 'block', 'groups'].includes(key)) || v.version !== 1 ||
      v.file !== MAP_GROUND_MOTION || !point(v.block) || v.block[0] !== s.tileSize || v.block[1] !== mapTileHeight(s) ||
      !Array.isArray(v.groups) || !v.groups.length) return null
  const [bw, bh] = v.block
  const [width, height] = mapCanvas(s)
  let next = 0
  let previous = ''
  for (const g of v.groups as unknown[]) {
    if (!isRecord(g) || Object.keys(g).some((key) => !['tileset', 'durations', 'rows', 'places'].includes(key)) ||
        typeof g.tileset !== 'string' || !tilesets.includes(g.tileset) || (previous !== '' && !(previous < g.tileset)) ||
        !Array.isArray(g.durations) || ![4, 8, 16].includes(g.durations.length) ||
        !g.durations.every((ms: unknown) => integer(ms) && ms >= 20 && ms <= 10_000) ||
        !Array.isArray(g.rows) || g.rows.length !== 2 || g.rows[0] !== next || !integer(g.rows[1]) || g.rows[1] < 1 ||
        !Array.isArray(g.places) || !g.places.length) return null
    const rows = g.rows[1]
    let last = -1
    for (const place of g.places as unknown[]) {
      if (!Array.isArray(place) || place.length !== 3 || !place.every(integer)) return null
      const [x, y, row] = place as number[]
      const order = y * width + x
      if (x < 0 || y < 0 || x >= width || y >= height || x % bw || y % bh || row < 0 || row >= rows || order <= last) return null
      last = order
    }
    previous = g.tileset
    next += rows
  }
  return v as unknown as MapGroundMotion // Every field is checked above.
}

export function withV1MapDefaults(work: unknown, fallback: MapOutput | null): unknown {
  return isRecord(work) && work.version === undefined && fallback?.version === 1
    ? { ...fallback, ...work, version: 1 }
    : work
}

export function unsupportedMapVersion(value: unknown): string | undefined {
  if (isRecord(value) && typeof value.version === 'number' && value.version > heightRules.mapVersion && !(value.version === 4 && value.view === 'side')) {
    return `지원하지 않는 맵 형식(${value.version}판)입니다. 이 Workbench가 읽을 수 있는 형식보다 새롭습니다. 이 방 형식을 지원하는 최신 Workbench로 업데이트한 뒤 방을 다시 여세요. 지금은 저장된 미리보기만 볼 수 있습니다.`
  }
}

export const mapHeightRegistrationMessage = '이 게임은 높이가 있는 방(맵 3판)을 지원한다고 표시하지 않았습니다. 게임에서 3판을 읽을 수 있다면 workbench-map.json의 maps에 3을 추가하세요.'
export const missingMapHeightRegistrationMessage = '벽·빛·통행이 나오지 않습니다. 게임 폴더에 workbench-map.json이 없습니다. 게임이 높이가 있는 방(맵 3판)을 읽을 수 있게 한 뒤 표시 파일을 만드세요.'

export function mapRegistrationVersionProblem(value: unknown, compatibility: MapCompatibility): string | undefined {
  if (isRecord(value) && value.version === 4 && value.view === 'side' && (!compatibility.roomLoader || compatibility.ownRoomLoader) && !compatibility.maps.includes(4)) {
    return '밟는 선이 있는 방은 맵 4판을 읽는 게임에만 넣을 수 있습니다. 실행 애드온을 업데이트하세요.'
  }
  if (isRecord(value) && value.version === heightRules.mapVersion && !compatibility.maps.includes(heightRules.mapVersion)) {
    return compatibility.missing ? missingMapHeightRegistrationMessage : mapHeightRegistrationMessage
  }
  return unsupportedMapVersion(value)
}

export function writeMapOutput(map: MapOutput, footprints: Readonly<Record<string, Point>>, tilesets: MapV2['tilesets'] = []): EditableMap {
  const problem = unsupportedMapVersion(map)
  if (problem) throw new Error(problem)
  const size = mapCanvas(map)
  // Resizing or unlinking can leave the old bake out of bounds or referring to a removed tileset.
  const motion = map.version !== 1 && map.ground.motion && map.ground.size.join() === size.join()
    ? readMapGroundMotion(map.ground.motion, map, map.tilesets.map(({ name }) => name)) : undefined
  const ground = { file: 'map-ground.png' as const, size, ...(motion ? { motion } : {}),
    ...(map.version !== 1 && map.ground.display && { display: map.ground.display }) }
  if (map.version === 3 && !readMapHeight(map, map)) throw new Error('방의 높이 배치 형식을 읽을 수 없습니다.')
  const output: EditableMap = map.version !== 1 ? { ...map, ground } : {
    ...map, version: 2, ground, tilesets, wallSets: [], exits: [], actors: [], feet: {}, passEdits: [], pass: [], seed: 1,
    walls: map.terrain.map((row) => row.map(() => null)),
    wallPieces: map.terrain.map((row) => row.map(() => -1)),
    terrains: map.terrains.map((terrain) => ({ ...terrain, pass: 'walk' })),
    props: map.props.map(({ pass, ...prop }) => prop)
  }
  const [w, h] = map.size
  if (output.view === 'side' && output.version !== 3) output.version = output.props.some(p => p.standLine) ? 4 : 2
  const marks = { walk: '.', block: '#', platform: '=', hazard: '!' }
  const terrainPass = new Map(output.terrains.map((t) => [t.id, t.pass ?? 'walk']))
  const rows = map.terrain.map((row) => row.map((id) => marks[terrainPass.get(id) ?? 'walk']))
  for (const prop of output.props) {
    const pass = prop.pass ?? (map.view === 'side' ? undefined : 'block')
    if (!pass || prop.blockBy === 'collision' || (pass === 'platform' && prop.standLine)) continue
    const [cols, rowsHigh] = placedFootprint(prop, Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : undefined)
    for (let y = prop.y; y < Math.min(h, prop.y + rowsHigh); y++) {
      for (let x = prop.x; x < Math.min(w, prop.x + cols); x++) rows[y][x] = marks[pass]
    }
  }
  for (const edit of output.passEdits) rows[edit.y][edit.x] = marks[edit.pass]
  output.walls.forEach((row, y) => row.forEach((wall, x) => { if (wall !== null) rows[y][x] = '#' }))
  for (const { cell: [x, y] } of output.exits) rows[y][x] = '.'
  const result = { ...output, pass: rows.map((row) => row.join('')) }
  return result.version === 3 && !result.stairs.length && result.heights.every((row) => /^0+$/u.test(row))
    ? withoutMapHeight(result) : result
}

export function mapFixProblem(s: MapSettings, output: MapOutput | null, fix: MapFix): string | null {
  if (!output) return '배치 초안을 다시 읽어 주세요.'
  if (fix.terrain.some((t) => t.x >= s.size[0] || t.y >= s.size[1] || !output.terrains.some((terrain) => terrain.id === t.terrain))) return '맵 안의 칸과 지형을 고르세요.'
  if (fix.props.some((p) => p.index >= output.props.length || p.x >= s.size[0] || p.y >= s.size[1])) return '소품을 맵 안으로 옮기세요.'
  return null
}

export function fitsMap(asset: Pick<MapSettings, 'tileSize' | 'view'>, map: MapSettings): boolean {
  return asset.tileSize === map.tileSize && asset.view === map.view
}
