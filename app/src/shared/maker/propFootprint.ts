import type { MapProp } from './map'
import type { Point } from './projection'

/** Legacy left-facing props keep their old cells until the author opts in. */
export function placedFootprint(prop: Pick<MapProp, 'swapFootprint'>, size: Point = [1, 1]): Point {
  return prop.swapFootprint ? [size[1], size[0]] : size
}
