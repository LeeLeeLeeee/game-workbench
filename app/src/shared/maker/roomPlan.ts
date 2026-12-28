import { placedFootprint } from './propFootprint'
// 기획판에서 받은 방의 목표, 방 그림, 문 조건: what the room editor shows of them and how the sketch becomes cells.
import { baseWalkTerrain, mapCellAt, mapCellKey, type MapExit, type RoomGoal } from './map'
import { paintRoomTerrain, type RoomPlacement } from './room'
import { afterTerrainPaint } from './roomTerrainDetail'
import type { Point } from './projection'

/** 기획이 정한 방의 목표. `item`은 기획 항목의 id, `asset`은 그 항목에 이어진 aixel 에셋의 id. */
export interface PlannedGoal { item: string; name: string; count: number; destination: string; action: string; asset?: string }
/** 기획의 방 그림. `blocks`는 `size` 안의 [x, y, 너비, 높이]. */
export interface PlannedSketch { size: [number, number]; blocks: [number, number, number, number][] }
/** `a` 방에서 `b` 방으로 가는 문이 열리는 조건. `need`는 지나가는 데 필요한 기획 항목. */
export interface PlannedDoor { a: string; b: string; need?: { id: string; name: string }; opens?: MapExit['opens'] }

/** What a shape of the sketch is in the room. 'decor' leaves the way as it is. */
export type SketchUse = 'block' | 'platform' | 'decor'
export type SketchBlock = PlannedSketch['blocks'][number]
/** 'open': a cell an earlier sketch filled and a later one took back. */
export interface SketchCell { x: number; y: number; as: 'block' | 'platform' | 'open' }
/** The cells the sketch put in a room of this size. */
export interface SketchApplied { size: Point; cells: SketchCell[] }

/** `room`: the folder of the room the door leads to. */
export type RoomPlanDoor = Pick<PlannedDoor, 'need' | 'opens'> & { room: string; title: string }
export interface RoomPlan {
  piece: string
  goal?: PlannedGoal
  sketch?: PlannedSketch
  /** What the person chose for a shape, by `sketchKey`. */
  uses: Record<string, SketchUse>
  applied?: SketchApplied
  doors: RoomPlanDoor[]
  /** The game's item for each item of the plan the person tied. */
  items: Record<string, string>
  /** An item of the game made from the same aixel asset, not tied yet. */
  suggested: Record<string, string>
}
/** `uses`: only the shapes that change. */
export interface RoomPlanEdit { item?: { id: string; asset: string | null }; uses?: Record<string, SketchUse>; applied?: SketchApplied }

/** An exit of a side room that no longer stands on the floor once the sketch is in. `to`: the cell on the floor over or under it, null when there is none free. */
export interface StrayExit { id: string; cell: Point; why: 'buried' | 'hanging'; to: Point | null }

/** A part of the room in cells, for the editor to draw over it: [x, y, width, height]. */
export interface RoomPlanRect { area: [number, number, number, number]; color: string; label: string }

export const SKETCH_USES: Record<SketchUse, { label: string; color: string }> = {
  block: { label: '막힌 바닥', color: '#ff9f6b' },
  platform: { label: '발판', color: '#7cc7ff' },
  decor: { label: '장식', color: '#a3a3a3' }
}

export const sketchKey = (block: SketchBlock): string => block.join()

type Room = Pick<RoomPlacement, 'size' | 'view'>

/** The cells a shape covers, at least one: the sketch is stretched over the whole room. */
export function sketchArea({ size: [cols, rows] }: Room, { size: [width, height] }: PlannedSketch, [x, y, w, h]: SketchBlock): RoomPlanRect['area'] {
  const span = (from: number, length: number, whole: number, cells: number): Point => {
    const start = Math.min(cells - 1, Math.round(from / whole * cells))
    return [start, Math.min(cells, Math.max(start + 1, Math.round((from + length) / whole * cells))) - start]
  }
  const [left, across] = span(x, w, width, cols)
  const [top, down] = span(y, h, height, rows)
  return [left, top, across, down]
}

/** What the person chose, else a guess: a thin shape in the air of a side room is a ledge, everything else blocks. */
export function sketchUse(room: Room, sketch: PlannedSketch, block: SketchBlock, uses: RoomPlan['uses']): SketchUse {
  const key = sketchKey(block)
  if (Object.hasOwn(uses, key) && (uses[key] !== 'platform' || room.view === 'side')) return uses[key]
  const [, y, , h] = sketchArea(room, sketch, block)
  return room.view === 'side' && h < 2 && y + h < room.size[1] ? 'platform' : 'block'
}

/** Clicking a shape goes through these. Only side rooms have ledges. */
export const nextSketchUse = ({ view }: Room, use: SketchUse): SketchUse =>
  use === 'block' ? view === 'side' ? 'platform' : 'decor' : use === 'platform' ? 'decor' : 'block'

export const sketchRects = (room: Room, sketch: PlannedSketch, uses: RoomPlan['uses']): (RoomPlanRect & { use: SketchUse })[] =>
  sketch.blocks.map((block) => {
    const use = sketchUse(room, sketch, block, uses)
    return { area: sketchArea(room, sketch, block), use, ...SKETCH_USES[use] }
  })

const MARKS = { block: '#', platform: '=', open: '.' } as const

/** Cells something stands on. */
function placedCells(map: RoomPlacement, footprints: Readonly<Record<string, Point>>): Set<string> {
  const kept = new Set<string>()
  for (const { cell: [x, y] } of map.exits) kept.add(mapCellKey({ x, y }))
  for (const { at } of [...map.actors, ...map.items ?? []]) {
    const cell = mapCellAt(map, at[0], at[1] - (map.view === 'side' ? 0.5 : 0))
    if (cell) kept.add(mapCellKey({ x: cell[0], y: cell[1] }))
  }
  for (const prop of map.props) {
    const [cols, rows] = placedFootprint(prop, Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : undefined)
    for (let y = prop.y; y < prop.y + rows; y++) for (let x = prop.x; x < prop.x + cols; x++) kept.add(mapCellKey({ x, y }))
  }
  map.walls.forEach((row, y) => row.forEach((wall, x) => { if (wall !== null) kept.add(mapCellKey({ x, y })) }))
  return kept
}

/** Nothing in the room tells an exit made with it from one the person put there, so these are only offered to be moved. */
function strayExits(map: RoomPlacement, placed: ReadonlySet<string>, wanted: ReadonlyMap<string, SketchCell>, cells: readonly SketchCell[]): StrayExit[] {
  if (map.view !== 'side') return []
  const after = new Map(cells.map((cell) => [mapCellKey(cell), MARKS[cell.as] as string]))
  const pass = (x: number, y: number): string | undefined => after.get(mapCellKey({ x, y })) ?? map.pass[y]?.[x]
  const holds = (mark: string | undefined): boolean => mark === '#' || mark === '='
  const isFloor = (x: number, y: number): boolean => wanted.get(mapCellKey({ x, y }))?.as === 'block'
  const shut = (x: number, y: number): boolean => [x - 1, x + 1].every((side) => (pass(side, y) ?? '#') === '#')
  const taken = new Set(placed)
  const free = (x: number, y: number): Point | null => {
    const key = mapCellKey({ x, y })
    if (taken.has(key) || shut(x, y)) return null
    taken.add(key)
    return [x, y]
  }
  return map.exits.flatMap(({ id, cell }): StrayExit[] => {
    const [x, y] = cell
    if (isFloor(x, y) && shut(x, y)) {
      let top = y - 1
      while (top >= 0 && pass(x, top) !== '.') top--
      return [{ id, cell, why: 'buried', to: top >= 0 && isFloor(x, top + 1) ? free(x, top) : null }]
    }
    if (!holds(map.pass[y + 1]?.[x]) || holds(pass(x, y + 1))) return []
    let low = y + 1
    while (pass(x, low) === '.' && !holds(pass(x, low + 1))) low++
    return [{ id, cell, why: 'hanging', to: pass(x, low) === '.' ? free(x, low) : null }]
  })
}

/** Only the cell changes: what the exits lead to, how they open and what they show stay. */
export function moveExits(map: RoomPlacement, moves: readonly StrayExit[]): RoomPlacement {
  const to = new Map(moves.flatMap((move) => move.to ? [[move.id, move.to] as const] : []))
  return to.size ? { ...map, exits: map.exits.map((exit) => ({ ...exit, cell: to.get(exit.id) ?? exit.cell })) } : map
}

/**
 * The room with the sketch's floors in it. Side rooms are painted with their own ground, so the floor shows; other rooms,
 * and side rooms without a ground, only have the way blocked. `changed`: cells that become different. `kept`: cells the
 * sketch asks for that stay because the person changed them or something is there. `strays`: exits to move first, with
 * `moveExits`, if the person says so.
 */
export function applySketch(map: RoomPlacement, { sketch, uses, applied }: Pick<RoomPlan, 'sketch' | 'uses' | 'applied'>, footprints: Readonly<Record<string, Point>>): {
  next: RoomPlacement; applied: SketchApplied; changed: number; kept: number; strays: StrayExit[]
} {
  const wanted = new Map<string, SketchCell>()
  for (const { area: [left, top, across, down], use } of sketch ? sketchRects(map, sketch, uses) : []) {
    if (use === 'decor') continue
    for (let y = top; y < top + down; y++) for (let x = left; x < left + across; x++) {
      const key = mapCellKey({ x, y })
      if (use === 'block' || !wanted.has(key)) wanted.set(key, { x, y, as: use })
    }
  }
  const isNow = ({ x, y, as }: SketchCell) => map.pass[y]?.[x] === MARKS[as]
  // Cells the last sketch made and nobody changed since are its own to change.
  const own = new Map((applied?.size.join() === map.size.join() ? applied.cells : []).filter(isNow).map((cell) => [mapCellKey(cell), cell]))
  const placed = placedCells(map, footprints)
  // Cells the person changed are left alone too.
  const held = new Set([...placed, ...[...map.passEdits, ...map.terrainEdits ?? []].map(mapCellKey)])
  const cells: SketchCell[] = []
  let kept = 0
  for (const [key, cell] of wanted) {
    if (isNow(cell)) continue
    if (held.has(key) && !own.has(key)) kept++
    else cells.push(cell)
  }
  for (const [key, { x, y, as }] of own) if (as !== 'open' && !wanted.has(key)) cells.push({ x, y, as: 'open' })
  const result = { applied: { size: map.size, cells: [...new Map([...own, ...cells.map((cell) => [mapCellKey(cell), cell] as const)]).values()] }, changed: cells.length, kept, strays: strayExits(map, placed, wanted, cells) }
  if (!cells.length) return { next: map, ...result }

  const touched = new Set(cells.map(mapCellKey))
  const at = (...as: SketchCell['as'][]): Point[] => cells.filter((cell) => as.includes(cell.as)).map(({ x, y }) => [x, y])
  const solid = map.view === 'side' ? map.terrains.filter(({ pass, draw }) => pass === 'block' && draw !== false).map(({ id }) => id) : []
  const count = (id: string) => map.terrain.flat().filter((cell) => cell === id).length
  const ground = solid.sort((a, b) => count(b) - count(a)).at(0)
  const open = baseWalkTerrain(map.terrain, map.terrains)?.id
  const painted = ground === undefined || open === undefined ? null
    : afterTerrainPaint(map, paintRoomTerrain(paintRoomTerrain(map, at('block', 'platform'), ground), at('open'), open))
  const passes = cells.flatMap(({ x, y, as }) => painted && as !== 'platform' || as === 'open' ? [] : [{ x, y, pass: as }])
  return { next: { ...painted ?? map, passEdits: [...map.passEdits.filter((edit) => !touched.has(mapCellKey(edit))), ...passes] }, ...result }
}

/** How the room's goal stands to the plan's. `item`: the game's item tied to the plan's, if any. */
export function planGoalState(goal: RoomGoal | undefined, planned: PlannedGoal, item: string | undefined): 'missing' | 'same' | 'different' {
  if (!goal) return 'missing'
  return goal.count === planned.count && (item === undefined || goal.item === item) ? 'same' : 'different'
}

export const planDoorExits = (exits: readonly MapExit[], { room }: RoomPlanDoor): MapExit[] =>
  exits.filter(({ link, moreLinks }) => link?.room === room || moreLinks?.some((more) => more.room === room))

/** The room with the way to `door.room` opening as planned. A switch is still to be chosen at the door. */
export function applyPlanDoor(map: RoomPlacement, door: RoomPlanDoor): RoomPlacement {
  const { opens } = door
  if (!opens) return map
  const planned = new Set(planDoorExits(map.exits, door).filter((exit) => exit.opens !== opens).map(({ id }) => id))
  if (!planned.size) return map
  return { ...map, exits: map.exits.map((exit) => {
    if (!planned.has(exit.id)) return exit
    const { switch: _, ...rest } = exit
    return { ...rest, opens }
  }) }
}
