import { idleMotion } from './motionUse'
import type { ArenaCast, ArenaMotion, ArenaRules, ArenaShape, ArenaState, ArenaVictim, CombatEvent } from './arena'
import { contactPoint, forward, place, rectangle } from './arenaGeometry'
import { attackBoxes, blocked, deliveryOf, frameAt, moveArena } from './play/combatPrimitives'
import { COMBAT_FLOOR, DEFAULT_SCENE, TOP_HURTBOX, type ArenaInput, type ArenaPoint, type ArenaScene, type CombatBox, type CombatScene, type CombatSettings, type CombatView, type SkillEffect, type SkillFile } from './play/types'
import { FEEDBACK_LABEL, motionWord, pieceLength, type DefaultRole } from './skillFeedback'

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

export function activeHurtboxes(target: ArenaVictim, rules: ArenaRules): { id: string; box: CombatBox }[] {
  const reaction = target.reaction && rules.reactions?.[target.reaction]
  const motion = reaction || rules.idle
  if (!motion?.hurtboxes) return [{ id: rules.view === 'side' ? 'default-side' : 'default-top', box: rules.view === 'side' ? rules.hurtbox : TOP_HURTBOX }]
  const duration = total(motion.durations), clock = reaction ? target.age ?? 0 : target.clock ?? 0
  const frame = frameAt(motion.loop ?? !reaction ? clock % duration : clock, motion.durations)
  return motion.hurtboxes.filter((box) => box.from <= frame && frame <= box.to)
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

export function stepCombatArena(s: ArenaState, scene: ArenaScene, skill: SkillFile, c: CombatSettings, durations: number[], input: ArenaInput, rules: ArenaRules): void {
  const d = deliveryOf(skill)!
  const time = s.time, side = rules.view === 'side', direct = d.kind === 'melee' || d.kind === 'dash'
  const motionEnd = total(durations), start = total(durations.slice(0, skill.activeStart)), end = total(durations.slice(0, skill.activeEnd + 1))
  const casts = s.casts ??= [], events = s.eventsV2 ??= []
  const pieces = skill.version === 2 ? skill.feedbacks ?? [] : []
  let pending = s.pendingFeedback ??= []
  const makeEvent = (cast: ArenaCast, kind: CombatEvent['kind'], label: string, extras: Partial<CombatEvent> = {}, target?: ArenaVictim, anchor?: string): CombatEvent => {
    const contact = extras.contact ?? null
    const attacker = point(s), projectile = !direct && cast.shot ? point(cast.shot) : null
    const ground = groundAt(skill, cast.animFrame)
    const named = Object.fromEntries(Object.keys(skill.anchors ?? {}).map((name) =>
      [name, place(attacker, groundAt(skill, cast.animFrame, name)!, cast.facing, rules.view)]))
    const floor = (anchor && named[anchor]) || (ground ? place(attacker, ground, cast.facing, rules.view) : contact ?? attacker)
    const pos = contact ?? (target ? point(target) : projectile ?? attacker)
    return { time, timeMs: time, seq: events.length + 1, frame: null, animFrame: cast.animFrame, kind, label,
      castId: cast.id, skillId: skill.id, attackerId: 'attacker', attackId: cast.id, group: null, targetId: target?.id ?? null,
      ...(target ? { target: target.id } : {}), x: pos.x, y: pos.y, view: rules.view, direction: cast.facing,
      anchors: { ...named, attacker, target: target ? point(target) : null, projectile, ground: side ? { x: floor.x, y: rules.floorY } : floor },
      contact, attackShape: null, hurtShape: null, attackShapeId: null, hurtShapeId: null, hpBefore: null, hpAfter: null, ...extras }
  }
  const record = (cast: ArenaCast, kind: CombatEvent['kind'], label: string, extras?: Partial<CombatEvent>, target?: ArenaVictim, anchor?: string): void => {
    const e = makeEvent(cast, kind, label, extras, target, anchor)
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
  const fromFront = (cast: ArenaCast, t: ArenaVictim): boolean => {
    const { shot } = cast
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
  executeFeedback(true)
  for (const t of targets) {
    t.facing ??= forward(scene.attacker.x - t.x, side ? 0 : scene.attacker.y - t.y)
    if (side) t.facing = { x: t.facing.x < 0 ? -1 : 1, y: 0 }
    else t.facing = forward(t.facing.x, t.facing.y)
    if (time === 0 || time <= t.stopUntil) continue
    t.clock = (t.clock ?? 0) + 1
    if (t.reaction) t.age = (t.age ?? 0) + 1
    if (t.hp > 0 && time >= t.stunUntil) t.reaction = undefined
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
  const advanced = last && time > last.time && time > s.stopUntil && last.clock < motionEnd + c.recoveryMs
  if (last && advanced) last.clock++
  if (last && !last.ready && !frozen && time >= last.time + skill.cooldownMs && last.clock >= motionEnd + c.recoveryMs) {
    last.ready = true
    record(last, 'ready', '다시 시전 가능')
  }
  s.aimX = input.aimX
  s.aimY = side ? s.y : input.aimY
  if (!frozen && (!last || last.ready)) {
    if (input.dx || (!side && input.dy)) {
      const movement = forward(input.dx, side ? 0 : input.dy)
      moveArena(s, movement.x * 0.075, movement.y * 0.075, 6, scene.obstacles, scene.area)
    }
    if (input.fire) {
      const direction = forward(s.aimX - s.x, side ? 0 : s.aimY - s.y, s.facing)
      const cast: ArenaCast = { id: ++s.serial, time, clock: 0, animFrame: 0, facing: direction, aim: { x: s.aimX, y: s.aimY },
        hit: false, done: false, ready: false, shot: null, contacts: {} }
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
    const entered = cast.time === time || cast.animFrame !== frame
    cast.animFrame = frame
    if (entered && cast.clock < motionEnd) {
      if (frame !== 0) (s.frameEntries ??= []).push(makeEvent(cast, 'motion', '프레임 진입'))
      for (const motion of skill.version === 2 ? skill.motionEvents ?? [] : []) if (motion.frame === frame) {
        record(cast, 'motion', motionWord(motion.id), { motionId: motion.id }, undefined, motion.anchor)
      }
    }
    if (cast.done) continue
    if (cast.clock < start) continue
    if (direct && cast.clock >= end || cast.shot && time - cast.shot.born >= d.lifetimeMs) { finish(cast); continue }
    if (!cast.shot && !direct) {
      const local = d.origin && groundAt(skill, frame, d.origin)
      const origin = local ? place(s, local, cast.facing, rules.view) : d.kind === 'area' ? cast.aim : point(s)
      const facing = forward(cast.aim.x - origin.x, side ? 0 : cast.aim.y - origin.y, cast.facing)
      cast.shot = { ...origin, id: cast.id, kind: d.kind, born: time, vx: facing.x * d.speed / 1000, vy: facing.y * d.speed / 1000, hits: {} }
      record(cast, 'spawn', d.kind === 'area' ? '장판 생성' : '투사체 생성')
    }
    const apply = (group: number, shapes: { id: string; shape: ArenaShape }[]): boolean => {
      const damage = itemDamage(damageForGroup(skill, group), rules.itemDamage)
      for (const attack of shapes) {
        for (const { t, shapes: hurtBoxes } of hurt) {
          if (t.hp <= 0) continue
          const key = `${group}:${t.id}`, last = cast.contacts[key], prior = cast.shot?.hits[t.id]
          const legacyMulti = !direct && skill.version === 1 && d.maxHits > 1
          if (last !== undefined && (!legacyMulti || (prior?.count ?? 0) >= d.maxHits || time - last < d.intervalMs)) continue
          for (const hurtBox of hurtBoxes) {
            const contact = contactPoint(attack.shape, hurtBox.shape)
            if (!contact) continue
            cast.contacts[key] = time
            if (cast.shot) cast.shot.hits[t.id] = { time, count: (prior?.count ?? 0) + 1 }
            const invincible = t.defense === 'invincible' && time < t.invincibleMs
            const block = t.defense === 'block' && fromFront(cast, t), hpBefore = t.hp
            const kind = invincible ? 'invincible' : block ? 'block' : 'hit'
            t.hp = Math.max(0, hpBefore - (invincible ? 0 : block ? Math.round(damage * (1 - t.blockPercent / 100)) : damage))
            const replaces = new Set<DefaultRole>()
            if (!invincible) for (const piece of pieces) {
              if (piece.kind !== 'effect' && (piece.trigger.kind === kind || (t.hp === 0 && piece.trigger.kind === 'kill'))) replaces.add(piece.kind)
            }
            const info = { contact, group, attackShape: attack.shape, hurtShape: hurtBox.shape, attackShapeId: attack.id, hurtShapeId: hurtBox.id,
              hpBefore, hpAfter: t.hp, damage: hpBefore - t.hp }
            record(cast, kind, `${t.id} · ${invincible ? '무적' : block ? '방어' : '명중'} −${info.damage}`, replaces.size ? { ...info, replaces: [...replaces].sort() } : info, t)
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
              t.reaction = t.hp === 0 ? 'death' : c.reaction
              t.age = 0
              const away = forward(t.x - s.x, side ? 0 : t.y - s.y, cast.facing)
              const force = skill.staging.knockback * (1 - t.resistance / 100) * (c.knockDirection === 'away' ? 1 : -1)
              t.knock = { age: 0, wall: false, delta: { x: away.x * force, y: away.y * force }, cast }
              if (t.hp === 0) record(cast, 'kill', `${t.id} · 사망`, { ...info, hpBefore: 0, damage: 0, causeSeq: events.length }, t)
            }
            if (d.kind === 'projectile' && !d.pierce) return true
            break
          }
        }
      }
      return false
    }
    if (direct) {
      const boxes = attackBoxes(skill).filter((entry) => frame >= entry.from && frame <= entry.to)
      for (const group of [...new Set(boxes.map((b) => b.group))].sort((a, b) => a - b)) {
        const shapes = boxes.filter((entry) => entry.group === group).map(({ id, box }) => ({ id, shape: rectangle(
          skill.version === 1 && !side ? { ...box, y: -box.height / 2 } : box, s, cast.facing, rules.view) }))
        s.attackShapes.push(...shapes.map(({ shape }) => shape))
        apply(group, shapes)
      }
      continue
    }
    const shot = cast.shot!
    const groups = objectHitGroups(skill, time - shot.born, d.lifetimeMs)
    const steps = time === shot.born || d.kind === 'area' ? 0 : Math.max(1, Math.ceil(Math.hypot(shot.vx, shot.vy) / 2))
    for (let i = 0; i < Math.max(1, steps); i++) {
      if (steps) { shot.x += shot.vx / steps; shot.y += shot.vy / steps }
      const shape: ArenaShape = { kind: 'circle', ...point(shot), radius: d.radius }
      if (d.kind === 'projectile' && blocked(shot.x, shot.y, d.radius, scene.obstacles, scene.area)) {
        record(cast, 'wall', '투사체 · 지형에서 소멸', { attackShape: shape, attackShapeId: String(shot.id) })
        finish(cast)
        break
      }
      if (groups.some((group) => apply(group, [{ id: String(shot.id), shape }]))) { finish(cast); break }
    }
    if (!cast.done) {
      s.shots.push(shot)
      if (groups.length) s.attackShapes.push({ kind: 'circle', ...point(shot), radius: d.radius })
    }
  }
  s.casts = casts.filter((cast) => !cast.done || cast === current)
  executeFeedback(false)
  s.readyAt = current ? Math.max(current.time + skill.cooldownMs, time + Math.max(0, s.stopUntil - time) + motionEnd + c.recoveryMs - current.clock) : time
  s.time++
}
