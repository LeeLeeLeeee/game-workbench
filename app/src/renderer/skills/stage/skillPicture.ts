import type { ArenaPoint, ArenaState, CombatEvent } from '../../../shared/arena'
import { fightMotion } from '../../../shared/motionUse'
import { warnShapes } from '../../../shared/arenaCombat'
import { effectMirrored } from '../../../shared/effectPixels'
import { castLead, castLength, deliveryOf } from '../../../shared/play/combatPrimitives'
import { COMBAT_FLOOR, DEFAULT_COMBAT, frameAt, type CombatScene, type CombatView } from '../../../shared/combat'
import type { EffectFile, EffectPalettes, SkillEffect, SkillFile } from '../../../shared/playAssets'
import { effectLayers, effectLife, withEffectLayers, type EffectLayer } from '../../../shared/playAssets'
import { feedbackFlash, feedbackShake, screenFlash, tremorAt } from '../../../shared/screenFeel'
import { weaponTipPosition } from '../../../shared/weapon'
import { previewShadow, type Art, type CharacterArt } from '../../assets/character/characterArt'
import { combatCastEnd, combatEffectEvents, combatLayerOptions, feedbackEffects, flashRgb } from '../../gym/combatPlayback'
import { sprite, type ActorSprite } from '../../gym/effectsDraw'
import { actorSprite } from '../../gym/heldWeapon'
import { drawEffect, layerSheetRect, type EffectDrawOptions } from '../../gym/playDraw'
import { readPixels } from '../../assets/sprite'
import { atShot, drawWarning, trailStamps } from '../../gym/skillExtras'
import { drawStatus, statusEffectArt, type StatusArt } from './drawStatus'
import { stateAt, testShot, type Fight } from './skillFight'

export interface Camera { width: number; height: number; floor: number; zoom: number; /** The attacker's feet, in screen px. */ home: number; origin: number }
export interface Cast {
  skill: SkillFile; durations: number[]; view: CombatView; fight: Fight
  attack: Art; idle: Art; attacker: CharacterArt
  target: CharacterArt; targetIdle: Art; reactions: CombatScene['reactions']
  weapon: Parameters<typeof actorSprite>[2]
  effects: ReadonlyMap<string, EffectFile>; sheets: ReadonlyMap<string, ImageBitmap>; palettes: EffectPalettes
}

/** Where an effect of the skill first shows, and how large its picture is. `key` is its place in the skill. */
export interface EffectSpot { key: string; name: string; x: number; y: number; box: { x: number; y: number; width: number; height: number }; scale: number; time: number }

const footOf = (event: CombatEvent): ArenaPoint => event.anchors.attacker ?? event

export function weaponAt(cast: Cast, foot: ArenaPoint, frame: number, left: boolean): ArenaPoint | null {
  const { motion, feet } = cast.attack, scale = cast.attacker.scale, { frameWidth } = motion.sheet
  return weaponTipPosition(motion.partRig, frame, { x: foot.x - frameWidth * scale / 2, y: foot.y - feet * scale, width: frameWidth, scale, flip: left }, cast.weapon, motion.hand)
}
const tipOf = (cast: Cast) => (event: CombatEvent): ArenaPoint | null => event.animFrame === null ? null : weaponAt(cast, footOf(event), event.animFrame, event.direction.x < 0)

interface Placed { key: string; ref: SkillEffect; event: CombatEvent; origin: ArenaPoint | null; index: number }
/** Every effect this cast shows: those tied to the skill, then those of its pieces. */
const castTime = ({ skill, durations }: Cast): number => Math.max(skill.cooldownMs, castLead(skill) + castLength(skill, durations) + (skill.combat ?? DEFAULT_COMBAT).recoveryMs)
function placedEffects(cast: Cast): Placed[] {
  const { skill, fight } = cast, tip = tipOf(cast)
  const own = skill.effects.flatMap((ref, index) => combatEffectEvents(skill, ref, fight.events, fight.frames, tip, time => stateAt(fight.states, time)).map(({ event, origin }) => ({ key: `effect:${index}`, ref, event, origin, index })))
  const pieces = feedbackEffects(fight.events, tip).map(({ ref, event, origin }) => ({ key: `piece:${(skill.feedbacks ?? []).findIndex(({ id }) => id === event.feedback?.id)}`, ref, event, origin, index: skill.effects.length }))
  return [...own, ...pieces]
}

export function effectSpots(cast: Cast): EffectSpot[] {
  const seen = new Set<string>()
  return placedEffects(cast).flatMap(({ key, ref, event, origin }) => {
    const effect = cast.effects.get(ref.effect)
    if (seen.has(key) || !effect || !origin) return []
    seen.add(key)
    const rects = effectLayers(effect).flatMap((layer) => layer.style === 'sheet' && !layer.hidden ? [layerSheetRect(layer, ref.scale)] : [])
    const half = 14 * ref.scale
    const left = rects.length ? Math.min(...rects.map(({ x }) => x)) : -half, top = rects.length ? Math.min(...rects.map(({ y }) => y)) : -half
    const right = rects.length ? Math.max(...rects.map(({ x, width }) => x + width)) : half, bottom = rects.length ? Math.max(...rects.map(({ y, height }) => y + height)) : half
    return [{ key, name: effect.name, x: origin.x, y: origin.y, box: { x: left, y: top, width: right - left, height: bottom - top }, scale: ref.scale, time: event.time }]
  })
}

/** Like baked_effects.gd, finish the cycle in progress when the caster becomes ready. */
export function effectForCast(effect: EffectFile): EffectFile {
  const layers = effectLayers(effect)
  const loops = (layer: EffectLayer) => layer.lasts === undefined && layer.style === 'sheet' && layer.sheet.loop
  if (!layers.some(loops)) return effect
  return withEffectLayers(effect, layers.map(layer => loops(layer) ? { ...layer, lasts: 'cast' } : layer))
}

/** When the last effect of the cast is over: one that lasts by its own numbers goes on after the fight. */
export function effectsEnd(cast: Cast): number {
  const { fight } = cast, castMs = castTime(cast)
  return Math.max(fight.length, ...placedEffects(cast).flatMap(({ ref, event, origin }) => {
    const effect = cast.effects.get(ref.effect)
    if (!effect || !(origin || (effect.version === 2 && event.anchors.attacker))) return []
    const picture = effectForCast(effect)
    if (!effectLayers(picture).some(layer => !layer.hidden && layer.lasts !== undefined)) return []
    return [event.time + effectLife(picture, combatCastEnd(event, fight.events, castMs))]
  }))
}

const statusArts = new WeakMap<ImageBitmap, StatusArt | null>()
/** A motion as drawStatus reads it; its pixels are read once. */
export function statusArt(art: Pick<Art, 'bitmap' | 'motion' | 'feet'>): StatusArt | null {
  const known = statusArts.get(art.bitmap)
  if (known !== undefined) return known
  const data = readPixels(art.bitmap), { frameWidth, frameHeight, frameCount } = art.motion.sheet
  const made = data && { display: art.motion.sheet.display, bitmap: art.bitmap, data, frameWidth, frameHeight, frameCount, feet: art.feet }
  statusArts.set(art.bitmap, made)
  return made
}

const NO_EFFECTS: Cast['effects'] = new Map()
export function drawFight(ctx: CanvasRenderingContext2D, cast: Cast, time: number, { floor, zoom, home, origin }: Camera, extra: { turn?: number; flatShadows?: boolean; gap?: { point: ArenaPoint; edge: ArenaPoint } | null; testAt: number | null; targetLeft: boolean; /** Pixel for pixel as the game draws it, without the outlines of what hits and is hit: no colors come in between. */ asGame?: boolean; /** Without the outlines, or without what the hit sets off. */ hide?: { ranges: boolean; effects: boolean } }): void {
  const { skill, durations, view, fight, attack, idle, attacker, target, sheets, palettes, weapon } = cast
  const plain = extra.hide?.effects === true, bare = extra.asGame || extra.hide?.ranges, effects = plain ? NO_EFFECTS : cast.effects
  const combat = skill.combat ?? DEFAULT_COMBAT, lead = castLead(skill), state = stateAt(fight.states, time), events = plain ? [] : fight.events.filter((event) => event.time <= state.time)
  const motionMs = durations.reduce((sum, ms) => sum + ms, 0)
  const castMs = castTime(cast)
  const shake = feedbackShake(events, state.time, skill.staging.shakeMs, skill.staging.shake)
  ctx.save()
  ctx.translate(Math.round(home + shake.x * zoom), Math.round(floor + shake.y * zoom))
  ctx.scale(zoom, zoom)
  const turn = extra.turn ?? 0, angle = turn * Math.PI / 2
  ctx.rotate(angle)
  ctx.translate(-origin, -COMBAT_FLOOR)
  ctx.imageSmoothingEnabled = false

  // The rehearsal always runs in the same coordinates. Rotate its path and boxes, keep the figures upright.
  const facingArt = (body: CharacterArt, base: Art, facing: ArenaPoint, still: boolean) => {
    const { x, y } = facing
    const vector = [facing, { x: -y, y: x }, { x: -x, y: -y }, { x: y, y: -x }][turn]
    const { motion, flip } = fightMotion(body.view, base.motion, view, vector, still)
    return { art: body.all.get(motion.name) ?? base, flip }
  }
  const upright = (x: number, y: number) => {
    if (!turn) return
    ctx.translate(x, y)
    ctx.rotate(-angle)
    ctx.translate(-x, -y)
  }
  const pose = (at: ArenaState): { actor: ActorSprite; foot: ArenaPoint; frame: number; x: number; y: number; flip: boolean; scale: number } => {
    const clock = at.clock ?? -lead, casting = clock < motionMs
    const { art, flip } = facingArt(attacker, casting ? attack : idle, at.facing ?? { x: 1, y: 0 }, !casting)
    const idleMs = art.ms.reduce((sum, ms) => sum + ms, 0)
    const { frameWidth } = art.motion.sheet, scale = attacker.scale
    return { actor: actorSprite(art.bitmap, art.motion, weapon), foot: at, frame: casting ? Math.min(art.ms.length - 1, frameAt(Math.max(0, clock), durations)) : frameAt(at.time % idleMs, art.ms),
      x: at.x - frameWidth * scale / 2, y: at.y - art.feet * scale, flip, scale }
  }
  const put = ({ actor, foot, frame, x, y, flip, scale }: ReturnType<typeof pose>, flash = { strength: 0, color: '#ffffff' }, alpha = 1): void => {
    ctx.save()
    upright(foot.x, foot.y)
    ctx.translate(Math.round(x * zoom) / zoom, Math.round(y * zoom) / zoom)
    ctx.scale(scale, scale)
    ctx.imageSmoothingEnabled = !extra.asGame && scale * zoom < 1
    sprite(ctx, actor, frame, 0, 0, flip, flash.strength, alpha, flashRgb(flash.color))
    ctx.restore()
  }
  const shadow = (x: number, y: number, of: CharacterArt): void => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
    const { rx, ry } = previewShadow(of, extra.flatShadows)
    if (extra.asGame) {
      // character_shadow.gd: whole rows of pixels.
      for (let row = 0; row < Math.floor(ry) * 2; row++) {
        const half = Math.round(rx * Math.sqrt(1 - ((row + 0.5) / ry - 1) ** 2))
        ctx.fillRect(Math.round(x) - half, Math.round(y - ry) + row, half * 2, 1)
      }
      return
    }
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, -angle, 0, Math.PI * 2)
    ctx.fill()
  }
  const at = (when: number): ArenaState => stateAt(fight.states, when)
  const sample = (when: number, targetId: string | null, shotId?: number) => {
    const old = at(when), clock = old.clock ?? -lead, frame = frameAt(Math.max(0, clock), durations)
    return { attacker: old, target: old.targets.find(({ id }) => id === targetId) ?? null, frame,
      projectile: old.shots.find(({ id }) => id === shotId), weapon: weaponAt(cast, old, frame, (old.facing?.x ?? 1) < 0) }
  }
  const trailAt = (from: number) => (age: number) => pose(at(from + age))
  const tip = tipOf(cast), placed = placedEffects(cast)
  const drawEffects = (pass: EffectDrawOptions['pass']): void => {
    for (const { ref, event, origin: base, index } of placed) {
      const effect = effects.get(ref.effect), from = base ?? (effect?.version === 2 ? event.anchors.attacker : null)
      if (!effect || !from || event.time > state.time) continue
      const layers = effect.version === 2 || ref.attach === 'weapon' ? { ...combatLayerOptions(skill, ref, event, events, sample, tip), trailAt: trailAt(event.time) } : {}
      drawEffect(ctx, effectForCast(effect), time - event.time, from, { seed: 42 + index, scale: ref.scale, targetColors: palettes.target ?? [], sheets, pass, palettes,
        facingX: event.direction.x, flip: effectMirrored(event.direction.x, ref.flip), untilEnd: fight.length - event.time, castEnd: combatCastEnd(event, fight.events, castMs), ...layers })
    }
  }
  const delivery = deliveryOf(skill), body = delivery?.bodyEffect ? effects.get(delivery.bodyEffect) : undefined
  const drawShots = (pass: EffectDrawOptions['pass']): void => {
    for (const shot of state.shots) {
      if (shot.kind === 'area' && body?.version !== 2 || !delivery) continue
      const age = state.time - shot.born
      if (!body) {
        if (pass === 'front') atShot(ctx, skill, view, shot, () => { ctx.beginPath(); ctx.arc(shot.x, shot.y, delivery.radius, 0, Math.PI * 2); ctx.fillStyle = '#d4d4d5'; ctx.fill() })
        continue
      }
      const spawn = events.find((event) => event.kind === 'spawn' && event.attackId === shot.id)
      const layers = body.version === 2 && spawn ? { ...combatLayerOptions(skill, null, spawn, events, (when, id) => sample(when, id, shot.id), tip), trailAt: trailAt(shot.born) } : {}
      atShot(ctx, skill, view, shot, () => drawEffect(ctx, body, age, shot, { seed: shot.id, scale: 1, flip: shot.vx < 0, targetColors: palettes.target ?? [], sheets,
        projectileBody: true, pass, palettes, untilEnd: delivery.lifetimeMs, ...layers }))
    }
  }

  const victim = state.targets[0]
  const reaction = victim?.reaction && target.all.get(cast.reactions[victim.reaction] ?? '')
  const { art: hurtArt, flip: victimFlip } = facingArt(target, reaction || cast.targetIdle, victim?.facing ?? { x: -1, y: 0 }, !reaction)
  shadow(state.x, state.y, attacker)
  if (victim) shadow(victim.x, victim.y, target)
  drawWarning(ctx, warnShapes(state, fight.scene, skill, durations, view), state.time)
  for (const { pose: old, alpha } of trailStamps(skill, durations, fight.states, state.time, ({ clock }) => clock)) put(pose(old), undefined, alpha)
  drawShots('behind')
  drawEffects('behind')
  if (victim) {
    const shakes = combat.tremor && !reaction && events.some((event) => event.time === victim.lastHit && event.targetId === victim.id && event.kind === 'hit')
    const x = victim.x + (shakes ? tremorAt(combat.tremor, state.time - victim.lastHit, victim.stopUntil - victim.lastHit) : 0)
    const ms = hurtArt.ms.reduce((sum, one) => sum + one, 0), clock = !reaction ? (victim.clock ?? 0) % ms : Math.min(victim.age ?? 0, ms - 1)
    const { frameWidth } = hurtArt.motion.sheet, flash = feedbackFlash(events, state.time, victim.id, skill.staging.flash, combat.flashStrength / 100, combat.flashColor)
    const flip = victimFlip !== extra.targetLeft, frame = frameAt(clock, hurtArt.ms), held = plain ? undefined : victim.status, look = held && statusArt(hurtArt)
    if (victim.hp > 0 && victim.flight?.returning) {
      ctx.save()
      const half = hurtArt.feet * target.scale / 2
      ctx.beginPath()
      ctx.arc(x, victim.y - half, half + 5, 0, Math.PI * 2)
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 5
      ctx.stroke()
      ctx.strokeStyle = '#087f9a'
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.restore()
    }
    if (held && look) {
      ctx.save()
      upright(x, victim.y)
      ctx.globalAlpha = victim.hp > 0 || victim.flight ? 1 : 0.35
      drawStatus(ctx, { art: look, frame, standing: statusArt(cast.targetIdle) ?? undefined, x, y: victim.y, flip, scale: target.scale, status: held.look, age: state.time - held.at, effect: statusEffectArt(held.look, effects, sheets, palettes), flash: { strength: flash.strength, color: flashRgb(flash.color) },
        ...(held.endedAt !== undefined && { ended: state.time - held.endedAt }) })
      ctx.restore()
    } else put({ actor: actorSprite(hurtArt.bitmap, hurtArt.motion), foot: { x, y: victim.y }, frame, x: x - frameWidth * target.scale / 2, y: victim.y - hurtArt.feet * target.scale,
      flip, scale: target.scale }, flash, victim.hp > 0 || victim.flight ? 1 : 0.35)
  }
  const test = extra.testAt === null ? null : testBall(cast, state, extra.testAt)
  put(pose(state), test?.outcome === 'hit' && test.after >= 0 && test.after < 220 ? { strength: 0.75, color: '#ff5b5b' } : feedbackFlash(events, state.time, null, 0, 0, combat.flashColor))
  drawShots('front')
  drawEffects('front')

  ctx.lineWidth = 1 / zoom
  for (const shape of bare ? [] : state.hurtShapes ?? []) {
    if (shape.kind !== 'rect') continue
    ctx.beginPath()
    shape.corners.forEach(({ x, y }, index) => { if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.closePath()
    // Dark under the dashes, so they show on any room.
    ctx.setLineDash([]); ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)'; ctx.stroke()
    ctx.setLineDash([3 / zoom, 3 / zoom]); ctx.strokeStyle = 'rgba(224, 224, 226, 0.8)'; ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(255, 179, 92, 0.24)'
  ctx.strokeStyle = 'rgba(255, 179, 92, 0.85)'
  for (const shape of bare ? [] : state.attackShapes ?? []) {
    if (shape.kind !== 'circle') continue // In the editable view the boxes are handles.
    ctx.beginPath(); ctx.arc(shape.x, shape.y, shape.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  }
  if (extra.gap && frameAt(state.clock ?? 0, durations) === skill.hitFrame && (state.clock ?? 0) < motionMs) {
    const { point, edge } = extra.gap
    ctx.strokeStyle = '#ff754d'
    ctx.lineWidth = 2 / zoom
    ctx.beginPath(); ctx.moveTo(point.x, point.y); ctx.lineTo(edge.x, edge.y); ctx.stroke()
    ctx.beginPath(); ctx.arc(point.x, point.y, 5 / zoom, 0, Math.PI * 2); ctx.stroke()
  }
  if (test && test.after < 500) {
    ctx.beginPath(); ctx.arc(test.x, test.y, 4, 0, Math.PI * 2)
    ctx.fillStyle = test.outcome === 'hit' && test.after >= 0 ? 'rgba(255, 91, 91, 0.7)' : '#ffe08a'
    ctx.fill()
  }
  ctx.restore()

  const white = screenFlash(events, state.time, skill.staging.screenFlash)
  if (white > 0) {
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = `rgba(255, 255, 255, ${white})`
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.restore()
  }
}

const TEST_SPEED = 0.16
/** 시험 탄: a shot from the front that reaches the body at this moment of the cast. */
export function testBall({ skill, attacker }: Pick<Cast, 'skill' | 'attacker'>, state: ArenaState, testAt: number): { x: number; y: number; after: number; outcome: ReturnType<typeof testShot> } {
  const after = (state.clock ?? -castLead(skill)) - testAt, outcome = testShot(skill, testAt)
  const edge = state.x + attacker.half * 0.3, y = state.y - attacker.tall * 0.55
  const way = after < 0 || outcome === 'safe' ? -1 : outcome === 'guard' ? 1 : 0
  return { x: edge + after * TEST_SPEED * way, y, after, outcome }
}
