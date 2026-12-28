import { STANDIN_ITEM } from './standin'
import { DEFAULT_HIDE_MS, type RoomGoal } from './map'
import type { Point } from './projection'
import type { RoomPlacement, RoomSnapshot } from './room'

type GoalRoom = Pick<RoomPlacement, 'props' | 'items' | 'exits' | 'pass'>
type PlacedItem = NonNullable<RoomPlacement['items']>[number]

/** Counted when walked over: not a key, not a decoration. */
export const canGather = ({ role, pickup }: Pick<PlacedItem, 'role' | 'pickup'>): boolean => role !== 'key' && pickup !== false

/** How many of an item the room gives: placed, in a chest or a jar, or by a door. */
export function goalItemCount({ items = [], props, exits }: Pick<GoalRoom, 'items' | 'props' | 'exits'>, item: string): number {
  const given = [...props.flatMap(({ timedChange, change = timedChange }) => change?.drop ?? []), ...exits.flatMap(({ reward }) => reward ?? [])]
  return items.filter((entry) => entry.asset === item && canGather(entry)).length +
    given.filter(({ asset, role }) => asset === item && role !== 'key').length
}

/** The cells from one corner to another, either way round. */
export const goalArea = ([ax, ay]: Point, [bx, by]: Point): RoomGoal['area'] =>
  [Math.min(ax, bx), Math.min(ay, by), Math.abs(ax - bx) + 1, Math.abs(ay - by) + 1]

/** The placed prop a goal names; -1 when it is no longer there. */
export const goalPropIndex = (props: RoomPlacement['props'], order: number | undefined): number =>
  order === undefined ? -1 : props.findIndex((prop, index) => (prop.order ?? index) === order)

/** The room with its goal changed. A picked prop is named by its order, so every prop gets one written first. */
export function withRoomGoal(room: RoomPlacement, { item, count, area, prop, sound, state, effect, hide, hideMs, showMs, collectedSound }: RoomGoal): RoomPlacement {
  return { ...room, goal: { item, count, area, ...(prop !== undefined && { prop }), ...(sound !== undefined && { sound }),
    ...(state && { state }), ...(effect && { effect }), ...(hide && { hide }),
    ...(hide && prop !== undefined && !state && hideMs !== undefined && hideMs !== DEFAULT_HIDE_MS && { hideMs }),
    ...(showMs && { showMs }), ...(collectedSound && { collectedSound }) },
    ...(prop !== undefined && room.props.some(({ order }) => order === undefined) &&
      { props: room.props.map((entry, index) => entry.order === undefined ? { ...entry, order: index } : entry) }) }
}

/** What stops the goal from being met, or will be missing when it is. `sounds`: the game's, once they are read. */
export function goalProblems(room: GoalRoom, goal: RoomGoal, { props, items }: Pick<RoomSnapshot, 'props' | 'items'>, sounds?: readonly string[]): string[] {
  const here = goal.item ? goalItemCount(room, goal.item) : 0
  const [x, y, width, height] = goal.area
  const open = room.pass.slice(y, y + height).some((row) => /[^#]/u.test(row.slice(x, x + width)))
  const index = goalPropIndex(room.props, goal.prop)
  const prop = index < 0 ? undefined : props[room.props[index].name]
  return [
    goal.item && !items?.[goal.item] && '모을 아이템 그림을 읽을 수 없어요',
    here < goal.count && `목표는 ${goal.count}개인데 방에는 ${here}개만 있어요`,
    !open && '도착 범위가 모두 막힌 칸이에요. 주인공이 서는 칸까지 넣어 다시 끌어 주세요',
    goal.prop !== undefined && index < 0 && '움직일 소품이 방에 없어요',
    index >= 0 && goal.state && !prop?.states?.includes(goal.state) && '고른 소품에 바뀐 그림이 없어요',
    index >= 0 && !goal.state && !prop?.goalMotion && '고른 소품에 재생할 동작이 없어요',
    goal.sound !== undefined && sounds && !sounds.includes(goal.sound) && '고른 소리가 게임에 없어요',
    goal.collectedSound && sounds && !sounds.includes(goal.collectedSound.sound) && '다 모았을 때 낼 소리가 게임에 없어요'
  ].filter((line) => typeof line === 'string')
}

/** The outline of `area` on the board, in map pixels, for a room drawn flat. */
export function areaCorners(map: Pick<RoomPlacement, 'view' | 'size' | 'tileSize'>, [x, y, width, height]: RoomGoal['area']): Point[] {
  const t = map.tileSize
  const grid: Point[] = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]
  return map.view === 'quarter' ? grid.map(([a, b]) => [(a - b + map.size[1]) * t / 2, (a + b) * t / 4]) : grid.map(([a, b]) => [a * t, b * t])
}

/** 「장식으로 놓기」 and its two halves, for the placed items at `indexes`. A decoration is no key. */
export function withItemUse(room: RoomPlacement, indexes: readonly number[], use: { pickup?: boolean; still?: boolean }): RoomPlacement {
  return { ...room, items: room.items?.map((entry, index) => {
    if (!indexes.includes(index)) return entry
    const { pickup, still, role, ...rest } = entry
    const gathered = use.pickup ?? pickup !== false, stands = use.still ?? !!still
    return { ...rest, ...(role && gathered && { role }), ...(!gathered && { pickup: false as const }), ...(stands && { still: true as const }) }
  }) }
}

/** Keep the count and all the ways this room gives its temporary item together. */
export function replaceStandinItem(room: RoomPlacement, asset: string): RoomPlacement {
  const replace = <T extends { asset: string }>(item: T) => item.asset === STANDIN_ITEM ? { ...item, asset } : item
  return { ...room, items: room.items?.map(replace),
    goal: room.goal?.item === STANDIN_ITEM ? { ...room.goal, item: asset } : room.goal,
    exits: room.exits.map(exit => exit.reward ? { ...exit, reward: replace(exit.reward) } : exit),
    props: room.props.map(prop => prop.change?.drop ? { ...prop, change: { ...prop.change, drop: replace(prop.change.drop) } } :
      !prop.change && prop.timedChange?.drop ? { ...prop, timedChange: { ...prop.timedChange, drop: replace(prop.timedChange.drop) } } : prop) }
}
