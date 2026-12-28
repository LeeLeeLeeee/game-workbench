import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CharacterView, WeaponItem, MotionView, StageTarget, StageState } from '../../shared/types'
import { COMBAT_FLOOR, COMBAT_WIDTH, DEFAULT_COMBAT, combatSample, frameAt, simulateCombat, type CombatBox, type CombatScene, type CombatView } from '../../shared/combat'
import { deliveryOf, type ArenaPoint, type CombatEvent } from '../../shared/arena'
import { arenaRules, laneArena } from '../../shared/arenaCombat'
import { findSkillMotion, effectLayers, effectLife, type PlayBundle } from '../../shared/playAssets'
import { actorSprite, useHeldWeapon } from './heldWeapon'
import { smoothSheet, useSheetBitmap } from '../assets/sprite'
import { registerStage, type PlaybackChange } from '../control/appControl'
import { Button } from '../ui'
import { Playhead, useHitSound, usePlayhead } from './playback'
import { ignoreKey } from './keys'
import { controlTarget } from '../ui/decisionKeys'
import { sprite } from './effectsDraw'
import { drawEffect, effectSheetKey, type EffectDrawOptions } from './playDraw'
import { useOwnedBitmaps } from './stageAssets'
import { useSkillStatus, useStatusEffect } from './useSkillStatus'
import { drawStatus } from '../skills/stage/drawStatus'
import { statusArt } from '../skills/stage/skillPicture'
import './combat.css'
import { ArenaReplay, type ReplayParts } from './ArenaReplay'
import { effectMirrored } from '../../shared/effectPixels'
import { rectangle } from '../../shared/arenaGeometry'
import { CombatEvents, CombatHpGraph } from './ValueGraph'
import { combatCastEnd, combatEffectEvents, combatLabel, combatLayerOptions, drawCombatCross, drawCombatShapes, drawEventShapes, feedbackEffects, flashRgb, useCombatView } from './combatPlayback'
import { feedbackFlash, feedbackShake, screenFlash } from '../../shared/screenFeel'
import { useSoundAudio } from '../assets/sound/useSoundAudio'
import { idleMotion, motionDurations } from '../../shared/motionUse'
import { effectAttach, weaponTipPosition } from '../../shared/weapon'
import { castLead, castLength } from '../../shared/play/combatPrimitives'
import { propCollider } from './propCollider'
import { atShot, drawWarning, trailStamps } from './skillExtras'

const EMPTY_SHEETS: ReadonlyMap<string, string> = new Map()

function laneWeaponTip(item: WeaponItem | null | undefined, motion: MotionView | null, frame: number | null, point: ArenaPoint | null, flip = false): ArenaPoint | null {
  if (!motion || frame === null || !point) return null
  return weaponTipPosition(motion.partRig, frame, { x: Math.round(point.x - motion.sheet.frameWidth / 2), y: point.y - motion.sheet.frameHeight,
    width: motion.sheet.frameWidth, scale: 1, flip }, item, motion.hand)
}
function LaneCombatReplay({ gameId, view, bundle, scene, attacker, target, item, map = null, prop = null, playhead, effectSheets = EMPTY_SHEETS, control = null, inspect, layout }: {
  /** 스킬·피격 실험 (V4): the frame lays the parts out (ArenaReplay's ReplayParts). */
  layout?: (parts: ReplayParts) => ReactNode
  item?: WeaponItem | null
  gameId?: string; inspect?: boolean; view: CombatView; bundle: PlayBundle; scene: CombatScene; attacker: CharacterView | null; target: CharacterView | null
  map?: CharacterView | null; prop?: CharacterView | null; playhead: Playhead; effectSheets?: ReadonlyMap<string, string>; control?: StageTarget | null
}) {
  const paintRef = useRef<() => boolean>(() => false)
  const [loop, setLoop] = useState(false)
  const [speed, setSpeed] = useState(1)
  const settings = useRef({ loop, speed })
  settings.current = { loop, speed }
  const [soundOn, setSoundOn] = useState(false)
  const sound = useHitSound()
  const authoredAudio = useSoundAudio(gameId ?? '', bundle.skill.version === 2 ? (bundle.skill.feedbacks ?? []).flatMap((piece) => piece.kind === 'sound' ? [piece.sound] : []) : [])
  const audio = useRef({ soundOn, play: sound.play, authoredAudio })
  audio.current = { soundOn, play: sound.play, authoredAudio }
  const canvas = useRef<HTMLCanvasElement>(null)
  const [effectsOn, setEffectsOn] = useState(true)
  const [boxes, setBoxes] = useState(true)
  const c = bundle.skill.combat ?? DEFAULT_COMBAT
  const a = findSkillMotion(attacker?.motions, bundle.skill.motion) ?? null
  const idle = idleMotion(target?.motions ?? []) ?? null
  const obstacle = useMemo(() => propCollider(scene, prop), [scene, prop])
  const damage = item?.combat?.damage
  const status = useSkillStatus(gameId, bundle.skill), statusEffect = useStatusEffect(gameId, status)
  const rules = useMemo(() => ({ ...arenaRules(view, scene, target, damage), ...(status && { status }) }), [view, scene, target, damage, status])
  const replay = useMemo(() => simulateCombat(bundle.skill, scene, a ? motionDurations(a) : [100], obstacle, 1, rules), [bundle.skill, scene, a, obstacle, rules])
  const motionEnd = (a ? motionDurations(a) : [100]).reduce((sum, ms) => sum + ms, 0)
  const castMs = Math.max(bundle.skill.cooldownMs, castLead(bundle.skill) + castLength(bundle.skill, a ? motionDurations(a) : [100]) + c.recoveryMs)
  const weaponEnd = replay.samples.findLast((sample) => sample.attackerTime < motionEnd)?.time ?? 0
  const weaponPointAt = (at: number) => {
    const sample = combatSample(replay, Math.min(at, weaponEnd))
    const point = { x: sample.attackerX, y: COMBAT_FLOOR }
    return laneWeaponTip(item, a, sample.frame, point) ?? point
  }
  const weaponAt = (event: CombatEvent) => {
    if (event.time <= weaponEnd) return laneWeaponTip(item, a, event.animFrame, event.anchors.attacker, event.direction.x < 0)
    return weaponPointAt(event.time)
  }
  const effectCues = useMemo(() => [...bundle.skill.effects.map((ref) => {
    const cue = (triggers: { at: number; origin: { x: number; y: number } | null; event: CombatEvent | null }[]) => ({ ref, triggers })
    if (replay.contacts) return cue(combatEffectEvents(bundle.skill, ref, replay.contacts, replay.frameEntries ?? [], weaponAt, time => ({ x: combatSample(replay, time).attackerX, y: COMBAT_FLOOR })).map(({ event, origin }) => ({ at: event.time, origin, event })))
    if (ref.when === 'hit' && replay.hitAt === null) return cue([])
    const frame = ref.at === 'hit' ? bundle.skill.hitFrame : ref.frame
    const trigger = ref.at === 'hit' && ref.when === 'hit' ? replay.hitAt : ref.at === 'start' ? 0 : replay.samples.find((s) => s.frame >= frame)?.time ?? null
    if (trigger === null) return cue([])
    const at = trigger + (ref.delayMs ?? 0)
    const sample = combatSample(replay, at)
    const contact = replay.hitAt !== null && replay.hitAt <= at
    const attacker = { x: sample.attackerX, y: COMBAT_FLOOR }
    const position = ref.attach === 'weapon' ? weaponPointAt(at) : ref.attach === 'attacker' || ref.attach === 'ground' ? attacker :
      contact ? { x: sample.targetX, y: ref.attach === 'contact' ? sample.hurtbox.y + sample.hurtbox.height / 2 : COMBAT_FLOOR } : null
    return cue([{ at, origin: position && { x: position.x + ref.offsetX, y: position.y + ref.offsetY }, event: null }])
  }), ...feedbackEffects(replay.contacts ?? [], weaponAt).map(({ ref, event, origin }) => ({ ref, triggers: [{ at: event.time, origin, event }] }))].map(({ ref, triggers }) => {
    const effect = bundle.effects.find(item => item.id === ref.effect)
    const authoredLife = effect && effectLayers(effect).some(layer => !layer.hidden && layer.lasts !== undefined)
    return { ref, effect, triggers: triggers.map(({ at, origin, event }) => {
      const castEnd = event && replay.contacts ? combatCastEnd(event, replay.contacts, castMs) : castMs - at
      const end = !effect ? at : authoredLife ? at + effectLife(effect, castEnd) : Math.min(replay.total, at + effectLife(effect, replay.total - at))
      return { at, origin, event, castEnd, end }
    }) }
  }), [bundle, replay, castMs, a, weaponEnd, item])
  const replayEnd = effectCues.reduce((end, cue) => cue.triggers.reduce((last, trigger) =>
    trigger.origin || (cue.effect?.version === 2 && trigger.event?.anchors.attacker) ? Math.max(last, trigger.end) : last, end), replay.total)
  const time = usePlayhead(playhead)
  const [picked, setPicked] = useState<CombatEvent | null>(null)
  const selected = !playhead.playing && picked?.timeMs === time && replay.contacts?.includes(picked) ? picked : null
  const sample = combatSample(replay, Math.min(replay.total, time))
  const reactionName = sample.targetState === 'dead' ? scene.reactions.death : sample.targetState === 'stunned' ? scene.reactions[c.reaction] : null
  const reaction = reactionName ? target?.motions.find((m) => m.name === reactionName) ?? null : null
  const tMotion = reaction ?? idle
  const weapon = useHeldWeapon(gameId, item)
  const aBitmap = useSheetBitmap(a?.sheet.image ?? null, a?.weaponless)
  const mapMotion = map?.motions.find((m) => m.name === 'map-preview') ?? map?.motions[0]
  const mapBitmap = useSheetBitmap(mapMotion?.sheet.image ?? null)
  const propMotion = prop?.motions[0]
  const propBitmap = useSheetBitmap(propMotion?.sheet.image ?? null)
  const images = useOwnedBitmaps(useMemo(() => new Map([...effectSheets,
    ...(target?.motions.map((m) => [`t:${m.name}`, m.sheet.image] as const) ?? [])]), [effectSheets, target]))
  useEffect(() => {
    playhead.t = Math.min(playhead.t, replayEnd)
    playhead.describe = (t) => {
      const s = combatSample(replay, t)
      const elapsed = inspect && !playhead.playing || t > replay.total ? Math.floor(t) : s.time
      return `${elapsed}|${s.phase}`
    }
    let raf = 0
    const tick = (now: number): void => {
      if (playhead.playing) {
        const before = playhead.t
        if (playhead.last) playhead.t = Math.min(replayEnd, playhead.t + Math.min(80, now - playhead.last) * settings.current.speed)
        if (audio.current.soundOn) {
          const contacts = replay.contacts?.filter((event) => event.kind === 'hit' || event.kind === 'block')
          const times = contacts?.filter((event) => !event.replaces?.includes('sound')).map((event) => event.time) ?? (replay.hitAt === null ? [] : [replay.hitAt])
          for (const hit of times) {
            const soundAt = hit + bundle.skill.staging.soundOffset
            if (before <= soundAt && playhead.t > soundAt) audio.current.play(bundle.skill.staging.volume)
          }
          for (const event of replay.contacts ?? []) {
            if (event.feedback?.kind === 'sound' && before <= event.time && playhead.t > event.time) audio.current.authoredAudio.play(event.feedback.sound, event.feedback.volume, settings.current.speed)
          }
        }
        playhead.last = now
        if (playhead.t >= replayEnd) { if (settings.current.loop) playhead.t = 0; else playhead.playing = false }
      }
      const s = combatSample(replay, playhead.t)
      playhead.frame = s.frame; playhead.phase = s.phase; playhead.publish()
      raf = requestAnimationFrame(tick)
    }
    playhead.request = () => playhead.publish()
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); playhead.playing = false; playhead.last = 0; playhead.request = () => undefined }
  }, [playhead, replay, replayEnd, bundle.skill.staging.soundOffset, bundle.skill.staging.volume, inspect])
  useEffect(() => {
    paintRef.current = () => {
    const time = Math.min(replayEnd, playhead.t)
    const sample = combatSample(replay, time)
    const reactionName = sample.targetState === 'dead' ? scene.reactions.death : sample.targetState === 'stunned' ? scene.reactions[c.reaction] : null
    const reaction = reactionName ? target?.motions.find((m) => m.name === reactionName) ?? null : null
    const tMotion = reaction ?? idle
    const tBitmap = images.get(`t:${tMotion?.name}`) ?? null
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !aBitmap || !tBitmap) return false
    const scale = 3
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#111722'; ctx.fillRect(0, 0, COMBAT_WIDTH, 186)
    ctx.save()
    const sinceHit = replay.hitAt === null ? -1 : time - replay.hitAt
    const staging = bundle.skill.staging
    if (effectsOn && !selected) {
      const shake = feedbackShake(replay.contacts, time, staging.shakeMs, staging.shake, replay.hitAt)
      ctx.translate(shake.x, shake.y)
    }
    if (mapBitmap && mapMotion) {
      ctx.save()
      smoothSheet(ctx, mapMotion.sheet)
      ctx.globalAlpha = 0.65
      const ratio = Math.min(COMBAT_WIDTH / mapBitmap.width, 130 / mapBitmap.height)
      ctx.drawImage(mapBitmap, (COMBAT_WIDTH - mapBitmap.width * ratio) / 2, 8, mapBitmap.width * ratio, mapBitmap.height * ratio)
      ctx.restore()
    }
    ctx.fillStyle = '#242d38'; ctx.fillRect(0, COMBAT_FLOOR, COMBAT_WIDTH, 1)
    ctx.fillStyle = '#697887'; ctx.font = '6px sans-serif'; ctx.fillText('단일 지상 통로 · px', 6, 177)
    ctx.fillStyle = '#465462'; ctx.fillRect(scene.wallX, COMBAT_FLOOR - 46, 3, 50)
    if (propBitmap && propMotion && prop?.presentation?.kind === 'prop') {
      const p = prop.presentation.data
      ctx.save()
      smoothSheet(ctx, propMotion.sheet)
      ctx.drawImage(propBitmap, scene.propX - p.anchor[0], COMBAT_FLOOR - p.anchor[1])
      ctx.restore()
    }
    const armed = aBitmap && a ? actorSprite(aBitmap, a, weapon) : null
    const drawActor = (actor: ReturnType<typeof actorSprite> | null, f: number, x: number, flip: boolean, flash: { strength: number; color: string }): void => {
      if (!actor) return
      sprite(ctx, actor, f, Math.round(x - actor.frameWidth / 2), COMBAT_FLOOR - actor.frameHeight, flip, effectsOn ? flash.strength : 0, 1, flashRgb(flash.color))
    }
    const tDurations = tMotion ? motionDurations(tMotion) : [100]
    const tTotal = tDurations.reduce((x, y) => x + y, 0)
    const targetClock = sample.targetClock ?? time - (c.hitstopTarget !== 'attacker' && replay.hitAt !== null ? Math.min(bundle.skill.staging.hitstop, Math.max(0, time - replay.hitAt)) : 0)
    const tFrame = reaction ? frameAt(sample.targetTime, tDurations) : frameAt(sample.targetState === 'idle' ? targetClock % tTotal : 0, tDurations)
    const flash = replay.contacts ? feedbackFlash(replay.contacts, time, 'A', staging.flash, c.flashStrength / 100, c.flashColor) :
      { strength: sinceHit >= 0 && sinceHit < staging.flash ? c.flashStrength / 100 : 0, color: c.flashColor }
    if (effectsOn && armed) effectCues.forEach(({ effect, triggers }) => {
      if (effect?.version !== 1 || effect.style !== 'trail') return
      for (const { at, origin } of triggers) {
        if (!origin || time < at || time - at >= effect.params.lifeMs) continue
        for (let j = effect.params.count; j > 0; j--) {
          const old = combatSample(replay, Math.max(at, time - j * effect.params.gapMs))
          sprite(ctx, armed, old.frame, old.attackerX - armed.frameWidth / 2, COMBAT_FLOOR - armed.frameHeight, false, 0, effect.params.alpha / 100 / (j + 1))
        }
      }
    })
    const palettes = { game: attacker?.gamePalette?.swatches, attacker: attacker?.paletteSwatches, target: target?.paletteSwatches }
    const layerSample = (at: number) => {
      const old = combatSample(replay, at)
      const attacker = { x: old.attackerX, y: COMBAT_FLOOR }
      return { attacker, weapon: laneWeaponTip(item, a, old.frame, attacker), target: { x: old.targetX, y: COMBAT_FLOOR }, frame: old.frame }
    }
    const trail = (at: number) => {
      if (!armed) return null
      const old = combatSample(replay, at)
      return { actor: armed, frame: old.frame, x: old.attackerX - armed.frameWidth / 2, y: COMBAT_FLOOR - armed.frameHeight, flip: false }
    }
    const drawEffects = (pass: EffectDrawOptions['pass']): void => {
      if (!effectsOn) return
      effectCues.forEach(({ ref, effect, triggers }, i) => {
        if (!effect || effect.version === 1 && effect.style === 'trail') return
        for (const { at, origin, event, castEnd } of triggers) {
          const base = origin ?? (effect.version === 2 ? event?.anchors.attacker : null)
          if (time < at || !base) continue
          const layers = event && replay.contacts && (effect.version === 2 || ref.attach === 'weapon')
            ? combatLayerOptions(bundle.skill, ref, event, replay.contacts, layerSample, weaponAt, () => weaponEnd)
            : ref.attach === 'weapon' && !event ? {
              layerFollows: (layer: Parameters<NonNullable<EffectDrawOptions['layerFollows']>>[0]) => effectAttach(layer.attach, ref.attach) === 'weapon',
              layerOrigin: (layer: Parameters<NonNullable<EffectDrawOptions['layerOrigin']>>[0], _trigger: unknown, age: number) => {
                if (effectAttach(layer.attach, ref.attach) !== 'weapon') return base
                const current = layerSample(Math.min(at + age, weaponEnd))
                const point = current.weapon ?? current.attacker
                return { x: point.x + ref.offsetX, y: point.y + ref.offsetY }
              }
            } : {}
          const facingX = event?.direction.x ?? 1
          drawEffect(ctx, effect, time - at, base, {
            seed: 42 + i, scale: ref.scale, facingX, flip: effectMirrored(facingX, ref.flip), targetColors: palettes.target ?? [],
            sheets: images, pass, palettes, untilEnd: replay.total - at, castEnd,
            trailAt: (age) => trail(at + age), ...layers
          })
        }
      })
    }
    const delivery = deliveryOf(bundle.skill)
    const body = delivery && bundle.effects.find((e) => e.id === delivery.bodyEffect)
    const drawShots = (pass: EffectDrawOptions['pass']): void => {
      if (!delivery || time > replay.total) return
      for (const shot of sample.shots ?? []) {
        const age = time - shot.born
        if (age >= 0 && body && effectsOn) {
          const spawn = replay.contacts?.find((event) => event.kind === 'spawn' && event.attackId === shot.id)
          const layers = body.version === 2 && spawn && replay.contacts ? combatLayerOptions(bundle.skill, null, spawn, replay.contacts, (at) => ({
            ...layerSample(at), projectile: combatSample(replay, at).shots?.find(({ id }) => id === shot.id)
          }), weaponAt, () => weaponEnd) : {}
          atShot(ctx, bundle.skill, view, shot, () => drawEffect(ctx, body, age, shot, {
            seed: shot.id, scale: 1, flip: shot.vx < 0, targetColors: palettes.target ?? [], sheets: images, projectileBody: true,
            pass, palettes, untilEnd: delivery.lifetimeMs, trailAt: (sinceSpawn) => trail(shot.born + sinceSpawn), ...layers
          }))
        } else if (pass === 'front') {
          ctx.fillStyle = shot.kind === 'area' ? '#ffffff22' : '#d4d4d5'
          atShot(ctx, bundle.skill, view, shot, () => { ctx.beginPath(); ctx.arc(shot.x, shot.y, delivery.radius, 0, Math.PI * 2); ctx.fill() })
        }
      }
    }
    drawWarning(ctx, sample.warnShapes ?? [], time)
    if (armed) for (const { pose, alpha } of trailStamps(bundle.skill, a ? motionDurations(a) : [], replay.samples, time, (old) => old.attackerTime)) {
      sprite(ctx, armed, pose.frame, pose.attackerX - armed.frameWidth / 2, COMBAT_FLOOR - armed.frameHeight, false, 0, alpha)
    }
    drawEffects('behind')
    drawShots('behind')
    const targetX = selected?.anchors.target?.x ?? sample.targetX
    const attackerX = selected?.anchors.attacker?.x ?? sample.attackerX
    const feetOf = (motion: MotionView): number => motion.groundY ?? motion.sheet.frameHeight
    const held = effectsOn ? sample.targetStatus : undefined, art = held && tMotion && statusArt({ bitmap: tBitmap, motion: tMotion, feet: feetOf(tMotion) })
    const idleBitmap = idle && images.get(`t:${idle.name}`)
    if (held && art) drawStatus(ctx, { art, frame: tFrame, x: targetX, y: COMBAT_FLOOR - art.frameHeight + art.feet, flip: true, scale: 1, status: held.look, age: Math.floor(time) - held.at, effect: statusEffect && { ...statusEffect, palettes },
      standing: (idleBitmap && statusArt({ bitmap: idleBitmap, motion: idle, feet: feetOf(idle) })) || undefined,
      flash: { strength: flash.strength, color: flashRgb(flash.color) }, ...(held.endedAt !== undefined && { ended: Math.floor(time) - held.endedAt }) })
    else drawActor(tMotion ? actorSprite(tBitmap, tMotion) : null, tFrame, targetX, true, flash)
    drawActor(armed, selected?.animFrame ?? sample.frame, attackerX, false, feedbackFlash(replay.contacts, time, null, 0, 0, c.flashColor))
    drawCombatCross(ctx, { x: targetX, y: COMBAT_FLOOR }, 'A')
    drawCombatCross(ctx, { x: attackerX, y: COMBAT_FLOOR }, '공격자')
    drawEffects('front')
    drawShots('front')
    if (boxes) {
      if (selected && (selected.attackShape || selected.hurtShape || selected.contact)) drawEventShapes(ctx, selected)
      else if (replay.contacts) {
        drawCombatShapes(ctx, sample.hurtShapes ?? [], 'hurt')
        drawCombatShapes(ctx, sample.attackShapes ?? [], 'attack')
      } else {
        const box = (b: CombatBox) => rectangle(b, { x: 0, y: 0 }, { x: 1, y: 0 }, 'side')
        drawCombatShapes(ctx, [box(sample.hurtbox)], 'hurt')
        if (sample.active) drawCombatShapes(ctx, [box(sample.hitbox)], 'attack')
      }
      if (obstacle) {
        ctx.strokeStyle = '#d4d4d5'; ctx.strokeRect(obstacle.x, obstacle.y, obstacle.width, obstacle.height)
        combatLabel(ctx, '소품', obstacle.x, obstacle.y + 8)
      }
    }
    ctx.restore()
    const white = replay.contacts ? screenFlash(replay.contacts, time, staging.screenFlash) : sinceHit >= 0 && sinceHit < 100 ? staging.screenFlash / 100 * (1 - sinceHit / 100) : 0
    if (effectsOn && white > 0) {
      ctx.fillStyle = `rgba(255,255,255,${white})`
      ctx.fillRect(0, 0, COMBAT_WIDTH, 186)
    }
    playhead.publish()
    return true
    }
    paintRef.current()
  }, [aBitmap, weapon, mapBitmap, mapMotion, propBitmap, propMotion, a, tMotion, sample, scene, bundle, c, time, replay, replayEnd, boxes, effectsOn, images, statusEffect, attacker, target, obstacle, prop, idle, playhead, effectCues, selected])
  useEffect(() => {
    if (!control) return
    const state = (): StageState => {
      const s = combatSample(replay, playhead.t), intent = a?.frameIntents?.[s.frame]
      return { target: control, showing: '스킬·피격 판정', playing: playhead.playing, loop, speed, timeMs: Math.round(playhead.t), totalMs: replayEnd,
        animFrame: s.frame + 1, frames: a?.sheet.frameCount ?? 1, phase: s.phase, frozen: s.hitstop,
        intent: intent?.intent ?? null, next: intent?.next ?? s.next, events: [s.phase, `HP ${s.hp}`], scene: replay.hitAt === null ? 'miss' : 'hit' }
    }
    const starts = (a ? motionDurations(a) : [100]).map((_, frame) => replay.samples.find((s) => s.frame >= frame)?.time ?? replay.total)
    return registerStage({ target: control,
      status: () => {
        if (!a || !idle) return { ready: false, reason: '등록 동작 없음', hard: true }
        if (!aBitmap || !images.has(`t:${idle.name}`) || (map && !mapBitmap) || (prop && !propBitmap)) return { ready: false, reason: '그림 읽는 중', hard: false }
        if (bundle.effects.some((e) => effectLayers(e).some((layer) => layer.style === 'sheet' && !images.has(effectSheetKey(e.id, layer.sheet.file))))) return { ready: false, reason: '이펙트 시트 읽는 중', hard: false }
        return { ready: true }
      },
      state, timeline: () => ({ contactMs: replay.hitAt ?? -1, hitstopMs: bundle.skill.staging.hitstop, totalMs: replayEnd,
        frames: starts.map((start, i) => ({ animFrame: i + 1, startMs: start, endMs: starts[i + 1] ?? replay.total, phase: combatSample(replay, start).phase, intent: a?.frameIntents?.[i]?.intent ?? null })),
        effects: effectCues.flatMap(({ ref, effect, triggers }) => effect ? triggers.flatMap(({ at, origin, event, end }) =>
          origin || (effect.version === 2 && event?.anchors.attacker) ? [{ name: effect.name, effect: effect.id, at: ref.at, when: ref.when,
            attach: ref.attach, startMs: at, endMs: end }] : []) : []) }),
      timeFor: (at) => {
        if (at.timeMs !== null) return Math.max(0, Math.min(replayEnd, at.timeMs))
        if (at.animFrame !== null) return starts[at.animFrame - 1] ?? '프레임 범위 밖'
        if (at.moment === 'start') return 0
        if (at.moment === 'end') return replayEnd
        if (at.moment && replay.hitAt === null) return '빗나감 · 접촉 시점 없음'
        if (at.moment === 'before-contact') return Math.max(0, replay.hitAt! - 8)
        if (at.moment === 'contact') return replay.hitAt!
        if (at.moment === 'after-hitstop') return Math.min(replay.total, replay.hitAt! + bundle.skill.staging.hitstop + 80)
        return playhead.t
      },
      apply: (change: PlaybackChange) => { if (change.loop !== null) setLoop(change.loop); if (change.speed !== null) setSpeed(change.speed); if (change.action === 'play') playhead.play(playhead.t >= replayEnd ? 0 : playhead.t); if (change.action === 'pause') playhead.seek(playhead.t) },
      applied: (change) => (change.loop === null || settings.current.loop === change.loop) && (change.speed === null || settings.current.speed === change.speed),
      reveal: () => canvas.current?.scrollIntoView({ block: 'nearest' }), seek: (t) => playhead.seek(t),
      paint: () => paintRef.current(), png: () => canvas.current?.toDataURL('image/png').split(',')[1] ?? null })
  }, [control, replay, replayEnd, playhead, a, idle, aBitmap, images, map, mapBitmap, prop, propBitmap, bundle, loop, speed, effectCues])
  // 스킬·피격 실험: Space plays and pauses unless a control has the focus (its play button excepted).
  const keysRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!layout) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== ' ' || ignoreKey(event) || event.repeat) return
      const target = event.target instanceof Element ? event.target : null
      if (controlTarget(target) && target?.closest('.combat-play') === null) return
      event.preventDefault()
      keysRef.current?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [layout !== undefined])
  const intent = a?.frameIntents?.[sample.frame]
  const selectedReaction = sample.targetState !== 'idle' && !reaction
  if (layout) {
    const toggle = (): void => { if (playhead.playing) playhead.seek(time); else playhead.play(time >= replayEnd ? 0 : time) }
    keysRef.current = toggle
    const hit = [replay.hitAt === null ? '빗나감 · 피해와 밀림 없음' : `접촉 ${replay.hitAt}ms`, replay.wallAt !== null ? `벽·소품 정지 ${replay.wallAt}ms` : '', selectedReaction ? '피격 동작 미연결 · 지금 그림 유지' : ''].filter(Boolean).join(' · ')
    return layout({
      view: <>
        <label className="fx-check"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} />공격·피격 범위 보기</label>
        <label className="fx-check"><input type="checkbox" checked={effectsOn} onChange={(e) => setEffectsOn(e.target.checked)} />효과</label>
      </>,
      stage: <section className="combat-replay" aria-label="스킬 판정 재생"><div className="combat-stage"><canvas ref={canvas} width={COMBAT_WIDTH * 3} height={186 * 3} role="img" aria-label="스킬 판정 장면" /></div></section>,
      read: <>
        <Button className="combat-play" keycapAfter="Space" onClick={toggle}>{playhead.playing ? '일시정지' : '재생'}</Button>
        <Button variant="text" onClick={() => playhead.seek(0)}>처음</Button>
        <input type="range" className="combat-time" aria-label="스킬 시점" min={0} max={replayEnd} value={Math.min(time, replayEnd)} onChange={(e) => playhead.seek(Number(e.target.value))} />
        <span className="caption">{Math.round(time)} / {replayEnd}ms</span>
        <Button variant="segment" pressed={loop} onClick={() => setLoop(!loop)}>반복</Button>
        <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(e) => { if (e.target.checked) { sound.unlock(); authoredAudio.unlock() } else authoredAudio.stop(); setSoundOn(e.target.checked) }} />타격음</label>
      </>,
      events: <>
        {inspect ? <>
          <CombatEvents effects={bundle.effects} motionEvents={bundle.skill.version === 2 ? bundle.skill.motionEvents : undefined} events={replay.contacts ?? []} selected={selected} onSelect={(event) => { setPicked(event); playhead.seek(event.timeMs) }} />
          <CombatHpGraph targets={replay.contacts ? laneArena(scene, replay.total).targets : []} events={replay.contacts ?? []} selected={selected} time={Math.min(time, replayEnd)} total={replayEnd} />
        </> : <div className="combat-events">{replay.events.map((e, i) => <button key={i} onClick={() => playhead.seek(e.time)}>{e.label}<small>{e.time}ms</small></button>)}</div>}
        <div className="combat-readout" aria-live="polite"><b>{sample.phase}</b><span>HP {selected?.hpAfter ?? sample.hp}/{scene.targetHp} · 재사용까지 {sample.cooldown}ms</span><span>{sample.targetCanAct ? '대상 행동 가능' : sample.targetState === 'dead' ? '사망 · 행동 불가' : sample.hitstop ? '타격 정지 · 행동 불가' : '경직 · 행동 불가'}</span><span>{hit}</span></div>
        <p className="caption">다음: {sample.next} · 공격 시작 뒤 {sample.attackerTime}ms · 맞은 뒤 {sample.targetTime}ms</p>
        {effectCues.some(({ triggers }) => triggers.some(({ at, origin }) => at <= time && !origin)) && <p className="caption" role="alert">기준점 없는 이펙트 있음</p>}
        {sound.problem && <p role="alert">{sound.problem}</p>}
        <div className="combat-intent"><b>프레임 {sample.frame + 1} · {intent?.intent ?? '적어 둔 것 없음'}</b>{intent?.next && <span>{intent.next}</span>}</div>
        {a?.keyPoses && <details className="combat-poses"><summary>이 동작의 핵심 자세 · 프레임 {a.keyPoses.frames.join(', ')}</summary><img src={a.keyPoses.image} alt="핵심 자세 원본" /></details>}
      </>
    })
  }
  return <section className="combat-replay" aria-label="스킬 판정 재생">
    <div className="combat-stage"><canvas ref={canvas} width={COMBAT_WIDTH * 3} height={186 * 3} role="img" aria-label="스킬 판정 장면" /></div>
    <div className="combat-toolbar">
      <Button onClick={() => playhead.playing ? playhead.seek(time) : playhead.play(time >= replayEnd ? 0 : time)}>{playhead.playing ? '일시정지' : '재생'}</Button>
      <Button onClick={() => playhead.seek(0)}>처음</Button>
      <label className="fx-check"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} />공격·피격 범위 보기</label>
      <label className="fx-check"><input type="checkbox" checked={effectsOn} onChange={(e) => setEffectsOn(e.target.checked)} />효과</label>
      <Button pressed={loop} onClick={() => setLoop(!loop)}>반복</Button>
      <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(e) => { if (e.target.checked) { sound.unlock(); authoredAudio.unlock() } else authoredAudio.stop(); setSoundOn(e.target.checked) }} />타격음</label>
      <span className="caption">{Math.round(time)} / {replayEnd}ms</span>
    </div>
    <input type="range" aria-label="스킬 시점" min={0} max={replayEnd} value={Math.min(time, replayEnd)} onChange={(e) => playhead.seek(Number(e.target.value))} />
    {inspect ? <>
      <CombatEvents effects={bundle.effects} motionEvents={bundle.skill.version === 2 ? bundle.skill.motionEvents : undefined} events={replay.contacts ?? []} selected={selected} onSelect={(event) => { setPicked(event); playhead.seek(event.timeMs) }} />
      <CombatHpGraph targets={replay.contacts ? laneArena(scene, replay.total).targets : []} events={replay.contacts ?? []} selected={selected} time={Math.min(time, replayEnd)} total={replayEnd} />
    </> : <div className="combat-events">{replay.events.map((e, i) => <button key={i} onClick={() => playhead.seek(e.time)}>{e.label}<small>{e.time}ms</small></button>)}</div>}
    <div className="combat-readout" aria-live="polite"><b>{sample.phase}</b><span>HP {selected?.hpAfter ?? sample.hp}/{scene.targetHp} · 재사용까지 {sample.cooldown}ms</span><span>{sample.targetCanAct ? '대상 행동 가능' : sample.targetState === 'dead' ? '사망 · 행동 불가' : sample.hitstop ? '타격 정지 · 행동 불가' : '경직 · 행동 불가'}</span></div>
    <p className="caption">다음: {sample.next} · 공격 시작 뒤 {sample.attackerTime}ms · 맞은 뒤 {sample.targetTime}ms</p>
    {effectCues.some(({ triggers }) => triggers.some(({ at, origin }) => at <= time && !origin)) && <p className="caption">기준점 없는 이펙트 있음</p>}
    {sound.problem && <p role="alert">{sound.problem}</p>}
    <div className="combat-intent"><b>프레임 {sample.frame + 1} · {intent?.intent ?? '적어 둔 것 없음'}</b><span>{intent?.next ?? '바꾸려면 aixel에서 동작 고치기'}</span></div>
    {a?.keyPoses && <details className="combat-poses"><summary>이 동작의 핵심 자세 · 프레임 {a.keyPoses.frames.join(', ')}</summary><img src={a.keyPoses.image} alt="핵심 자세 원본" /></details>}
    <p className="caption">앱 미리보기 · 맵은 배경만, 벽과 소품은 이 통로에서만 막음</p>
    <p className="caption">{replay.hitAt === null ? '빗나감 · 피해와 밀림 없음' : `${replay.hitAt}ms에 공격 범위가 피격 범위에 닿음`}{replay.wallAt !== null ? ` · 벽/소품 정지 ${replay.wallAt}ms` : ''}{selectedReaction ? ' · 피격 동작 미연결 · 지금 그림 유지' : ''}</p>
  </section>
}

export function CombatReplay(props: Omit<Parameters<typeof LaneCombatReplay>[0], 'view'>) {
  return props.scene.arena ? <ArenaReplay {...props} scene={{ ...props.scene, arena: props.scene.arena }} /> : <GameLaneReplay {...props} />
}

function GameLaneReplay(props: Omit<Parameters<typeof LaneCombatReplay>[0], 'view'>) {
  const view = useCombatView(props.gameId)
  return <LaneCombatReplay {...props} view={view} />
}
