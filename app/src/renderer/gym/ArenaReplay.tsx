import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { idleMotion, motionDurations } from '../../shared/motionUse'
import type { CharacterView, MotionView, StageTarget, WeaponItem } from '../../shared/types'
import { ARENA_H, ARENA_STEP, ARENA_W, createArena, deliveryOf, legacyArenaDelivery, simulateArena, stepArena, type ArenaInput, type ArenaScene, type ArenaState, type CombatEvent } from '../../shared/arena'
import { activeHurtboxes, arenaRules, warnShapes } from '../../shared/arenaCombat'
import { castLead, castLength } from '../../shared/play/combatPrimitives'
import { effectMirrored } from '../../shared/effectPixels'
import { rectangle } from '../../shared/arenaGeometry'
import { effectAttach, weaponTipPosition } from '../../shared/weapon'
import { COMBAT_FLOOR, DEFAULT_COMBAT, frameAt, type CombatCheck, type CombatScene, type CombatView } from '../../shared/combat'
import { findSkillMotion, type PlayBundle } from '../../shared/playAssets'
import type { SkillLookCapture } from '../../shared/skillAgentTools'
import { actorSprite, useHeldWeapon } from './heldWeapon'
import { useSheetBitmap } from '../assets/sprite'
import { registerStage, type PlaybackChange } from '../control/appControl'
import { Button } from '../ui'
import { Playhead, usePlayhead } from './playback'
import { useBitmaps, useOwnedBitmaps } from './stageAssets'
import { sprite } from './effectsDraw'
import { drawEffect, type EffectDrawOptions } from './playDraw'
import { atShot, drawWarning, trailStamps } from './skillExtras'
import { drawStatus } from '../skills/stage/drawStatus'
import { statusArt } from '../skills/stage/skillPicture'
import { CombatEvents, CombatHpGraph } from './ValueGraph'
import { attachedEffectEvents, combatCastEnd, combatEffectEvents, combatLabel, combatLayerOptions, drawCombatCross, drawCombatShapes, drawEventShapes, feedbackEffects, flashRgb, useCombatView, type CombatOverlay } from './combatPlayback'
import { feedbackFlash, feedbackShake } from '../../shared/screenFeel'
import { useSkillStatus, type NamedStatuses } from './useSkillStatus'

/**
 * A replay's parts for a review frame (스킬·피격 실험, V4): the view toggles (보기 줄), the picture (stage), play (읽는 줄)
 * and what happened (무대 아래 칸). Without `layout` the replay stacks them in one card as before.
 */
export interface ReplayParts { view: ReactNode; stage: ReactNode; read: ReactNode; events: ReactNode }

export interface ArenaReplayProps {
  layout?: (parts: ReplayParts) => ReactNode
  gameId?: string; bundle: PlayBundle; scene: CombatScene; attacker: CharacterView | null; target: CharacterView | null
  item?: WeaponItem | null
  /** useSkillStatus: the named statuses as edited on this screen. */
  named?: NamedStatuses
  map?: CharacterView | null; prop?: CharacterView | null; playhead: Playhead
  effectSheets?: ReadonlyMap<string, string>; control?: StageTarget | null
  /** 스킬 화면: the event lines keep no guide sentences (they are in its "?" help). */
  quiet?: boolean
  inspect?: boolean; caseView?: CombatView; placementOnly?: boolean; comparison?: CombatCheck; focus?: { time: number; event: CombatEvent | null }
  onLookFrames?: (frames: SkillLookCapture[]) => void
  /** 맵에서 싸워 보기: the event list also names the skill's attached effects where the scene draws them. */
  effectRows?: boolean
  onRecord?: (arena: ArenaScene) => void; onCell?: (x: number, y: number) => void
}
const EMPTY = new Map<string, string>()
type ArenaPose = Pick<ArenaState, 'time' | 'x' | 'y' | 'aimX' | 'clock' | 'castAt'> & {
  facing?: Pick<NonNullable<ArenaState['facing']>, 'x'>
  targets: Pick<ArenaState['targets'][number], 'id' | 'x' | 'y'>[]
  shots: Pick<ArenaState['shots'][number], 'id' | 'x' | 'y'>[]
}
export function ArenaReplay({ gameId, named, bundle, scene, attacker, target, item, map = null, prop = null, playhead, effectSheets = EMPTY, control, onRecord, onCell, inspect, caseView, placementOnly, comparison, focus, onLookFrames, quiet, layout, effectRows }: ArenaReplayProps & { scene: CombatScene & { arena: ArenaScene } }) {
  const arena = scene.arena, skill = bundle.skill, c = skill.combat ?? DEFAULT_COMBAT, d = legacyArenaDelivery(skill)
  const gameView = useCombatView(gameId)
  const view = caseView ?? gameView
  const exact = !!inspect && !!deliveryOf(skill)
  const damage = item?.combat?.damage
  const status = useSkillStatus(gameId, skill, named)
  const rules = useMemo(() => ({ ...arenaRules(view, scene, target, damage), ...(status && { status }) }), [view, scene, target, damage, status])
  const weapon = useHeldWeapon(gameId, item)
  const attack = findSkillMotion(attacker?.motions, skill.motion) ?? null
  const idle = idleMotion(attacker?.motions ?? []) ?? attack
  const victim = idleMotion(target?.motions ?? []) ?? null
  const attackImage = useSheetBitmap(attack?.sheet.image ?? null), idleImage = useSheetBitmap(idle?.sheet.image ?? null)
  const targetImage = useSheetBitmap(victim?.sheet.image ?? null), propImage = useSheetBitmap(prop?.motions[0]?.sheet.image ?? null)
  const targetSheets = useMemo(() => new Map(target?.motions.map((motion) => [motion.name, motion.sheet.image])), [target])
  const targetImages = useBitmaps(targetSheets)
  const durations = useMemo(() => attack ? motionDurations(attack) : [100], [attack])
  const replay = useMemo(() => {
    if (!placementOnly) return simulateArena(skill, c, arena, durations, rules, false, exact)
    const placement = createArena(arena)
    placement.hurtShapes = placement.targets.flatMap((t) => activeHurtboxes(t, rules).map(({ box }) =>
      rectangle(box, t, t.facing ?? { x: -1, y: 0 }, view)))
    return [placement]
  }, [skill, c, arena, durations, rules, exact, placementOnly, view])
  const paintRef = useRef<(at?: number) => boolean>(() => false)
  const captured = useRef(false)
  const canvas = useRef<HTMLCanvasElement>(null), liveState = useRef<ArenaState | null>(null)
  const overlayCanvas = useRef<HTMLCanvasElement>(null)
  const livePoses = useRef<ArenaPose[]>([])
  const keys = useRef(new Set<string>()), aim = useRef(arena.aim), inputs = useRef<ArenaInput[]>([])
  const [live, setLive] = useState(false), [, setLiveTick] = useState(0), [showBoxes, setBoxes] = useState(true)
  const boxes = showBoxes && !onLookFrames
  const effectImages = useOwnedBitmaps(effectSheets)
  const [speed, setSpeed] = useState(1), [loop, setLoop] = useState(false)
  const settings = useRef({ speed, loop }); settings.current = { speed, loop }
  const time = usePlayhead(playhead)
  const godotEvents = comparison?.godotActual?.events
  const appEvents = comparison?.appActual?.events
  const events = godotEvents ?? appEvents ?? replay.at(-1)?.eventsV2 ?? EMPTY_EVENTS
  // 맵에서 싸워 보기 names the skill's attached effects beside the feedback pieces (lava_burst beside sparks-1).
  const listed = useMemo(() => {
    const cues = effectRows ? attachedEffectEvents(skill, events, replay.at(-1)?.frameEntries ?? EMPTY_EVENTS, bundle.effects) : EMPTY_EVENTS
    return cues.length ? [...events, ...cues].sort((a, b) => a.timeMs - b.timeMs) : events
  }, [effectRows, skill, events, replay, bundle.effects])
  const camera = useMemo(() => caseView ? caseCamera(arena, godotEvents ?? EMPTY_EVENTS) : null, [arena, caseView, godotEvents])
  const [picked, setPicked] = useState<CombatEvent | null>(focus?.event ?? null)
  const selected = !live && !playhead.playing && picked?.timeMs === time && (listed.includes(picked) || appEvents?.includes(picked)) ? picked : null
  const hpEvents = selected && appEvents?.includes(selected) ? appEvents : godotEvents
  const targetHp = (t: ArenaState['targets'][number], at: number): number => {
    if (!hpEvents) return t.hp
    for (let i = hpEvents.length - 1; i >= 0; i--) {
      const event = hpEvents[i]
      if (event.targetId === t.id && event.timeMs <= at && event.hpAfter !== null) return event.hpAfter
    }
    return arena.targets.find(({ id }) => id === t.id)?.hp ?? t.hp
  }
  const state = live && liveState.current ? liveState.current : sampleArena(replay, time, arena.durationMs)
  const stop = (): void => {
    const s = liveState.current
    if (!s) return
    keys.current.clear(); setLive(false)
    const durationMs = Math.min(15000, Math.max(500, s.time))
    onRecord?.({ ...arena, inputs: inputs.current, durationMs })
    playhead.seek(0)
  }
  const stopRef = useRef(stop); stopRef.current = stop
  useEffect(() => {
    if (onLookFrames) return
    let raf = 0, last = 0, budget = 0
    playhead.describe = (t) => inspect && !playhead.playing ? String(Math.floor(t)) : String(sampleArena(replay, t, arena.durationMs).time)
    playhead.request = () => playhead.publish()
    playhead.t = Math.min(playhead.t, arena.durationMs)
    playhead.publish()
    const tick = (now: number): void => {
      const delta = last ? Math.min(80, now - last) : 0; last = now
      if (live && liveState.current) {
        budget += delta
        while (budget >= ARENA_STEP && liveState.current.time < 15000) {
          const k = keys.current, s = liveState.current
          const input: ArenaInput = { time: s.time, dx: Number(k.has('d') || k.has('ArrowRight')) - Number(k.has('a') || k.has('ArrowLeft')), dy: Number(k.has('s') || k.has('ArrowDown')) - Number(k.has('w') || k.has('ArrowUp')), fire: k.has(' '), aimX: aim.current.x, aimY: aim.current.y }
          const prev = inputs.current.at(-1)
          if (!prev || prev.dx !== input.dx || prev.dy !== input.dy || prev.fire !== input.fire || Math.hypot(prev.aimX - input.aimX, prev.aimY - input.aimY) >= 1) inputs.current.push(input)
          livePoses.current.push({ time: s.time, x: s.x, y: s.y, aimX: s.aimX, clock: s.clock, castAt: s.castAt,
            facing: s.facing && { x: s.facing.x }, targets: s.targets.map(({ id, x, y }) => ({ id, x, y })),
            shots: s.shots.map(({ id, x, y }) => ({ id, x, y })) })
          stepArena(s, arena, skill, c, durations, input, rules); budget -= ARENA_STEP
        }
        setLiveTick(liveState.current.time)
        if (liveState.current.time >= 15000) stopRef.current()
      } else if (playhead.playing) {
        playhead.t = Math.min(arena.durationMs, playhead.t + delta * settings.current.speed)
        if (playhead.t >= arena.durationMs) { if (settings.current.loop) playhead.t = 0; else playhead.playing = false }
        playhead.publish()
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); keys.current.clear(); playhead.request = () => undefined }
  }, [live, arena, skill, c, durations, playhead, rules, replay, inspect, onLookFrames])
  useEffect(() => {
    if (!focus) return
    setPicked(focus.event)
    playhead.seek(focus.time)
  }, [focus, playhead])
  useEffect(() => {
    const stage = canvas.current
    if (onLookFrames || !stage || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => paintRef.current())
    observer.observe(stage)
    return () => observer.disconnect()
  }, [onLookFrames])
  useEffect(() => {
    paintRef.current = (at = playhead.t) => {
    const state = live && liveState.current ? liveState.current : sampleArena(replay, at, arena.durationMs)
    const log = state.eventsV2
    const shake = selected || !log ? { x: 0, y: 0 } : feedbackShake(log, state.time, skill.staging.shakeMs, skill.staging.shake)
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || (!attackImage && !idleImage) || (arena.targets.length > 0 && !targetImage)) return false
    const surface = overlayCanvas.current
    const annotations = surface?.getContext('2d')
    const width = surface?.clientWidth ?? 0, height = surface?.clientHeight ?? 0
    const scale = width / (camera?.width ?? ARENA_W)
    const sy = height / (camera?.height ?? ARENA_H)
    const overlay: CombatOverlay = { width, below: true, point: ({ x, y }) => ({
      x: Math.round((x + shake.x - (camera?.x ?? 0)) * scale) + 0.5,
      y: Math.round((y + shake.y - (camera?.y ?? 0)) * sy) + 0.5
    }) }
    if (surface && annotations && width && height) {
      const pixelRatio = window.devicePixelRatio || 1
      const pixelsWide = Math.round(width * pixelRatio), pixelsHigh = Math.round(height * pixelRatio)
      if (surface.width !== pixelsWide) surface.width = pixelsWide
      if (surface.height !== pixelsHigh) surface.height = pixelsHigh
      annotations.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      annotations.clearRect(0, 0, width, height)
    }
    const label = (text: string, x: number, y: number, dx = 0, dy = 0): void => {
      if (!annotations) return
      const p = overlay.point({ x, y })
      combatLabel(annotations, text, p.x + dx, p.y + dy, width)
    }
    ctx.setTransform(3, 0, 0, 3, -(camera?.x ?? 0) * 3, -(camera?.y ?? 0) * 3); ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#121b24'; ctx.fillRect(0, 0, ARENA_W, ARENA_H)
    ctx.translate(shake.x, shake.y)
    const data = map?.presentation?.kind === 'map' ? map.presentation.data : null
    if (data) {
      const [cols, rows] = data.size
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        ctx.globalAlpha = 0.35; ctx.fillStyle = data.terrains.find((t) => t.id === data.terrain[y]?.[x])?.color ?? '#37444b'
        ctx.fillRect(x * ARENA_W / cols, y * ARENA_H / rows, ARENA_W / cols, ARENA_H / rows)
      }
      ctx.globalAlpha = 1
    }
    ctx.strokeStyle = '#ffffff0c'; ctx.lineWidth = 0.4
    for (let x = 0; x <= ARENA_W; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ARENA_H); ctx.stroke() }
    for (let y = 0; y <= ARENA_H; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA_W, y); ctx.stroke() }
    for (const b of arena.obstacles) {
      ctx.fillStyle = b.kind === 'prop' ? '#584e68' : '#475460'; ctx.fillRect(b.x, b.y, b.width, b.height)
      if (b.kind === 'prop' && propImage) ctx.drawImage(propImage, 0, 0, propImage.width, propImage.height, b.x - 6, b.y - 15, b.width + 12, b.height + 15)
      if (boxes && annotations) {
        const start = overlay.point(b), end = overlay.point({ x: b.x + b.width, y: b.y + b.height })
        annotations.strokeStyle = '#d4d4d5'; annotations.lineWidth = 1
        annotations.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y)
        label(b.kind === 'prop' ? '소품' : '지형', b.x, b.y, 3, 13)
      }
    }
    type Bounds = { left: number; right: number; top: number; bottom: number }
    const actorBounds: Bounds[] = []
    const actor = (image: ImageBitmap | null, m: MotionView | null, x: number, y: number, clock: number, flip: boolean, flash: { strength: number; color: string }, alpha = 1, frame?: number, equipped = false, held?: ArenaState['targets'][number]['status']): void => {
      if (!image || !m) return
      const px = Math.round(x), py = Math.round(y)
      const halfWidth = m.sheet.frameWidth / 4, frameHeight = m.sheet.frameHeight / 2
      if (!caseView && annotations) {
        const start = overlay.point({ x: px - halfWidth, y: py - frameHeight })
        const end = overlay.point({ x: px + halfWidth, y: py })
        actorBounds.push({ left: start.x, right: end.x, top: start.y, bottom: end.y })
      }
      const feet = m.groundY ?? m.sheet.frameHeight, art = held && statusArt({ bitmap: image, motion: m, feet })
      if (held && art) {
        ctx.save(); ctx.globalAlpha = alpha
        drawStatus(ctx, { art, frame: frameAt(clock, motionDurations(m)), x: px, y: py - (m.sheet.frameHeight - feet) / 2, flip, scale: 0.5, status: held.look, age: state.time - held.at,
          standing: (targetImage && victim && statusArt({ bitmap: targetImage, motion: victim, feet: victim.groundY ?? victim.sheet.frameHeight })) || undefined,
          flash: { strength: flash.strength, color: flashRgb(flash.color) }, ...(held.endedAt !== undefined && { ended: state.time - held.endedAt }) })
        ctx.restore()
        return
      }
      ctx.save(); ctx.translate(px, py); ctx.scale(0.5, 0.5)
      sprite(ctx, actorSprite(image, m, equipped ? weapon : undefined), frame ?? frameAt(clock, motionDurations(m)), -m.sheet.frameWidth / 2, -m.sheet.frameHeight, flip, flash.strength, alpha, flashRgb(flash.color))
      ctx.restore()
    }
    const palettes = { game: attacker?.gamePalette?.swatches, attacker: attacker?.paletteSwatches, target: target?.paletteSwatches }
    const poseAt = (at: number): ArenaPose => live
      ? at >= state.time || !livePoses.current.length ? state : sampleArena(livePoses.current, at, state.time)
      : sampleArena(replay, at, arena.durationMs)
    const attackDuration = durations.reduce((a, b) => a + b, 0)
    const castMs = Math.max(skill.cooldownMs, castLead(skill) + castLength(skill, durations) + c.recoveryMs)
    const castLog = live ? log ?? [] : replay.at(-1)?.eventsV2 ?? []
    const motionEnds = new Map<number, number>()
    for (const pose of live ? [...livePoses.current, state] : replay) {
      const clock = pose.clock ?? pose.time - pose.castAt
      if (clock >= 0 && clock < attackDuration) motionEnds.set(pose.castAt, pose.time)
    }
    const endOfCast = (start: number, fallback: number) => motionEnds.get(start) ?? fallback
    const weaponEndAt = (event: CombatEvent) => endOfCast(castLog.find((fact) => fact.kind === 'cast' && fact.castId === event.castId)?.time ?? poseAt(event.time).castAt, event.time)
    const idleDurations = idle ? motionDurations(idle) : [100]
    const idleDuration = idleDurations.reduce((a, b) => a + b, 0)
    const trail = (at: number) => {
      const pose = poseAt(at)
      const clock = pose.clock ?? pose.time - pose.castAt
      const casting = clock < attackDuration
      const motion = casting ? attack : idle, bitmap = casting ? attackImage : idleImage
      if (!motion || !bitmap) return null
      const actor = actorSprite(bitmap, motion, weapon)
      return { actor, frame: casting ? frameAt(clock, durations) : frameAt(pose.time % idleDuration, idleDurations),
        x: Math.round(pose.x) - actor.frameWidth / 4, y: Math.round(pose.y) - actor.frameHeight / 2,
        flip: (pose.facing?.x ?? pose.aimX - pose.x) < 0, scale: 0.5 }
    }
    const tipAt = (at: number) => {
      const picture = trail(at)
      if (!picture) return null
      return weaponTipPosition(picture.actor.partRig, picture.frame, { x: picture.x, y: picture.y,
        width: picture.actor.frameWidth, scale: picture.scale, flip: picture.flip })
    }
    const weaponAt = (event: CombatEvent) => {
      const end = weaponEndAt(event)
      if (event.time > end) return tipAt(end) ?? poseAt(end)
      const point = event.anchors.attacker
      if (!attack || !point || event.animFrame === null) return null
      return weaponTipPosition(attack.partRig, event.animFrame, { x: Math.round(point.x) - attack.sheet.frameWidth / 4,
        y: Math.round(point.y) - attack.sheet.frameHeight / 2, width: attack.sheet.frameWidth, scale: 0.5, flip: event.direction.x < 0 })
    }
    const layerSample = (at: number, targetId: string | null, shotId?: number) => {
      const pose = poseAt(at)
      return { attacker: pose, target: pose.targets.find((victim) => victim.id === targetId) ?? null,
        projectile: pose.shots.find((shot) => shot.id === shotId), frame: frameAt(pose.clock ?? at - pose.castAt, durations), weapon: tipAt(at) }
    }
    const cues = skill.effects.map((ref) => ({ ref, entries: log ? combatEffectEvents(skill, ref, log, state.frameEntries ?? [], weaponAt) : [] }))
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
    const hpLabels: { text: string; x: number; y: number }[] = []
    drawWarning(ctx, warnShapes(state, arena, skill, durations, view), state.time)
    for (const { pose, alpha } of trailStamps<ArenaPose>(skill, durations, live ? livePoses.current : replay, state.time, (old) => old.clock)) {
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
      const motion = target?.motions.find((m) => m.name === (t.reaction && scene.reactions[t.reaction])) ?? victim
      const cycle = motion ? motionDurations(motion).reduce((a, b) => a + b, 0) : 100
      const clock = motion !== victim ? t.age ?? 0 : (t.clock ?? state.time) % cycle
      const hp = (selected?.targetId === t.id ? selected.hpAfter : null) ?? targetHp(t, at)
      const flash = log ? feedbackFlash(log, state.time, t.id, skill.staging.flash, c.flashStrength / 100, c.flashColor) :
        { strength: state.time - t.lastHit < skill.staging.flash ? c.flashStrength / 100 : 0, color: c.flashColor }
      actor(targetImages.get(motion?.name ?? '') ?? targetImage, motion, x, y, clock, (t.facing?.x ?? -1) < 0, flash, hp ? 1 : 0.2, undefined, false, t.status)
      if (!annotations) continue
      drawCombatCross(annotations, { x, y }, '', overlay)
      hpLabels.push({ text: `${t.id} · HP ${hp}`, x, y })
    }
    const castClock = state.clock ?? state.time - state.castAt
    const casting = castClock < attackDuration
    const source = selected?.anchors.attacker ?? state
    const picturedFrame = selected?.animFrame ?? undefined
    const showAttack = casting || picturedFrame !== undefined
    actor(showAttack ? attackImage : idleImage, showAttack ? attack : idle, source.x, source.y, casting ? castClock : state.time % idleDuration,
      (selected?.direction.x ?? state.facing?.x ?? state.aimX - state.x) < 0,
      feedbackFlash(log, state.time, null, 0, 0, c.flashColor), 1, picturedFrame, true)
    if (annotations) {
      drawCombatCross(annotations, source, '', overlay)
      label('공격자', source.x, source.y, -29, 27)
    }
    drawShots('front')
    if (annotations && (d.kind === 'area' || d.kind === 'projectile' || live)) drawCombatCross(annotations, { x: state.aimX, y: state.aimY }, '조준점', overlay)
    drawEffects('front')
    if (!annotations) return true
    const placed: { left: number; right: number; baseline: number }[] = []
    for (const { text, x, y } of hpLabels) {
      if (caseView) { label(text, x, y, -12, 27); continue }
      const anchor = overlay.point({ x, y })
      annotations.save()
      annotations.font = '11px Inter, sans-serif'
      const textWidth = annotations.measureText(text).width
      annotations.restore()
      const left = Math.max(2, Math.min(anchor.x - 12, width - 2 - textWidth))
      const right = left + textWidth
      const preferred = Math.max(13, Math.min(anchor.y + 27, height - 3))
      const overlaps = (baseline: number) =>
        actorBounds.some((other) => left < other.right + 2 && right + 2 > other.left &&
          baseline + 3 > other.top && baseline - 11 < other.bottom) ||
        placed.some((other) => Math.abs(other.baseline - baseline) < 14 &&
          left < other.right + 4 && right + 4 > other.left)
      let baseline = preferred
      for (let offset = 14; overlaps(baseline) && offset <= height; offset += 14) {
        if (preferred - offset >= 13 && !overlaps(preferred - offset)) { baseline = preferred - offset; break }
        if (preferred + offset <= height - 3 && !overlaps(preferred + offset)) { baseline = preferred + offset; break }
      }
      placed.push({ left, right, baseline })
      combatLabel(annotations, text, left, baseline, width)
    }
    if (missingAnchor) combatLabel(annotations, '기준점 없는 이펙트 있음', 7, height - 7, width)
    if (!inspect) for (const event of state.events) {
      const age = state.time - event.time
      if (event.damage === undefined || age > 700) continue
      label(event.kind === 'invincible' ? '무적' : `−${event.damage}`, event.x - 6, event.y - 28 - age / 50)
    }
    if (boxes) {
      if (selected && (selected.attackShape || selected.hurtShape || selected.contact)) drawEventShapes(annotations, selected, overlay, !caseView)
      else {
        drawCombatShapes(annotations, state.hurtShapes ?? [], 'hurt', caseView ? undefined : '몸', overlay)
        drawCombatShapes(annotations, state.attackShapes ?? [], 'attack', undefined, { ...overlay, below: false })
      }
    }
    if (caseView) combatLabel(annotations, view === 'side' ? '옆보기' : '위보기', 7, 17, width)
    return true
    }
    if (!onLookFrames) { paintRef.current(); return }
    const image = canvas.current
    if (captured.current || !image || !attackImage || !idleImage ||
        (arena.targets.length > 0 && (!targetImage || targetImages.size < targetSheets.size)) ||
        effectImages.size < effectSheets.size) return
    captured.current = true
    const captures = lookSamples(replay, durations, arena.durationMs).flatMap(({ timeMs, frame }) =>
      paintRef.current(timeMs) ? [{ timeMs, frame, image: image.toDataURL('image/png') }] : [])
    onLookFrames(captures)
  })
  useEffect(() => {
    if (!control) return
    return registerStage({ target: control,
      status: () => attackImage && targetImage ? { ready: true } : { ready: false, reason: '그림 읽는 중', hard: false },
      state: () => {
        const sample = live && liveState.current ? liveState.current : sampleArena(replay, playhead.t, arena.durationMs)
        const age = sample.clock ?? sample.time - sample.castAt, casting = age < durations.reduce((a, b) => a + b, 0)
        const frame = casting ? frameAt(age, durations) : 0, intent = casting ? attack?.frameIntents?.[frame] : null
        return { target: control, showing: '맵 전투', playing: live || playhead.playing, loop, speed, timeMs: sample.time, totalMs: arena.durationMs, animFrame: frame + 1, frames: durations.length,
          phase: casting ? '시전 동작' : sample.shots.length ? '공격 진행' : '이동·대기', frozen: sample.time < sample.stopUntil, intent: intent?.intent ?? null, next: intent?.next ?? null,
          events: [...sample.targets.map((t) => `${t.id} · HP ${t.hp} · ${t.hits}회 접촉`), ...sample.events.filter((e) => sample.time - e.time < 500).map((e) => e.label)], scene: sample.events.some((e) => e.target) ? 'hit' : 'miss' }
      },
      timeline: () => ({ contactMs: replay.at(-1)?.events.find((e) => e.kind === 'hit')?.time ?? -1, hitstopMs: skill.staging.hitstop, totalMs: arena.durationMs, frames: [], effects: [] }),
      timeFor: (at) => {
        if (at.timeMs !== null) return Math.max(0, Math.min(arena.durationMs, at.timeMs))
        if (at.animFrame !== null) return at.animFrame >= 1 && at.animFrame <= durations.length ? durations.slice(0, at.animFrame - 1).reduce((a, b) => a + b, 0) : '프레임 범위 밖'
        if (at.moment === 'start') return 0
        if (at.moment === 'end') return arena.durationMs
        const contact = replay.at(-1)?.events.find((e) => e.target)?.time
        if (!at.moment) return playhead.t
        if (contact === undefined) return '이 기록에 접촉 없음'
        if (at.moment === 'before-contact') return Math.max(0, contact - ARENA_STEP)
        return Math.min(arena.durationMs, contact + (at.moment === 'after-hitstop' ? skill.staging.hitstop + 80 : 0))
      },
      apply: (change: PlaybackChange) => { if (change.speed !== null) setSpeed(change.speed); if (change.loop !== null) setLoop(change.loop); if (change.action === 'play') playhead.play(playhead.t >= arena.durationMs ? 0 : playhead.t); if (change.action === 'pause') playhead.seek(playhead.t) },
      applied: (change) => (change.loop === null || settings.current.loop === change.loop) && (change.speed === null || settings.current.speed === change.speed), reveal: () => canvas.current?.scrollIntoView({ block: 'nearest' }),
      seek: (t) => playhead.seek(t), paint: () => paintRef.current(),
      png: () => {
        const stage = canvas.current, overlay = overlayCanvas.current
        if (!stage) return null
        const frame = document.createElement('canvas')
        frame.width = stage.width; frame.height = stage.height
        const ctx = frame.getContext('2d')
        if (!ctx) return null
        ctx.drawImage(stage, 0, 0)
        if (overlay?.width && overlay.height) ctx.drawImage(overlay, 0, 0, stage.width, stage.height)
        return frame.toDataURL('image/png').split(',')[1] ?? null
      }
    })
  }, [control, attackImage, targetImage, attack, live, playhead, arena.durationMs, durations, replay, skill.staging.hitstop, loop, speed])
  if (onLookFrames) return <canvas hidden ref={canvas} width={ARENA_W * 3} height={ARENA_H * 3} />
  if (layout) {
    // 스킬·피격 실험 (V4): the frame lays the parts out; the play line's sentence is in its "?" help.
    return layout({
      view: <label className="fx-check"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} />공격·피격 범위 보기</label>,
      stage: <section className="combat-replay arena-replay" aria-label={caseView ? '스킬 판정 재생' : '맵 전투 재생'}><div className="combat-stage"><div className="arena-stage-paint" style={{ '--arena-ratio': (camera?.width ?? ARENA_W) / (camera?.height ?? ARENA_H) } as CSSProperties}><canvas ref={canvas} width={(camera?.width ?? ARENA_W) * 3} height={(camera?.height ?? ARENA_H) * 3} tabIndex={placementOnly ? undefined : 0} aria-label={caseView ? '스킬 판정 화면' : '맵 전투 화면'} onKeyDown={(e) => { if (!live) return; if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd'].includes(e.key)) { e.preventDefault(); keys.current.add(e.key) } }} onKeyUp={(e) => keys.current.delete(e.key)} onBlur={() => keys.current.clear()} onPointerMove={(e) => { if (!live) return; const r = e.currentTarget.getBoundingClientRect(); aim.current = { x: Math.max(6, Math.min(314, (e.clientX - r.left) / r.width * ARENA_W)), y: Math.max(6, Math.min(202, (e.clientY - r.top) / r.height * ARENA_H)) } }} onClick={(e) => { if (live || !onCell) return; const r = e.currentTarget.getBoundingClientRect(); onCell((e.clientX - r.left) / r.width * ARENA_W, (e.clientY - r.top) / r.height * ARENA_H) }} /><canvas ref={overlayCanvas} className="arena-stage-overlay" aria-hidden="true" /></div></div></section>,
      read: placementOnly ? <span className="caption">실행 전 배치</span> : <><Button disabled={live} onClick={() => playhead.playing ? playhead.seek(playhead.t) : playhead.play(playhead.t >= arena.durationMs ? 0 : playhead.t)}>{playhead.playing ? '일시정지' : '기록 재생'}</Button><Button disabled={live} variant="text" onClick={() => playhead.seek(0)}>처음</Button>{onRecord && <Button onClick={() => { if (live) { stop(); return }; playhead.seek(0); liveState.current = createArena(arena); livePoses.current = []; inputs.current = []; aim.current = arena.aim; setLive(true); canvas.current?.focus() }}>{live ? '조작 끝내기 (기록 저장)' : '직접 조작해 기록하기'}</Button>}
        {live ? <span className="caption">WASD 이동 · 마우스 조준 · Space 발사 · 15초 뒤 끝남</span> : <input type="range" className="combat-time" aria-label={caseView ? '스킬 시점' : '맵 전투 시점'} min={0} max={arena.durationMs} value={Math.min(time, arena.durationMs)} onChange={(e) => playhead.seek(Number(e.target.value))} />}
        <span className="caption">{Math.round(hpEvents ? time : state.time)} / {arena.durationMs}ms</span></>,
      events: placementOnly ? <div className="combat-readout"><b>실행 전 배치</b>{arena.targets.map((t) => <span key={t.id}>{t.id} · HP {t.hp}</span>)}</div> : <>
    <div className="combat-readout"><b>{Math.round(hpEvents ? time : state.time)}ms</b><span>재사용까지 {Math.max(0, state.readyAt - state.time)}ms</span>{state.targets.map((t) => <span key={t.id}>{t.id} · HP {Math.round((selected?.targetId === t.id ? selected.hpAfter : null) ?? targetHp(t, time))} · {t.hits}회 접촉{state.time < t.stunUntil ? ' · 경직' : ''}</span>)}</div>
    {inspect && !live ? <>
      <CombatEvents effects={bundle.effects} motionEvents={bundle.skill.version === 2 ? bundle.skill.motionEvents : undefined} events={listed} selected={selected} compare={comparison} quiet={quiet} onSelect={(event) => { setPicked(event); playhead.seek(event.timeMs) }} />
      <CombatHpGraph targets={arena.targets} events={hpEvents ?? events}
        selected={selected} time={Math.min(time, arena.durationMs)} total={arena.durationMs} />
    </> : <div className="arena-log" aria-label="맵 전투 접촉 기록">{state.events.slice(-8).map((e, i) => <span key={`${e.time}-${i}`}>{e.time}ms · {e.label}</span>)}</div>}
      </>
    })
  }
  return <section className="combat-replay arena-replay" aria-label={caseView ? '스킬 판정 재생' : '맵 전투 재생'}>
    {inspect && !caseView && <p className="caption combat-view-mode">{view === 'side' ? '옆보기' : '위보기'}</p>}
    <div className="combat-stage"><div className="arena-stage-paint" style={{ '--arena-ratio': (camera?.width ?? ARENA_W) / (camera?.height ?? ARENA_H) } as CSSProperties}><canvas ref={canvas} width={(camera?.width ?? ARENA_W) * 3} height={(camera?.height ?? ARENA_H) * 3} tabIndex={placementOnly ? undefined : 0} aria-label={caseView ? '스킬 판정 화면' : '맵 전투 화면'} onKeyDown={(e) => { if (!live) return; if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd'].includes(e.key)) { e.preventDefault(); keys.current.add(e.key) } }} onKeyUp={(e) => keys.current.delete(e.key)} onBlur={() => keys.current.clear()} onPointerMove={(e) => { if (!live) return; const r = e.currentTarget.getBoundingClientRect(); aim.current = { x: Math.max(6, Math.min(314, (e.clientX - r.left) / r.width * ARENA_W)), y: Math.max(6, Math.min(202, (e.clientY - r.top) / r.height * ARENA_H)) } }} onClick={(e) => { if (live || !onCell) return; const r = e.currentTarget.getBoundingClientRect(); onCell((e.clientX - r.left) / r.width * ARENA_W, (e.clientY - r.top) / r.height * ARENA_H) }} /><canvas ref={overlayCanvas} className="arena-stage-overlay" aria-hidden="true" /></div></div>
    {placementOnly ? <div className="combat-readout"><b>실행 전 배치</b>{arena.targets.map((t) => <span key={t.id}>{t.id} · HP {t.hp}</span>)}</div> : <>
    <div className="combat-toolbar"><Button disabled={live} onClick={() => playhead.playing ? playhead.seek(playhead.t) : playhead.play(playhead.t >= arena.durationMs ? 0 : playhead.t)}>{playhead.playing ? '일시정지' : '기록 재생'}</Button><Button disabled={live} variant="text" onClick={() => playhead.seek(0)}>처음</Button>{onRecord && <Button onClick={() => { if (live) { stop(); return }; playhead.seek(0); liveState.current = createArena(arena); livePoses.current = []; inputs.current = []; aim.current = arena.aim; setLive(true); canvas.current?.focus() }}>{live ? '조작 끝내기 (기록 저장)' : '직접 조작해 기록하기'}</Button>}<label className="fx-check"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} />공격·피격 범위 보기</label></div>
    {onRecord && <p className="caption">{live ? '장면 한 번 누르기 → WASD·방향키 이동 · 마우스 조준 · Space 발사(누르고 있으면 계속) · 15초 뒤 끝남' : '기록 재생 · 직접 조작해 기록하기 · 지형 칸 편집 중 칸 누르기 = 막기'}</p>}
    {!live && <input type="range" aria-label={caseView ? '스킬 시점' : '맵 전투 시점'} min={0} max={arena.durationMs} value={Math.min(time, arena.durationMs)} onChange={(e) => playhead.seek(Number(e.target.value))} />}
    <div className="combat-readout"><b>{Math.round(hpEvents ? time : state.time)}ms</b><span>재사용까지 {Math.max(0, state.readyAt - state.time)}ms</span>{state.targets.map((t) => <span key={t.id}>{t.id} · HP {Math.round((selected?.targetId === t.id ? selected.hpAfter : null) ?? targetHp(t, time))} · {t.hits}회 접촉{state.time < t.stunUntil ? ' · 경직' : ''}</span>)}</div>
    {inspect && !live ? <>
      <CombatEvents effects={bundle.effects} motionEvents={bundle.skill.version === 2 ? bundle.skill.motionEvents : undefined} events={listed} selected={selected} compare={comparison} quiet={quiet} onSelect={(event) => { setPicked(event); playhead.seek(event.timeMs) }} />
      <CombatHpGraph targets={arena.targets} events={hpEvents ?? events}
        selected={selected} time={Math.min(time, arena.durationMs)} total={arena.durationMs} />
    </> : <div className="arena-log" aria-label="맵 전투 접촉 기록">{state.events.slice(-8).map((e, i) => <span key={`${e.time}-${i}`}>{e.time}ms · {e.label}</span>)}</div>}
    </>}
  </section>
}

const EMPTY_EVENTS: CombatEvent[] = []

function caseCamera(arena: ArenaScene, events: CombatEvent[]) {
  const points = [arena.attacker, ...arena.targets]
  for (const event of events) for (const key of ['attacker', 'target', 'projectile']) {
    const point = event.anchors[key]
    if (point) points.push(point)
  }
  const left = Math.min(...points.map((point) => point.x)) - 28, right = Math.max(...points.map((point) => point.x)) + 28
  const top = Math.min(...points.map((point) => point.y)) - 52, bottom = Math.max(...points.map((point) => point.y)) + 25
  const width = Math.min(ARENA_W, Math.ceil(Math.max(136, right - left, (bottom - top) * 320 / 186)))
  const height = Math.round(width * 186 / 320)
  const x = Math.round(Math.max(0, Math.min(ARENA_W - width, (left + right - width) / 2)))
  const y = Math.round(Math.max(0, Math.min(ARENA_H - height, (top + bottom - height) / 2)))
  return { x, y, width, height }
}

// Keep the first attack, including any time a shot travels after the attacker returns to idle.
function lookSamples(replay: ArenaState[], durations: number[], duration: number): Omit<SkillLookCapture, 'image'>[] {
  const log = replay.at(-1)?.events ?? []
  const cast = log.find((e) => e.kind === 'cast')
  if (!cast) return []
  const nextCast = log.find((e) => e.kind === 'cast' && e.time > cast.time)
  const end = nextCast ? nextCast.time - ARENA_STEP : duration
  const contact = log.find((e) => e.target && e.time >= cast.time && e.time <= end &&
    (e.kind === 'hit' || e.kind === 'block' || e.kind === 'kill'))
  const total = durations.reduce((sum, d) => sum + d, 0)
  const poses = new Map<number, ArenaState>()
  let lastAttackTime = cast.time
  for (const pose of replay) {
    if (pose.time < cast.time || pose.time > end) continue
    const clock = pose.clock ?? pose.time - pose.castAt
    if (clock >= total && !pose.shots.length) continue
    lastAttackTime = pose.time
    if (clock >= total) continue
    const frame = frameAt(clock, durations)
    if (!poses.has(frame)) poses.set(frame, pose)
  }
  const times = new Set([Math.max(0, cast.time - ARENA_STEP), cast.time, lastAttackTime])
  if (contact) {
    times.add(Math.max(cast.time, contact.time - ARENA_STEP))
    times.add(contact.time)
    times.add(Math.min(end, contact.time + 64))
  }
  const spawn = log.find((e) => e.kind === 'spawn' && e.time >= cast.time && e.time <= end)
  if (spawn) {
    times.add(spawn.time)
    const travel = Math.min(contact?.time ?? lastAttackTime, end)
    if (travel > spawn.time + ARENA_STEP) times.add(spawn.time + Math.floor((travel - spawn.time) / (2 * ARENA_STEP)) * ARENA_STEP)
  }
  const middle = [...poses.values()].map(({ time }) => time).filter((t) => !times.has(t))
  const slots = Math.min(8 - times.size, middle.length)
  for (let i = 0; i < slots; i++) times.add(middle[Math.floor((i + 0.5) * middle.length / slots)])
  return [...times].sort((a, b) => a - b).map((timeMs) => {
    const state = sampleArena(replay, timeMs, duration)
    const clock = state.clock ?? state.time - state.castAt
    return { timeMs, frame: timeMs < cast.time || clock >= total ? null : frameAt(clock, durations) }
  })
}

function sampleArena<T extends { time: number }>(replay: T[], time: number, duration: number): T {
  if (time >= duration) return replay.at(-1)!
  let low = 0, high = replay.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (replay[mid].time <= time) low = mid
    else high = mid - 1
  }
  return replay[low]
}
