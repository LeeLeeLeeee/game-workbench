import type { MapTerrain, MapV2 } from './map'

/** W84 layer order (`terrainOrder`): bottom → top, every terrain id once, hidden (`draw: false`) terrains first. */
type OrderTerrains = readonly Pick<MapTerrain, 'id' | 'draw'>[]
type OrderRoom = Pick<MapV2, 'terrain' | 'tilesets'> & { terrains: OrderTerrains }

/**
 * The order 「층으로 겹쳐 그리기」 starts from: hidden terrains at the bottom, then the linked pair tilesets' direction
 * (lower below upper) as a topological sort. Among terrains free to go next, the one with more cells goes lower, then
 * `terrains` order. When none is free, the cycle nothing else links into is cut at its terrain with the most cells.
 */
export function initialTerrainOrder(room: OrderRoom): string[] {
  const cells = new Map(room.terrains.map(({ id }) => [id, 0]))
  for (const row of room.terrain) for (const id of row) if (cells.has(id)) cells.set(id, cells.get(id)! + 1)
  const index = new Map(room.terrains.map(({ id }, i) => [id, i]))
  const lowerFirst = (a: string, b: string) => cells.get(b)! - cells.get(a)! || index.get(a)! - index.get(b)!
  const hidden = room.terrains.filter(({ draw }) => draw === false).map(({ id }) => id).sort(lowerFirst)
  const left = new Set(room.terrains.filter(({ draw }) => draw !== false).map(({ id }) => id))
  const below = new Map([...left].map((id) => [id, new Set<string>()]))
  for (const { upper, lower } of room.tilesets) {
    if (lower !== null && upper !== lower && left.has(upper) && left.has(lower)) below.get(upper)!.add(lower)
  }
  // Terrains that reach `id` through the links still left (`id` itself only when it sits on a cycle).
  const reaching = (id: string): Set<string> => {
    const seen = new Set<string>()
    const stack = [id]
    while (stack.length) {
      for (const under of below.get(stack.pop()!)!) {
        if (!left.has(under) || seen.has(under)) continue
        seen.add(under)
        stack.push(under)
      }
    }
    return seen
  }
  const visible: string[] = []
  while (left.size) {
    const remaining = [...left].sort(lowerFirst)
    // Cutting a cycle that something links into would flip that link too, so a terrain hanging off a cycle stays above it.
    const next = remaining.find((id) => [...below.get(id)!].every((under) => !left.has(under)))
      ?? remaining.find((id) => [...reaching(id)].every((under) => reaching(under).has(id)))!
    visible.push(next)
    left.delete(next)
  }
  return [...hidden, ...visible]
}

/** Keeps a saved order in step with the room's terrains: removed ids leave, new ids go on top, hidden ids sink. */
export function syncTerrainOrder(order: readonly string[], terrains: OrderTerrains): string[] {
  const hidden = new Map(terrains.map(({ id, draw }) => [id, draw === false]))
  const known = order.filter((id, i) => hidden.has(id) && order.indexOf(id) === i)
  const kept = new Set(known)
  const ordered = [...known, ...terrains.map(({ id }) => id).filter((id) => !kept.has(id))]
  return [...ordered.filter((id) => hidden.get(id)), ...ordered.filter((id) => !hidden.get(id))]
}

/** Moves `id` to `to` (an index in the bottom → top order). Hidden terrains stay put and nothing goes below them. */
export function moveTerrainInOrder(order: readonly string[], terrains: OrderTerrains, id: string, to: number): string[] {
  const synced = syncTerrainOrder(order, terrains)
  const hiddenCount = terrains.filter(({ draw }) => draw === false).length
  const from = synced.indexOf(id)
  if (from < hiddenCount) return synced
  const target = Math.min(Math.max(to, hiddenCount), synced.length - 1)
  const next = synced.filter((entry) => entry !== id)
  next.splice(target, 0, id)
  return next
}

/** The room with its layer order in step with its terrains; a room without one stays without one. */
export function withSyncedTerrainOrder<T extends { terrainOrder?: string[]; terrains: OrderTerrains }>(room: T): T {
  if (!room.terrainOrder) return room
  const terrainOrder = syncTerrainOrder(room.terrainOrder, room.terrains)
  const same = terrainOrder.length === room.terrainOrder.length && terrainOrder.every((id, i) => id === room.terrainOrder![i])
  return same ? room : { ...room, terrainOrder }
}

/** 을/를 after a terrain name, as in 「풀밭을」, 「모래를」. */
export function objectParticle(name: string): '을' | '를' {
  const last = name.replace(/[\s)）]+$/u, '').at(-1) ?? ''
  const code = last.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 ? '을' : '를'
  // Use the ending of the written name when its Korean pronunciation is not known.
  if (/[a-z]/i.test(last)) return /[aeiourwy]/i.test(last) ? '를' : '을'
  return /[013678]/.test(last) ? '을' : '를'
}

/** 「풀밭을 모래 위에 얹으려면 풀밭 / 빈 곳 타일셋이 필요합니다」: the overlay tileset a layer boundary is missing. */
export function overlayNotice(terrain: string, under: string): string {
  return `${terrain}${objectParticle(terrain)} ${under} 위에 얹으려면 ${terrain} / 빈 곳 타일셋이 필요합니다`
}
