import { placedFootprint } from './propFootprint'
import type { CharacterPart, CharacterSettings, PathStyle } from '../characterSettings'
import { scaleRoomSprite } from './roomLight'
import { boxWallVariant } from './boxWalls'
import { quarterBoxAtlas } from './quarterBoxWalls'
import type { RoomPropLayer } from './propLayers'
import { heightGrid, heightSortY, projectHeight } from './heightGeometry'
import { roomHeightImages } from './heightImage'
import { baseWalkTerrain, mapCanvas, mapCellKey, mapCellPosition, mapTerrainsWithoutLabels, mapTileHeight, mergeTerrainCells, quarterBoxPositions, writeMapOutput, type MapExit, type MapFix, type MapPass, type MapProp, type MapSettings, type MapV2, type EditableMap, type RoomExitLink } from './map'
import type { CollisionBox, ExitFrameFields, PropLight, PropState } from './prop'
import type { Point } from './projection'
import type { RoomDoodleApplied, RoomDoodleImport } from './roomDoodleImport'
import type { RoomResizeChange, RoomResizeReceipt } from './roomResize'
import { compositeRoomImage, roomImage, type RegisteredRoomGround, type RoomImage, type RoomTiles } from './roomGround'
import { heightLevel, withoutMapHeight, type HeightFaceColors } from './roomHeight'
import { usedWallNames, type RoomWallSets } from './roomWalls'
import { readTerrainDetailEdits } from './terrainDetail'
import { wallAddonNeeds } from './topWalls'
import { diamondPixel } from './tileset'
import type { AssetManifest, SpriteSheet, PortraitInfo } from '../contracts/assets'


export type RoomPlacement = EditableMap & {
  designBackground?: boolean
  terrainReviewSettings?: import('./map').TerrainReviewSettings
  passCheck?: 'needed'; terrainEdits?: MapFix['terrain']; terrainMigratedFrom?: string; terrainMigrationCount?: number
  resizeChanges?: RoomResizeChange[]
  doodleApplied?: RoomDoodleApplied
  unusedTilesets?: string[]
  /** Wall sets of the room's settings taken out of its materials; one the room uses counts all the same. */
  unusedWallSets?: string[]; nextOrder?: number; wallPieceOverrides?: Point[]; propPassageMigrated?: true
}

/** `exitSide`, `exitState`, `exitSet`: a door frame of a set, chosen by the wall an exit stands in. */
export interface RoomPropImage { platform?: boolean; display?: 'smooth'; skipShadow?: boolean; image: RoomImage; footprint: Point; anchor: Point; collision?: CollisionBox; folder?: string; displayName?: string; exitFrame?: boolean; light?: PropLight; animated?: boolean; layers?: RoomPropLayer[]
  /** Its own cuts, played once when the room's goal is met (prop.json `animation`). Otherwise it stands still. */
  goalMotion?: RoomPropLayer
  /** The looks it can change to in play whose pictures are there. */
  states?: PropState[]
  stateImages?: Partial<Record<PropState, RoomImage>>
  exitSide?: ExitFrameFields['exitSide']; exitState?: ExitFrameFields['exitState']; exitSet?: string; exitLayer?: 'floor'
  exitWallHeight?: ExitFrameFields['exitWallHeight']; doorSetLockRemoved?: boolean }
/** file: the picture's game-relative path, for the Godot play-test scenes (characters always have one). */
/** layers: an item's own cuts as one layer (item.json `animation`). */
export interface RoomItemImage { display?: 'smooth'; image: RoomImage; anchor: Point; displayName?: string; file?: string; layers?: RoomPropLayer[]; standin?: import('./standin').StandinRect[] }
export interface RoomActorImage extends RoomItemImage {
  shadowShapes?: Record<string, { x: number; y: number; rx: number; ry: number }>
  jump?: CharacterSettings['jump']
  speed?: number
  idleChoices?: string[]
  stitch?: PathStyle
  shadow?: boolean; skipShadow?: boolean
  file: string
  role?: AssetManifest['role']
  portrait?: PortraitInfo
  expressions?: { name: string; file: string; sheet: SpriteSheet; hold?: number; durations: number[] }[]
  aixel?: { exportVersion: number; importedAt: string; gameConnection: string }
  gameScale?: number
  /** The hands the game puts on this body when it is an enemy or boss. */
  parts?: CharacterPart[]
  visibleBounds: { top?: number; left: number; right: number; height: number } | null
}
export interface RoomScene { path: string; version: number; revision: string; content?: string }
export interface RoomPictureImage { image: RoomImage; hash: string; copiedAt?: number; chooseBackground?: boolean }
/** A picture sent from aixel for rooms; `path` is its PNG. */
export interface RoomBackground { app?: string; hash?: string; libraryId?: string; assetId: string; exportVersion?: number; name: string; path: string; layers?: { id: string; name: string; standingY?: number }[] }
/** Where a new room picture comes from: a chosen file, the design cut to the room, the whole design, an aixel background,
 * or a prop of the game with flowing layers. */
export type RoomPictureFrom = 'design' | 'concept' | { background: string; screenHeight?: number; roomHeight?: number; skySpeed?: number } | { prop: string } |
  { sky: string; extra: number; origin: NonNullable<import('./map').MapPicture['background']> }
export interface RoomLayer { picture: import('./map').MapPicture; image: RoomPictureImage }
export type RoomPictureImport = { ok: true; layers?: RoomLayer[]; picture: import('./map').MapPicture; image: RoomPictureImage; addonOutdated: boolean } |
  { ok: false; message: string }
export type RoomSceneResult = { ok: true; scene: RoomScene } | { ok: false; message: string }
export type RoomItem = { kind: 'prop' | 'actor' | 'item' | 'effect'; index: number }
export interface MapMaterialBlocker { name: string; message: string; pending?: true }
export interface RoomMaterialChange { kind: 'tileset' | 'wall' | 'material' | 'prop'; name: string; displayName?: string; needsCheck?: true }

export function roomMapMaterials(settings: MapSettings, room: Pick<RoomPlacement, 'tilesets' | 'walls' | 'unusedTilesets' | 'unusedWallSets'> & { heightFaces?: string }): MapSettings {
  return {
    ...settings,
    tilesets: [...new Set([
      ...settings.tilesets.filter((name) => !room.unusedTilesets?.includes(name)),
      ...room.tilesets.map(({ name }) => name)
    ])],
    wallSets: [...new Set([...(settings.wallSets ?? []).filter((name) => !room.unusedWallSets?.includes(name)), ...usedWallNames(room.walls, room.heightFaces)])]
  }
}

export interface RoomRegistrationMigration {
  state: 'migrate'
  dir: string
  files: { path: string; detail: string }[]
  approval?: string
}

export interface RoomLayoutChoice { revision: string; source: 'made' | 'installed' }

export type RoomEditRequired = { editRequired: true }

export type RoomOpen = RoomSnapshot | RoomEditRequired | { readOnly: string; originalPreview: string | null } |
  { layoutChoice: { revision: string; madeVersion: number; installedVersion: number; madeSize?: Point; installedSize?: Point; installedProblem?: string } }

/** M41 contract 6-3: cut k of a moving tileset, cut 0 equal to the still pictures. */
export interface RoomTilesMotion { durations: number[]; cuts: Pick<RoomTiles, 'tiles' | 'lowerImage' | 'variants'>[] }

export type RoomSoundSettings = Pick<RoomPlacement, 'music' | 'ambience' | 'pickupSound'> & Pick<NonNullable<RoomPlacement['goal']>, 'collectedSound'>

export function roomSoundSettings({ music, ambience, pickupSound, goal }: RoomPlacement): RoomSoundSettings {
  return { music, ambience, pickupSound, collectedSound: goal?.collectedSound }
}

/** `registered`: the room has no production request, so it opens in the registered room's editor. */
/** `exitNames`: what the app calls each of `exits`. */
export interface RoomLinkRoom { name: string; title: string; exits: string[]; exitNames: string[]; registered?: boolean; sounds?: RoomSoundSettings }

/**
 * Another room's exit (`exit`) whose link names an exit of the room open now (`to`), from any copy of that room,
 * even an exit removed here since, and even when that room is not in the link list (old format, unreadable work copy).
 */
export interface RoomLinkHere { room: string; title: string; exit: string; to: string }

/** 「큰 종 아래 2」: the name, without a number it already ends in, with the first number from 2 not taken. The
 * rule 「이 방으로 새 방」 names a copy by, and the one both new-room forms suggest. Display names are at most 80 letters. */
export function numberedRoomName(original: string, taken: ReadonlySet<string>): string {
  const base = original.replace(/(?: \d+)+$/, '') || original
  for (let number = 2; ; number++) {
    const suffix = ` ${number}`
    const candidate = base.slice(0, 80 - suffix.length).trimEnd() + suffix
    if (!taken.has(candidate)) return candidate
  }
}

/** Whether the editor gave the exit its name (exit_2) rather than the user. Same rule as room_links.gd door_name, which
 * says plain 「문」 for those in play. */
export const isEditorExitName = (id: string): boolean => /^exit_[0-9]+$/.test(id)

const EXIT_SIDES = { left: '왼쪽', right: '오른쪽', top: '위쪽', bottom: '아래쪽', middle: '가운데' } as const
const QUARTER_EXIT_SIDES = { left: '왼쪽 위', right: '오른쪽 아래', top: '오른쪽 위', bottom: '왼쪽 아래', middle: '가운데' } as const

/** What the app calls each exit of a room, in order: a name the user typed, or 「오른쪽 문」 by where it is for a name the editor
 * gave (exit_2), numbered when that side has more. The saved name stays. */
export function roomExitNames({ exits, size, view }: Pick<RoomPlacement, 'exits' | 'size' | 'view'>): string[] {
  const names = exits.map(({ id, cell }) => {
    if (!isEditorExitName(id)) return id
    const [x, y] = cell.map((at, axis) => (at + 0.5) / size[axis] - 0.5)
    // A room seen from the side is left by its ends; its doors stand on the ground.
    const sideways = view === 'side' || Math.abs(x) >= Math.abs(y)
    const off = sideways ? x : y
    const side = Math.abs(off) < 1 / 6 ? 'middle' : sideways ? off < 0 ? 'left' : 'right' : off < 0 ? 'top' : 'bottom'
    return `${(view === 'quarter' ? QUARTER_EXIT_SIDES : EXIT_SIDES)[side]} 문`
  })
  return names.map((name, index) => !isEditorExitName(exits[index].id) || names.filter((other) => other === name).length < 2 ? name
    : `${name} ${names.slice(0, index + 1).filter((other) => other === name).length}`)
}

/** An exit of another room in a saved-link notice: 「출입구 「west」」 for a typed name, 「오른쪽 문」 for one the
 * editor gave, plain 「출입구」 when it is no longer there. `names` go with `ids`. */
export function roomExitMention(id: string, ids: string[], names: string[]): string {
  if (!isEditorExitName(id)) return `출입구 「${id}」`
  return names[ids.indexOf(id)] ?? '출입구'
}

/** A typed exit name is refused when it is reserved (a removed exit's, another room's link's), unless this exit held it. */
export function roomExitNameReserved(id: string, reserved: ReadonlySet<string>, held: ReadonlySet<string>): boolean {
  return reserved.has(id) && !held.has(id)
}

/** The link names a room the list does not have (removed, old format): a broken link, not 「잇지 않음」. */
export function roomExitRoomMissing(rooms: RoomLinkRoom[], link: MapV2['exits'][number]['link']): boolean {
  return link !== undefined && !rooms.some(({ name }) => name === link.room)
}

/** The first editor name (exit_1, exit_2, …) not in `taken`. */
export function nextRoomExitId(taken: ReadonlySet<string>): string {
  let ordinal = 1
  while (taken.has(`exit_${ordinal}`)) ordinal++
  return `exit_${ordinal}`
}

/** The linked room when the link names an arrival exit that room no longer has (「도착 문 사라짐」). */
export function roomExitArrivalGone(rooms: RoomLinkRoom[], link: MapV2['exits'][number]['link']): RoomLinkRoom | undefined {
  if (link?.exit === undefined) return undefined
  const room = rooms.find(({ name }) => name === link.room)
  return room && !room.exits.includes(link.exit) ? room : undefined
}

export function roomExitDestination(rooms: RoomLinkRoom[], link: MapV2['exits'][number]['link']): RoomLinkRoom | undefined {
  return rooms.find(({ name, exits }) => name === link?.room && (link.exit === undefined || exits.includes(link.exit)))
}

export interface RoomSnapshot {
  linkRooms?: RoomLinkRoom[]
  linksHere?: RoomLinkHere[]
  doodleImport?: RoomDoodleImport
  mapCompatibility?: import('./mapCompatibility').MapCompatibility
  /** The game has scripts of its own: a moved cell may be written in them too. */
  ownCode?: true
  revision: string
  /** Stands for the motion names the room was opened with. This editor's drafts send it back. */
  motionNames?: string
  settings: MapSettings
  placement: RoomPlacement
  characterReferenceHeight?: number
  heightFaceColors?: HeightFaceColors
  registered: boolean
  registrationMigration?: RoomRegistrationMigration
  changedMaterials?: RoomMaterialChange[]
  materialBlockers?: MapMaterialBlocker[]
  inGame: boolean
  /** The terrain layer order and links before numbering. Format 1 has no layer order and its links are unknown. */
  unnumberedInstalledTerrain?: Partial<Pick<RoomPlacement, 'terrainOrder' | 'tilesets'>>
  /** The game holds the layout draft exactly as 배치 초안 made it (nothing placed in the room editor yet), with
   * its props, so moving or removing one opens the publish dialog again. */
  inGameDraft?: { props: MapProp[] }
  legacyGameDifference?: string
  /**
   * `aixelMaterials` are the aixel material ids the sides are made from, even when `upper`/`lower` keep an older
   * terrain pair; `materialNames` are their names, for the terrains made from them.
   */
  tiles: Record<string, RoomTiles & {
    displayName?: string; hasProduction?: boolean; motion?: RoomTilesMotion; motionProblem?: string
    aixelMaterials?: { upper: string; lower: string }; materialNames?: { upper: string; lower: string }
  }>
  materials?: Record<string, RoomImage>
  unlinked: string[]
  tilesetReviews: string[]
  /** What the person should know of the room. Unlike `warnings`, it can still go into the game. */
  notices?: string[]
  props: Record<string, RoomPropImage>
  /** The game's props this room cannot use, and why in words for the screen. Door frames are left out. */
  unusableProps?: Record<string, { displayName?: string; why: string; image: RoomImage }>
  actors: Record<string, RoomActorImage>
  items?: Record<string, RoomItemImage>
  effects?: Record<string, RoomItemImage>
  wallSets: RoomWallSets
  /** Those of the room as it is, and those only its newest saved version has. */
  pictures?: Record<string, RoomPictureImage>
  pictureAddonOutdated?: boolean
  outsideFloor?: boolean
  scene: RoomScene | null
  sceneCurrent: boolean
  viewport: Point
  /** What the game shows where the room draws nothing (project.godot's default clear color). */
  clearColor?: string
  warnings: string[]
  drafts: string[]
  resizeHistory?: RoomResizeReceipt[]
  resizeHistoryProblem?: string
  recovery?: { draft: string; conflicts: RoomConflict[] }
  recoveryArchive?: string
  originalPreview: string | null
  wallRevision?: { hashes: Record<string, string | null>; stamps: Record<string, string> }
  wallSetProblems: string[]
  originalPreviewMatchesPlacement: boolean
  originalGround: RegisteredRoomGround | null
  /** 「저장한 방」: the numbered versions and what was recorded for each. */
  versions?: import('./roomVersions').RoomVersions
}

export interface RoomDraft { base: RoomPlacement; placement: RoomPlacement }
export type RoomConflict = { id: string } & (
  | { kind: 'terrain'; x: number; y: number; saved: string; mine: string }
  | { kind: 'pass'; x: number; y: number; saved: MapPass | null; mine: MapPass | null }
  | { kind: 'wall'; x: number; y: number; saved: string | null; mine: string | null }
  | { kind: 'placement'; name: string; saved: string; mine: string }
  | { kind: 'room'; name: string; saved: string; mine: string }
  | { kind: 'prop'; name: string; base: Point; saved: Point | null; mine: Point }
)
export type RoomRecoveryChoice = { revision: string; id: string; use: 'saved' | 'mine' }
export type RoomDraftResult = { ok: true; path: string } | { ok: false; message: string }

/** An exit of another room whose link followed an exit renamed in this save. `inGame`: that room is in the game,
 * so both rooms need putting in the game again for the pair to match there. */
export interface RoomRenamedLink { room: string; exit: string; inGame: boolean }

/** An exit renamed in the editor: said with the save, so removing an exit and placing another on its cell
 * is never taken for a rename. */
export interface RoomExitRename { from: string; to: string }

/** A room made on the game map: its folder name. */
export type RoomCreated = { ok: true; room: string } | { ok: false; message: string }

/** pairedLinks: exits placed in this save that took up a link another room left waiting, with the link back. */
export type RoomSave = { ok: true; revision: string; disconnected?: string[]; returnLinks?: { room: string; exit: string }[]; returnLinkProblem?: string
  pairedLinks?: { exit: string; link: RoomExitLink }[]; renamedLinks?: RoomRenamedLink[] } | { ok: false; message: string; draft: string }

export function roomRenderPlacement(map: RoomPlacement, fallback?: HeightFaceColors): RoomPlacement {
  return map.version === 3 && !map.heightFaceColors && fallback ? { ...map, heightFaceColors: fallback } : map
}

export function roomSceneLayout(map: RoomPlacement): string {
  const layout: unknown[] = [map.size, map.tileSize, map.view, map.terrain,
    // Names the user gives terrains do not change the scene, so they stay out of the key.
    mapTerrainsWithoutLabels(map.terrains), map.tilesets,
    map.walls, map.wallPieces, map.wallSets, map.props, map.actors, map.feet, map.exits, map.pass]
  // Rooms at the default brightness keep the layout key their scenes were made with.
  if ((map.brightness ?? 100) !== 100) layout.push({ brightness: map.brightness })
  if (map.backdrop) layout.push({ backdrop: map.backdrop })
  if (map.rest) layout.push({ rest: map.rest })
  if (map.music) layout.push({ music: map.music })
  if (map.ambience) layout.push({ ambience: map.ambience })
  if (map.pickupSound) layout.push({ pickupSound: map.pickupSound })
  if (map.hazard) layout.push({ hazard: map.hazard })
  if (map.footShadows !== undefined) layout.push({ footShadows: map.footShadows })
  if (map.touchPickup !== undefined) layout.push({ touchPickup: map.touchPickup })
  if (map.shadowLift !== undefined) layout.push({ shadowLift: map.shadowLift })
  if (map.flatShadows !== undefined) layout.push({ flatShadows: map.flatShadows })
  if (map.brightOutside) layout.push({ brightOutside: true })
  if (map.lowFrontWalls) layout.push({ lowFrontWalls: true })
  const details = readTerrainDetailEdits(map.terrainDetailEdits, map.size)
  if (details) layout.push({ terrainDetailEdits: details })
  if (map.terrainOrder !== undefined) layout.push({ terrainOrder: map.terrainOrder })
  if (map.effects?.length) layout.push({ effects: map.effects })
  if (map.items?.length) layout.push({ items: map.items })
  if (map.goal) layout.push({ goal: map.goal })
  if (map.task) layout.push({ task: map.task })
  if (map.waveWaitMs) layout.push({ waveWaitMs: map.waveWaitMs })
  if (map.pictures?.length) layout.push({ pictures: map.pictures })
  if (map.version === 3) {
    layout.push(map.version, map.heightStep, map.heights, map.stairs, map.heightFaces)
    if (map.heightFaceColors) layout.push(map.heightFaceColors)
    if (map.autoHeightColors) layout.push({ autoHeightColors: true })
  }
  return JSON.stringify(layout)
}

export function sameRoomPlacementIgnoringTerrainLabels(before: RoomPlacement, after: RoomPlacement, scope: 'draft' | 'game' = 'draft'): boolean {
  if (scope === 'game') {
    const groundResize = (map: RoomPlacement) => map.view === 'side' && !map.tilesets.length ? map.resizeChanges ?? [] : []
    const details = (map: RoomPlacement) => JSON.stringify([map.passEdits, map.seed, groundResize(map)])
    return roomSceneLayout(before) === roomSceneLayout(after) && details(before) === details(after)
  }
  return JSON.stringify({ ...before, terrains: mapTerrainsWithoutLabels(before.terrains) }) ===
    JSON.stringify({ ...after, terrains: mapTerrainsWithoutLabels(after.terrains) })
}

export const roomFootprints = (props: RoomSnapshot['props']): Record<string, Point> =>
  Object.fromEntries(Object.entries(props).map(([name, prop]) => [name, prop.footprint]))

export function emptyRoom(source: RoomPlacement, size: Point): RoomPlacement {
  const fill = baseWalkTerrain(source.terrain, source.terrains)
  if (!fill) throw new Error('걸을 수 있는 지형이 필요합니다. 원래 방의 지형 통행을 먼저 정하세요.')
  const [cols, rows] = size
  const grid = <T>(value: T): T[][] => Array.from({ length: rows }, () => Array<T>(cols).fill(value))
  const { terrainEdits, terrainMigratedFrom, terrainMigrationCount, nextOrder, wallPieceOverrides, propPassageMigrated, items, effects, goal, task, waveWaitMs, pictures, rest, terrainDetailEdits, resizeChanges, doodleApplied, ...map } = source
  return writeMapOutput({
    ...withoutMapHeight(map), footShadows: true, shadowLift: true, ...(source.view === 'side' && { touchPickup: true }), ...(source.view === 'top-down' && { flatShadows: true }),
    ...(source.view === 'quarter' && { lowFrontWalls: true, brightOutside: true }), size, terrain: grid(fill.id), props: [], walls: grid(null), wallPieces: grid(-1),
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

/** Where feet stand on a side platform: [left, right exclusive, top] in room pixels, as map.gd's _add_stand_line works it out. */
export function standSurface(map: RoomPlacement, prop: MapProp, art: Pick<RoomPropImage, 'footprint' | 'anchor'>, line = prop.standLine): NonNullable<MapProp['standLine']> {
  const footprint = placedFootprint(prop, art.footprint)
  if (!line) return [prop.x * map.tileSize, (prop.x + footprint[0]) * map.tileSize, prop.y * map.tileSize]
  const [x, y] = roomPropFoot(map, [prop.x, prop.y], footprint)
  const { scale = 1, offset = [0, 0] } = prop
  const project = (u: number) => x + offset[0] + (u - art.anchor[0]) * scale * (prop.facing === 'left' ? -1 : 1)
  const a = project(line[0]), b = project(line[1])
  return [Math.min(a, b), Math.max(a, b), y + offset[1] + (line[2] - art.anchor[1]) * scale]
}

export const standLines = (map: RoomPlacement, art: RoomSnapshot['props']) => map.view !== 'side' ? []
  : map.props.flatMap(prop => prop.standLine && Object.hasOwn(art, prop.name) ? [standSurface(map, prop, art[prop.name])] : [])

export function snapSideRoomFoot(map: RoomPlacement, at: Point, fallback = at, art: RoomSnapshot['props'] = {}): Point {
  if (map.view !== 'side') return at
  const tile = map.tileSize
  const x = Math.floor(at[0] / tile)
  if (x < 0 || x >= map.size[0]) return at
  // Saved feet are whole pixels, and must not start below the line.
  const line = Math.min(...standLines(map, art).filter(([left, right, top]) => at[0] >= left && at[0] < right && Math.floor(top) >= at[1]).map(([, , top]) => Math.floor(top)))
  for (let y = Math.max(0, Math.ceil(at[1] / tile)); y < map.size[1] && y * tile < line; y++) {
    const surface = map.pass[y][x]
    if ((surface === '#' || surface === '=') && (y === 0 || map.pass[y - 1][x] === '.')) {
      return [at[0], y * tile]
    }
  }
  if (line < Infinity) return [at[0], line]
  return fallback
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

/** Old rooms identify a switch by its prop's index until the first edit pins the orders. */
export function pinPropOrders(map: RoomPlacement): RoomPlacement {
  if (!map.props.some(p => p.order === undefined)) return map
  return { ...map, props: map.props.map((p, i) => p.order === undefined ? { ...p, order: i } : p) }
}

export function roomNextOrder(map: RoomPlacement): number {
  return Math.max(map.nextOrder ?? 0,
    1 + Math.max(-1, ...map.props.map((prop, index) => prop.order ?? index),
      ...map.actors.map(({ order }) => order), ...(map.items ?? []).map(({ order }) => order),
      ...(map.effects ?? []).map(e => e.when === 'prop' ? Math.max(e.order, e.prop) : e.order)))
}

/** Keep deleted placements' orders reserved across saves and undo. */
export function keepRoomOrder(previous: RoomPlacement, next: RoomPlacement): RoomPlacement {
  const nextOrder = roomNextOrder(previous)
  return nextOrder > roomNextOrder(next) ? { ...next, nextOrder } : next
}

const sprite = (prop: Pick<RoomPropImage, 'image' | 'display' | 'collision' | 'layers' | 'goalMotion' | 'stateImages' | 'light'>, at: Point, anchor: Point, scale: number,
  order: number, layer: number, kind: RoomItem['kind'] | 'exit' | 'wall' | 'height', index: number, rise = 0) => ({
  x: Math.round(at[0] - anchor[0] * scale), y: Math.round(at[1] - rise - anchor[1] * scale),
  sortY: heightSortY(at[1], rise), at, screenAt: [at[0], at[1] - rise] as Point, order, layer, prop, scale, kind, index,
  width: Math.max(1, Math.round(prop.image.width * scale)), height: Math.max(1, Math.round(prop.image.height * scale))
})

/** Keep the wall top and sort point. Only the visible foot reaches the bottom of the slab. */
function extendWall(source: RoomImage, depth: number, left: boolean, right: boolean) {
  if (!left && !right) return source
  const { width, height, data } = source
  const image = roomImage(width, height + depth)
  image.data.set(data)
  for (let x = 0; x < width; x++) {
    if (!(x < width / 2 ? left : right)) continue
    const end = Math.ceil(height - Math.abs(x + 0.5 - width / 2) / 2 - 0.5) + depth
    let y = height - 1
    while (y >= 0 && !data[(y * width + x) * 4 + 3]) y--
    if (y < 0) continue
    const j = (y * width + x) * 4
    for (y++; y < end; y++) image.data.set(data.subarray(j, j + 4), (y * width + x) * 4)
  }
  return image
}

export function roomWallSprites(map: Pick<EditableMap, 'version' | 'view' | 'size' | 'tileSize' | 'walls' | 'wallPieces' | 'terrain' | 'terrains' | 'lowFrontWalls'>,
  sets: RoomWallSets, floor?: RoomImage['floor']) {
  const result: ReturnType<typeof sprite>[] = []
  if (map.view === 'top-down') {
    // Front pieces rise from the cell's bottom and sort at the cell centre. Box pieces sit flat in their cell.
    map.walls.forEach((row, y) => row.forEach((key, x) => {
      const set = key === null || !Object.hasOwn(sets, key) ? undefined : sets[key]
      const row = set?.box ? set.box.variants[boxWallVariant(x, y, set.box.variants.length)] : set?.high
      const image = set?.view === 'top-down' ? row?.[map.wallPieces[y][x]] : undefined
      if (!image) return
      const at = roomCellFoot(map, [x, y])
      result.push(sprite({ image }, at, [at[0] - x * map.tileSize, at[1] - (y + 1) * map.tileSize + image.height], 1, -1, set?.box ? -2 : 0, 'wall',
        y * map.size[0] + x))
    }))
    return result
  }
  if (map.view !== 'quarter') return result
  const hidden = new Set(map.terrains.filter(({ draw }) => draw === false).map(({ id }) => id))
  const open = (x: number, y: number) => !map.terrain[y]?.[x] || hidden.has(map.terrain[y][x])
  map.walls.forEach((row, y) => row.forEach((key, x) => {
    if (key === null) return
    const [name, level] = key.split(':')
    if (!Object.hasOwn(sets, name)) return
    const set = sets[name]
    // W96: the whole room takes one bank; the piece is the role on screen (`quarterBoxAtlas`).
    const banked = set.box && !set.view
      ? set.box.variants[quarterBoxAtlas(map.wallPieces[y][x], [x, y], set.box.variants.length / 2, map.lowFrontWalls)[1]] : null
    const source = (banked ?? (level === 'low' ? set.low : set.high))[map.wallPieces[y][x]]
    if (!source) return
    const image = floor && Object.hasOwn(floor.styles, map.terrain[y][x])
      ? extendWall(source, floor.thickness, open(x, y + 1), open(x + 1, y)) : source
    const at = map.version === 3 ? projectHeight(map, [x + 0.5, y + 0.5]) : roomCellFoot(map, [x, y])
    const [left, top] = mapCellPosition(map, x, y)
    const height = level === 'low' ? set.lowHeight : set.height
    result.push(sprite({ image }, at, [at[0] - left, at[1] - top + height], 1, -1, 0, 'wall', y * map.size[0] + x))
  }))
  return result
}

const mirrored = new WeakMap<RoomImage, RoomImage>()
/** The picture flipped left to right, as Godot's flip_h draws it. One copy is kept per source picture. */
export function mirroredRoomImage(image: RoomImage): RoomImage {
  const known = mirrored.get(image)
  if (known) return known
  const flipped = roomImage(image.width, image.height)
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const from = (y * image.width + x) * 4
    flipped.data.set(image.data.subarray(from, from + 4), (y * image.width + image.width - 1 - x) * 4)
  }
  mirrored.set(image, flipped)
  return flipped
}

const mirroredCutSheets = new WeakMap<RoomImage, RoomImage>()
/** Each cut flipped in its own cell, so they still play in order. */
function mirroredCuts(layer: RoomPropLayer): RoomPropLayer {
  const { sheet, cellWidth } = layer
  const known = mirroredCutSheets.get(sheet)
  if (known) return { ...layer, sheet: known }
  const flipped = roomImage(sheet.width, sheet.height)
  for (let y = 0; y < sheet.height; y++) for (let x = 0; x < sheet.width; x++) {
    const from = (y * sheet.width + x) * 4, column = x % cellWidth
    flipped.data.set(sheet.data.subarray(from, from + 4), (y * sheet.width + x - column + cellWidth - 1 - column) * 4)
  }
  mirroredCutSheets.set(sheet, flipped)
  return { ...layer, sheet: flipped }
}

/** A prop placed facing left (W60e): picture, anchor, light and collision guide mirrored as map.gd's negative x scale
 * draws them. Its moving layers are left out; the editor shows the still picture. */
function mirroredProp(prop: RoomPropImage): RoomPropImage {
  const width = prop.image.width
  const { layers: _layers, animated: _animated, ...still } = prop
  return { ...still, image: mirroredRoomImage(prop.image), anchor: [width - prop.anchor[0], prop.anchor[1]],
    ...(prop.goalMotion ? { goalMotion: mirroredCuts(prop.goalMotion) } : {}),
    ...(prop.light ? { light: { ...prop.light, at: [width - prop.light.at[0], prop.light.at[1]] } } : {}),
    ...(prop.collision ? { collision: { ...prop.collision, x: width - prop.collision.x - prop.collision.width } } : {}) }
}

/** Props drawn the same: names, places, cells, size, order, front and facing (pass and roles left out). */
export function samePreviewProps(a: MapProp[], b: MapProp[]): boolean {
  const drawn = (props: MapProp[]) => props.map(({ name, x, y, offset = [0, 0], scale = 1, order, front = false, facing = 'right', swapFootprint, timedChange, change = timedChange }, index) =>
    [name, x, y, offset, scale, order ?? index, front, facing, swapFootprint === true, change?.light])
  return JSON.stringify(drawn(a)) === JSON.stringify(drawn(b))
}

export type RoomExitPicture = 'frame' | 'openFrame' | 'lockedFrame'
export type RoomExitPreview = { id: string; picture: RoomExitPicture }

export function roomExitPicture(exit: MapExit, preview?: RoomExitPreview): RoomExitPicture {
  if (preview?.id === exit.id && (preview.picture !== 'lockedFrame' || exit.opens === 'key')) return preview.picture
  return exit.opens === 'key' ? 'lockedFrame' : 'frame'
}

export function roomUsesTalkAfter(map: Pick<RoomPlacement, 'actors'>): boolean {
  return map.actors.some(({ talk }) => talk?.again || talk?.lineMotions?.some(row => row.after))
}

export function roomUsesTalkBodies(map: Pick<RoomPlacement, 'actors'>): boolean {
  return map.actors.some(({ talk }) => talk?.lineMotions?.some(row => row.heroMotion || row.speakerMotion))
}

export function roomUsesBubble(map: Pick<RoomPlacement, 'actors'>): boolean {
  return map.actors.some(({ talk }) => talk?.lineMotions?.some(row => row.bubble))
}

export function roomUsesPortrait(map: Pick<RoomPlacement, 'actors'>, actors: RoomSnapshot['actors']): boolean {
  return map.actors.some(({ talk }) => talk?.portrait || talk?.lineMotions?.length || (talk?.face && actors[talk.face]?.portrait))
}

export function roomWallAddonMissing(installed: ReturnType<typeof wallAddonNeeds>, map: RoomPlacement, sets: RoomWallSets, props: RoomSnapshot['props']) {
  const boxes = new Set(Object.keys(sets).filter((name) => sets[name].box))
  for (const set of map.wallSets) {
    if (set.shape === 'box') boxes.add(set.name)
  }
  const floors = new Set(Object.keys(props).filter((name) => props[name].exitLayer === 'floor'))
  const needs = wallAddonNeeds(map, boxes, floors)
  const topMissing = needs.TOP_WALL_API > installed.TOP_WALL_API
  const boxMissing = needs.BOX_WALL_API > installed.BOX_WALL_API
  if (!topMissing && !boxMissing) return []
  const wallNames = map.view === 'top-down' ? [...usedWallNames(map.walls)] : []
  const subjects: { subject: string; particle: string }[] = []
  if (topMissing && wallNames.some((name) => !boxes.has(name))) subjects.push({ subject: '위에서 본 앞면 벽', particle: '을' })
  if (topMissing && map.exits.some(({ frameFlip }) => frameFlip)) subjects.push({ subject: '뒤집힌 문틀', particle: '을' })
  if (boxMissing && (needs.BOX_WALL_API === 2 || wallNames.some((name) => boxes.has(name)))) subjects.push({ subject: '상자 벽', particle: '을' })
  if (boxMissing && map.exits.some(({ frame }) => frame !== undefined && floors.has(frame)))
    subjects.push({ subject: '바닥 층 문틀', particle: '을' })
  return subjects
}

/** In a side room the hero is drawn over the enemies, or a big one would hide them (room_preview.gd, map_geometry.py). */
const HERO_ORDER = Number.MAX_SAFE_INTEGER

/** Fixed footprints first. A pair separated on both axes in opposite directions
 * has no common projected column. Leave its order to Y unless a chain forces it.
 * Keep in sync with map.gd's _order_depth. */
function quarterDepth(map: RoomPlacement, props: RoomSnapshot['props'], placed: ReturnType<typeof sprite>[]) {
  const unit = map.tileSize / 4, gap = 1 / 16
  const fixed = placed.filter(s => s.kind === 'prop' || s.kind === 'wall').map(s => {
    const prop = s.kind === 'prop' ? map.props[s.index] : null
    const x = prop?.x ?? s.index % map.size[0], y = prop?.y ?? Math.floor(s.index / map.size[0])
    const [w, h] = prop ? placedFootprint(prop, props[prop.name].footprint) : [1, 1]
    const left = (x - y - h + map.size[1]) * unit * 2, right = left + (w + h) * unit * 2
    const cy = (x + y + (w + h) / 2) * unit
    const lift = s.sortY - s.at[1]
    // The top band of the foremost supporting tile must precede its occupant.
    const floor = lift > 0 && map.version === 3 ? (x + y + w + h - 1) * unit + lift - map.heightStep / 2 + gap : -Infinity
    const depth = Math.max(floor, s.sortY)
    return { x, y, w, h, left, right, cy, depth, s, incoming: 0, next: [] as number[] }
  }).sort((a, b) => a.left - b.left)
  for (let i = 0; i < fixed.length; i++) {
    const a = fixed[i]
    for (let j = i + 1; j < fixed.length && fixed[j].left <= a.right; j++) {
      const b = fixed[j]
      if (a.x + a.w === b.x && b.y + b.h === a.y) continue
      if (a.x + a.w <= b.x || a.y + a.h <= b.y) { a.next.push(j); b.incoming++ }
      else if (b.x + b.w <= a.x || b.y + b.h <= a.y) { b.next.push(i); a.incoming++ }
    }
  }
  const ready = fixed.filter(a => !a.incoming)
  for (const a of ready) {
    a.s.sortY = a.depth
    for (const index of a.next) {
      const b = fixed[index]
      b.depth = Math.max(b.depth, a.depth + gap)
      if (--b.incoming === 0) ready.push(b)
    }
  }
  // Cycles keep the original Y. Feet never participate in the fixed graph.
  // Include the full 76 px span of wide character frames even when the
  // preview uses a placeholder or the game supplies a bare actor root.
  const span = 76, step = 1 / 128, edgeTolerance = 1 / 1024
  const people: { foot: typeof placed[0], own: number, low: number, high: number }[] = []
  for (const foot of placed) {
    if (foot.layer || !['actor', 'item', 'effect'].includes(foot.kind)) continue
    const [x, y] = foot.at
    let low = -Infinity, high = Infinity
    let back = -Infinity, front = Infinity
    for (const b of fixed) {
      // Past a tip the rear edge extension is free. Keep the front edge inclusive.
      const beyond = Math.max(b.left - x, x - b.right)
      if (beyond >= span / 2) continue
      if (y === b.cy && x === (b.left + b.right) / 2) continue
      const column = Math.max(b.left, Math.min(b.right, x))
      const line = b.cy + (column - (b.left + b.right) / 2) * (b.w - b.h) / (2 * (b.w + b.h))
      if (beyond > 0 && y >= line - beyond / 2 - edgeTolerance && y < line + beyond / 2 - edgeTolerance) continue
      if (y >= line) low = Math.max(low, b.s.sortY + gap / 2)
      else high = Math.min(high, b.s.sortY - gap / 2)
      // A foot inside the footprint has no definite side. Only the
      // outer edges constrain how far neighbours can move each other.
      const dx = (x - (b.left + b.right) / 2) / 2, dy = y - b.cy
      if (Math.abs(dy + dx) < b.w * unit && Math.abs(dy - dx) < b.h * unit) continue
      if (y >= line) back = Math.max(back, b.s.sortY)
      else front = Math.min(front, b.s.sortY)
    }
    // Preserve the order of two feet pressed against the same boundary.
    people.push({ foot, own: foot.sortY, low: back, high: front })
    const bound = Math.max(low, Math.min(high, foot.sortY))
    const delta = foot.sortY - bound
    foot.sortY = bound + gap / 2 * delta / (map.tileSize + Math.abs(delta))
  }
  people.sort((a, b) => a.own - b.own)
  // Move the nearer foot past its neighbour. When a fixed object blocks
  // that move, make room on the other side in reverse order.
  let reverse = false
  for (let i = 1; i < people.length; i++) {
    const a = people[i]
    for (let j = i - 1; j >= 0; j--) {
      const b = people[j]
      if (a.foot.sortY >= b.foot.sortY + step || a.own === b.own || Math.abs(a.foot.at[0] - b.foot.at[0]) >= span) continue
      if (b.foot.sortY + step < a.high) a.foot.sortY = b.foot.sortY + step
      else reverse = true
    }
  }
  if (!reverse) return
  for (let i = people.length - 2; i >= 0; i--) {
    const a = people[i]
    for (let j = i + 1; j < people.length; j++) {
      const b = people[j]
      if (a.foot.sortY <= b.foot.sortY - step || a.own === b.own || Math.abs(a.foot.at[0] - b.foot.at[0]) >= span) continue
      if (b.foot.sortY - step > a.low) a.foot.sortY = b.foot.sortY - step
    }
  }
}

/** The loader inserts the wall layer before placements at equal Y. */
export function roomSprites(map: RoomPlacement, props: RoomSnapshot['props'], actors: RoomSnapshot['actors'] = {},
  preview?: RoomExitPreview, walls: ReturnType<typeof roomWallSprites> = [], items: RoomSnapshot['items'] = {},
  effects: RoomSnapshot['effects'] = {}, show?: { index: number; state: PropState }) {
  const side = map.view === 'side'
  const height = map.version === 3 ? heightGrid(map) : null
  const orderDepth = map.view === 'quarter' && map.version >= 2 && map.props.length > 0
  const fixedWalls = orderDepth ? walls.map(wall => ({ ...wall })) : walls
  const placed = [...fixedWalls, ...map.props.flatMap((entry, index) => {
    const placedProp = Object.hasOwn(props, entry.name) ? props[entry.name] : undefined
    if (!placedProp) return []
    const state = show?.index === index ? show.state : undefined
    const picture = state && placedProp.stateImages?.[state]
    const changed = picture && state === (entry.change ?? entry.timedChange)?.to
    const shown = picture ? { ...placedProp, image: picture, layers: undefined } : placedProp
    const source = (entry.change ?? entry.timedChange)?.light === (changed ? 'off' : 'on') ? { ...shown, light: undefined } : shown
    const prop = entry.facing === 'left' ? mirroredProp(source) : source
    const [x, y] = roomPropFoot(map, [entry.x, entry.y], placedFootprint(entry, prop.footprint))
    const [dx, dy] = entry.offset ?? [0, 0]
    const body = sprite(prop, [x + dx, y + dy], prop.anchor, entry.scale ?? 1, entry.order ?? index,
      side ? (entry.front ? 1 : -2) : 0, 'prop', index, map.version === 3 ? heightLevel(map, entry.x, entry.y) * map.heightStep : 0)
    return [(entry.change ?? entry.timedChange)?.light ? { ...body, switchedLight: true } : body]
  })]
  map.actors.forEach((entry, index) => {
    const actor = Object.hasOwn(actors, entry.asset) ? actors[entry.asset] : undefined
    if (!actor) return
    const foot = roomActorFoot(map, entry.asset, actor.anchor)
    const left = entry.facing === 'left'
    placed.push({ ...sprite(left ? { image: mirroredRoomImage(actor.image), display: actor.display } : actor, entry.at,
      left ? [actor.image.width - foot[0], foot[1]] : foot, entry.scale, side && entry.tag === 'player' ? HERO_ORDER : entry.order, 0, 'actor', index, height?.at(entry.at)) })
    const body = placed[placed.length - 1]
    if (entry.tag === 'player') return
    // The same item as the body: pressing a hand takes the whole boss.
    actor.parts?.forEach(({ character, at: [x, y], facing }, i) => {
      const hand = Object.hasOwn(actors, character) ? actors[character] : undefined
      if (!hand) return
      const mirrored = left !== (facing === 'left'), grip = roomActorFoot(map, character, hand.anchor)
      const at: Point = [entry.at[0] + (left ? -x : x) * entry.scale, entry.at[1] + y * entry.scale]
      placed.push({ ...sprite(mirrored ? { image: mirroredRoomImage(hand.image), display: hand.display } : hand, at, mirrored ? [hand.image.width - grip[0], grip[1]] : grip,
        entry.scale, entry.order, 0, 'actor', index, height?.at(at)), sortY: Math.max(body.sortY, at[1]) + 0.01 * (i + 1) })
    })
  })
  map.effects?.forEach(({ asset, at, order, front, repeat }, index) => {
    if (!Object.hasOwn(effects, asset)) return
    const own = effects[asset]
    const effect = repeat ? own : { ...own, layers: own.layers?.map(layer => ({ ...layer, once: true as const })) }
    const rise = height?.at(at) ?? 0
    // At equal depth, a raised floor effect sits between the tile (-1) and the first actor (0).
    const raisedFloor = !front && rise > 0
    const layer = front ? (side ? 1 : 0) : raisedFloor ? 0 : -2
    placed.push(sprite(effect, at, own.anchor, 1, raisedFloor ? -0.5 : order, layer, 'effect', index, rise))
  })
  map.items?.forEach(({ asset, at, order, still }, index) => {
    const own = Object.hasOwn(items, asset) ? items[asset] : undefined
    const item = still && own?.layers ? { ...own, layers: undefined } : own
    if (item) placed.push(sprite(item, at, item.anchor, 1, order, 0, 'item', index, height?.at(at)))
  })
  map.exits.forEach((exit, index) => {
    const marker = exit.markerEffect && effects[exit.markerEffect]
    if (marker) {
      const center = roomCellFoot(map, exit.cell)
      if (side) center[1] -= map.tileSize / 2
      const rise = height?.at(center) ?? 0
      placed.push(sprite(marker, center, marker.anchor, 1, -0.5, rise > 0 ? 0 : -2, 'exit', index, rise))
    }
    const name = exit[roomExitPicture(exit, preview)] ?? exit.frame ?? ''
    if (!Object.hasOwn(props, name)) return
    // W93 frameFlip: mirrored about the anchor x, as a prop facing left.
    const prop = exit.frameFlip ? mirroredProp(props[name]) : props[name]
    const [x, y] = exit.cell
    const at = map.version === 3 ? projectHeight(map, [x + 0.5, y + 0.5]) : roomCellFoot(map, exit.cell)
    // Review 6: a W96 frame shares the wall's top-left, rounded once from the floor (`quarterBoxPositions`).
    const boxFrame = map.view === 'quarter' && map.version !== 3 && !!prop.exitWallHeight
    const frameAt: Point = map.view === 'top-down' && exit.framePosition === 'cell' ? roomPropFoot(map, exit.cell, [1, 1])
      : boxFrame ? (([fx, fy]) => [fx + prop.anchor[0], fy + prop.anchor[1]] as Point)(quarterBoxPositions(map, x, y).frame) : at
    // The frame can move while the exit keeps its place in the draw order.
    const floorFrame = exit.frame && Object.hasOwn(props, exit.frame) && props[exit.frame].exitLayer === 'floor'
    placed.push({ ...sprite(prop, frameAt, prop.anchor, 1, Infinity, floorFrame || side ? -1 : 0, 'exit', index), sortY: at[1] })
  })
  if (orderDepth) quarterDepth(map, props, placed)
  return placed.sort((a, b) => a.layer - b.layer || (side ? 0 : a.sortY - b.sortY) || a.order - b.order)
}

function hatchUnreachableFloor(ground: RoomImage, map: RoomPlacement, cells: readonly Point[], opacity: number): RoomImage {
  if (map.view === 'side' || !cells.length || opacity === 0) return ground
  const data = ground.data.slice()
  const w = map.tileSize, h = mapTileHeight(map)
  const blend = 0.8 * opacity
  const base = opacity === 1 ? 0.2 : 1 - blend
  const light = [255, 224, 132], dark = [32, 23, 45]
  for (const cell of cells) {
    const [left, top] = mapCellPosition(map, ...cell)
    for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) {
      const stripe = (x + y) % 8
      if (stripe > 2 || (map.view === 'quarter' && !diamondPixel(x - left, y - top, w, h))) continue
      const i = (y * ground.width + x) * 4
      if (!data[i + 3]) continue
      const color = stripe === 0 ? dark : light
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] * base + color[c] * blend)
    }
  }
  return { ...ground, data }
}

export function roomFloorFrame(ground: RoomImage, map: RoomPlacement, walls: RoomWallSets, unreachable: readonly Point[] = [], hatchOpacity = 1, sideSource = ground) {
  // Raised tops and stair treads sample this floor image before placements are drawn.
  const hatched = hatchUnreachableFloor(ground, map, unreachable, hatchOpacity)
  if (map.version !== 3) return { ground: hatched, raised: null }
  const frame = roomHeightImages(hatched, map, walls, sideSource)
  const raised = frame.sprites.map(({ image, x, y, sortY }, index) => ({
    ...sprite({ image, display: ground.display }, [x, y], [0, 0], 1, -1, 0, 'height', index), sortY
  }))
  return { ground: frame.ground, raised }
}

export function roomFrameSprites(sprites: ReturnType<typeof roomSprites>, raised: ReturnType<typeof roomSprites> | null) {
  return raised ? [...sprites, ...raised].sort((a, b) => a.layer - b.layer || a.sortY - b.sortY || a.order - b.order) : sprites
}

export function roomFrame(ground: RoomImage, map: RoomPlacement, sprites: ReturnType<typeof roomSprites>, walls: RoomWallSets, unreachable: readonly Point[] = [], hatchOpacity = 1) {
  const floor = roomFloorFrame(ground, map, walls, unreachable, hatchOpacity)
  return { ground: floor.ground, sprites: roomFrameSprites(sprites, floor.raised) }
}

export function roomPreviewBounds(ground: RoomImage, sprites: ReturnType<typeof roomSprites>) {
  const left = Math.min(0, ...sprites.map((p) => p.x)), top = Math.min(0, ...sprites.map((p) => p.y))
  const width = Math.max(ground.width, ...sprites.map((p) => p.x + p.width)) - left
  const height = Math.max(ground.height, ...sprites.map((p) => p.y + p.height)) - top
  return { size: [width, height] as Point, origin: [Math.abs(left), Math.abs(top)] as Point }
}

export function roomPreview(ground: RoomImage, sprites: ReturnType<typeof roomSprites>) {
  const geometry = roomPreviewBounds(ground, sprites)
  if (!sprites.length) return { image: ground, geometry }
  const { size: [width, height], origin: [dx, dy] } = geometry
  const image = roomImage(width, height)
  compositeRoomImage(image, ground, dx, dy)
  for (const { prop, x, y, width, height } of sprites) {
    const sprite = scaleRoomSprite(prop.image, width, height, prop.display)
    compositeRoomImage(image, sprite, x + dx, y + dy)
  }
  return { image, geometry }
}
