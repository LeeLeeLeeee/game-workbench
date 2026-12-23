import { useEffect, useState } from 'react'
import type { ArenaPoint, ArenaShape, CombatEvent } from '../../shared/arena'
import { effectPosition, groundAt } from '../../shared/arenaCombat'
import { place } from '../../shared/arenaGeometry'
import { castLead } from '../../shared/play/combatPrimitives'
import { effectMirrored } from '../../shared/effectPixels'
import type { CombatView } from '../../shared/combat'
import { EFFECT_EVENTS, type EffectLayer, type SkillEffect, type SkillFile } from '../../shared/playAssets'
import type { MotionEvent } from '../../shared/play/types'
import { eventWord, motionWord, pieceAsEffectRef, pieceText } from '../../shared/skillFeedback'
import { effectAttach } from '../../shared/weapon'
import type { EffectDrawEvent, EffectDrawOptions } from './playDraw'

export function useCombatView(gameId: string | undefined): CombatView {
  const [settings, setSettings] = useState<{ gameId: string; view: CombatView } | null>(null)
  useEffect(() => {
    if (!gameId) return
    let active = true
    const load = (): void => {
      void window.wb.getSettings(gameId).then(({ settings }) => {
        if (active) setSettings({ gameId, view: settings?.view ?? 'side' })
      }, () => { if (active) setSettings(null) })
    }
    load()
    const unsubscribe = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'settings') load() })
    return () => { active = false; unsubscribe() }
  }, [gameId])
  return settings && settings.gameId === gameId ? settings.view : 'side'
}

export function combatLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, screenWidth?: number): void {
  ctx.save()
  ctx.font = screenWidth === undefined ? '6px sans-serif' : '11px Inter, sans-serif'
  ctx.lineWidth = screenWidth === undefined ? 1.3 : 2
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#171717'
  ctx.fillStyle = '#fff'
  const left = Math.max(2, Math.min(x, (screenWidth ?? 320) - 2 - ctx.measureText(text).width))
  const top = Math.max(screenWidth === undefined ? 8 : 13, y)
  ctx.strokeText(text, left, top)
  ctx.fillText(text, left, top)
  ctx.restore()
}

export interface CombatOverlay {
  point(p: ArenaPoint): ArenaPoint
  width: number
  below?: boolean
}

export function drawCombatCross(ctx: CanvasRenderingContext2D, point: ArenaPoint, label: string, overlay?: CombatOverlay): void {
  const { x, y } = overlay?.point(point) ?? point
  const radius = overlay ? 5 : 3
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = overlay ? 1 : 0.65
  ctx.beginPath()
  ctx.moveTo(x - radius, y); ctx.lineTo(x + radius, y)
  ctx.moveTo(x, y - radius); ctx.lineTo(x, y + radius)
  ctx.stroke()
  if (label) combatLabel(ctx, label, x + radius + 1, y + (overlay ? 11 : 5), overlay?.width)
}

export function drawCombatShapes(ctx: CanvasRenderingContext2D, shapes: ArenaShape[], kind: 'attack' | 'hurt', label?: string, overlay?: CombatOverlay): void {
  ctx.strokeStyle = kind === 'attack' ? '#fff' : '#d4d4d5'
  ctx.lineWidth = overlay ? 1 : 0.6
  for (const shape of shapes) {
    ctx.beginPath()
    let left: number, top: number, bottom: number
    if (shape.kind === 'circle') {
      const c = overlay?.point(shape) ?? shape
      const edge = overlay?.point({ x: shape.x + shape.radius, y: shape.y })
      const radius = edge ? edge.x - c.x : shape.radius
      ctx.arc(c.x, c.y, radius, 0, Math.PI * 2)
      left = c.x - radius; top = c.y - radius; bottom = c.y + radius
    } else {
      const corners = overlay ? shape.corners.map(overlay.point) : shape.corners
      for (const [index, point] of corners.entries()) {
        if (index === 0) ctx.moveTo(point.x, point.y)
        else ctx.lineTo(point.x, point.y)
      }
      ctx.closePath()
      left = Math.min(...corners.map((point) => point.x))
      top = Math.min(...corners.map((point) => point.y))
      bottom = Math.max(...corners.map((point) => point.y))
    }
    ctx.stroke()
    const title = label ?? (kind === 'attack' ? '공격' : '피격 범위')
    if (title) combatLabel(ctx, title, left, overlay?.below ? bottom + 13 : top - (kind === 'attack' ? 3 : 10), overlay?.width)
  }
}

export const eventName: Record<CombatEvent['kind'], string> = {
  cast: '시전', spawn: '공격 물체 생김', motion: '동작 사건', hit: '맞음', block: '막음', invincible: '무적',
  kill: '죽음', miss: '빗나감', wall: '벽에 닿음', ready: '다시 시전 가능', cooldown: '재사용 대기', feedback: '연출 조각',
  status: '상태 걸림', 'status-damage': '상태 피해', 'status-end': '상태 끝'
}

/**
 * `effects`: the skill's effects, so an effect piece is named, not shown by its ID (W66 T4-d). `motionEvents`: the skill's
 * motion events, so one named on the skill screen reads by that name (W66e review 6).
 */
export function eventTitle(event: CombatEvent, effects: readonly { id: string; name: string }[] = [], motionEvents: readonly MotionEvent[] = []): string {
  const motion = event.motionId ? motionEvents.find((item) => item.id === event.motionId) : undefined
  const name = event.kind === 'cast' ? `시전 ${event.castId}` : motion ? eventWord(motion) : event.motionId ? motionWord(event.motionId) :
    event.effectCue ? `이펙트 · ${event.effectCue.at} · ${event.effectCue.effect}` :
    event.feedback ? pieceText(event.feedback, motionEvents, (id) => effects.find((effect) => effect.id === id)?.name || undefined) : eventName[event.kind]
  return `${event.targetId ? event.targetId + ' · ' : ''}${name} · ${event.timeMs}ms`
}

export function drawEventShapes(ctx: CanvasRenderingContext2D, event: CombatEvent, overlay?: CombatOverlay, short = false): void {
  const body = short ? '몸' : `${event.targetId ?? '대상'} 피격 범위`
  if (event.hurtShape) drawCombatShapes(ctx, [event.hurtShape], 'hurt', body, overlay)
  if (event.attackShape) drawCombatShapes(ctx, [event.attackShape], 'attack', `공격 ${event.attackId} · ${event.group ?? '판정'}`, overlay && { ...overlay, below: false })
  if (event.contact) drawCombatCross(ctx, event.contact, '닿은 곳', overlay)
}

type WeaponAt = (event: CombatEvent) => ArenaPoint | null

function replayEffectPosition(event: CombatEvent, ref: SkillEffect, weaponAt?: WeaponAt): ArenaPoint | null {
  if (ref.attach !== 'weapon') return effectPosition(event, ref)
  const anchor = weaponAt?.(event) ?? event.anchors.attacker
  return anchor && place(anchor, { x: ref.offsetX, y: ref.offsetY }, event.direction, event.view)
}

export function combatEffectEvents(skill: SkillFile, ref: SkillEffect, events: CombatEvent[], frames: CombatEvent[], weaponAt?: WeaponAt) {
  const hits = events.filter((event) => event.kind === 'hit')
  // After a wait the motion's own first cut is the start, not the key.
  const starts = castLead(skill) ? frames.filter((event) => event.animFrame === 0) : events.filter((event) => event.kind === 'cast')
  const triggers = ref.at === 'hit' && !(skill.version === 1 && ref.when === 'always') ? hits :
    ref.at === 'start' ? starts :
    (ref.at === 'hit' ? skill.hitFrame : ref.frame) === 0 ? starts :
    frames.filter((event) => event.animFrame === (ref.at === 'hit' ? skill.hitFrame : ref.frame))
  return triggers.flatMap((event) => {
    const hit = ref.when === 'hit' ? hits.findLast((hit) => hit.castId === event.castId && hit.time <= event.time) : undefined
    if (ref.when === 'hit' && !hit) return []
    const withHit = hit && event !== hit ? { ...event, contact: hit.contact, targetId: hit.targetId, anchors: { ...event.anchors, target: hit.anchors.target } } : event
    return [{ event: withHit, origin: replayEffectPosition(withHit, ref, weaponAt) }]
  })
}

/**
 * The moments the scene draws the skill's attached effects (skill.effects), as rows for the event list beside the rule
 * events and feedback pieces. They copy the triggering event's time and target; HP is left out so they never read as a hit.
 */
export function attachedEffectEvents(skill: SkillFile, events: CombatEvent[], frames: CombatEvent[], effects: readonly { id: string; name: string }[] = []): CombatEvent[] {
  let seq = events.reduce((most, event) => Math.max(most, event.seq), 0)
  return skill.effects.flatMap((ref) => {
    const at = ref.at === 'hit' ? eventName.hit : ref.at === 'start' ? eventName.cast : `${ref.frame + 1}번 그림`
    // The effect's own name: an aixel effect's id is a generated string (aixel-2ohf…) nobody recognises.
    const effect = effects.find(({ id }) => id === ref.effect)?.name || ref.effect
    return combatEffectEvents(skill, ref, events, frames).map(({ event }) => ({ ...event, seq: ++seq, kind: 'feedback' as const,
      motionId: undefined, feedback: undefined, damage: undefined, label: `이펙트 ${effect}`, hpBefore: null, hpAfter: null, effectCue: { effect, at } }))
  }).sort((a, b) => a.timeMs - b.timeMs)
}

export function feedbackEffects(events: CombatEvent[], weaponAt?: WeaponAt) {
  return events.flatMap((event) => {
    const piece = event.feedback
    if (piece?.kind !== 'effect') return []
    const ref = pieceAsEffectRef(piece)
    return [{ ref, event, origin: replayEffectPosition(event, ref, weaponAt) }]
  })
}

export function feedbackFlash(events: CombatEvent[] | undefined, time: number, targetId: string | null, duration: number, strength: number, color: string) {
  const explicit = events?.findLast(({ feedback, targetId: id, time: start }) => feedback?.kind === 'flash' &&
    (feedback.target === 'attacker' ? targetId === null : targetId !== null && id === targetId) && time >= start && time < start + feedback.ms)?.feedback
  if (explicit?.kind === 'flash') return { strength: 1, color: explicit.color }
  const contact = events?.findLast((event) => event.targetId === targetId && time >= event.time && (event.kind === 'hit' || event.kind === 'block'))
  return { strength: contact && time < contact.time + duration && !contact.replaces?.includes('flash') ? strength : 0, color }
}

export function feedbackShake(events: CombatEvent[] | undefined, time: number, duration: number, amount: number, fallback: number | null = null): ArenaPoint {
  const explicit = events?.findLast(({ feedback, time: start }) => feedback?.kind === 'shake' && time >= start && time < start + feedback.ms)
  const contact = events?.findLast((event) => time >= event.time && (event.kind === 'hit' || event.kind === 'block'))
  if (explicit?.feedback?.kind === 'shake') {
    duration = explicit.feedback.ms
    amount = explicit.feedback.amount
  }
  const at = explicit?.time ?? (contact?.replaces?.includes('shake') ? null : contact?.time ?? fallback)
  const age = at === null ? -1 : time - at
  if (age < 0 || age >= duration) return { x: 0, y: 0 }
  const decay = amount * (1 - age / duration)
  return { x: Math.round(Math.sin(age * 0.43) * decay), y: Math.round(Math.cos(age * 0.31) * decay / 2) }
}

export function flashRgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16)
  return `${value >> 16},${(value >> 8) & 255},${value & 255}`
}

/** The ready event closes an authored cast-length sheet's window. */
export function combatCastEnd(event: CombatEvent, log: readonly CombatEvent[], castMs: number): number {
  const ready = log.find(fact => fact.castId === event.castId && fact.kind === 'ready')
  if (ready) return ready.time - event.time
  const cast = log.find(fact => fact.castId === event.castId && fact.kind === 'cast')
  return (cast?.time ?? event.time) + castMs - event.time
}

/** Resolve layer triggers and sampled anchors within the invocation's cast. */
export function combatLayerOptions(skill: SkillFile, ref: SkillEffect | null, invocation: CombatEvent, log: CombatEvent[],
  sampleAt: (time: number, targetId: string | null) => { attacker: ArenaPoint; target: ArenaPoint | null; frame: number; projectile?: ArenaPoint | null; weapon?: ArenaPoint | null },
  weaponAt?: WeaponAt, weaponEndAt?: (event: CombatEvent) => number): Required<Pick<EffectDrawOptions, 'events' | 'layerOrigin' | 'layerOffset' | 'layerFlip' | 'layerFollows'>> {
  const byId = new Map<number | string, CombatEvent>()
  const events: EffectDrawEvent[] = []
  for (const event of log) {
    if (event.castId !== invocation.castId || event.time < invocation.time || event.time === invocation.time && event.seq < invocation.seq) continue
    const cue = event === invocation ? invocation.feedback?.trigger : undefined
    const kind = cue?.kind ?? (event.kind === 'motion' ? 'motion' : EFFECT_EVENTS.find((kind) => kind === event.kind))
    if (!kind) continue
    const fact = event.seq === invocation.seq && event.kind === invocation.kind ? invocation : event
    byId.set(event.seq, fact)
    events.push({ id: event.seq, kind, motionId: cue?.kind === 'motion' ? cue.id : event.motionId, time: event.time - invocation.time })
  }
  const eventFor = (trigger: EffectDrawEvent | null): CombatEvent => (trigger && byId.get(trigger.id)) || invocation
  const attachFor = (layer: EffectLayer) => ref ? effectAttach(layer.attach, ref.attach) : layer.attach ?? 'projectile'
  return {
    events,
    layerFlip: (trigger) => effectMirrored(eventFor(trigger).direction.x, ref?.flip),
    layerFollows: (layer) => attachFor(layer) === 'weapon',
    layerOrigin: (layer, trigger, time) => {
      const event = eventFor(trigger)
      const attach = attachFor(layer)
      const anchor = attach === 'contact' ? event.contact : attach === 'weapon' ? weaponAt?.(event) ?? event.anchors.attacker : event.anchors[attach]
      if (!anchor) return null
      const at = invocation.time + time
      const sampleTime = attach === 'weapon' ? Math.min(at, weaponEndAt?.(event) ?? at) : at
      const sampled = attach !== 'contact' && (attach === 'weapon' ? sampleTime !== event.time : sampleTime > event.time) ? sampleAt(sampleTime, event.targetId) : null
      const ground = sampled && groundAt(skill, sampled.frame)
      const current = !sampled ? anchor : attach === 'weapon' ? sampled.weapon ?? sampled.attacker : attach === 'attacker' ? sampled.attacker : attach === 'target' ? sampled.target :
        attach === 'projectile' ? sampled.projectile ?? log.findLast((fact) => fact.castId === event.castId && fact.time <= at && fact.anchors.projectile)?.anchors.projectile :
        ground ? place(sampled.attacker, ground, event.direction, event.view) :
          event.contact ? event.anchors.ground : sampled.attacker
      const position = current ?? anchor
      return place(attach === 'ground' && event.view === 'side' ? { x: position.x, y: anchor.y } : position,
        { x: ref?.offsetX ?? 0, y: ref?.offsetY ?? 0 }, event.direction, event.view)
    },
    layerOffset: (layer, trigger) => {
      const event = eventFor(trigger)
      return place({ x: 0, y: 0 }, { x: layer.offsetX, y: layer.offsetY }, event.direction, event.view)
    }
  }
}
