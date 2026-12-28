import { idleMotion } from './motionUse'
import type { ArenaCast, ArenaMotion, ArenaRules, ArenaShape, ArenaShot, ArenaState, ArenaVictim, CombatEvent } from './arena'
import { contactPoint, forward, place, rectangle } from './arenaGeometry'
import { attackBoxes, boxActive, blocked, castLead, castLength, deliveryOf, frameAt, moveArena, shotAngle, shotsOf } from './play/combatPrimitives'
import { COMBAT_FLOOR, DEFAULT_SCENE, TOP_HURTBOX, type ArenaInput, type ArenaPoint, type ArenaScene, type CombatBox, type CombatScene, type CombatSettings, type CombatView, type SkillEffect, type SkillFile } from './play/types'
import { FEEDBACK_LABEL, motionWord, pieceLength, type DefaultRole } from './skillFeedback'
import { STATUS_SLOW } from './status/status'
import { endStatus, paced, putStatus, statusOn, stepStatus } from './status/statusRules'

/** A cast's first shot has the cast's own number; the others are this much apart, so no two share one. */
const SHOT_IDS = 1_000_000
const point = (p: ArenaPoint): ArenaPoint => ({ x: p.x, y: p.y })
const total = (durations: number[]): number => durations.reduce((sum, ms) => sum + ms, 0)

export function laneArena(scene: CombatScene, durationMs: number, obstacle: CombatBox | null = null, facing = 1): ArenaScene {
  const y = COMBAT_FLOOR, aim = { x: facing > 0 ? Math.min(314, scene.attackerX + 120) : Math.max(6, scene.attackerX - 120), y }
  return { attacker: { x: scene.attackerX, y }, aim, durationMs,
    targets: [{ id: 'A', x: scene.targetX, y, hp: scene.targetHp, resistance: scene.resistance, defense: 'normal', blockPercent: 0, invincibleMs: 0 }],
    obstacles: [
      ...(scene.wallX < 320 ? [{ x: scene.wallX, y: 0, width: 320 - scene.wallX, height: 208, kind: 'terrain' as const }] : []),
      ...(obstacle ? [{ ...obstacle, kind: 'prop' as const }] : [])
    ], inputs: singleCast(aim) }
}

export function singleCast(aim: ArenaPoint): ArenaInput[] {
  const input = { time: 0, dx: 0, dy: 0, fire: true, aimX: aim.x, aimY: aim.y }
  return [input, { ...input, time: 1, fire: false }]
}

export function arenaRules(view: CombatView, scene: CombatScene, target?: { motions: { name: string; durations?: number[]; fps: number; sheet: { frameCount: number }; hurtboxes?: ArenaMotion['hurtboxes']; loop?: boolean }[] } | null, damage?: ArenaRules['itemDamage']): ArenaRules {
  const motions = target?.motions ?? []
  const data = (m: (typeof motions)[number] | undefined): ArenaMotion | undefined => m && ({
    durations: m.durations ?? Array.from({ length: m.sheet.frameCount }, () => Math.round(1000 / (m.fps || 10))),
    hurtboxes: m.hurtboxes, loop: m.loop
  })
  const idle = data(idleMotion(motions))
  if (idle && !idle.hurtboxes) {
    const base = motions.find((m) => m.name === '기준그림')
    idle.hurtboxes = base?.hurtboxes?.map(box => base.sheet.frameCount === 1 ? { ...box, to: idle.durations.length - 1 } : box)
  }
  return { view, hurtbox: scene.hurtbox ?? DEFAULT_SCENE.hurtbox, floorY: COMBAT_FLOOR, ...(damage && { itemDamage: damage }),
    idle,
    reactions: { light: data(motions.find((m) => m.name === scene.reactions.light)),
      heavy: data(motions.find((m) => m.name === scene.reactions.heavy)), down: data(motions.find((m) => m.name === scene.reactions.down)),
      death: data(motions.find((m) => m.name === scene.reactions.death)) } }
}

export function activeHurtboxes(target: Partial<ArenaVictim>, rules: ArenaRules): { id: string; box: CombatBox }[] {
  const reaction = target.reaction && rules.reactions?.[target.reaction]
  const motion = reaction || rules.idle
  if (!motion?.hurtboxes) return [{ id: rules.view === 'side' ? 'default-side' : 'default-top', box: rules.view === 'side' ? rules.hurtbox : TOP_HURTBOX }]
  const duration = total(motion.durations), clock = reaction ? target.age ?? 0 : target.clock ?? 0
  const frame = frameAt(motion.loop ?? !reaction ? clock % duration : clock, motion.durations)
  return motion.hurtboxes.filter((box) => box.from <= frame && frame <= box.to)
}

/** How high above the feet the middle of a standing target is, by the largest box the game hits it in. */
export function hurtMiddle(rules: ArenaRules): number {
  const area = ({ width, height }: CombatBox): number => width * height
  const [box] = activeHurtboxes({}, rules).map((entry) => entry.box).sort((a, b) => area(b) - area(a))
  return box ? -(box.y + box.height / 2) : Infinity
}

export function groundAt(skill: SkillFile, frame: number, anchor = 'ground'): ArenaPoint | null {
  const keys = skill.anchors?.[anchor]
  return keys ? keys.findLast((key) => key.frame <= frame) ?? { x: 0, y: 0 } : null
}

export function effectPosition(event: CombatEvent, ref: SkillEffect): ArenaPoint | null {
  const anchor = ref.attach === 'contact' ? event.contact : event.anchors[ref.attach]
  return anchor && place(anchor, { x: ref.offsetX, y: ref.offsetY }, event.direction, event.view)
}

export function itemDamage(amount: number, damage?: ArenaRules['itemDamage']): number {
  return damage ? Math.min(Number.MAX_VALUE, Math.max(0, Math.round(amount * damage.multiply + damage.add))) : amount
}

export const damageForGroup = (skill: SkillFile, group: number): number =>
  (skill.version === 2 ? skill.hits?.find((hit) => hit.group === group)?.damage : undefined) ?? skill.damage

export function objectHitGroups(skill: SkillFile, age: number, lifetime: number): number[] {
  return skill.version === 2 && skill.hits
    ? skill.hits.filter((hit) => age >= (hit.fromAgeMs ?? 0) && age < (hit.toAgeMs ?? lifetime))
      .map((hit) => hit.group).sort((a, b) => a - b)
    : [1]
}

export function feedbackTimeBudget(skill: SkillFile, groups: number): number {
  const pieces = skill.version === 2 ? skill.feedbacks ?? [] : []
  const pause = pieces.reduce((sum, piece) => {
    if (piece.kind !== 'hitstop') return sum
    const perContact = piece.trigger.kind === 'hit' || piece.trigger.kind === 'block' || piece.trigger.kind === 'kill'
    return sum + piece.ms * (perContact ? groups : 1)
  }, 0)
  return pause + Math.max(0, ...pieces.map((piece) => piece.delayMs + (pieceLength(piece) ?? 0)))
}

/** Where shot `index` of a cast starts and which way it goes, in the frame it leaves in. */
export function shotStart(cast: Pick<ArenaCast, 'aim' | 'facing' | 'way'>, s: ArenaPoint, skill: SkillFile, view: CombatView, frame: number, index: number): { at: ArenaPoint; way: ArenaPoint; first: ArenaPoint } {
  const d = deliveryOf(skill)!, side = view === 'side', mouse = skill.combat?.aim === 'mouse'
  const local = d.origin && groundAt(skill, frame, d.origin)
  const at = local ? place(s, local, cast.facing, view) : d.kind === 'area' ? cast.aim : point(s)
  const aimed = (): ArenaPoint => {
    const to = { x: cast.aim.x - at.x, y: side && !mouse ? 0 : cast.aim.y - at.y }
    // An aim between the body and the place shots leave from must not turn the shot back.
    if (to.x * (cast.aim.x - s.x) + to.y * (cast.aim.y - s.y) <= 0) return cast.facing
    return forward(to.x, to.y, cast.facing)
  }
  const first = cast.way ?? aimed()
  const turn = shotAngle(index, shotsOf(skill)) * Math.PI / 180 * (side && cast.facing.x < 0 ? -1 : 1)
  const way = turn ? { x: first.x * Math.cos(turn) - first.y * Math.sin(turn), y: first.x * Math.sin(turn) + first.y * Math.cos(turn) } : first
  return { at, way, first }
}

/** What the attack on show will reach, while its 예고 lasts: the boxes, the way each shot flies, or the ground it covers. */
export function warnShapes(s: ArenaState, scene: Pick<ArenaScene, 'obstacles' | 'area'>, skill: SkillFile, durations: number[], view: CombatView): ArenaShape[] {
  const cast = s.casts?.at(-1), warn = skill.combat?.warn, c = skill.combat, d = deliveryOf(skill)
  if (!cast || !warn || !c || !d || cast.clock < warn.fromMs || cast.clock >= Math.min(warn.toMs, total(durations))) return []
  const until = (frame: number): number => total(durations.slice(0, frame)), start = until(skill.activeStart)
  if (d.kind === 'melee' || d.kind === 'dash') {
    const moved = (at: number): number => d.kind === 'dash' ? c.dashDistance * Math.max(0, Math.min(1, (at - start) / c.dashMs)) : 0
    return attackBoxes(skill).map(({ from, to, box, hitMs }) => {
      const near = moved(Math.max(start, until(from))) - moved(cast.clock)
      const far = moved(Math.min(until(skill.activeEnd + 1), until(to + 1), until(from) + (hitMs ?? Infinity)) - 1) - moved(cast.clock)
      return rectangle({ ...box, x: box.x + near, width: box.width + far - near }, s, cast.facing, view)
    })
  }
  const { count, gapMs } = shotsOf(skill), reach = d.speed * d.lifetimeMs / 1000, step = Math.max(4, d.radius)
  return Array.from({ length: count }, (_, i): ArenaShape => {
    const { at, way } = shotStart(cast, s, skill, view, frameAt(start + i * gapMs, durations), i)
    if (d.kind === 'area') return { kind: 'circle', ...point(at), radius: d.radius }
    let length = 0
    while (length < reach && !blocked(at.x + way.x * length, at.y + way.y * length, d.radius, scene.obstacles, scene.area)) length += step
    return rectangle({ x: -d.radius, y: -d.radius, width: Math.min(length, reach) + d.radius * 2, height: d.radius * 2 }, at, way, 'top')
  })
}

export function stepCombatArena(s: ArenaState, scene: ArenaScene, skill: SkillFile, c: CombatSettings, durations: number[], input: ArenaInput, rules: ArenaRules): void {
  const d = deliveryOf(skill)!
  const time = s.time, side = rules.view === 'side', direct = d.kind === 'melee' || d.kind === 'dash'
  const motionEnd = castLength(skill, durations), start = total(durations.slice(0, skill.activeStart)), end = total(durations.slice(0, skill.activeEnd + 1))
  const shots = shotsOf(skill)
  const casts = s.casts ??= [], events = s.eventsV2 ??= []
  const pieces = skill.version === 2 ? skill.feedbacks ?? [] : []
  let pending = s.pendingFeedback ??= []
  const makeEvent = (cast: ArenaCast, kind: CombatEvent['kind'], label: string, extras: Partial<CombatEvent> = {}, target?: ArenaVictim, anchor?: string, from?: ArenaShot): CombatEvent => {
    const contact = extras.contact ?? null
    const shot = from ?? cast.shot
    const attacker = point(s), projectile = !direct && shot ? point(shot) : null
    const ground = groundAt(skill, cast.animFrame)
    const named = Object.fromEntries(Object.keys(skill.anchors ?? {}).map((name) =>
      [name, place(attacker, groundAt(skill, cast.animFrame, name)!, cast.facing, rules.view)]))
    const floor = (anchor && named[anchor]) || (ground ? place(attacker, ground, cast.facing, rules.view) : contact ?? attacker)
    const pos = contact ?? (target ? point(target) : projectile ?? attacker)
    return { time, timeMs: time, seq: events.length + 1, frame: null, animFrame: cast.animFrame, kind, label,
      castId: cast.id, skillId: skill.id, attackerId: 'attacker', attackId: from?.id ?? cast.id, group: null, targetId: target?.id ?? null,
      ...(target ? { target: target.id } : {}), x: pos.x, y: pos.y, view: rules.view, direction: cast.facing,
      anchors: { ...named, attacker, target: target ? point(target) : null, projectile, ground: side ? { x: floor.x, y: rules.floorY } : floor },
      contact, attackShape: null, hurtShape: null, attackShapeId: null, hurtShapeId: null, hpBefore: null, hpAfter: null, ...extras }
  }
  const record = (cast: ArenaCast, kind: CombatEvent['kind'], label: string, extras?: Partial<CombatEvent>, target?: ArenaVictim, anchor?: string, from?: ArenaShot): void => {
    const e = makeEvent(cast, kind, label, extras, target, anchor, from)
    events.push(e)
    s.events.push(e)
    for (const piece of pieces) if (piece.trigger.kind === kind && (piece.trigger.kind !== 'motion' || piece.trigger.id === e.motionId)) {
      pending.push({ at: time + piece.delayMs, source: e, piece })
    }
  }
  const finish = (cast: ArenaCast): void => {
    cast.done = true
    // A dash with no hit box only moves, so it has nobody to miss.
    if (!cast.hit && !(d.kind === 'dash' && !attackBoxes(skill).length)) record(cast, 'miss', '빗나감')
  }
  /** Whether an attack comes from the side this target looks to: a shot from where it flies in, the rest from the attacker. */
  const fromFront = (shot: ArenaShot | null, t: ArenaVictim): boolean => {
    const from = shot?.kind === 'projectile' ? { x: -shot.vx, y: -shot.vy } : { x: s.x - t.x, y: s.y - t.y }
    return from.x * t.facing!.x + (side ? 0 : from.y * t.facing!.y) >= 0
  }
  const targets = [...s.targets].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const stop = (who: CombatSettings['hitstopTarget'], ms: number, beforeClocks: boolean, target?: ArenaVictim): void => {
    const end = time + ms - (beforeClocks ? 1 : 0)
    if (who !== 'target' && ms > 0) s.stopUntil = Math.max(s.stopUntil, end)
    if (who === 'attacker' || !target || ms <= 0) return
    const previous = Math.max(time - (beforeClocks ? 1 : 0), target.stopUntil)
    target.stopUntil = Math.max(target.stopUntil, end)
    if (target.stunUntil > time) target.stunUntil += target.stopUntil - previous
  }
  const executeFeedback = (beforeClocks: boolean): void => {
    if (!pending.some((entry) => entry.at <= time)) return
    const keep: typeof pending = []
    for (const entry of pending) {
      const { at, source, piece } = entry
      if (at > time) { keep.push(entry); continue }
      if (piece.kind === 'hitstop') stop(piece.target, piece.ms, beforeClocks, targets.find((target) => target.id === source.targetId))
      const event: CombatEvent = { ...source, seq: events.length + 1, time, timeMs: time, kind: 'feedback',
        label: `${FEEDBACK_LABEL[piece.kind]} · ${piece.id}`, feedback: piece, causeSeq: source.seq,
        hpBefore: null, hpAfter: null, attackShape: null, hurtShape: null, attackShapeId: null, hurtShapeId: null }
      delete event.damage
      delete event.replaces
      delete event.motionId
      events.push(event)
      s.events.push(event)
    }
    s.pendingFeedback = pending = keep
  }
  const dropStatus = (t: ArenaVictim): void => {
    if (!statusOn(t)) return
    endStatus(t, time)
    record(t.statusCast!, 'status-end', `${t.id} · 상태 끝`, {}, t)
  }
  const kill = (t: ArenaVictim, cast: ArenaCast, causeSeq: number): void => {
    t.reaction = 'death'
    t.age = 0
    record(cast, 'kill', t.id + ' · 사망', { hpBefore: 0, hpAfter: 0, damage: 0, causeSeq }, t)
    dropStatus(t)
  }
  executeFeedback(true)
  for (const t of targets) {
    t.facing ??= forward(scene.attacker.x - t.x, side ? 0 : scene.attacker.y - t.y)
    if (side) t.facing = { x: t.facing.x < 0 ? -1 : 1, y: 0 }
    else t.facing = forward(t.facing.x, t.facing.y)
    if (t.status) {
      const cast = t.statusCast!, { damage, ends } = stepStatus(t, time)
      if (damage && t.hp > 0) {
        const hpBefore = t.hp
        t.hp = Math.max(0, hpBefore - damage)
        const info = { hpBefore, hpAfter: t.hp, damage: hpBefore - t.hp }
        record(cast, 'status-damage', `${t.id} · 상태 피해 −${info.damage}`, info, t)
        if (t.hp === 0 && !t.flight) {
          t.reaction = 'death'
          t.age = 0
          record(cast, 'kill', `${t.id} · 사망`, { hpBefore: 0, hpAfter: 0, damage: 0, causeSeq: events.length }, t)
        }
      }
      if (ends || t.hp === 0) dropStatus(t)
    }
    if (time === 0 || time <= t.stopUntil) continue
    const held = statusOn(t)
    if (paced(held)) {
      t.clock = (t.clock ?? 0) + 1
      if (t.reaction) t.age = (t.age ?? 0) + 1
    }
    if (t.hp > 0 && time >= t.stunUntil && held?.move !== 'stop') t.reaction = undefined
    // Match combat.gd's practice bodies, gravity and 1 ms clock.
    if (t.flight && c.launch) {
      const f = t.flight, v = f.velocity, { wall, hit, ms } = c.launch
      f.left--
      if (side) v.y += 0.65
      const x = t.x + v.x / 1000, y = side ? Math.min(f.floor, t.y + v.y / 1000) : t.y + v.y / 1000
      if (side && y === f.floor) {
        v.y = 0
        if (c.launch.to === 'up' || !v.x) f.left = 0
      }
      moveArena(t, x - t.x, y - t.y, 8, scene.obstacles, scene.area)
      const wallX = Math.abs(t.x - x) > 1e-7, wallY = Math.abs(t.y - y) > 1e-7
      if (wallX || wallY) {
        if (wall === 'stop') f.left = 0
        else if (wall === 'return' && (c.launch.again?.returning !== 'last' || f.primary) && (s.x !== t.x || s.y !== t.y)) {
          if (c.launch.again?.returning) f.returning = true
          const way = forward(s.x - t.x, s.y - t.y), speed = Math.hypot(v.x, v.y)
          f.velocity = { x: way.x * speed, y: way.y * speed }
        } else {
          if (wallX) v.x *= -1
          if (wallY) v.y *= -1
        }
        record(f.cast, 'wall', '벽/소품', {}, t)
      }
      if (f.returning && f.velocity.x * (s.x - t.x) + f.velocity.y * (s.y - t.y) <= 0) delete f.returning
      for (const other of targets) {
        if (f.seen.length > hit.most) break
        if (!other.hp || f.seen.includes(other.id) || other.defense === 'invincible' && time < other.invincibleMs) continue
        if ((other.x - t.x) ** 2 + (other.y - t.y) ** 2 > 256) continue
        f.seen.push(other.id)
        const before = other.hp
        other.hp = Math.max(0, before - hit.damage)
        other.hits++
        other.lastHit = time
        record(f.cast, 'hit', other.id + ' · 충돌', { hpBefore: before, hpAfter: other.hp, damage: before - other.hp }, other)
        if (hit.pass && other.resistance < 100) {
          delete other.knock
          other.flight = { velocity: { x: f.velocity.x * hit.pass / 100, y: f.velocity.y * hit.pass / 100 },
            left: ms, cast: f.cast, cause: events.length, floor: other.y, seen: f.seen,
            ...(other.flight?.primary && c.launch.again?.returning === 'last' && { primary: true }) }
        }
        if (!other.hp && !other.flight) kill(other, f.cast, events.length)
      }
      if (f.left > 0) continue
      delete t.flight
      if (!t.hp) kill(t, f.cast, f.cause)
      continue
    }
    const knock = t.knock
    if (!knock || knock.age >= c.knockMs) continue
    const ease = (p: number): number => c.knockEase === 'out' ? 1 - (1 - p) ** 3 : p
    const step = ease((knock.age + 1) / c.knockMs) - ease(knock.age / c.knockMs)
    const x = t.x + knock.delta.x * step, y = t.y + knock.delta.y * step
    moveArena(t, x - t.x, y - t.y, 8, scene.obstacles, scene.area)
    knock.age++
    if (!knock.wall && Math.hypot(t.x - x, t.y - y) > 1e-7) {
      knock.wall = true
      record(knock.cast, 'wall', '벽/소품 정지', {}, t)
    }
  }
  const last = casts.at(-1)
  const frozen = time <= s.stopUntil && s.stopUntil > 0
  const stopped = s.held?.move === 'stop'
  const advanced = last && time > last.time && time > s.stopUntil && last.clock < motionEnd + c.recoveryMs && paced(s.held)
  if (last && advanced) last.clock++
  if (last && !last.ready && !frozen && !stopped && time >= last.time + skill.cooldownMs && last.clock >= motionEnd + c.recoveryMs) {
    last.ready = true
    record(last, 'ready', '다시 시전 가능')
  }
  s.aimX = input.aimX
  s.aimY = side && !(d.kind === 'projectile' && skill.combat?.aim === 'mouse') ? s.y : input.aimY
  if (!frozen && !stopped && (!last || last.ready)) {
    if (input.dx || (!side && input.dy)) {
      const movement = forward(input.dx, side ? 0 : input.dy)
      const stride = s.held?.move === 'slow' ? 0.075 * STATUS_SLOW / 100 : 0.075
      moveArena(s, movement.x * stride, movement.y * stride, 6, scene.obstacles, scene.area)
    }
    if (input.fire) {
      const direction = forward(s.aimX - s.x, side ? 0 : s.aimY - s.y, s.facing)
      const cast: ArenaCast = { id: ++s.serial, time, clock: -castLead(skill), animFrame: 0, facing: direction, aim: { x: s.aimX, y: s.aimY },
        hit: false, done: false, ready: false, shot: null, shots: [], contacts: {} }
      if (c.launch && (input.dx || input.dy)) cast.launchKeys = forward(input.dx, input.dy)
      s.castAt = time
      s.facing = direction
      casts.push(cast)
      record(cast, 'cast', '시전')
    }
  }
  const current = casts.at(-1)
  if (current) {
    s.clock = current.clock
    if (current === last && advanced && d.kind === 'dash' && current.clock > start && current.clock <= start + c.dashMs) {
      moveArena(s, current.facing.x * c.dashDistance / c.dashMs, current.facing.y * c.dashDistance / c.dashMs, 6, scene.obstacles, scene.area)
    }
  }
  const hurt = targets.map((t) => ({ t, shapes: activeHurtboxes(t, rules).map((box) =>
    ({ id: box.id, shape: rectangle(box.box, t, t.facing!, rules.view) })) }))
  s.hurtShapes = hurt.filter(({ t }) => t.hp > 0).flatMap(({ shapes }) => shapes.map(({ shape }) => shape))
  s.attackShapes = []
  s.shots = []
  for (const cast of casts) {
    const frame = frameAt(cast.clock, durations)
    const entered = cast.clock >= 0 && (!cast.begun || cast.animFrame !== frame)
    cast.begun ||= entered
    cast.animFrame = frame
    if (entered && cast.clock < motionEnd) {
      if (frame !== 0 || castLead(skill)) (s.frameEntries ??= []).push(makeEvent(cast, 'motion', '프레임 진입'))
      for (const motion of skill.version === 2 ? skill.motionEvents ?? [] : []) if (motion.frame === frame) {
        record(cast, 'motion', motionWord(motion.id), { motionId: motion.id }, undefined, motion.anchor)
      }
    }
    if (cast.done) continue
    if (cast.clock < start) continue
    if (direct && cast.clock >= end) { finish(cast); continue }
    while (!direct && cast.shots.length < shots.count && cast.clock >= start + cast.shots.length * shots.gapMs) {
      const index = cast.shots.length
      const { at, way, first } = shotStart(cast, s, skill, rules.view, frame, index)
      cast.way = first
      cast.shot = { ...point(at), id: cast.id + index * SHOT_IDS, kind: d.kind, born: time, vx: way.x * d.speed / 1000, vy: way.y * d.speed / 1000, hits: {}, contacts: {} }
      cast.shots.push(cast.shot)
      record(cast, 'spawn', d.kind === 'area' ? '장판 생성' : '투사체 생성', undefined, undefined, undefined, cast.shot)
    }
    const apply = (group: number, shapes: { id: string; shape: ArenaShape }[], shot: ArenaShot | null = null): boolean => {
      const contacts = shot?.contacts ?? cast.contacts
      const damage = itemDamage(damageForGroup(skill, group), rules.itemDamage)
      for (const attack of shapes) {
        for (const { t, shapes: hurtBoxes } of hurt) {
          if (t.hp <= 0) continue
          const key = `${group}:${t.id}`, last = contacts[key], prior = shot?.hits[t.id]
          const legacyMulti = !direct && skill.version === 1 && d.maxHits > 1
          if (last !== undefined && (!legacyMulti || (prior?.count ?? 0) >= d.maxHits || time - last < d.intervalMs)) continue
          for (const hurtBox of hurtBoxes) {
            const contact = contactPoint(attack.shape, hurtBox.shape)
            if (!contact) continue
            contacts[key] = time
            if (shot) shot.hits[t.id] = { time, count: (prior?.count ?? 0) + 1 }
            const invincible = t.defense === 'invincible' && time < t.invincibleMs
            const block = t.defense === 'block' && fromFront(shot, t), hpBefore = t.hp
            const kind = invincible ? 'invincible' : block ? 'block' : 'hit'
            t.hp = Math.max(0, hpBefore - (invincible ? 0 : block ? Math.round(damage * (1 - t.blockPercent / 100)) : damage))
            const replaces = new Set<DefaultRole>()
            if (!invincible) for (const piece of pieces) {
              if (piece.kind !== 'effect' && (piece.trigger.kind === kind || (t.hp === 0 && piece.trigger.kind === 'kill'))) replaces.add(piece.kind)
            }
            const info = { contact, group, attackShape: attack.shape, hurtShape: hurtBox.shape, attackShapeId: attack.id, hurtShapeId: hurtBox.id,
              hpBefore, hpAfter: t.hp, damage: hpBefore - t.hp }
            record(cast, kind, `${t.id} · ${invincible ? '무적' : block ? '방어' : '명중'} −${info.damage}`, replaces.size ? { ...info, replaces: [...replaces].sort() } : info, t, undefined, shot ?? undefined)
            const contactSeq = events.length
            t.hits++
            t.lastHit = time
            if (!invincible) {
              cast.hit = true
              if (!replaces.has('hitstop')) {
                if (c.hitstopTarget !== 'attacker') t.stopUntil = Math.max(t.stopUntil, time + skill.staging.hitstop)
                if (c.hitstopTarget !== 'target') s.stopUntil = Math.max(s.stopUntil, time + skill.staging.hitstop)
              }
              const stunStart = skill.version === 2 ? Math.max(time, t.stopUntil) : t.stopUntil
              t.stunUntil = Math.max(t.stunUntil, stunStart + c.stunMs)
              if (t.hp > 0 && kind === 'hit' && rules.status) {
                t.statusCast = cast
                putStatus(t, rules.status, time)
                record(cast, 'status', `${t.id} · 상태 걸림`, {}, t, undefined, shot ?? undefined)
              }
              const launch = kind === 'hit' && t.resistance < 100 ? c.launch : undefined
              // A body that stands still keeps the cut it is in.
              if (t.hp === 0 || statusOn(t)?.move !== 'stop') {
                t.reaction = t.hp === 0 && !launch ? 'death' : c.reaction
                t.age = 0
              }
              const away = forward(t.x - s.x, side ? 0 : t.y - s.y, cast.facing)
              const force = skill.staging.knockback * (1 - t.resistance / 100) * (c.knockDirection === 'away' ? 1 : -1)
              if (launch) {
                const way = launch.to === 'up' ? { x: 0, y: -1 } : launch.to === 'keys' ? cast.launchKeys ?? away : away
                delete t.knock
                t.flight = { velocity: { x: way.x * launch.speed, y: way.y * launch.speed }, left: launch.ms,
                  cast, cause: contactSeq, floor: t.flight?.floor ?? t.y, seen: [t.id] }
                if (launch.wall === 'return' && launch.again?.returning === 'last') {
                  for (const other of targets) {
                    if (!other.flight?.primary) continue
                    delete other.flight.primary
                    delete other.flight.returning
                  }
                  t.flight.primary = true
                }
              } else t.knock = { age: 0, wall: false, delta: { x: away.x * force, y: away.y * force }, cast }
              if (t.hp === 0 && !t.flight) {
                record(cast, 'kill', `${t.id} · 사망`, { ...info, hpBefore: 0, damage: 0, causeSeq: contactSeq }, t, undefined, shot ?? undefined)
                dropStatus(t)
              }
            }
            if (d.kind === 'projectile' && !d.pierce) return true
            break
          }
        }
      }
      return false
    }
    if (direct && stopped) continue
    if (direct) {
      const boxes = attackBoxes(skill).filter((entry) => boxActive(entry, frame, cast.clock, durations))
      for (const group of [...new Set(boxes.map((b) => b.group))].sort((a, b) => a - b)) {
        const shapes = boxes.filter((entry) => entry.group === group).map(({ id, box }) => ({ id, shape: rectangle(
          skill.version === 1 && !side ? { ...box, y: -box.height / 2 } : box, s, cast.facing, rules.view) }))
        s.attackShapes.push(...shapes.map(({ shape }) => shape))
        apply(group, shapes)
      }
      continue
    }
    for (const shot of cast.shots) {
      if (shot.done) continue
      if (time - shot.born >= d.lifetimeMs) { shot.done = true; continue }
      const groups = objectHitGroups(skill, time - shot.born, d.lifetimeMs)
      const steps = time === shot.born || d.kind === 'area' ? 0 : Math.max(1, Math.ceil(Math.hypot(shot.vx, shot.vy) / 2))
      for (let i = 0; i < Math.max(1, steps) && !shot.done; i++) {
        if (steps) { shot.x += shot.vx / steps; shot.y += shot.vy / steps }
        const shape: ArenaShape = { kind: 'circle', ...point(shot), radius: d.radius }
        if (d.kind === 'projectile' && blocked(shot.x, shot.y, d.radius, scene.obstacles, scene.area)) {
          record(cast, 'wall', '투사체 · 지형에서 소멸', { attackShape: shape, attackShapeId: String(shot.id) }, undefined, undefined, shot)
          shot.done = true
          break
        }
        shot.done = groups.some((group) => apply(group, [{ id: String(shot.id), shape }], shot))
      }
      if (shot.done) continue
      s.shots.push(shot)
      if (groups.length) s.attackShapes.push({ kind: 'circle', ...point(shot), radius: d.radius })
    }
    if (cast.shots.length === shots.count && cast.shots.every((shot) => shot.done)) finish(cast)
  }
  s.casts = casts.filter((cast) => !cast.done || cast === current)
  executeFeedback(false)
  s.readyAt = current ? Math.max(current.time + skill.cooldownMs, time + Math.max(0, s.stopUntil - time) + motionEnd + c.recoveryMs - current.clock) : time
  s.time++
}
