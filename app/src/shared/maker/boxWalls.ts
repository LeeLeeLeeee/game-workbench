import rules from './boxWallRules.json'
import type { TopWallRole } from './topWalls'

/**
 * W95 top-down 「상자 안」 wall rules (export-bundle-spec.md 「위에서 본 상자 벽 세트」). Every table is read from
 * `boxWallRules.json`, which aixel keeps a byte-identical copy of. A box wall shows the inner face of all four walls, so
 * a cell's piece is chosen by where the room floor lies around it, never by its wall neighbours.
 */
const names: readonly string[] = rules.roles
/** The twelve pieces of a box set, in `wall.json` `index` order: the first twelve of `topWallRules.json`. */
export const BOX_WALL_ROLES = names as readonly TopWallRole[]
export const BOX_WALL_VARIANT_MAX = rules.variants.max
export const BOX_WALL_VARIANT_PICK = rules.variants.pick
export const BOX_SHADE_ROLES: readonly string[] = rules.shade.roles

/** Floor around a cell as one number: N=1, NE=2, E=4, SE=8, S=16, SW=32, W=64, NW=128 (the 47-tile numbers). */
export const BOX_NEIGHBOURS = [
  [0, -1, 1], [1, -1, 2], [1, 0, 4], [1, 1, 8], [0, 1, 16], [-1, 1, 32], [-1, 0, 64], [-1, -1, 128]
] as const
const SIDES = 1 | 4 | 16 | 64
const NS = 1 | 16, EW = 4 | 64
/** `adjoins`: the two sides a diagonal lies between, as [diagonal, sides] (north-east lies between north and east). */
const ADJOINS = Object.entries(rules.adjoins).map(([diagonal, both]) => [Number(diagonal), both] as const)
/** A side both of whose diagonals are floor while the side itself is not (a wall joins there): [diagonals, side]. */
const IMPLIED = [1, 4, 16, 64].map((bit) =>
  [ADJOINS.reduce((mask, [diagonal, both]) => both & bit ? mask | diagonal : mask, 0), bit] as const)

const table = (map: Record<string, string>) => (mask: number): TopWallRole | undefined =>
  Object.hasOwn(map, mask) ? map[String(mask)] as TopWallRole : undefined
const side = table(rules.side), sides = table(rules.sides), diagonal = table(rules.diagonal), opposite = table(rules.opposite)

/** `fit` is false when no piece shows this cell as it is (a partition, a pillar, a junction): 「그릴 수 없는 벽 칸」. */
export interface BoxWallChoice { role: TopWallRole | null; fit: boolean }

/** One or two neighbouring floor sides have their own piece; otherwise sides facing each other cancel out. */
function fromSides(mask: number): TopWallRole | undefined {
  const exact = side(mask) ?? sides(mask)
  if (exact) return exact
  const left = mask & ~((mask & NS) === NS ? NS : 0) & ~((mask & EW) === EW ? EW : 0)
  return side(left) ?? opposite(mask)
}

/**
 * The piece of a box wall cell from the floor around it (`floorMask`, 0–255). Every mask has an answer:
 * - one floor side: that wall's face (floor south: `top`); two neighbouring floor sides: the inner corner. Both fit,
 *   unless a floor diagonal lies beside none of the floor sides: that floor is another room's, whose corner this cell
 *   cannot show as well (two rooms sharing a wall corner to corner). The piece stays, `fit` is false.
 * - no floor side, one floor diagonal: the outer corner (fits). No floor at all: hidden, `role` null (not drawn).
 * - no floor side, both diagonals of one side floor (a wall joins a straight wall there): that side's face (fits).
 * - anything else does not fit and is still drawn: floor sides facing each other cancel, one side left is that face,
 *   none left is `opposite` (a partition running east–west or a pillar `top`, north–south `left`); diagonals alone
 *   that imply no side draw the first outer corner in `diagonalOrder`.
 */
export function boxWallChoice(floorMask: number): BoxWallChoice {
  const floorSides = floorMask & SIDES
  const diagonals = floorMask & ~SIDES & 255
  if (floorSides) {
    const apart = ADJOINS.some(([bit, both]) => diagonals & bit && !(floorSides & both))
    return { role: fromSides(floorSides) ?? null, fit: !apart && !!(side(floorSides) ?? sides(floorSides)) }
  }
  if (!diagonals) return { role: null, fit: true }
  const corner = diagonal(diagonals)
  if (corner) return { role: corner, fit: true }
  const implied = IMPLIED.reduce((mask, [both, bit]) => (diagonals & both) === both ? mask | bit : mask, 0)
  if (implied) return { role: fromSides(implied) ?? null, fit: !!side(implied) }
  return { role: diagonal(rules.diagonalOrder.find((bit) => diagonals & bit) ?? 0) ?? null, fit: false }
}

/**
 * Which of a piece's `count` variants a cell draws (`wall.json` `variants.pick` "cell-sum"): `(x + y) mod count`.
 * Side-by-side cells always draw consecutive variants, so a pattern cut into `count` lengths runs on along a wall.
 * The app and Godot use this same sum; `map.json` does not store it.
 */
export const boxWallVariant = (x: number, y: number, count: number): number => (x + y) % count

/**
 * The shade piece of a floor cell from the walls that cast on it, as a mask of N=1, W=64, NW=128 (light comes from the
 * upper left, so only walls above and to the left cast): `top`, `left`, `both`, or `point` when only the diagonal does.
 * `index` is the column in `shade.png`; `from` is the caster whose set the shade is drawn from. null: no shade.
 */
export function boxShadeChoice(casters: number): { index: number; from: number } | null {
  const key = (casters & 65) || (casters & 128)
  const cast: Record<string, string> = rules.shade.cast
  if (!key) return null
  return { index: BOX_SHADE_ROLES.indexOf(cast[String(key)]), from: rules.shade.from.find((bit) => casters & bit) ?? 0 }
}
