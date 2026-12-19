import rules from './boxWallRules.json'
import { boxWallVariant } from './boxWalls'
import type { Point } from './projection'
import { topWallPieces, type ExitSide, type TopBoxWallSet, type TopWallGrid } from './topWalls'

export const QUARTER_BOX_WALL = rules.quarter
export type QuarterTurn = 0 | 1 | 2 | 3
export type QuarterSide = keyof typeof QUARTER_BOX_WALL.exitSide
type Size = readonly [number, number]

export function quarterBoxGeometry(tileSize: number) {
  const highHeight = tileSize * QUARTER_BOX_WALL.highHeight
  return {
    tileWidth: tileSize, tileHeight: tileSize / 2, highHeight, lowHeight: Math.round(tileSize * QUARTER_BOX_WALL.lowHeight),
    anchor: [tileSize / 2, highHeight + Math.round(tileSize / 4)] as const
  }
}

/** Clockwise turns of the logical grid, before projecting the diamond. */
export function quarterViewSize([w, h]: Size, r: QuarterTurn): Point {
  return r % 2 ? [h, w] : [w, h]
}

export function quarterViewCell([x, y]: Point, [w, h]: Size, r: QuarterTurn): Point {
  switch (r) {
    case 0: return [x, y]
    case 1: return [h - 1 - y, x]
    case 2: return [w - 1 - x, h - 1 - y]
    case 3: return [y, w - 1 - x]
  }
}

/** From a picked cell back to the saved map. Size always refers to the original room. */
export function quarterMapCell(at: Point, size: Size, r: QuarterTurn): Point {
  return quarterViewCell(at, quarterViewSize(size, r), ((4 - r) % 4) as QuarterTurn)
}

export function quarterBoxFrame(side: QuarterSide, r: QuarterTurn, lowFrontWalls = false, mixedHeight = false) {
  const { clockwise, front, exitSide } = QUARTER_BOX_WALL
  const facing = clockwise[(clockwise.indexOf(side) + r) % clockwise.length] as QuarterSide
  const height = lowFrontWalls && !mixedHeight && front.includes(facing) ? 'low' : 'high'
  return { side: exitSide[facing] as ExitSide, height, flip: false } as const
}

/** The entire room switches banks. Back pieces are identical and the mixed corners join both heights. */
export function quarterBoxAtlas(index: number, [u, v]: Point, count: number, lowFrontWalls = false): Point {
  const bank = QUARTER_BOX_WALL.banks.indexOf(lowFrontWalls ? 'low' : 'high')
  return [index, bank * count + boxWallVariant(u, v, count)]
}

/** Include legacy walls in the enclosure, but pass only W96 sets for drawing. All results use view coordinates. */
export function quarterBoxWallPieces(grid: TopWallGrid, sets: Readonly<Record<string, TopBoxWallSet>>, r: QuarterTurn = 0) {
  const size = quarterViewSize(grid.size, r)
  const rotated: TopWallGrid = {
    size,
    wall: (u, v) => grid.wall(...quarterMapCell([u, v], grid.size, r)),
    exit: (u, v) => grid.exit(...quarterMapCell([u, v], grid.size, r))
  }
  return { size, ...topWallPieces(rotated, sets) }
}
