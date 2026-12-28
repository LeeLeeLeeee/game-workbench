import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { ARENA_H, ARENA_W, deliveryOf, legacyArenaDelivery, type ArenaScene, type ArenaState } from '../../shared/arena'
import { DEFAULT_COMBAT, type SkillFile } from '../../shared/play/types'
import { arrowKeys, drag } from '../assets/character/pointer'
import { rehearsalFrame, type ArenaPicture } from './arenaPicture'

/** What the map shows while something is being pulled, and keeps when it is let go. */
export interface ArenaEdit { arena?: Partial<ArenaScene>; skill?: SkillFile }
/** Who or what was pressed last: its handles stay until the empty map is pressed. */
export type ArenaChosen = 'attacker' | 'prop' | { target: string }
export type ArenaPull = (event: ReactPointerEvent, make: (dx: number, dy: number) => ArenaEdit, click?: () => void) => void

const clamp = (value: number, low: number, high: number): number => Math.round(Math.max(low, Math.min(high, value)))
export const onMap = (x: number, y: number): { x: number; y: number } => ({ x: clamp(x, 8, 312), y: clamp(y, 8, 200) })
const percent = (x: number, y: number): CSSProperties => ({ left: `${x / ARENA_W * 100}%`, top: `${y / ARENA_H * 100}%` })
const box = (x: number, y: number, width: number, height: number): CSSProperties => ({ ...percent(x, y), width: `${width / ARENA_W * 100}%`, height: `${height / ARENA_H * 100}%` })

/** Keeps the whole scene but for one target. */
export const withTarget = (arena: ArenaScene, id: string, patch: Partial<ArenaScene['targets'][number]>): Partial<ArenaScene> =>
  ({ targets: arena.targets.map((target) => target.id === id ? { ...target, ...patch } : target) })
export const withProp = (arena: ArenaScene, x: number, y: number): Partial<ArenaScene> =>
  ({ obstacles: arena.obstacles.map((one) => one.kind === 'prop' ? { ...one, x: clamp(x, 0, ARENA_W - one.width), y: clamp(y, 0, ARENA_H - one.height) } : one) })

/** Everyone on the map is pulled to where they start; the attacker's own shows how the attack flies. */
export function ArenaHandles({ picture, state, chosen, edit, pull, onPress, onRemove }: {
  picture: ArenaPicture; state: ArenaState; chosen: ArenaChosen | null
  /** The scene and skill as kept, which a pull starts from. */
  edit: { arena: ArenaScene; skill: SkillFile; change: (next: ArenaEdit) => void }
  pull: ArenaPull; onPress: (what: ArenaChosen, node: Element) => void; onRemove: (id: string) => void
}) {
  const { arena, skill, change } = edit, { attack, victim } = picture
  const body = (motion: typeof attack, who: 'attacker' | 'target', at: { x: number; y: number }): CSSProperties => {
    if (!motion) return box(at.x - 10, at.y - 20, 20, 24)
    const { left, top, scale } = rehearsalFrame(picture, motion, who), wide = motion.sheet.frameWidth * scale
    return box(at.x - left + wide * 0.15, at.y - top, wide * 0.7, motion.sheet.frameHeight * scale)
  }
  const thing = (key: string, name: string, style: CSSProperties, on: boolean, what: ArenaChosen, place: (dx: number, dy: number) => Partial<ArenaScene>, at: { x: number; y: number }, remove?: () => void): ReactNode =>
    <button key={key} type="button" className="ss-lane" data-arena={key} aria-pressed={on} aria-label={`${name} ${at.x}, ${at.y}`} style={style}
      onPointerDown={(event) => { const node = event.currentTarget; pull(event, (dx, dy) => ({ arena: place(dx, dy) }), () => onPress(what, node)) }}
      onClick={(event) => { if (event.detail === 0) onPress(what, event.currentTarget) }}
      onKeyDown={(event) => {
        if (remove && (event.key === 'Delete' || event.key === 'Backspace')) { event.preventDefault(); remove(); return }
        arrowKeys((dx, dy) => change({ arena: place(dx, dy) }))(event)
      }}><span>{name} · {at.x}, {at.y}</span></button>
  const { attacker } = arena, prop = arena.obstacles.find(({ kind }) => kind === 'prop'), id = typeof chosen === 'object' ? chosen?.target : null
  // Where they are being pulled to is what is said of them.
  const now = picture.arena, propNow = now.obstacles.find(({ kind }) => kind === 'prop') ?? prop!
  return <>
    {prop && thing('prop', '소품', box(propNow.x, propNow.y, prop.width, prop.height), chosen === 'prop', 'prop', (dx, dy) => withProp(arena, prop.x + dx, prop.y + dy), propNow)}
    {thing('attacker', '공격하는 쪽', body(attack, 'attacker', state), chosen === 'attacker', 'attacker', (dx, dy) => ({ attacker: onMap(attacker.x + dx, attacker.y + dy) }), now.attacker)}
    {arena.targets.map((target) => thing(target.id, `대상 ${target.id}`, body(victim, 'target', state.targets.find((one) => one.id === target.id) ?? target), id === target.id, { target: target.id },
      (dx, dy) => withTarget(arena, target.id, onMap(target.x + dx, target.y + dy)), now.targets.find((one) => one.id === target.id) ?? target, () => onRemove(target.id)))}
    {chosen === 'attacker' && <SkillKnobs picture={picture} skill={skill} change={change} pull={pull} />}
  </>
}

const SHOWN_MS = 200
type Flight = Partial<Omit<ReturnType<typeof legacyArenaDelivery>, 'kind'>>
/** An old skill holds how its attack is judged here for every way of attacking, a new one for a shot and a ground attack only. */
export function withFlight(skill: SkillFile, patch: Flight): SkillFile {
  const combat = skill.combat ?? DEFAULT_COMBAT, delivery = combat.delivery
  if (skill.version === 1) return { ...skill, combat: { ...combat, delivery: { ...(deliveryOf(skill) ?? legacyArenaDelivery(skill)), ...patch } } }
  return delivery?.kind === 'projectile' || delivery?.kind === 'area' ? { ...skill, combat: { ...combat, delivery: { ...delivery, ...patch } } } : skill
}
/** How the attack flies or how wide it lands, and how far it pushes. */
function SkillKnobs({ picture, skill, change, pull }: { picture: ArenaPicture; skill: SkillFile; change: (next: ArenaEdit) => void; pull: ArenaPull }) {
  const { arena } = picture, shown = picture.bundle.skill, delivery = deliveryOf(shown), from = deliveryOf(skill)
  const fire = arena.inputs.find((input) => input.fire), aim = fire ? { x: fire.aimX, y: fire.aimY } : arena.aim, { attacker } = arena
  const far = Math.hypot(aim.x - attacker.x, aim.y - attacker.y) || 1, way = { x: (aim.x - attacker.x) / far, y: (aim.y - attacker.y) / far }
  const along = (px: number, aside = 0): { x: number; y: number } => ({ x: attacker.x + way.x * px - way.y * aside, y: attacker.y + way.y * px + way.x * aside })
  const set = (patch: Flight): ArenaEdit => ({ skill: withFlight(skill, patch) })
  const knob = (key: string, name: string, text: string, at: { x: number; y: number }, make: (dx: number, dy: number) => ArenaEdit, step: (by: number) => ArenaEdit): ReactNode => <div key={key} className="am-knob" style={percent(at.x, at.y)}>
    <button type="button" className="ss-knob" data-knob={key} aria-label={`${name} ${text}`} onPointerDown={(event) => pull(event, make)} onKeyDown={arrowKeys((dx, dy) => change(step(dx || -dy)))} />
    <span className="ss-text">{name} {text}</span></div>
  const line = (a: { x: number; y: number }, b: { x: number; y: number }, dashed: boolean): ReactNode => <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeDasharray={dashed ? '4 3' : undefined} />
  const knock = shown.staging.knockback, first = arena.targets[0], pushed = first && { x: first.x + way.x * knock, y: first.y + way.y * knock }
  const push = (px: number): ArenaEdit => ({ skill: { ...skill, staging: { ...skill.staging, knockback: clamp(px, 0, 40) } } })
  const pushKnob = first && pushed && knob('knock', '밀림', `${knock}px`, pushed, (dx, dy) => push(skill.staging.knockback + dx * way.x + dy * way.y), (by) => push(skill.staging.knockback + by))
  if (delivery?.kind === 'area' && from) return <>
    <svg className="am-lines" viewBox={`0 0 ${ARENA_W} ${ARENA_H}`} aria-hidden="true"><circle cx={aim.x} cy={aim.y} r={delivery.radius} />{first && pushed && line(first, pushed, false)}</svg>
    {knob('radius', '반지름', `${delivery.radius}px`, { x: aim.x, y: aim.y - delivery.radius }, (_dx, dy) => set({ radius: clamp(from.radius - dy, 1, 120) }), (by) => set({ radius: clamp(from.radius + by, 1, 120) }))}
    {pushKnob}
  </>
  if (delivery?.kind !== 'projectile' || !from) return <><svg className="am-lines" viewBox={`0 0 ${ARENA_W} ${ARENA_H}`} aria-hidden="true">{first && pushed && line(first, pushed, false)}</svg>{pushKnob}</>
  // A shot that leaves the map ends at its edge, and is pulled in from there.
  const edge = Math.max(8, Math.min(...[way.x > 0 ? (ARENA_W - 4 - attacker.x) / way.x : way.x < 0 ? (4 - attacker.x) / way.x : Infinity, way.y > 0 ? (ARENA_H - 4 - attacker.y) / way.y : way.y < 0 ? (4 - attacker.y) / way.y : Infinity]))
  const range = delivery.speed * delivery.lifetimeMs / 1000, start = Math.min(edge, from.speed * from.lifetimeMs / 1000), end = along(Math.min(edge, range))
  const reach = (px: number): ArenaEdit => set({ lifetimeMs: clamp(px / from.speed * 1000, 40, 6000) })
  const ball = along(Math.min(46, edge / 2)), arrow = delivery.speed * SHOWN_MS / 1000, tail = along(0, 16), head = along(arrow, 16)
  const fast = (speed: number): ArenaEdit => set({ speed: clamp(speed, 10, 600) })
  return <>
    <svg className="am-lines" viewBox={`0 0 ${ARENA_W} ${ARENA_H}`} aria-hidden="true">{line(attacker, end, true)}<circle cx={ball.x} cy={ball.y} r={delivery.radius} />{line(tail, head, false)}{first && pushed && line(first, pushed, false)}</svg>
    {knob('radius', '탄 반지름', `${delivery.radius}px`, { x: ball.x, y: ball.y - delivery.radius }, (_dx, dy) => set({ radius: clamp(from.radius - dy, 1, 120) }), (by) => set({ radius: clamp(from.radius + by, 1, 120) }))}
    {knob('range', '날아가는 거리', `${Math.round(range)}px`, end, (dx, dy) => reach(start + dx * way.x + dy * way.y), (by) => reach(from.speed * from.lifetimeMs / 1000 + by))}
    {knob('speed', '1초에', `${delivery.speed}px`, head, (dx, dy) => fast(from.speed + (dx * way.x + dy * way.y) * 1000 / SHOWN_MS), (by) => fast(from.speed + by))}
    {pushKnob}
  </>
}
export const stunOf = (skill: SkillFile): number => (skill.combat ?? DEFAULT_COMBAT).stunMs

/** 벽 칠하기: cells are painted over the map, as one step back. The first cell says whether it paints or clears. */
export function WallPaint({ arena, onDraft, onDone, onBlocked }: { arena: ArenaScene; onDraft: (obstacles: ArenaScene['obstacles'] | null) => void; onDone: (obstacles: ArenaScene['obstacles']) => void; onBlocked: () => void }) {
  const isAt = (x: number, y: number) => (one: ArenaScene['obstacles'][number]): boolean => one.kind === 'terrain' && one.x === x && one.y === y
  const taken = (x: number, y: number): boolean => [arena.attacker, ...arena.targets].some((p) => p.x + 8 > x && p.x - 8 < x + CELL && p.y + 8 > y && p.y - 8 < y + CELL)
  const put = (from: ArenaScene['obstacles'], x: number, y: number, add: boolean): ArenaScene['obstacles'] => {
    if (x < 0 || y < 0 || x >= ARENA_W || y >= ARENA_H || from.some(isAt(x, y)) === add) return from
    if (add && taken(x, y)) { onBlocked(); return from }
    return add ? [...from, { x, y, width: CELL, height: CELL, kind: 'terrain' }] : from.filter((one) => !isAt(x, y)(one))
  }
  const cellAt = (node: Element, event: { clientX: number; clientY: number }): [number, number] => {
    const area = node.getBoundingClientRect()
    return [Math.floor((event.clientX - area.left) / area.width * ARENA_W / CELL) * CELL, Math.floor((event.clientY - area.top) / area.height * ARENA_H / CELL) * CELL]
  }
  return <div className="am-paint" onPointerDown={(event) => {
    const node = event.currentTarget, first = cellAt(node, event), add = !arena.obstacles.some(isAt(...first))
    let next = put(arena.obstacles, ...first, add)
    onDraft(next)
    drag(event, { click: () => { onDraft(null); if (next !== arena.obstacles) onDone(next) }, move: (_dx, _dy, at) => { next = put(next, ...cellAt(node, at), add); onDraft(next) },
      end: (_at, cancelled) => { onDraft(null); if (!cancelled && next !== arena.obstacles) onDone(next) } })
  }}>{Array.from({ length: ARENA_H / CELL }, (_, row) => Array.from({ length: ARENA_W / CELL }, (_, column) => {
    const x = column * CELL, y = row * CELL, wall = arena.obstacles.some(isAt(x, y))
    // One cell is in the tab order; the arrows go to its neighbours.
    return <button key={`${x},${y}`} type="button" tabIndex={x || y ? -1 : 0} data-cell={`${column},${row}`} aria-pressed={wall} aria-label={`${column + 1}열 ${row + 1}줄 벽`} style={box(x, y, CELL, CELL)}
      onClick={(event) => { if (event.detail !== 0) return; const next = put(arena.obstacles, x, y, !wall); if (next !== arena.obstacles) onDone(next) }}
      onKeyDown={arrowKeys((dx, dy) => { document.querySelector<HTMLElement>(`.am-paint [data-cell="${column + Math.sign(dx)},${row + Math.sign(dy)}"]`)?.focus() })} />
  }))}</div>
}
const CELL = 16
