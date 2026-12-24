// Where things go on the 「뛰어 보기」 stage: the floors of its room, and texts and handles that never cover each other.

/** A stretch of floor to stand on, in px of the room. `openLeft`, `openRight`: past that end there is nothing to stand on. */
export interface FloorRun { from: number; to: number; y: number; openLeft: boolean; openRight: boolean }

export function floorRuns(pass: readonly string[], tile: number): FloorRun[] {
  // The room's sides are walls; above and below it is open air (sideGround.ts).
  const at = (x: number, y: number): string => x < 0 || x >= pass[0].length ? '#' : pass[y]?.[x] ?? '.'
  const stands = (x: number, y: number): boolean => ['#', '='].includes(at(x, y)) && at(x, y - 1) !== '#'
  return pass.flatMap((row, y) => {
    const runs: FloorRun[] = []
    for (let x = 0; x < row.length; x++) {
      if (!stands(x, y)) continue
      const first = x
      while (x + 1 < row.length && stands(x + 1, y)) x++
      runs.push({ from: first * tile, to: (x + 1) * tile, y: y * tile, openLeft: first > 0 && at(first - 1, y - 1) !== '#', openRight: x + 1 < row.length && at(x + 1, y - 1) !== '#' })
    }
    return runs
  })
}

/** How far under the feet the next floor is; Infinity over none. `half`: of the body that stands. */
export const dropBelow = (runs: readonly FloorRun[], x: number, y: number, half: number): number =>
  Math.min(...runs.filter((run) => run.y >= y - 0.01 && run.from < x + half && x - half < run.to).map((run) => run.y - y))

export interface Rect { x: number; y: number; w: number; h: number }
/** `spots`: middles to try in turn. */
export interface Placed { id: string; w: number; h: number; spots: readonly (readonly [number, number])[] }

const covers = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export const boxAround = ([x, y]: readonly [number, number], w: number, h: number): Rect => ({ x: x - w / 2, y: y - h / 2, w, h })

/** The spot itself, then others around it, the nearest first. */
export function around([x, y]: readonly [number, number]): [number, number][] {
  const spots: [number, number][] = []
  for (let down = -8; down <= 8; down++) for (let along = -6; along <= 6; along++) spots.push([along * 30, down * 14])
  return spots.sort((a, b) => Math.hypot(...a) - Math.hypot(...b)).map(([dx, dy]) => [x + dx, y + dy])
}

/**
 * Puts each on its first spot inside `area` that covers nothing in `taken` nor one placed before it. `last` keeps which spot
 * it had, so a text does not jump back and forth while the picture moves. One without a free spot is left out.
 */
export function placeAll(items: readonly Placed[], taken: readonly Rect[], area: Rect, last: Map<string, number>): Map<string, [number, number]> {
  const boxes = [...taken], places = new Map<string, [number, number]>()
  for (const { id, w, h, spots } of items) {
    const free = (index: number): boolean => {
      const box = boxAround(spots[index], w, h)
      return box.x >= area.x && box.y >= area.y && box.x + w <= area.x + area.w && box.y + h <= area.y + area.h && !boxes.some((other) => covers(box, other))
    }
    const before = last.get(id)
    const index = before !== undefined && before < spots.length && free(before) ? before : spots.findIndex((_, at) => free(at))
    if (index < 0) { last.delete(id); continue }
    // Its first spot is taken again as soon as it is free.
    const best = index > 0 && free(0) ? 0 : index
    last.set(id, best)
    places.set(id, [spots[best][0], spots[best][1]])
    boxes.push(boxAround(spots[best], w, h))
  }
  return places
}
