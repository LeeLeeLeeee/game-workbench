import { laneFight } from '../../../shared/combat'
import { createArena, deliveryOf, simulateArena, type ArenaRules, type ArenaScene, type ArenaState, type CombatEvent } from '../../../shared/arena'
import { activeHurtboxes, damageForGroup, singleCast } from '../../../shared/arenaCombat'
import { attackBoxes, castLead, castLength, directReach, shotsOf } from '../../../shared/play/combatPrimitives'
import { COMBAT_FLOOR, DEFAULT_COMBAT, type ArenaPoint, type CombatBox, type CombatScene, type CombatView, type SkillFile } from '../../../shared/play/types'
import { effectLayers, effectNeedsContact, type EffectFile, type EffectLayer, type SheetSpec, type SkillEffect } from '../../../shared/playAssets'
import { cutStarts, EFFECT_OFFSET, moveEffect, muzzleOf, peakMatch, setAim } from '../../../shared/skillStage'
import type { PreviewResult } from '../../../shared/skillFeedback'
import { STATUS_END_MS, type SkillStatus } from '../../../shared/status/status'
import { combatEffectEvents } from '../../gym/combatPlayback'

// One cast of the skill at one target on an open floor, run by the game's own rules from start to end. The stage draws
// any moment of it, so the timeline can be dragged to any time.

/** Where the attacker stands. Far from the walls of the open floor. */
export const HOME = 4000
const AREA = { width: HOME * 2, top: -HOME }
const TAIL_MS = 500, MOST_MS = 15000
/** The point a hero without a mouse aims at (side_fight.gd `_aim`). */
const HERO_AIM = 16
/** How far off an enemy's ground attack is shown. */
const ENEMY_AREA = 90

export interface Fight {
  states: ArenaState[]
  length: number
  events: CombatEvent[]
  frames: CombatEvent[]
  /** What the first touch did; `miss` when nothing was touched. */
  outcome: PreviewResult
  /** The first touch, on the cast's own clock. */
  hitAt: number | null
  /** Timing edits use a hit even while the stage previews another result. */
  forPeaks?: () => Fight
  maxHp: number
  scene: ArenaScene
}

export function effectPeak(skill: SkillFile, ref: SkillEffect, fight: Fight, layer: EffectLayer & { sheet: SheetSpec }, peak: number | null, cuts: number, offsetMs = 0) {
  const { trigger } = layer
  const times = cutStarts(layer.sheet.durations)
  const fire = (item: SkillEffect) => combatEffectEvents(skill, item, fight.events, fight.frames)[0]?.event
  const start = fire(ref), hit = fight.events.find(event => event.kind === 'hit' || event.kind === 'block')
  const from = trigger === 'inherit' ? start : start && fight.events.find(event => event.castId === start.castId && event.time >= start.time && event.seq >= start.seq &&
    event.kind === trigger.kind && (trigger.kind !== 'motion' || trigger.id === event.motionId))
  const delay = layer.delayMs + (from && start ? from.time - start.time : 0)
  const picked = peak !== null && peak < layer.sheet.frameCount
  const when: SkillEffect['when'] = effectNeedsContact(skill, ref) ? 'hit' : 'always'
  const candidates = Array.from({ length: cuts }, (_, frame) => {
    if (when === 'hit' && ref.at === 'hit') return frame === skill.hitFrame ? hit?.time : undefined
    if (when === 'hit' && frame < skill.hitFrame) return undefined
    return fire({ ...ref, at: 'frame', frame, when, delayMs: undefined })?.time
  })
  const match = picked && hit && from && start ? peakMatch(candidates, start.time, hit.time + offsetMs, delay + times[peak]) : null
  const move: Partial<SkillEffect> | null = match?.frame == null || trigger !== 'inherit' ? null
    : when === 'hit' && ref.at === 'hit' ? { delayMs: match.delayMs || undefined }
    : { at: 'frame', frame: match.frame, when, delayMs: match.delayMs || undefined }
  return { hit, picked, delay, match, move } as const
}

/** A swing starts even on a miss. Align a single sheet just like the manual peak button. */
export function swingEffect(skill: SkillFile, effect: EffectFile, fight: Fight, cuts: number, peak: number | null): SkillEffect {
  const boxes = attackBoxes(skill)
  const { x, y, width, height } = (boxes.find(b => b.from <= skill.hitFrame && skill.hitFrame <= b.to) ?? boxes[0])?.box ?? skill.hitbox
  const offset = (value: number) => Math.max(-EFFECT_OFFSET, Math.min(EFFECT_OFFSET, Math.round(value)))
  const ref: SkillEffect = { effect: effect.id, at: 'frame', frame: skill.hitFrame, when: 'always', attach: 'attacker',
    offsetX: offset(x + width / 2), offsetY: offset(y + height / 2), scale: 1, flip: true }
  const layer = effectLayers(effect).find(one => !one.hidden)
  if (peak === null || layer?.style !== 'sheet' || layer.trigger !== 'inherit') return ref
  const { move } = effectPeak(skill, ref, fight.forPeaks?.() ?? fight, layer, peak, cuts)
  return { ...ref, ...move, peak: { layer: layer.id, frame: peak } }
}

/** Only a deliberate drag changes the distance to preserve on later timing edits. */
export function dragEffect(skill: SkillFile, ref: SkillEffect, at: number, durations: number[], fight: Fight, effect?: EffectFile): SkillEffect {
  if (ref.peak && fight.forPeaks) fight = fight.forPeaks()
  const moved = moveEffect(ref, at, durations, fight.hitAt, skill.hitFrame)
  if (!moved.peak || !effect) return moved
  const layer = effectLayers(effect).find(item => item.id === moved.peak?.layer)
  if (!layer || layer.style !== 'sheet' || layer.trigger !== 'inherit') return moved
  const offsetMs = effectPeak(skill, moved, fight, layer, moved.peak.frame, durations.length).match?.delta
  return { ...moved, peak: { ...moved.peak, offsetMs: offsetMs || undefined } }
}

export function stateAt(states: readonly ArenaState[], time: number): ArenaState {
  let low = 0, high = states.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (states[middle].time <= time) low = middle
    else high = middle - 1
  }
  return states[low]
}
export const clockOf = (state: ArenaState, lead: number): number => state.clock ?? -lead
/** The cast's own clock, going on after the cast has come to rest: a status lasts longer than the swing. */
export function clockPast(fight: Fight, state: ArenaState, lead: number): number {
  const last = fight.states[fight.states.length - 1].clock
  if (state.clock === undefined || state.clock !== last) return clockOf(state, lead)
  return state.clock + state.time - fight.states.find(({ clock }) => clock === last)!.time
}
/** The first moment of the fight at which the cast's own clock reads this. */
export function timeOfClock(fight: Fight, clock: number): number {
  const at = fight.states.find((state) => state.clock !== undefined && state.clock >= clock)
  if (at) return at.time
  const last = fight.states[fight.states.length - 1]
  // Past the recovery the clock rests while the cooldown and the shots go on.
  return Math.min(last.time, (fight.states.find((state) => state.clock === last.clock)?.time ?? last.time) + clock - (last.clock ?? 0))
}

/** Quarter turns clockwise on screen from the right: 1 down, 2 left, 3 up. */
export type Turn = 0 | 1 | 2 | 3
const turned = ({ x, y }: ArenaPoint, turn: Turn): ArenaPoint => [{ x, y }, { x: -y, y: x }, { x: -x, y: -y }, { x: y, y: -x }][turn]

/** The target's front edge from its middle, on the attacker's side. A box that does not turn has another edge there each way. */
function frontOf(rules: ArenaRules, turn: Turn = 0): number {
  const target = createArena({ attacker: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, durationMs: 0, obstacles: [], inputs: [],
    targets: [{ id: 'A', x: 0, y: 0, hp: 1, resistance: 0, defense: 'normal', blockPercent: 0, invincibleMs: 0 }] }).targets[0]
  return Math.max(4, ...activeHurtboxes(target, rules).map(({ box }) => rules.view === 'top' && box.turn === false ? [-box.x, -box.y, box.x + box.width, box.y + box.height][turn] : box.x + box.width))
}

/** How far this skill reaches from where the attacker stands. */
export function farthest(skill: SkillFile, enemy: boolean, durations?: number[]): number {
  const delivery = deliveryOf(skill)
  if (delivery?.kind === 'projectile') return muzzleOf(skill).x + delivery.speed * delivery.lifetimeMs / 1000 + delivery.radius
  if (delivery?.kind === 'area') return (delivery.origin ? muzzleOf(skill).x : enemy ? ENEMY_AREA : HERO_AIM) + delivery.radius
  return directReach(skill, durations)
}

/** Where the target stands so that the picked result happens. */
export function standing(skill: SkillFile, result: PreviewResult, rules: ArenaRules, enemy: boolean, durations?: number[]): number {
  const front = frontOf(rules), far = farthest(skill, enemy, durations), delivery = deliveryOf(skill)
  if (result === 'miss') return Math.round(Math.min(far, 420) + front + 30)
  if (delivery?.kind === 'projectile') return Math.round(Math.max(muzzleOf(skill).x + front + 20, Math.min(150, far * 0.6)))
  if (delivery?.kind === 'area') return Math.round(delivery.origin ? muzzleOf(skill).x : enemy ? ENEMY_AREA : HERO_AIM + Math.min(delivery.radius, 30))
  return Math.max(12, Math.round(far - 3 + front))
}

/** Where the mouse is, from the attacker's feet: on the target until the stage is pressed. Null when it does not aim. */
export function mouseOf(skill: SkillFile, view: CombatView, gap: number, enemy: boolean, pointer: ArenaPoint | null): ArenaPoint | null {
  if (enemy || skill.combat?.aim !== 'mouse' || deliveryOf(skill)?.kind !== 'projectile') return null
  return pointer ?? { x: gap, y: view === 'side' ? muzzleOf(skill).y : 0 }
}

/** 한 번 맞히기's lane: everyone stands where the scene says, and it is judged as Godot's check and the replays judge it. */
export interface Lane { scene: CombatScene; obstacle: CombatBox | null }

export function runLane(skill: SkillFile, durations: number[], rules: ArenaRules, { scene, obstacle }: Lane): Fight {
  const run = laneFight(skill, scene, durations, obstacle, 1, rules)
  if (!run) throw new Error('A lane needs a way of attacking')
  return fightOf(run.states, run.length, scene.targetHp, run.lane)
}

function fightOf(states: ArenaState[], length: number, maxHp: number, scene: ArenaScene): Fight {
  const last = states[states.length - 1], events = last.eventsV2 ?? []
  const touch = events.find(({ kind }) => kind === 'hit' || kind === 'block')
  const outcome = !touch ? 'miss' : touch.kind === 'block' ? 'block' : events.some(({ kind }) => kind === 'kill') ? 'kill' : 'hit'
  return { states, length, events, frames: last.frameEntries ?? [], outcome, hitAt: touch ? stateAt(states, touch.time).clock ?? null : null, maxHp, scene }
}

export function runFight({ skill: given, durations, view, rules, gap, result, enemy, pointer, status = null, stopLimited = false, turn = 0 }: {
  skill: SkillFile; durations: number[]; view: CombatView; rules: ArenaRules
  gap: number; result: PreviewResult
  /** An enemy aims at its target, a hero where it looks. */
  enemy: boolean
  /** The mouse, from the attacker's feet. */
  pointer: ArenaPoint | null
  /** What the hit leaves: the fight goes on until it is gone. */
  status?: SkillStatus | null
  /** The target is a boss or the hero, who stand still only so long. */
  stopLimited?: boolean
  /** Views from above: the same cast, the same edge to edge, another way. */
  turn?: Turn
}): Fight {
  // An enemy has no mouse: the game lets it aim at the hero as before.
  const skill = enemy && given.combat?.aim ? setAim(given, false) : given
  const combat = skill.combat ?? DEFAULT_COMBAT, delivery = deliveryOf(skill), lead = castLead(skill)
  const groups = [...new Set(attackBoxes(skill).map(({ group }) => group))]
  const total = (groups.length ? groups : [1]).reduce((sum, group) => sum + damageForGroup(skill, group), 0) * shotsOf(skill).count
  const at = { x: HOME, y: COMBAT_FLOOR }
  const mouse = mouseOf(skill, view, gap, enemy, pointer)
  // A ground attack of an enemy lands where the hero stood, so the hero has walked on when it misses.
  const ahead = enemy ? delivery?.kind === 'area' && result === 'miss' ? ENEMY_AREA : gap : HERO_AIM
  const from = (local: ArenaPoint): ArenaPoint => { const { x, y } = turned(local, turn); return { x: at.x + x, y: at.y + y } }
  const aim = from(mouse ?? { x: ahead, y: 0 })
  const stands = from({ x: turn ? gap - frontOf(rules) + frontOf(rules, turn) : gap, y: 0 })
  const { count, gapMs } = shotsOf(skill)
  const start = cutStarts(durations)[Math.min(skill.activeStart, durations.length)]
  const flying = delivery?.kind === 'projectile' || delivery?.kind === 'area' ? start + (count - 1) * gapMs + delivery.lifetimeMs : 0
  const castMs = Math.min(MOST_MS, lead + Math.max(castLength(skill, durations) + combat.recoveryMs, flying) + skill.staging.hitstop * Math.max(1, groups.length * count) + TAIL_MS)
  // Enough to outlast what the status takes too, or the hit would show as a kill.
  const maxHp = result === 'kill' ? Math.max(1, damageForGroup(skill, groups[0] ?? 1)) : Math.max(5, total + 1) + (status ? status.damagePerSecond * Math.ceil((castMs + status.ms) / 1000) : 0)
  const sceneOf = (durationMs: number): ArenaScene => ({ attacker: at, aim, area: turn ? { ...AREA, bottom: HOME } : AREA, durationMs, obstacles: [], inputs: singleCast(aim),
    targets: [{ id: 'A', ...stands, hp: maxHp, resistance: 0, defense: result === 'block' ? 'block' : 'normal', blockPercent: 75, invincibleMs: 0, ...(stopLimited && { stopLimited }), facing: turned({ x: gap < 0 ? 1 : -1, y: 0 }, turn) }] })
  const run = (durationMs: number): ArenaState[] => simulateArena(skill, combat, sceneOf(durationMs), durations, status ? { ...rules, status } : rules, false, true)
  let length = castMs, states = run(length)
  const lastHit = status && (states[states.length - 1].eventsV2 ?? []).findLast(({ kind }) => kind === 'hit')
  if (status && lastHit && lastHit.time + status.ms + STATUS_END_MS > length) {
    length = Math.min(MOST_MS, lastHit.time + status.ms + STATUS_END_MS)
    states = run(length)
  }
  const fight = fightOf(states, length, maxHp, sceneOf(length))
  if (result === 'hit' && fight.hitAt !== null) return fight
  // Simulate only on edit. A miss puts the target out of reach, so changing its defense alone is insufficient.
  // A shortened dash may reach the hit frame before it has covered the whole distance.
  // With a box time set, `standing` counts that itself.
  const left = delivery?.kind === 'dash' && !attackBoxes(skill).some(({ hitMs }) => hitMs !== undefined) ? combat.dashDistance * Math.max(0, 1 - (cutStarts(durations)[skill.hitFrame] - start) / combat.dashMs) : 0
  const distance = fight.hitAt === null ? standing(skill, 'hit', rules, enemy, durations) - left : gap
  let hit: Fight | undefined
  fight.forPeaks = () => hit ??= runFight({ skill, durations, view, rules, gap: distance, result: 'hit', enemy, pointer, status, stopLimited })
  return fight
}

/** Real time includes pauses that do not advance the timeline's motion clock. */
export function nextCastMs(skill: SkillFile, fight: Fight): number {
  const ready = fight.events.find(({ kind }) => kind === 'ready')
  return Math.max(skill.cooldownMs, ready?.time ?? fight.states[fight.states.length - 1].readyAt)
}

/** What a shot that reaches the attacker at this moment of the cast does. */
export function testShot(skill: SkillFile, clock: number): 'safe' | 'guard' | 'hit' {
  const inside = (key: 'safe' | 'guard'): boolean => {
    const window = skill.combat?.[key]
    return !!window && clock >= window.fromMs && clock < window.toMs
  }
  return inside('safe') ? 'safe' : inside('guard') ? 'guard' : 'hit'
}
