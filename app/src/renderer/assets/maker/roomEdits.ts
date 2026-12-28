import { areaCorners } from '../../../shared/maker/roomGoal'
import { placedFootprint } from '../../../shared/maker/propFootprint'
import { endsGame, exitLinks, mapCellAt, mapCanvas, mapCellKey, mapTileHeight, type MapPass, type MapProp, type RoomEffect } from '../../../shared/maker/map'
import { projectHeight, stairChoices, unprojectHeight } from '../../../shared/maker/heightGeometry'
import heightRules from '../../../shared/maker/heightRules.json'
import type { Point } from '../../../shared/maker/projection'
import { pinPropOrders, roomCellFoot, roomNextOrder, roomPropFoot, snapSideRoomFoot, type RoomItem, type RoomPictureImage, type RoomPlacement, type RoomPropImage, type RoomSnapshot } from '../../../shared/maker/room'
import { heightFaceStep, heightLevel, mapHeight, withMapHeight } from '../../../shared/maker/roomHeight'
import type { QuarterTurn } from '../../../shared/maker/quarterBoxWalls'
import { turnRoomPixel, unturnPropFoot, unturnRoomPixel } from '../../../shared/maker/roomTurn'
import { newPropChange, propCanvas } from '../../../shared/maker/prop'
import type { StageBox } from '../../ui/StageOverlay'
import { roomPictureRect } from './RoomPictures'
import type { RoomAsset } from './RoomThumb'

/** What an edit makes of a room: every function here takes a placement and gives a new one, or reads one. */

type Footprints = Readonly<Record<string, Point>>
type RoomAssets = Pick<RoomSnapshot, 'props' | 'actors'>

export function setRoomEffect(map: RoomPlacement, index: number, next: RoomEffect): RoomPlacement {
  // Pin implicit orders when linking, before resizing or deleting can shift the indices.
  if (next.when === 'prop') map = pinPropOrders(map)
  return { ...map, effects: map.effects?.map((e, i) => i === index ? next : e) }
}

export const cellLabel = (cell: Point) => `(${cell.join(', ')})`

export function withCellPass(current: RoomPlacement, cells: Point[], pass: MapPass | 'default'): RoomPlacement {
  const editedCells = new Set(cells.map((cell) => cell.join()))
  const applied = current.doodleApplied
  const oldSources = applied?.pass.filter((cell) => !editedCells.has(mapCellKey(cell)))
  const edits = new Map(current.passEdits.map((entry) => [mapCellKey(entry), entry]))
  let changed = false
  for (const [x, y] of cells) {
    const key = `${x},${y}`
    if (pass === 'default') changed = edits.delete(key) || changed
    else if (edits.get(key)?.pass !== pass) {
      edits.set(key, { x, y, pass })
      changed = true
    }
  }
  if (!changed && oldSources?.length === applied?.pass.length) return current
  return { ...current, passEdits: [...edits.values()],
    ...(applied && oldSources && { doodleApplied: { ...applied, pass: oldSources } }) }
}

export function heightCellRise(map: RoomPlacement, cell: Point): number {
  if (map.version !== 3) return 0
  const level = heightLevel(map, ...cell)
  const stair = map.stairs.some(({ cell: at }) => at.join() === cell.join())
  return level * map.heightStep + (stair ? Math.floor(map.heightStep * (heightRules.treads / 2 + 1) / heightRules.treads + 0.5) : 0)
}

export function roomGroundPixel(map: RoomPlacement, cell: Point, ground: Point): Point {
  const rounded: Point = [Math.round(ground[0]), Math.round(ground[1])]
  if (mapCellAt(map, ...rounded)?.join() === cell.join()) return rounded
  // A visible face ends on the next cell's ground boundary. Round just inside its own cell.
  const [u, v] = unprojectHeight(map, ground)
  const inset = 2 / map.tileSize
  const inside: Point = [Math.max(cell[0] + inset, Math.min(cell[0] + 1 - inset, u)),
    Math.max(cell[1] + inset, Math.min(cell[1] + 1 - inset, v))]
  const [x, y] = projectHeight(map, inside)
  return [Math.round(x), Math.round(y)]
}

/** Whether something stands on a cell, so a wall skips it; its name goes into `skipped`. */
export function wallOccupancy(current: RoomPlacement, skipped: Set<string>, assets: RoomAssets, footprints: Footprints) {
  return ([x, y]: Point) => {
    let occupied = false
    for (const prop of current.props) {
      const [width, height] = placedFootprint(prop, Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : undefined)
      if (x < prop.x || y < prop.y || x >= prop.x + width || y >= prop.y + height) continue
      skipped.add(assets.props[prop.name]?.displayName || prop.name)
      occupied = true
    }
    for (const actor of current.actors) {
      const cell = mapCellAt(current, ...actor.at)
      if (cell?.[0] !== x || cell[1] !== y) continue
      skipped.add(assets.actors[actor.asset]?.displayName || actor.asset)
      occupied = true
    }
    return occupied
  }
}

/**
 * Heights or stairs painted on cells. Null when the brush cannot paint here, `problem` when a stair does not fit,
 * otherwise the new room (null when nothing changed) and the stair cell whose direction the person can still pick.
 */
export function paintHeight(current: RoomPlacement, cells: Point[], heightBrush: number | 'stair',
  { faceName, validFaces, wallSets, heightFaceColors }: Pick<RoomSnapshot, 'wallSets' | 'heightFaceColors'> & { faceName: string; validFaces: boolean }
): { problem: string } | { next: RoomPlacement | null; choiceCell: Point | null } | null {
  if (!validFaces && (heightBrush === 'stair' || (heightBrush !== 0 && current.version !== 3))) return null
  if (heightBrush === 0 && current.version !== 3) return null
  const prior = mapHeight(current)
  const heights = prior?.heights.slice() ?? current.terrain.map((row) => '0'.repeat(row.length))
  const stairs = new Map(prior?.stairs.map((stair) => [stair.cell.join(), stair]))
  // A room keeps its level; only a room's first raised cell takes it from the side-face set.
  const colors = prior ? prior.heightFaceColors : heightFaceColors
  const height = { heightStep: prior?.heightStep ?? heightFaceStep(wallSets[faceName], current.tileSize), heights,
    stairs: [...stairs.values()], heightFaces: faceName, ...(colors && { heightFaceColors: colors }),
    ...(prior?.autoHeightColors && { autoHeightColors: prior.autoHeightColors }) }
  let choiceCell: Point | null = null
  let changed = false
  for (const cell of cells) {
    const [x, y] = cell, key = cell.join()
    if (heightBrush === 'stair') {
      const choices = stairChoices({ ...current, ...height, stairs: [...stairs.values()] }, cell)
      if (!choices.length) {
        return { problem: `${cellLabel(cell)}에 계단 못 놓음 · 뒤쪽(북, 서)으로 오르는 계단만, 층 앞 평지 한 칸 필요` }
      }
      const existing = stairs.get(key)
      if (choices.length > 1) choiceCell = cell
      if (existing) continue
      stairs.set(key, { cell, up: choices[0] })
      changed = true
      continue
    }
    const row = heights[y]
    const level = String(heightBrush)
    if (row[x] === level && !stairs.has(key)) continue
    heights[y] = row.slice(0, x) + level + row.slice(x + 1)
    stairs.delete(key)
    changed = true
  }
  return { next: changed ? withMapHeight(current, { ...height, stairs: [...stairs.values()] }) : null, choiceCell }
}

/** One placed thing at another point: on the cell's middle with `snap`, else on the pixel. */
export function moved(current: RoomPlacement, selected: RoomItem, at: Point, cell: Point | null, snap: boolean, footprints: Footprints, art?: RoomAssets['props']): RoomPlacement {
  const pixel: Point = [Math.round(at[0]), Math.round(at[1])]
  if (selected.kind === 'actor') {
    const actor = current.actors[selected.index]
    if (!actor || (snap && !cell)) return current
    const nextAt = current.view === 'side'
      ? snapSideRoomFoot(current, snap && cell ? [roomCellFoot(current, cell)[0], pixel[1]] : pixel, undefined, art)
      : snap && cell ? roomCellFoot(current, cell) : pixel
    if (actor.at[0] === nextAt[0] && actor.at[1] === nextAt[1]) return current
    return { ...current, actors: current.actors.map((entry, i) => i === selected.index ? { ...entry, at: nextAt } : entry) }
  }
  if (selected.kind === 'item' || selected.kind === 'effect') {
    const entry = (selected.kind === 'item' ? current.items : current.effects)?.[selected.index]
    if (!entry || (snap && !cell)) return current
    const nextAt = snap && cell ? roomCellFoot(current, cell) : pixel
    if (entry.at[0] === nextAt[0] && entry.at[1] === nextAt[1]) return current
    if (selected.kind === 'effect') return { ...current, effects: current.effects?.map((e, i) => i === selected.index ? { ...e, at: nextAt } : e) }
    return { ...current, items: current.items?.map((item, i) => i === selected.index ? { ...item, at: nextAt } : item) }
  }
  const prop = current.props[selected.index]
  if (!prop || (snap && !cell)) return current
  const footprint: Point = placedFootprint(prop, Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : undefined)
  const [fx, fy] = roomPropFoot(current, [0, 0], footprint)
  const [cx, cy] = roomCellFoot(current, [0, 0])
  const [x, y] = cell && (snap || current.version === 3) ? cell : mapCellAt(current, pixel[0] - fx + cx, pixel[1] - fy + cy) ?? cell ?? [prop.x, prop.y]
  const [px, py] = roomPropFoot(current, [x, y], footprint)
  const offset: Point = snap ? [0, 0] : [pixel[0] - px, pixel[1] - py]
  if (x === prop.x && y === prop.y && offset.every((n, i) => n === (prop.offset?.[i] ?? 0))) return current
  return { ...current, props: current.props.map((entry, i) => i === selected.index ? { ...reviewMovedProp(entry), x, y,
    ...(offset.some((n) => n !== 0) || entry.offset ? { offset } : {}) } : entry) }
}

/**
 * Installed props carry a footprint and image, but no height. From above, a pot or a chest is drawn as large as its cell,
 * so size says nothing there. In a quarter view the floor is a diamond: a flat prop fills it and keeps inside it.
 */
export function flatProp({ view, tileSize }: RoomPlacement, prop: RoomPropImage) {
  if (prop.exitFrame || view === 'top-down') return false
  const { footprint: [cols, rows], image } = prop
  const [width, height] = propCanvas({ view, tileSize, footprint: [cols, rows], heightAllowance: 0, shadow: false })
  if (image.width !== width || image.height !== height) return false
  if (view === 'side') return true
  let floor = 0, filled = 0, outside = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const across = (x + 0.5) * 2 / tileSize - rows, down = (y + 0.5) * 4 / tileSize
      const col = (down + across) / 2, row = (down - across) / 2
      const drawn = image.data[(y * width + x) * 4 + 3] > 96
      if (col < 0 || col > cols || row < 0 || row > rows) outside += Number(drawn)
      else {
        floor++
        filled += Number(drawn)
      }
    }
  }
  return filled >= floor * 0.7 && outside <= floor * 0.1
}

// A second hero is placed without a role. Only offer unassigned heroes, never repurpose an enemy or a stand-in.
export function playerStartChoices({ actors }: Pick<RoomPlacement, 'actors'>, assets: RoomAssets): number[] {
  if (actors.some(actor => actor.tag === 'player')) return []
  return actors.flatMap(({ asset, tag }, index) => {
    const entry = assets.actors[asset]
    return !tag && entry?.role === 'player' && !entry.standin ? [index] : []
  })
}

/** A card's asset put on a cell, and what is picked then. */
export function added(current: RoomPlacement, asset: RoomAsset, at: Point, cell: Point, snap: boolean, assets: RoomAssets, footprints: Footprints): { selected: RoomItem; next: RoomPlacement } {
  const order = roomNextOrder(current)
  // Only a prop placed from now on opens or breaks by itself; those already in rooms stay as they were.
  const prop = asset.kind === 'prop' ? assets.props[asset.name] : undefined
  const change = newPropChange(prop?.states)
  if (asset.kind === 'effect') {
    const effects = current.effects ?? []
    const selected = { kind: asset.kind, index: effects.length }
    const next: RoomPlacement = { ...current, effects: [...effects, {
      asset: asset.name, at: roomCellFoot(current, cell), order, when: 'always', repeat: true, front: false
    }] }
    return { selected, next: moved(next, selected, at, cell, snap, footprints) }
  }
  if (asset.kind === 'item') {
    const items = current.items ?? []
    const selected = { kind: asset.kind, index: items.length }
    const next = { ...current, items: [...items, { asset: asset.name, at: roomCellFoot(current, cell), order }] }
    return { selected, next: moved(next, selected, at, cell, snap, footprints) }
  }
  const selected = { kind: asset.kind, index: asset.kind === 'actor' ? current.actors.length : current.props.length }
  const character = asset.kind === 'actor' ? assets.actors[asset.name] : undefined
  const role = character?.role ?? ''
  // A stand-in keeps no real hero from being the hero.
  const tag = role === 'player' && !character?.standin && current.actors.some(actor => actor.tag === 'player' && !assets.actors[actor.asset]?.standin) ? '' : role
  const line = current.view === 'side' && asset.kind === 'prop' && current.props.find(p => p.name === asset.name && p.standLine)?.standLine
  const next: RoomPlacement = asset.kind === 'actor'
    ? { ...current, actors: [...current.actors, { asset: asset.name, at: roomCellFoot(current, cell), scale: character?.gameScale ?? 1, tag, order }] }
    : { ...current, props: [...current.props, { name: asset.name, x: cell[0], y: cell[1], order,
      ...(line && { standLine: line, pass: 'platform' as const }),
      ...(prop?.platform && current.view === 'side' && { pass: 'platform' as const }),
      ...(prop && current.view !== 'side' && flatProp(current, prop) && { pass: 'walk' as const }),
      ...(change && { change }) }] }
  if (asset.kind === 'prop' && current.version === 3 && !snap) {
    const footprint: Point = footprints[asset.name] ?? [1, 1]
    const [fx, fy] = roomPropFoot(current, cell, footprint)
    const [cx, cy] = roomCellFoot(current, cell)
    at = [at[0] + fx - cx, at[1] + fy - cy]
  }
  if (asset.kind === 'actor' && current.view === 'side') {
    const [x, y] = roomCellFoot(current, cell)
    const foot = snapSideRoomFoot(current, [snap ? x : Math.round(at[0]), y - current.tileSize], snap ? [x, y] : [Math.round(at[0]), Math.round(at[1])], assets.props)
    next.actors[selected.index] = { ...next.actors[selected.index], at: foot }
    return { selected, next }
  }
  return { selected, next: moved(next, selected, at, cell, snap, footprints) }
}

/** A distance on the saved room as the board turned by `r` shows it, or back, by `turn`. */
function turnedBy(map: RoomPlacement, at: Point, r: QuarterTurn, turn: typeof turnRoomPixel): Point {
  if (!r) return at
  const [x, y] = turn(map, at, r), [x0, y0] = turn(map, [0, 0], r)
  return [x - x0, y - y0]
}

function reviewMovedProp(prop: RoomPlacement['props'][number]) {
  if (prop.swapFootprint !== false) return prop
  const { swapFootprint: _keep, ...rest } = prop
  return rest
}

/** A prop's offset kept within its cell: the cell under its foot is the one it blocks. */
function settledProp(map: RoomPlacement, prop: RoomPlacement['props'][number], offset: Point, r: QuarterTurn): RoomPlacement['props'][number] {
  const [px, py] = turnedBy(map, offset, r, unturnRoomPixel)
  const u = px / map.tileSize, v = py / mapTileHeight(map)
  const cells: Point = map.view === 'quarter' ? [Math.round(u + v), Math.round(v - u)] : [Math.round(u), Math.round(v)]
  const [x0, y0] = roomCellFoot(map, [0, 0]), [x1, y1] = roomCellFoot(map, cells)
  const [cx, cy] = turnedBy(map, [x1 - x0, y1 - y0], r, turnRoomPixel)
  return { ...prop, x: prop.x + cells[0], y: prop.y + cells[1], offset: [Math.round(offset[0] - cx), Math.round(offset[1] - cy)] }
}

// Translate in saved room coordinates; the offset is in pixels of the board turned by `r`, as a prop's own offset is.
// Nothing moves when one of the group would leave the room.
export function shiftGroup(map: RoomPlacement, group: RoomItem[], [dx, dy]: Point, [ox, oy]: Point = [0, 0], r: QuarterTurn = 0): RoomPlacement {
  if (!dx && !dy && !ox && !oy) return map
  const [x0, y0] = roomCellFoot(map, [0, 0])
  const [x1, y1] = roomCellFoot(map, [dx, dy])
  const [ix, iy] = turnedBy(map, [ox, oy], r, unturnRoomPixel)
  const props = map.props.slice(), items = map.items?.slice()
  for (const { kind, index } of group) {
    if (kind === 'item' && items) {
      const item = items[index]
      const at: Point = [Math.round(item.at[0] + x1 - x0 + ix), Math.round(item.at[1] + y1 - y0 + iy)]
      if (!mapCellAt(map, at[0], at[1] - (map.view === 'side' ? 0.5 : 0))) return map
      items[index] = { ...item, at }
      continue
    }
    if (kind !== 'prop') return map
    const prop = props[index]
    const shifted = { ...prop, x: prop.x + dx, y: prop.y + dy }
    const next = ox || oy ? settledProp(map, shifted, [(prop.offset?.[0] ?? 0) + ox, (prop.offset?.[1] ?? 0) + oy], r) : shifted
    if (next.x < 0 || next.y < 0 || next.x >= map.size[0] || next.y >= map.size[1]) return map
    props[index] = reviewMovedProp(next)
  }
  return { ...map, props, items }
}

type DragView = {
  r: QuarterTurn; raised: boolean; snap: boolean; footprints: Footprints; art?: RoomAssets['props']; stageHit: (at: Point) => { cell: Point; ground: Point } | null
}

// Resolve snapping, height and rotation once, then translate the rest by the same distance.
export function dragged(current: RoomPlacement, at: Point, drag: { item: RoomItem; offset: Point; group?: RoomItem[] }, view: DragView): RoomPlacement {
  const anchor = draggedOne(current, at, drag, view)
  if (!drag.group || anchor === current) return anchor
  const from = itemCell(current, drag.item), to = itemCell(anchor, drag.item)
  if (!from || !to) return current
  const offset = (map: RoomPlacement, cell: Point): Point => {
    if (drag.item.kind === 'prop') return map.props[drag.item.index].offset ?? [0, 0]
    const [x, y] = roomCellFoot(map, cell)
    const point = map.items![drag.item.index].at
    return turnedBy(map, [point[0] - x, point[1] - y], view.r, turnRoomPixel)
  }
  const [x, y] = offset(current, from), [u, v] = offset(anchor, to)
  return shiftGroup(current, drag.group, [to[0] - from[0], to[1] - from[1]], [u - x, v - y], view.r)
}

/**
 * The room with a dragged thing at the pointer. `r`: the board's turn. `raised`: the board shows heights.
 * `stageHit`: the cell and its ground under a point of the board.
 */
function draggedOne(current: RoomPlacement, at: Point, drag: { item: RoomItem; offset: Point }, { r, raised, snap, footprints, art, stageHit }: DragView): RoomPlacement {
  const [dx, dy] = drag.offset
  const foot: Point = [at[0] + dx, at[1] + dy]
  let shift: Point = [0, 0]
  if (drag.item.kind === 'prop') {
    const prop = current.props[drag.item.index]
    if (!prop) return current
    const [fx, fy] = roomPropFoot(current, [0, 0], placedFootprint(prop, footprints[prop.name]))
    const [cx, cy] = roomCellFoot(current, [0, 0])
    shift = [fx - cx, fy - cy]
  }
  if (r && drag.item.kind === 'prop') {
    const prop = current.props[drag.item.index]
    if (!prop) return current
    const hit = unturnPropFoot(current, foot, r, placedFootprint(prop, Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : undefined))
    return moved(current, drag.item, hit?.foot ?? unturnRoomPixel(current, foot, r), hit?.cell ?? null, snap, footprints)
  }
  if (r) {
    const saved = unturnRoomPixel(current, foot, r)
    return moved(current, drag.item, saved, mapCellAt(current, ...saved), snap, footprints, art)
  }
  const anchor: Point = [foot[0] - shift[0], foot[1] - shift[1] - (current.view === 'side' ? 0.5 : 0)]
  const hit = stageHit(anchor)
  if (!raised) return moved(current, drag.item, foot, hit?.cell ?? null, snap, footprints, art)
  if (!hit) return current
  return moved(current, drag.item, [hit.ground[0] + shift[0], hit.ground[1] + shift[1]], hit.cell, snap, footprints, art)
}

/** The cell a placed thing stands on; null outside the room. */
export function itemCell(current: RoomPlacement, entry: RoomItem): Point | null {
  if (entry.kind === 'prop') {
    const prop = current.props[entry.index]
    return prop ? [prop.x, prop.y] : null
  }
  const at = (entry.kind === 'actor' ? current.actors : entry.kind === 'effect' ? current.effects : current.items)?.[entry.index]?.at
  return at ? mapCellAt(current, at[0], at[1] - (current.view === 'side' ? 0.5 : 0)) : null
}

/** A pickup can be stranded by a change unless the cell has a higher-priority passage rule. */
export function threatenedItems(room: RoomPlacement, footprints: Readonly<Record<string, Point>>) {
  return (room.items ?? []).flatMap((item, index) => {
    if (item.pickup === false) return []
    const cell = itemCell(room, { kind: 'item', index })
    if (!cell) return []
    const [x, y] = cell
    if (room.walls[y]?.[x] || room.exits.some(exit => exit.cell[0] === x && exit.cell[1] === y) ||
        room.passEdits.some(edit => edit.x === x && edit.y === y)) return []
    const here = room.props.filter(prop => {
      const [w, h] = placedFootprint(prop, footprints[prop.name])
      return x >= prop.x && y >= prop.y && x < prop.x + w && y < prop.y + h
    })
    const passOf = (prop: MapProp) => prop.pass ?? (room.view === 'side' ? undefined : 'block')
    for (const [i, prop] of here.entries()) {
      const change = prop.change ?? prop.timedChange
      if (change?.pass !== 'hazard' && change?.pass !== 'block') continue
      // Nothing gets worse when the cell is like that already, or when a prop placed later decides its passage.
      if (change.pass === passOf(prop) || room.pass[y][x] === (change.pass === 'hazard' ? '!' : '#') ||
          here.slice(i + 1).some(later => { const pass = passOf(later); return pass && !(pass === 'block' && later.blockBy === 'collision') })) continue
      return [{ index, cell, key: item.role === 'key', pass: change.pass, seconds: change.seconds }]
    }
    return []
  })
}

/** The ways out nobody can see in the game: no picture, sign or prop on the cell, and no gap in a wall. */
export function unmarkedExits(map: RoomPlacement, { props, effects }: Pick<RoomSnapshot, 'props' | 'effects'>): number[] {
  const marked = new Set(map.props.flatMap(prop => {
    const { name, x, y } = prop
    const [columns, rows] = placedFootprint(prop, props[name]?.footprint)
    return Array.from({ length: columns * rows }, (_, i) => [x + i % columns, y + Math.floor(i / columns)].join())
  }))
  map.effects?.forEach((effect, index) => {
    const cell = itemCell(map, { kind: 'effect', index })
    if (cell && effect.when === 'always' && effect.repeat) marked.add(cell.join())
  })
  return map.exits.flatMap((exit, i) => {
    if (!endsGame(exit) && !exitLinks(exit).length) return [] // Nobody leaves by it yet.
    const [x, y] = exit.cell
    // Match room_links.gd _inside: side rooms enter horizontally, overhead rooms from any edge.
    if (x === 0 || x === map.size[0] - 1 || (map.view !== 'side' && (y === 0 || y === map.size[1] - 1))) return []
    const wall = (dx: number, dy: number) => !!map.walls[y + dy]?.[x + dx]
    const picture = exit.openFrame || exit.frame
    return marked.has(exit.cell.join()) || (exit.markerEffect && effects?.[exit.markerEffect]) || (picture && props[picture]) ||
      (wall(-1, 0) && wall(1, 0)) || (wall(0, -1) && wall(0, 1)) ? [] : [i]
  })
}

/** Pictures that ended at the edge the room was just widened past, and where they end now. */
export type ShortPictures = { map: RoomPlacement; ids: string[]; box: StageBox }
export function endingPictures(before: RoomPlacement, after: RoomPlacement, pictureSources: Readonly<Record<string, RoomPictureImage>>): ShortPictures | null {
  const ends = (map: RoomPlacement, id: string) => {
    const picture = map.pictures?.find((entry) => entry.id === id), image = pictureSources[id]?.image
    if (!picture || !image || picture.repeat) return null
    const { x, width } = roomPictureRect(picture, image, [0, 0])
    return { left: x, right: x + width - mapCanvas(map)[0] }
  }
  const [width, height] = mapCanvas(after)
  let box: StageBox | null = null
  const ids = (after.pictures ?? []).flatMap(({ id }) => {
    const was = ends(before, id), now = ends(after, id)
    if (!was || !now) return []
    const right = was.right >= 0 && now.right < 0
    if (!right && !(was.left <= 0 && now.left > 0)) return []
    box ??= right ? { x: width + now.right, y: 0, width: -now.right, height } : { x: 0, y: 0, width: now.left, height }
    return [id]
  })
  return box && { map: after, ids, box }
}

/** A snapped drag lays a whole rectangle. A drag along one cell axis lays a row. */
export function flatRectangle(room: RoomPlacement, name: string, prop: RoomPropImage, from: Point, to: Point): RoomPlacement | null {
  const [w, h] = prop.footprint
  const occupied = new Set(room.props.filter(p => p.name === name).map(p => [p.x, p.y].join()))
  const props = room.props.slice()
  let order = roomNextOrder(room)
  const change = newPropChange(prop.states)
  for (let y = Math.min(from[1], to[1]); y <= Math.max(from[1], to[1]) && y + h <= room.size[1]; y += h) {
    for (let x = Math.min(from[0], to[0]); x <= Math.max(from[0], to[0]) && x + w <= room.size[0]; x += w) {
      if (occupied.has([x, y].join())) continue
      if (props.length >= 1024) return null
      props.push({ name, x, y, order: order++, pass: 'walk', ...(change && { change }) })
    }
  }
  return { ...room, props }
}

// A diagonal stair-step is one strip too. Only shared edges disappear from its outline.
const timeColors = ['#b84a06', '#007268', '#7530b5', '#a82757', '#2052b0', '#796000', '#367315']

export function timedAreas(map: RoomPlacement, footprints: Footprints) {
  const cells = new Map<string, number>()
  const times = new Set<number>()
  map.props.forEach((prop, index) => {
    if (prop.change || !prop.timedChange) return
    const { seconds } = prop.timedChange
    times.add(seconds)
    const [w, h] = placedFootprint(prop, footprints[prop.name])
    for (let x = prop.x; x < prop.x + w; x++) {
      for (let y = prop.y; y < prop.y + h; y++) cells.set([seconds, x, y].join(), index)
    }
  })
  const colors = new Map([...times].sort((a, b) => a - b).map((t, i) => [t, timeColors[i] ?? `hsl(${i * 137.508 % 360} 70% 31%)`]))
  const areas = []
  const seen = new Set<string>()
  for (const [key, index] of cells) {
    if (seen.has(key)) continue
    const [seconds, x, y] = key.split(',').map(Number)
    const area = [{ x, y, index, at: [0, 0] as Point }]
    seen.add(key)
    let fill = '', outline = ''
    for (const cell of area) {
      const { x, y } = cell
      const rise = heightCellRise(map, [x, y])
      const corners = areaCorners(map, [x, y, 1, 1]).map(([u, v]) => [u, v - rise])
      fill += `M${corners.join('L')}Z`
      cell.at = [(corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2]
      const around = [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y], [x + 1, y - 1], [x + 1, y + 1], [x - 1, y + 1], [x - 1, y - 1]]
      around.forEach(([nx, ny], i) => {
        const next = [seconds, nx, ny].join()
        const neighbor = cells.get(next)
        // A raised neighbor is drawn apart, so both sides of the step keep their edge.
        if (i < 4 && (neighbor === undefined || heightCellRise(map, [nx, ny]) !== rise)) outline += `M${corners[i]}L${corners[(i + 1) % 4]}`
        if (neighbor === undefined || seen.has(next)) return
        seen.add(next)
        area.push({ x: nx, y: ny, index: neighbor, at: [0, 0] })
      })
    }
    const cx = area.reduce((sum, cell) => sum + cell.x, 0) / area.length
    const cy = area.reduce((sum, cell) => sum + cell.y, 0) / area.length
    const distance = (cell: typeof area[number]) => (cell.x - cx) ** 2 + (cell.y - cy) ** 2
    area.sort((a, b) => distance(a) - distance(b))
    areas.push({ seconds, color: colors.get(seconds)!, fill, outline, area })
  }
  return areas
}

// Slide along the visible strip. Never stack a fallback label on a character or another time.
export function timedLabel(group: ReturnType<typeof timedAreas>[number], centers: Map<number, Point>,
  avoid: StageBox[], bounds: Pick<StageBox, 'width' | 'height'>, width: number, height: number, onStage: (at: Point) => Point): StageBox | undefined {
  // The middle of each prop, then each cell: a large prop has room beside the character standing on its middle.
  for (const at of [...group.area.map(({ index }) => centers.get(index)), ...group.area.map(cell => onStage(cell.at))]) {
    if (!at) continue
    const x = at[0] - width / 2, y = at[1] - height / 2
    if (x < 0 || y < 0 || x + width > bounds.width || y + height > bounds.height) continue
    if (avoid.some(box => x < box.x + box.width + 3 && x + width + 3 > box.x &&
      y < box.y + box.height + 3 && y + height + 3 > box.y)) continue
    return { x, y, width, height }
  }
}
