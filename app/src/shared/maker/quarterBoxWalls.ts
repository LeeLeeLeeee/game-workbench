import rules from './boxWallRules.json'
import { boxWallVariant } from './boxWalls'
import type { Point } from './projection'
import { TOP_WALL_ROLES, topWallPieces, type ExitSide, type TopBoxWallSet, type TopWallGrid } from './topWalls'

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
  const drawn = topWallPieces(rotated, sets)
  // A partition has no end cap in the atlas. The three exposed sides otherwise
  // select a perpendicular face, sometimes even from the low front of the box.
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < size[0] && y < size[1] &&
    rotated.wall(x, y) === null && rotated.exit(x, y) === null
  for (const [x, y] of [...drawn.unfit, ...drawn.unclosed]) {
    const adjacent = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !open(x + dx, y + dy))
    if (adjacent.length !== 1) continue
    const [dx, dy] = adjacent[0]
    const u = x + dx, v = y + dy
    if (drawn.pieces[v]?.[u] === undefined || rotated.wall(u, v) !== rotated.wall(x, y)) continue
    // Only continue a straight run, never the face of an adjoining corner or junction.
    if (!open(u - dy, v - dx) || !open(u + dy, v + dx)) continue
    drawn.pieces[y][x] = TOP_WALL_ROLES.indexOf(dx ? 'top' : 'left')
  }
  return { size, ...drawn }
}
