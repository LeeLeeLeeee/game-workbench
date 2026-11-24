// 겹친 관절 고르기 (2026-11-22): the spider's leg roots sit a few pixels apart on the body, and in the side view a
// leg root's start and end fall on one point. Pressing the same spot again walks through the joints drawn there.

/** One joint as the 3D screen draws it: screen px and depth (smaller = nearer the camera). */
export interface StackEntry<T> {
  item: T
  /** `bone:end`, the same joint on every draw. */
  key: string
  x: number
  y: number
  depth: number
}

/** Screen px: joints this close to a spot count as drawn on it. */
export const STACK_NEAR = 4

/** The joints drawn within `near` px of (x, y): the front one first, then by key, so every press walks the same order. */
export function stackAt<T>(entries: readonly StackEntry<T>[], x: number, y: number, near = STACK_NEAR): StackEntry<T>[] {
  return entries
    .filter((e) => Math.hypot(e.x - x, e.y - y) <= near)
    .sort((a, b) => a.depth - b.depth || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

/** The joint after `key` in the stack, round to the first; null when the stack holds one joint or not `key`. */
export function nextInStack<T>(stack: readonly StackEntry<T>[], key: string): T | null {
  const i = stack.findIndex((e) => e.key === key)
  if (i < 0 || stack.length < 2) return null
  return stack[(i + 1) % stack.length].item
}

/** `2/3`: where `key` is in its stack, for the picked joint's label; null when it is alone there. */
export function stackPlace(stack: readonly StackEntry<unknown>[], key: string): string | null {
  const i = stack.findIndex((e) => e.key === key)
  return i < 0 || stack.length < 2 ? null : `${i + 1}/${stack.length}`
}
