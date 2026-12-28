import { useMemo } from 'react'
import { ARENA_H, ARENA_W, createArena, deliveryOf, legacyArenaDelivery, simulateArena, type ArenaRules, type ArenaScene, type ArenaState, type CombatEvent } from '../../shared/arena'
import { activeHurtboxes, arenaRules, warnShapes } from '../../shared/arenaCombat'
import { rectangle } from '../../shared/arenaGeometry'
import { COMBAT_FLOOR, DEFAULT_COMBAT, frameAt, type CombatScene, type CombatView } from '../../shared/combat'
import { effectMirrored } from '../../shared/effectPixels'
import { fightMotion, idleMotion, motionDurations } from '../../shared/motionUse'
import { castLead, castLength } from '../../shared/play/combatPrimitives'
import { findSkillMotion, type PlayBundle } from '../../shared/playAssets'
import type { CharacterView, MotionView, WeaponItem } from '../../shared/types'
import { effectAttach, weaponTipPosition } from '../../shared/weapon'
import { feedbackFlash, feedbackShake } from '../../shared/screenFeel'
import { smoothSheet, useSheetBitmap } from '../assets/sprite'
import { drawGround } from '../assets/character/stagePicture'
import type { FightCamera, FightLook } from './fightCamera'
import { drawStatus } from '../skills/stage/drawStatus'
import { statusArt } from '../skills/stage/skillPicture'
import { combatCastEnd, combatEffectEvents, combatLabel, combatLayerOptions, drawCombatCross, drawCombatShapes, drawEventShapes, feedbackEffects, flashRgb, type CombatOverlay } from './combatPlayback'
import { sprite } from './effectsDraw'
import { actorSprite, useHeldWeapon } from './heldWeapon'
import { drawEffect, type EffectDrawOptions } from './playDraw'
import { atShot, drawWarning, trailStamps } from './skillExtras'
import { useBitmaps, useOwnedBitmaps } from './stageAssets'
import { useSkillStatus, useStatusEffect, type NamedStatuses } from './useSkillStatus'

export interface ArenaCast {
  bundle: PlayBundle; scene: CombatScene & { arena: ArenaScene }; attacker: CharacterView | null; target: CharacterView | null
  item?: WeaponItem | null; named?: NamedStatuses; map?: CharacterView | null; prop?: CharacterView | null; effectSheets?: ReadonlyMap<string, string>
}
export type ArenaPicture = ReturnType<typeof useArenaPicture>
export type ArenaPose = Pick<ArenaState, 'time' | 'x' | 'y' | 'aimX' | 'aimY' | 'clock' | 'castAt'> & {
  facing?: ArenaState['facing']
  targets: Pick<ArenaState['targets'][number], 'id' | 'x' | 'y'>[]
  shots: Pick<ArenaState['shots'][number], 'id' | 'x' | 'y'>[]
}
const poseFacing = (p: ArenaPose) => p.facing ?? { x: p.aimX - p.x, y: p.aimY - p.y }
const NO_SHEETS = new Map<string, string>()

/** One fight on the map: its replay by the rules, and the pictures it is drawn with. */
export function useArenaPicture(gameId: string | undefined, { bundle, scene, attacker, target, item, named, map = null, prop = null, effectSheets = NO_SHEETS }: ArenaCast, view: CombatView, exact: boolean, placementOnly = false) {
  const arena = scene.arena, skill = bundle.skill, c = skill.combat ?? DEFAULT_COMBAT
  const damage = item?.combat?.damage
  const status = useSkillStatus(gameId, skill, named), statusEffect = useStatusEffect(gameId, status)
  const rules: ArenaRules = useMemo(() => ({ ...arenaRules(view, scene, target, damage), ...(status && { status }) }), [view, scene, target, damage, status])
  const weapon = useHeldWeapon(gameId, item)
  const attack = findSkillMotion(attacker?.motions, skill.motion) ?? null
  const idle = idleMotion(attacker?.motions ?? []) ?? attack
  const victim = idleMotion(target?.motions ?? []) ?? null
  const attackImage = useSheetBitmap(attack?.sheet.image ?? null, attack?.weaponless), idleImage = useSheetBitmap(idle?.sheet.image ?? null, idle?.weaponless)
  const targetImage = useSheetBitmap(victim?.sheet.image ?? null), propImage = useSheetBitmap(prop?.motions[0]?.sheet.image ?? null)
  const variants = useMemo(() => new Map(attacker?.motions.filter(m => view === 'top' && attacker.directions && m.dir &&
    (m.of === attack?.name || m.of === idle?.name || m.name.startsWith('기준그림-'))).map(m => [m.name, m])), [attacker, attack, idle, view])
  const directionImages = useOwnedBitmaps(variants)
  const targetSheets = useMemo(() => new Map(target?.motions.map((motion) => [motion.name, motion.sheet.image])), [target])
  const targetImages = useBitmaps(targetSheets)
  const effectImages = useOwnedBitmaps(effectSheets)
  const durations = useMemo(() => attack ? motionDurations(attack) : [100], [attack])
  const replay = useMemo(() => {
    if (!placementOnly) return simulateArena(skill, c, arena, durations, rules, false, exact)
    const placement = createArena(arena)
    placement.hurtShapes = placement.targets.flatMap((t) => activeHurtboxes(t, rules).map(({ box }) =>
      rectangle(box, t, t.facing ?? { x: -1, y: 0 }, view)))
    return [placement]
  }, [skill, c, arena, durations, rules, exact, placementOnly, view])
  const scale = useMemo(() => ({ attacker: attacker?.gameScale ?? 1, target: target?.gameScale ?? 1 }), [attacker, target])
  /** Who fights can be drawn. */
  const ready = !!(attackImage || idleImage) && (arena.targets.length === 0 || !!targetImage)
  /** Nothing is still being read. */
  const complete = directionImages.size === variants.size && !!attackImage && !!idleImage && (arena.targets.length === 0 || !!targetImage && targetImages.size >= targetSheets.size) && effectImages.size >= effectSheets.size
  return useMemo(() => ({ bundle, scene, arena, attacker, target, item, map, prop, view, rules, durations, replay, weapon, attack, idle, victim, attackImage, idleImage, targetImage, propImage, targetImages, directionImages, effectImages, statusEffect, scale, ready, complete }),
    [bundle, scene, arena, attacker, target, item, map, prop, view, rules, durations, replay, weapon, attack, idle, victim, attackImage, idleImage, targetImage, propImage, targetImages, directionImages, effectImages, statusEffect, scale, ready, complete])
}

export function bodyFrame({ sheet, groundY }: MotionView, scale: number, game: boolean): { scale: number; left: number; top: number } {
  return game ? { scale, left: sheet.frameWidth * scale / 2, top: (groundY ?? sheet.frameHeight) * scale } : { scale: 0.5, left: sheet.frameWidth / 4, top: sheet.frameHeight / 2 }
}

/** From above, both are as large as in the game once either has directional sheets. The old side and single-picture previews stay. */
export const gameSized = ({ view, attacker, target }: ArenaPicture): boolean => view === 'top' && !!(attacker?.directions || target?.directions)

export function rehearsalFrame(picture: ArenaPicture, motion: MotionView, who: 'attacker' | 'target', game = false) {
  return bodyFrame(motion, picture.scale[who], game || gameSized(picture))
}

export function sampleArena<T extends { time: number }>(replay: readonly T[], time: number, duration: number): T {
  if (time >= duration) return replay.at(-1)!
  let low = 0, high = replay.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (replay[mid].time <= time) low = mid
    else high = mid - 1
  }
  return replay[low]
}

export interface ArenaMarks { ctx: CanvasRenderingContext2D; overlay: CombatOverlay; width: number; height: number }
export interface ArenaDrawOptions {
  /** The moment asked for; `state` is the one the replay has for it. */
  at: number; state: ArenaState
  /** While it is played by hand: the poses so far. */
  poses?: readonly ArenaPose[] | null
  /** Names, hit points and boxes, on their own canvas. */
  marks?: ArenaMarks | null; boxes?: boolean
  /** A saved fight's hit points are written by the screen. */
  game?: boolean
  selected?: CombatEvent | null; caseView?: boolean; rangeCheck?: boolean; inspect?: boolean
  hp?: (target: ArenaState['targets'][number], at: number) => number
}

export const arenaShake = ({ bundle: { skill } }: ArenaPicture, state: ArenaState, selected?: CombatEvent | null): { x: number; y: number } =>
  selected || !state.eventsV2 ? { x: 0, y: 0 } : feedbackShake(state.eventsV2, state.time, skill.staging.shakeMs, skill.staging.shake)

/** Clears the canvas for `camera` (the whole map without one), `scale` canvas pixels to a map pixel. */
export function openArena(ctx: CanvasRenderingContext2D, camera: { x: number; y: number } | null, shake: { x: number; y: number }, scale = 3): void {
  ctx.setTransform(scale, 0, 0, scale, -(camera?.x ?? 0) * scale, -(camera?.y ?? 0) * scale); ctx.imageSmoothingEnabled = false
  ctx.fillStyle = '#121b24'; ctx.fillRect(0, 0, ARENA_W, ARENA_H)
  ctx.translate(shake.x, shake.y)
}

/** The same for a recorded fight, whose view may go past the map: the game's room behind it, dark, its floor at the attacker's height. Without a room, false: the grid is drawn. */
export function openFight(ctx: CanvasRenderingContext2D, camera: Pick<FightCamera, 'x' | 'y' | 'width'>, { room, floor, home }: Omit<FightLook, 'extent'>, shake: { x: number; y: number }, state: ArenaState): boolean {
  const { width, height } = ctx.canvas, scale = width / camera.width, line = Math.round((floor - camera.y) * scale)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#121b24'; ctx.fillRect(0, 0, width, height)
  if (room) {
    drawGround(ctx, { width, height, floor: line, zoom: scale }, room.ground?.tile ?? 32, 0, room, home - camera.x)
    // Who stands at another height gets a short floor of their own.
    ctx.fillStyle = '#8d98a6'
    for (const { x, y } of [state, ...state.targets]) if (Math.abs(y - floor) >= 1) ctx.fillRect(Math.round((x - 18 - camera.x) * scale), Math.round((y - camera.y) * scale), Math.round(36 * scale), Math.max(2, Math.round(scale)))
  }
  ctx.setTransform(scale, 0, 0, scale, (shake.x - camera.x) * scale, (shake.y - camera.y) * scale); ctx.imageSmoothingEnabled = false
  return room !== null
}

/** The floor, its grid and what stands in the way. */
export function drawArenaGround(ctx: CanvasRenderingContext2D, { arena, map, prop, propImage }: ArenaPicture, marks?: ArenaMarks | null, boxes = false, room = false): void {
  const annotations = marks?.ctx, overlay = marks?.overlay
  const data = map?.presentation?.kind === 'map' ? map.presentation.data : null
  if (data && !room) {
    const [cols, rows] = data.size
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      ctx.globalAlpha = 0.35; ctx.fillStyle = data.terrains.find((t) => t.id === data.terrain[y]?.[x])?.color ?? '#37444b'
      ctx.fillRect(x * ARENA_W / cols, y * ARENA_H / rows, ARENA_W / cols, ARENA_H / rows)
    }
    ctx.globalAlpha = 1
  }
  ctx.strokeStyle = '#ffffff0c'; ctx.lineWidth = 0.4
  if (!room) for (let x = 0; x <= ARENA_W; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ARENA_H); ctx.stroke() }
  if (!room) for (let y = 0; y <= ARENA_H; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA_W, y); ctx.stroke() }
  for (const b of arena.obstacles) {
    ctx.fillStyle = b.kind === 'prop' ? '#584e68' : '#475460'; ctx.fillRect(b.x, b.y, b.width, b.height)
    if (b.kind === 'prop' && propImage && prop?.motions[0]) {
      ctx.save()
      smoothSheet(ctx, prop.motions[0].sheet)
      ctx.drawImage(propImage, 0, 0, propImage.width, propImage.height, b.x - 6, b.y - 15, b.width + 12, b.height + 15)
      ctx.restore()
    }
    if (boxes && annotations && overlay) {
      const start = overlay.point(b), end = overlay.point({ x: b.x + b.width, y: b.y + b.height })
      annotations.strokeStyle = '#d4d4d5'; annotations.lineWidth = 1
      annotations.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y)
      combatLabel(annotations, b.kind === 'prop' ? '소품' : '지형', start.x + 3, start.y + 13, overlay.width)
    }
  }
}

/** Everyone, what they shoot and their effects at one moment, without the floor. */
export function drawArena(ctx: CanvasRenderingContext2D, picture: ArenaPicture, { at, state, poses = null, marks = null, boxes = false, game = false, selected = null, caseView = false, rangeCheck = false, inspect = false, hp: targetHp = (t) => t.hp }: ArenaDrawOptions): void {
  const { bundle, scene, arena, attacker, target, view, durations, replay, weapon, attack, idle, victim, attackImage, idleImage, targetImage, targetImages, directionImages, effectImages } = picture
  const skill = bundle.skill, c = skill.combat ?? DEFAULT_COMBAT, d = legacyArenaDelivery(skill)
  const live = poses !== null, log = state.eventsV2
  const annotations = marks?.ctx, width = marks?.width ?? 0, height = marks?.height ?? 0
  const overlay: CombatOverlay = marks?.overlay ?? { width: 0, point: (p) => p }
  const label = (text: string, x: number, y: number, dx = 0, dy = 0): void => {
    if (!annotations) return
    const p = overlay.point({ x, y })
    combatLabel(annotations, text, p.x + dx, p.y + dy, width)
  }
  type Bounds = { left: number; right: number; top: number; bottom: number }
  const actorBounds: Bounds[] = []
  const actor = (image: ImageBitmap | null, m: MotionView | null, x: number, y: number, clock: number, flip: boolean, flash: { strength: number; color: string }, alpha = 1, frame?: number, equipped = false, held?: ArenaState['targets'][number]['status']): void => {
    if (!image || !m) return
    const px = Math.round(x), py = Math.round(y)
    const { scale: size, left: halfWidth, top: frameHeight } = rehearsalFrame(picture, m, equipped ? 'attacker' : 'target', game)
    if (annotations) {
      const start = overlay.point({ x: px - halfWidth, y: py - frameHeight + (m.paintedTop ?? 0) * size })
      const end = overlay.point({ x: px + halfWidth, y: py })
      actorBounds.push({ left: start.x, right: end.x, top: start.y, bottom: end.y })
    }
    const feet = m.groundY ?? m.sheet.frameHeight, art = held && statusArt({ bitmap: image, motion: m, feet })
    if (held && art) {
      ctx.save(); ctx.globalAlpha = alpha
      drawStatus(ctx, { art, frame: frameAt(clock, motionDurations(m)), x: px, y: py - frameHeight + feet * size, flip, scale: size, status: held.look, age: state.time - held.at, effect: picture.statusEffect && { ...picture.statusEffect, palettes },
        standing: (targetImage && victim && statusArt({ bitmap: targetImage, motion: victim, feet: victim.groundY ?? victim.sheet.frameHeight })) || undefined,
        flash: { strength: flash.strength, color: flashRgb(flash.color) }, ...(held.endedAt !== undefined && { ended: state.time - held.endedAt }) })
      ctx.restore()
      return
    }
    ctx.save(); ctx.translate(px, py); ctx.scale(size, size)
    sprite(ctx, actorSprite(image, m, equipped ? weapon : undefined), frame ?? frameAt(clock, motionDurations(m)), -halfWidth / size, -frameHeight / size, flip, flash.strength, alpha, flashRgb(flash.color))
    ctx.restore()
  }
  const palettes = { game: attacker?.gamePalette?.swatches, attacker: attacker?.paletteSwatches, target: target?.paletteSwatches }
  const poseAt = (at: number): ArenaPose => live
    ? at >= state.time || !poses.length ? state : sampleArena(poses, at, state.time)
    : sampleArena(replay, at, arena.durationMs)
  const attackDuration = durations.reduce((a, b) => a + b, 0)
  const castMs = Math.max(skill.cooldownMs, castLead(skill) + castLength(skill, durations) + c.recoveryMs)
  const castLog = live ? log ?? [] : replay.at(-1)?.eventsV2 ?? []
  const motionEnds = new Map<number, number>()
  for (const pose of live ? [...poses, state] : replay) {
    const clock = pose.clock ?? pose.time - pose.castAt
    if (clock >= 0 && clock < attackDuration) motionEnds.set(pose.castAt, pose.time)
  }
  const endOfCast = (start: number, fallback: number) => motionEnds.get(start) ?? fallback
  const weaponEndAt = (event: CombatEvent) => endOfCast(castLog.find((fact) => fact.kind === 'cast' && fact.castId === event.castId)?.time ?? poseAt(event.time).castAt, event.time)
  /** A swing keeps the skill's own times whichever way it is drawn, as the game does. */
  const cutAt = (motion: MotionView, casting: boolean, clock: number, time: number): number => {
    const own = motionDurations(motion)
    return casting ? Math.min(own.length - 1, frameAt(clock, durations)) : frameAt(time % own.reduce((a, b) => a + b, 0), own)
  }
  const attackerArt = (casting: boolean, facing: { x: number; y: number }) => {
    const base = casting ? attack : idle, image = casting ? attackImage : idleImage
    if (!base) return { motion: null, bitmap: null, flip: false }
    const { motion, flip } = fightMotion(attacker, base, view, facing, !casting)
    return { motion, flip, bitmap: motion === base ? image : directionImages.get(motion.name) ?? null }
  }
  const trail = (at: number) => {
    const pose = poseAt(at)
    const clock = pose.clock ?? pose.time - pose.castAt
    const casting = clock < attackDuration
    const { motion, bitmap, flip } = attackerArt(casting, poseFacing(pose))
    if (!motion || !bitmap) return null
    const actor = actorSprite(bitmap, motion, weapon), body = rehearsalFrame(picture, motion, 'attacker', game)
    return { actor, frame: cutAt(motion, casting, clock, pose.time),
      x: Math.round(pose.x) - body.left, y: Math.round(pose.y) - body.top,
      flip, scale: body.scale }
  }
  const tipAt = (at: number) => {
    const picture = trail(at)
    if (!picture) return null
    return weaponTipPosition(picture.actor.partRig, picture.frame, { x: picture.x, y: picture.y,
      width: picture.actor.frameWidth, scale: picture.scale, flip: picture.flip }, picture.actor.held, picture.actor.held?.hand)
  }
  const weaponAt = (event: CombatEvent) => {
    const end = weaponEndAt(event)
    if (event.time > end) return tipAt(end) ?? poseAt(end)
    const point = event.anchors.attacker
    if (!attack || !point || event.animFrame === null) return null
    const { motion, flip } = fightMotion(attacker, attack, view, event.direction, false)
    const body = rehearsalFrame(picture, motion, 'attacker', game)
    return weaponTipPosition(motion.partRig, event.animFrame, { x: Math.round(point.x) - body.left,
      y: Math.round(point.y) - body.top, width: motion.sheet.frameWidth, scale: body.scale, flip }, weapon, motion.hand)
  }
  const layerSample = (at: number, targetId: string | null, shotId?: number) => {
    const pose = poseAt(at)
    return { attacker: pose, target: pose.targets.find((victim) => victim.id === targetId) ?? null,
      projectile: pose.shots.find((shot) => shot.id === shotId), frame: frameAt(pose.clock ?? at - pose.castAt, durations), weapon: tipAt(at) }
  }
  const cues = skill.effects.map((ref) => ({ ref, entries: log ? combatEffectEvents(skill, ref, log, state.frameEntries ?? [], weaponAt, poseAt) : [] }))
  for (const { ref, event, origin } of feedbackEffects(log ?? [], weaponAt)) cues.push({ ref, entries: [{ event, origin }] })
  let missingAnchor = false
  const drawEffects = (pass: EffectDrawOptions['pass']): void => {
    for (const [i, { ref, entries }] of cues.entries()) {
      const effect = bundle.effects.find((entry) => entry.id === ref.effect)
      if (!effect) continue
      const options = { seed: 42 + i, scale: ref.scale, targetColors: palettes.target ?? [],
        sheets: effectImages, pass, palettes }
      if (log) {
        for (const { event, origin } of entries) {
          const base = origin ?? (effect.version === 2 ? event.anchors.attacker : null)
          if (!base) { missingAnchor = true; continue }
          const layers = effect.version === 2 || ref.attach === 'weapon' ? { ...combatLayerOptions(skill, ref, event, log, layerSample, weaponAt, weaponEndAt),
            trailAt: (age: number) => trail(event.time + age) } : {}
          drawEffect(ctx, effect, state.time - event.time, base, { ...options, facingX: event.direction.x, flip: effectMirrored(event.direction.x, ref.flip), untilEnd: arena.durationMs - event.time,
            castEnd: combatCastEnd(event, castLog, castMs), ...layers })
        }
      } else for (const event of state.events) {
        if (!(event.kind === 'cast' && ref.at === 'start' || (event.kind === 'hit' || event.kind === 'block') && ref.at === 'hit')) continue
        if (ref.attach === 'attacker' && event.kind !== 'cast' || (ref.attach === 'target' || ref.attach === 'contact') && !event.target) {
          missingAnchor = true
          continue
        }
        const pose = poseAt(event.time)
        const weaponEnd = endOfCast(pose.castAt, event.time)
        const facingX = (pose.facing?.x ?? pose.aimX - pose.x) < 0 ? -1 : 1
        const weaponTime = Math.min(event.time, weaponEnd)
        const anchor = ref.attach === 'weapon' ? tipAt(weaponTime) ?? poseAt(weaponTime) : event
        const base = { x: anchor.x + ref.offsetX * facingX, y: (ref.attach === 'ground' && view === 'side' ? COMBAT_FLOOR : anchor.y) + ref.offsetY }
        const weaponLayers = ref.attach === 'weapon' ? {
          layerFollows: (layer: Parameters<NonNullable<EffectDrawOptions['layerFollows']>>[0]) => effectAttach(layer.attach, ref.attach) === 'weapon',
          layerOrigin: (layer: Parameters<NonNullable<EffectDrawOptions['layerOrigin']>>[0], _trigger: unknown, age: number) => {
            if (effectAttach(layer.attach, ref.attach) !== 'weapon') return base
            const at = Math.min(event.time + age, weaponEnd)
            const point = tipAt(at) ?? poseAt(at)
            return { x: point.x + ref.offsetX * facingX, y: point.y + ref.offsetY }
          }
        } : {}
        drawEffect(ctx, effect, state.time - event.time, base,
          { ...options, facingX, flip: effectMirrored(facingX, ref.flip), untilEnd: arena.durationMs - event.time, castEnd: pose.castAt + castMs - event.time, ...weaponLayers, ...(effect.version === 2 && { trailAt: (age: number) => trail(event.time + age) }) })
      }
    }
  }
  const body = bundle.effects.find((effect) => effect.id === d.bodyEffect)
  const drawShots = (pass: EffectDrawOptions['pass']): void => {
    for (const shot of state.shots) {
      if (shot.kind === 'area') {
        if (pass === 'front' && boxes && !state.attackShapes && annotations) drawCombatShapes(annotations, [{ kind: 'circle', x: shot.x, y: shot.y, radius: d.radius }], 'attack', undefined, overlay)
        if (body?.version !== 2) continue
      }
      const age = state.time - shot.born
      if (age < 0) continue
      if (body) {
        const spawn = log?.find((event) => event.kind === 'spawn' && event.attackId === shot.id)
        const layers = body.version === 2 && spawn && log ? { ...combatLayerOptions(skill, null, spawn, log, (at, id) => layerSample(at, id, shot.id), weaponAt, weaponEndAt),
          trailAt: (age: number) => trail(shot.born + age) } : {}
        atShot(ctx, skill, view, shot, () => drawEffect(ctx, body, age, shot, { seed: shot.id, scale: 1, flip: shot.vx < 0, targetColors: palettes.target ?? [],
          sheets: effectImages, projectileBody: true, pass, palettes, untilEnd: d.lifetimeMs, ...layers }))
      } else if (pass === 'front') {
        atShot(ctx, skill, view, shot, () => {
          ctx.beginPath(); ctx.arc(shot.x, shot.y, d.radius, 0, Math.PI * 2)
          ctx.fillStyle = '#d4d4d5'; ctx.fill()
        })
      }
      if (shot.kind !== 'area' && pass === 'front' && boxes && !state.attackShapes && annotations) drawCombatShapes(annotations, [{ kind: 'circle', x: shot.x, y: shot.y, radius: d.radius }], 'attack', undefined, overlay)
    }
  }
  const checks: Record<string, string> = { A: '범위 안', B: '사거리 밖', C: '폭 밖' }
  const hpLabels: { text: string; x: number; y: number; check?: string; top?: number }[] = []
  drawWarning(ctx, warnShapes(state, arena, skill, durations, view), state.time)
  for (const { pose, alpha } of trailStamps<ArenaPose>(skill, durations, live ? poses : replay, state.time, (old) => old.clock)) {
    const old = trail(pose.time)
    if (!old) continue
    ctx.save(); ctx.translate(old.x, old.y); ctx.scale(old.scale, old.scale)
    sprite(ctx, old.actor, old.frame, 0, 0, old.flip, 0, alpha)
    ctx.restore()
  }
  drawShots('behind')
  drawEffects('behind')
  for (const t of [...state.targets].sort((a, b) => a.y - b.y)) {
    const anchor = selected?.targetId === t.id ? selected.anchors.target : null
    const { x, y } = anchor ?? t
    const base = target?.motions.find((m) => m.name === (t.reaction && scene.reactions[t.reaction])) ?? victim
    const { motion, flip } = base ? fightMotion(target, base, view, t.facing ?? { x: -1, y: 0 }, base === victim) : { motion: null, flip: false }
    const cycle = motion ? motionDurations(motion).reduce((a, b) => a + b, 0) : 100
    const clock = base !== victim ? t.age ?? 0 : (t.clock ?? state.time) % cycle
    const hp = (selected?.targetId === t.id ? selected.hpAfter : null) ?? targetHp(t, at)
    const flash = log ? feedbackFlash(log, state.time, t.id, skill.staging.flash, c.flashStrength / 100, c.flashColor) :
      { strength: state.time - t.lastHit < skill.staging.flash ? c.flashStrength / 100 : 0, color: c.flashColor }
    const firstBound = actorBounds.length
    actor(targetImages.get(motion?.name ?? '') ?? targetImage, motion, x, y, clock, flip, flash, hp ? 1 : 0.2, undefined, false, t.status)
    if (!annotations) continue
    drawCombatCross(annotations, { x, y }, '', overlay)
    if (!game || live) hpLabels.push({ text: `${t.id} · HP ${hp}`, x, y, check: rangeCheck && checks[t.id] ? `${t.id} ${checks[t.id]}` : undefined, top: t.id === 'C' ? undefined : actorBounds[firstBound]?.top ?? overlay.point({ x, y: y - 28 }).y })
  }
  const castClock = state.clock ?? state.time - state.castAt
  const casting = castClock < attackDuration
  const source = selected?.anchors.attacker ?? state
  const picturedFrame = selected?.animFrame ?? undefined
  const showAttack = casting || picturedFrame !== undefined
  const art = attackerArt(showAttack, selected?.direction ?? poseFacing(state))
  actor(art.bitmap, art.motion, source.x, source.y, 0, art.flip,
    feedbackFlash(log, state.time, null, 0, 0, c.flashColor), 1, picturedFrame ?? (art.motion ? cutAt(art.motion, casting, castClock, state.time) : undefined), true)
  if (annotations) {
    drawCombatCross(annotations, source, '', overlay)
  }
  drawShots('front')
  if (annotations && (d.kind === 'area' || d.kind === 'projectile' || live)) drawCombatCross(annotations, { x: state.aimX, y: state.aimY }, '조준점', overlay)
  drawEffects('front')
  if (!annotations) return
  const placed: { left: number; right: number; baseline: number }[] = []
  const placeLabel = (text: string, x: number, y: number, avoidBodies = false, shape = false, check = false): void => {
    annotations.save()
    annotations.font = check ? 'bold 11px Inter, sans-serif' : '11px Inter, sans-serif'
    const textWidth = annotations.measureText(text).width
    annotations.restore()
    // Keep the small inspection card's center clear for the two figures and the contact point.
    const column = caseView && shape
      ? (x < width / 2 ? 6 : width - 6 - textWidth) : check ? x - textWidth / 2 : x
    const left = Math.max(2, Math.min(column, width - 2 - textWidth))
    const right = left + textWidth
    const preferred = Math.max(13, Math.min(y, height - 3))
    const overlaps = (baseline: number) =>
      avoidBodies && actorBounds.some((other) => left < other.right + 2 && right + 2 > other.left &&
        baseline + 3 > other.top && baseline - 11 < other.bottom) ||
      placed.some((other) => Math.abs(other.baseline - baseline) < 14 &&
        left < other.right + 4 && right + 4 > other.left)
    let baseline = preferred
    for (let offset = 14; overlaps(baseline) && offset <= height; offset += 14) {
      if (preferred - offset >= 13 && !overlaps(preferred - offset)) { baseline = preferred - offset; break }
      if (preferred + offset <= height - 3 && !overlaps(preferred + offset)) { baseline = preferred + offset; break }
    }
    placed.push({ left, right, baseline })
    if (!check && (Math.abs(left - x) > 25 || Math.abs(baseline - y) > 28)) {
      annotations.save()
      annotations.beginPath()
      annotations.moveTo(x, y - 6)
      annotations.lineTo(Math.max(left, Math.min(right, x)), baseline - 5)
      annotations.strokeStyle = '#fffc'
      annotations.lineWidth = 1
      annotations.stroke()
      annotations.restore()
    }
    if (check) {
      annotations.save()
      annotations.fillStyle = '#151821e6'
      annotations.fillRect(left - 3, baseline - 12, textWidth + 6, 16)
      annotations.fillStyle = '#fff'
      annotations.font = 'bold 11px Inter, sans-serif'
      annotations.fillText(text, left, baseline)
      annotations.restore()
      return
    }
    combatLabel(annotations, text, left, baseline, width)
  }
  const attackerPoint = overlay.point(source)
  placeLabel('공격자', attackerPoint.x - (caseView ? 43 : 29), attackerPoint.y + 27)
  for (const { text, x, y, check, top } of hpLabels) {
    const anchor = overlay.point({ x, y })
    if (check) {
      placeLabel(check, anchor.x, top === undefined ? anchor.y + 22 : top - 5, false, false, true)
      continue
    }
    placeLabel(text, anchor.x + (caseView ? 3 : -12), anchor.y + 27, true)
  }
  const shapes: CombatOverlay = { ...overlay, label: (text, x, y) => placeLabel(text, x, y, false, true) }
  if (missingAnchor) combatLabel(annotations, '기준점 없는 이펙트 있음', 7, height - 7, width)
  if (!inspect) for (const event of state.events) {
    const age = state.time - event.time
    if (event.damage === undefined || age > 700) continue
    label(event.kind === 'invincible' ? '무적' : `−${event.damage}`, event.x - 6, event.y - 28 - age / 50)
  }
  if (boxes) {
    if (selected && (selected.attackShape || selected.hurtShape || selected.contact)) drawEventShapes(annotations, selected, shapes, !caseView)
    else {
      drawCombatShapes(annotations, state.hurtShapes ?? [], 'hurt', caseView ? undefined : '몸', shapes)
      drawCombatShapes(annotations, state.attackShapes ?? [], 'attack', undefined, { ...shapes, below: false })
    }
  }
  if (caseView) combatLabel(annotations, view === 'side' ? '옆보기' : '위보기', 7, 17, width)
}

let ghost: HTMLCanvasElement | null = null
/** The same moment by other values, in blue under what is drawn next. */
export function drawArenaGhost(ctx: CanvasRenderingContext2D, picture: ArenaPicture, options: ArenaDrawOptions, shake: { x: number; y: number }, camera: { x: number; y: number }, scale: number): void {
  ghost ??= document.createElement('canvas')
  const { width, height } = ctx.canvas
  if (ghost.width !== width || ghost.height !== height) { ghost.width = width; ghost.height = height }
  const layer = ghost.getContext('2d')
  if (!layer) return
  layer.setTransform(1, 0, 0, 1, 0, 0)
  layer.clearRect(0, 0, width, height)
  layer.save()
  layer.setTransform(scale, 0, 0, scale, (shake.x - camera.x) * scale, (shake.y - camera.y) * scale); layer.imageSmoothingEnabled = false
  drawArena(layer, picture, options)
  layer.restore()
  layer.save()
  layer.setTransform(1, 0, 0, 1, 0, 0)
  layer.globalCompositeOperation = 'source-atop'; layer.globalAlpha = 0.7; layer.fillStyle = PAST_COLOR
  layer.fillRect(0, 0, width, height)
  layer.restore()
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.75
  ctx.drawImage(ghost, 0, 0)
  ctx.restore()
}

/** The attacker's cut at one moment, and where its sheet lies on the map, at the size the game draws it. */
export function attackerCut({ attack, idle, durations, scale, attacker, view }: ArenaPicture, state: ArenaState) {
  const clock = state.clock ?? state.time - state.castAt, casting = clock < durations.reduce((sum, ms) => sum + ms, 0)
  const base = casting ? attack : idle
  if (!base) return null
  const { motion, flip } = fightMotion(attacker, base, view, poseFacing(state), !casting)
  const own = motionDurations(motion), cut = casting ? frameAt(clock, durations) : frameAt(state.time % own.reduce((sum, ms) => sum + ms, 0), own)
  const { left, top, scale: size } = bodyFrame(motion, scale.attacker, true), way = flip ? -1 : 1
  return { motion, cut, way, size,
    /** The middle of a sheet pixel on the map. */
    place: ([x, y]: readonly [number, number]) => ({ x: Math.round(state.x) + ((x + 0.5) * size - left) * way, y: Math.round(state.y) + (y + 0.5) * size - top }) }
}

export const PAST_COLOR = '#6db4ff', NOW_COLOR = '#ff6b7d'
