import { useEffect, useMemo, useRef, useState } from 'react'
import type { CharacterView, MotionView, StageTarget, StageState } from '../../shared/types'
import { COMBAT_FLOOR, COMBAT_WIDTH, DEFAULT_COMBAT, combatSample, frameAt, simulateCombat, type CombatBox, type CombatScene } from '../../shared/combat'
import { effectLife, type PlayBundle } from '../../shared/playAssets'
import { useSheetBitmap } from '../assets/sprite'
import { registerStage, type PlaybackChange } from '../control/appControl'
import { Button } from '../ui'
import { Playhead, useHitSound, usePlayhead } from './StageView'
import { sprite } from './effectsDraw'
import { decodeImage, drawEffect } from './playDraw'
import './combat.css'
import { ArenaReplay } from './ArenaReplay'

const EMPTY_SHEETS: ReadonlyMap<string, string> = new Map()

export const durationsOf = (m: MotionView): number[] => m.durations ?? Array.from({ length: m.sheet.frameCount }, () => Math.round(1000 / (m.fps || 10)))
export function propCollider(scene: CombatScene, view: CharacterView | null): CombatBox | null {
  if (view?.presentation?.kind !== 'prop') return null
  const p = view.presentation.data
  return { ...p.collision, x: scene.propX - p.anchor[0] + p.collision.x, y: COMBAT_FLOOR - p.anchor[1] + p.collision.y }
}

function LaneCombatReplay({ bundle, scene, attacker, target, map = null, prop = null, playhead, effectSheets = EMPTY_SHEETS, control = null }: {
  bundle: PlayBundle; scene: CombatScene; attacker: CharacterView | null; target: CharacterView | null
  map?: CharacterView | null; prop?: CharacterView | null; playhead: Playhead; effectSheets?: ReadonlyMap<string, string>; control?: StageTarget | null
}) {
  const paintRef = useRef<() => boolean>(() => false)
  const [loop, setLoop] = useState(false)
  const [speed, setSpeed] = useState(1)
  const settings = useRef({ loop, speed })
  settings.current = { loop, speed }
  const [soundOn, setSoundOn] = useState(false)
  const sound = useHitSound()
  const audio = useRef({ soundOn, play: sound.play })
  audio.current = { soundOn, play: sound.play }
  const canvas = useRef<HTMLCanvasElement>(null)
  const [effectsOn, setEffectsOn] = useState(true)
  const [boxes, setBoxes] = useState(true)
  const [images, setImages] = useState<ReadonlyMap<string, ImageBitmap>>(new Map())
  const c = bundle.skill.combat ?? DEFAULT_COMBAT
  const a = attacker?.motions.find((m) => m.name === bundle.skill.motion) ?? null
  const idle = target?.motions.find((m) => m.name === 'idle') ?? target?.motions[0] ?? null
  const obstacle = useMemo(() => propCollider(scene, prop), [scene, prop])
  const replay = useMemo(() => simulateCombat(bundle.skill, scene, a ? durationsOf(a) : [100], obstacle), [bundle.skill, scene, a, obstacle])
  const time = usePlayhead(playhead)
  const sample = combatSample(replay, Math.min(replay.total, time))
  const reactionName = sample.targetState === 'dead' ? scene.reactions.death : sample.targetState === 'stunned' ? scene.reactions[c.reaction] : null
  const reaction = reactionName ? target?.motions.find((m) => m.name === reactionName) ?? null : null
  const tMotion = reaction ?? idle
  const aBitmap = useSheetBitmap(a?.sheet.image ?? null)
  const mapMotion = map?.motions.find((m) => m.name === 'map-preview') ?? map?.motions[0]
  const mapBitmap = useSheetBitmap(mapMotion?.sheet.image ?? null)
  const propMotion = prop?.motions[0]
  const propBitmap = useSheetBitmap(propMotion?.sheet.image ?? null)
  useEffect(() => {
    let alive = true
    const loaded: ImageBitmap[] = []
    const sources: (readonly [string, string])[] = [...effectSheets].map(([id, src]) => [`e:${id}`, src] as const)
    sources.push(...(target?.motions.map((m) => [`t:${m.name}`, m.sheet.image] as const) ?? []))
    void Promise.all(sources.map(async ([id, src]) => { const image = await decodeImage(src); if (image) loaded.push(image); return [id, image] as const }))
      .then((entries) => { if (alive) setImages(new Map(entries.flatMap(([id, img]) => img ? [[id, img]] : []))); else loaded.forEach((image) => image.close()) })
    return () => { alive = false; loaded.forEach((image) => image.close()) }
  }, [effectSheets, target])
  useEffect(() => {
    playhead.t = Math.min(playhead.t, replay.total)
    playhead.describe = (t) => { const s = combatSample(replay, t); return `${s.time}|${s.phase}` }
    let raf = 0
    const tick = (now: number): void => {
      if (playhead.playing) {
        const before = playhead.t
        if (playhead.last) playhead.t = Math.min(replay.total, playhead.t + Math.min(80, now - playhead.last) * settings.current.speed)
        const soundAt = replay.hitAt === null ? null : replay.hitAt + bundle.skill.staging.soundOffset
        if (audio.current.soundOn && soundAt !== null && before <= soundAt && playhead.t > soundAt) audio.current.play(bundle.skill.staging.volume)
        playhead.last = now
        if (playhead.t >= replay.total) { if (settings.current.loop) playhead.t = 0; else playhead.playing = false }
      }
      const s = combatSample(replay, playhead.t)
      playhead.frame = s.frame; playhead.phase = s.phase; playhead.publish()
      raf = requestAnimationFrame(tick)
    }
    playhead.request = () => playhead.publish()
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); playhead.playing = false; playhead.last = 0; playhead.request = () => undefined }
  }, [playhead, replay, bundle.skill.staging.soundOffset, bundle.skill.staging.volume])
  useEffect(() => {
    paintRef.current = () => {
    const time = Math.min(replay.total, playhead.t)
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
    if (effectsOn && sinceHit >= 0 && sinceHit < staging.shakeMs) {
      const amount = staging.shake * (1 - sinceHit / staging.shakeMs)
      ctx.translate(Math.round(Math.sin(sinceHit * 0.43) * amount), Math.round(Math.cos(sinceHit * 0.31) * amount / 2))
    }
    if (mapBitmap) {
      ctx.globalAlpha = 0.65
      const ratio = Math.min(COMBAT_WIDTH / mapBitmap.width, 130 / mapBitmap.height)
      ctx.drawImage(mapBitmap, (COMBAT_WIDTH - mapBitmap.width * ratio) / 2, 8, mapBitmap.width * ratio, mapBitmap.height * ratio)
      ctx.globalAlpha = 1
    }
    ctx.fillStyle = '#242d38'; ctx.fillRect(0, COMBAT_FLOOR, COMBAT_WIDTH, 1)
    ctx.fillStyle = '#697887'; ctx.font = '6px sans-serif'; ctx.fillText('단일 지상 통로 · px', 6, 177)
    ctx.fillStyle = '#465462'; ctx.fillRect(scene.wallX, COMBAT_FLOOR - 46, 3, 50)
    if (propBitmap && prop?.presentation?.kind === 'prop') {
      const p = prop.presentation.data
      ctx.drawImage(propBitmap, scene.propX - p.anchor[0], COMBAT_FLOOR - p.anchor[1])
    }
    const drawActor = (bitmap: ImageBitmap | null, motion: MotionView | null, f: number, x: number, flip: boolean, flash: number): void => {
      if (!bitmap || !motion) return
      sprite(ctx, { bitmap, frameWidth: motion.sheet.frameWidth, frameHeight: motion.sheet.frameHeight }, f, Math.round(x - motion.sheet.frameWidth / 2), COMBAT_FLOOR - motion.sheet.frameHeight, flip, flash, 1,
        `${parseInt(c.flashColor.slice(1, 3), 16)},${parseInt(c.flashColor.slice(3, 5), 16)},${parseInt(c.flashColor.slice(5, 7), 16)}`)
    }
    const tDurations = tMotion ? durationsOf(tMotion) : [100]
    const tTotal = tDurations.reduce((x, y) => x + y, 0)
    const targetClock = time - (c.hitstopTarget !== 'attacker' && replay.hitAt !== null ? Math.min(bundle.skill.staging.hitstop, Math.max(0, time - replay.hitAt)) : 0)
    const tFrame = reaction ? frameAt(sample.targetTime, tDurations) : frameAt(sample.targetState === 'idle' ? targetClock % tTotal : 0, tDurations)
    const flash = effectsOn && sinceHit >= 0 && sinceHit < bundle.skill.staging.flash ? c.flashStrength / 100 : 0
    const trails = bundle.skill.effects.filter((ref) => bundle.effects.some((e) => e.id === ref.effect && e.style === 'trail'))
    if (effectsOn && aBitmap && a) for (const instance of trails) {
      const effect = bundle.effects.find((e) => e.id === instance.effect)
      if (effect?.style !== 'trail' || (instance.when === 'hit' && replay.hitAt === null)) continue
      const at = instance.at === 'hit' ? replay.hitAt : instance.at === 'start' ? 0 : replay.samples.find((s) => s.frame >= instance.frame)?.time ?? null
      if (at === null || time < at || time - at >= effect.params.lifeMs) continue
      for (let j = effect.params.count; j > 0; j--) {
        const old = combatSample(replay, Math.max(at, time - j * effect.params.gapMs))
        sprite(ctx, { bitmap: aBitmap, frameWidth: a.sheet.frameWidth, frameHeight: a.sheet.frameHeight }, old.frame, old.attackerX - a.sheet.frameWidth / 2, COMBAT_FLOOR - a.sheet.frameHeight, false, 0, effect.params.alpha / 100 / (j + 1))
      }
    }
    drawActor(tBitmap, tMotion, tFrame, sample.targetX, true, flash)
    drawActor(aBitmap, a, sample.frame, sample.attackerX, false, 0)
    if (effectsOn) bundle.skill.effects.forEach((instance, i) => {
      const effect = bundle.effects.find((e) => e.id === instance.effect)
      if (!effect || (instance.when === 'hit' && replay.hitAt === null)) return
      const at = instance.at === 'hit' ? replay.hitAt : instance.at === 'start' ? 0 : replay.samples.find((s) => s.frame >= instance.frame)?.time ?? null
      if (at === null || time < at) return
      const atSample = combatSample(replay, at)
      const originX = instance.attach === 'attacker' ? sample.attackerX : instance.attach === 'target' ? sample.targetX : atSample.targetX
      const originY = instance.attach === 'ground' ? COMBAT_FLOOR : COMBAT_FLOOR - (tMotion?.sheet.frameHeight ?? 30) / 2
      if (effect.style === 'trail') return
      drawEffect(ctx, effect, time - at, { x: originX + instance.offsetX, y: originY + instance.offsetY }, { seed: 42 + i, scale: instance.scale, flip: instance.flip, targetColors: target?.paletteSwatches ?? [], sheet: images.get(`e:${effect.id}`) ?? null })
    })
    if (boxes) {
      const box = (b: CombatBox, color: string): void => { ctx.strokeStyle = color; ctx.lineWidth = 0.5; ctx.strokeRect(b.x, b.y, b.width, b.height) }
      box(sample.hurtbox, '#68c4ef'); if (sample.active) box(sample.hitbox, '#f4b56c'); if (obstacle) box(obstacle, '#d88cf1')
    }
    ctx.restore()
    if (effectsOn && sinceHit >= 0 && sinceHit < 100 && staging.screenFlash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${staging.screenFlash / 100 * (1 - sinceHit / 100)})`
      ctx.fillRect(0, 0, COMBAT_WIDTH, 186)
    }
    playhead.publish()
    return true
    }
    paintRef.current()
  }, [aBitmap, mapBitmap, propBitmap, a, tMotion, sample, scene, bundle, c, time, replay, boxes, effectsOn, images, target, obstacle, prop, idle, playhead])
  useEffect(() => {
    if (!control) return
    const state = (): StageState => {
      const s = combatSample(replay, playhead.t), intent = a?.frameIntents?.[s.frame]
      return { target: control, showing: '스킬·피격 판정', playing: playhead.playing, loop, speed, timeMs: Math.round(playhead.t), totalMs: replay.total,
        animFrame: s.frame + 1, frames: a?.sheet.frameCount ?? 1, phase: s.phase, frozen: s.hitstop,
        intent: intent?.intent ?? null, next: intent?.next ?? s.next, events: [s.phase, `HP ${s.hp}`], scene: replay.hitAt === null ? 'miss' : 'hit' }
    }
    const starts = (a ? durationsOf(a) : [100]).map((_, frame) => replay.samples.find((s) => s.frame >= frame)?.time ?? replay.total)
    return registerStage({ target: control,
      status: () => {
        if (!a || !idle) return { ready: false, reason: '등록 동작이 없습니다.', hard: true }
        if (!aBitmap || !images.has(`t:${idle.name}`) || (map && !mapBitmap) || (prop && !propBitmap)) return { ready: false, reason: '사용할 그림을 읽는 중입니다.', hard: false }
        if (bundle.effects.some((e) => e.style === 'sheet' && !images.has(`e:${e.id}`))) return { ready: false, reason: '이펙트 시트를 읽는 중입니다.', hard: false }
        return { ready: true }
      },
      state, timeline: () => ({ contactMs: replay.hitAt ?? -1, hitstopMs: bundle.skill.staging.hitstop, totalMs: replay.total,
        frames: starts.map((start, i) => ({ animFrame: i + 1, startMs: start, endMs: starts[i + 1] ?? replay.total, phase: combatSample(replay, start).phase, intent: a?.frameIntents?.[i]?.intent ?? null })),
        effects: bundle.skill.effects.flatMap((ref) => {
          const effect = bundle.effects.find((e) => e.id === ref.effect)
          const at = ref.at === 'hit' ? replay.hitAt : ref.at === 'start' ? 0 : starts[ref.frame]
          if (!effect || at === null || at === undefined || (ref.when === 'hit' && replay.hitAt === null)) return []
          return [{ name: effect.name, effect: effect.id, at: ref.at, when: ref.when, attach: ref.attach, startMs: at, endMs: Math.min(replay.total, at + effectLife(effect, replay.total - at)) }]
        }) }),
      timeFor: (at) => {
        if (at.timeMs !== null) return Math.max(0, Math.min(replay.total, at.timeMs))
        if (at.animFrame !== null) return starts[at.animFrame - 1] ?? '프레임 범위를 넘습니다.'
        if (at.moment === 'start') return 0
        if (at.moment === 'end') return replay.total
        if (at.moment && replay.hitAt === null) return '이 조건은 빗나갑니다. 접촉 시점이 없습니다.'
        if (at.moment === 'before-contact') return Math.max(0, replay.hitAt! - 8)
        if (at.moment === 'contact') return replay.hitAt!
        if (at.moment === 'after-hitstop') return Math.min(replay.total, replay.hitAt! + bundle.skill.staging.hitstop + 80)
        return playhead.t
      },
      apply: (change: PlaybackChange) => { if (change.loop !== null) setLoop(change.loop); if (change.speed !== null) setSpeed(change.speed); if (change.action === 'play') playhead.play(playhead.t >= replay.total ? 0 : playhead.t); if (change.action === 'pause') playhead.seek(playhead.t) },
      applied: (change) => (change.loop === null || settings.current.loop === change.loop) && (change.speed === null || settings.current.speed === change.speed),
      reveal: () => canvas.current?.scrollIntoView({ block: 'nearest' }), seek: (t) => playhead.seek(t),
      paint: () => paintRef.current(), png: () => canvas.current?.toDataURL('image/png').split(',')[1] ?? null })
  }, [control, replay, playhead, a, idle, aBitmap, images, map, mapBitmap, prop, propBitmap, bundle, loop, speed])
  const intent = a?.frameIntents?.[sample.frame]
  const selectedReaction = sample.targetState !== 'idle' && !reaction
  return <section className="combat-replay" aria-label="스킬 판정 재생">
    <div className="combat-stage"><canvas ref={canvas} width={COMBAT_WIDTH * 3} height={186 * 3} role="img" aria-label="공격자와 피격자 · 스킬 판정" /></div>
    <div className="combat-toolbar">
      <Button onClick={() => playhead.playing ? playhead.seek(time) : playhead.play(time >= replay.total ? 0 : time)}>{playhead.playing ? '일시정지' : '재생'}</Button>
      <Button onClick={() => playhead.seek(0)}>처음</Button>
      <label className="fx-check"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} />공격·피격 영역 보기</label>
      <label className="fx-check"><input type="checkbox" checked={effectsOn} onChange={(e) => setEffectsOn(e.target.checked)} />효과</label>
      <Button pressed={loop} onClick={() => setLoop(!loop)}>반복</Button>
      <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(e) => { if (e.target.checked) sound.unlock(); setSoundOn(e.target.checked) }} />임시 타격음</label>
      <span className="caption">{Math.round(time)} / {replay.total}ms</span>
    </div>
    <input type="range" aria-label="스킬 시점" min={0} max={replay.total} value={Math.min(time, replay.total)} onChange={(e) => playhead.seek(Number(e.target.value))} />
    <div className="combat-events">{replay.events.map((e, i) => <button key={i} onClick={() => playhead.seek(e.time)}>{e.label}<small>{e.time}ms</small></button>)}</div>
    <div className="combat-readout" aria-live="polite"><b>{sample.phase}</b><span>HP {sample.hp}/{scene.targetHp} · 재사용까지 {sample.cooldown}ms</span><span>{sample.targetCanAct ? '대상 행동 가능' : sample.targetState === 'dead' ? '사망 · 행동 불가' : sample.hitstop ? '타격 정지 · 행동 불가' : '경직 · 행동 불가'}</span></div>
    <p className="caption">다음: {sample.next} · 공격 시작 뒤 {sample.attackerTime}ms · 맞은 뒤 {sample.targetTime}ms</p>
    {sound.problem && <p role="alert">{sound.problem}</p>}
    <div className="combat-intent"><b>프레임 {sample.frame + 1} · {intent?.intent ?? '적어 둔 것 없음'}</b><span>{intent?.next ?? '이 프레임이 하는 일은 에셋 화면의 ‘애니메이션 만들기’에서 적습니다.'}</span></div>
    {a?.keyPoses && <details className="combat-poses"><summary>이 동작의 핵심 자세 · 프레임 {a.keyPoses.frames.join(', ')}</summary><img src={a.keyPoses.image} alt="이미지 생성으로 만든 핵심 자세 원본" /></details>}
    <p className="caption">{replay.hitAt === null ? '빗나감 · 피해와 밀림 없음' : `${replay.hitAt}ms에 공격 영역이 피격 영역에 닿아 한 번 맞음`}{replay.wallAt !== null ? ` · 벽/프롭 정지 ${replay.wallAt}ms` : ''}{selectedReaction ? ' · 피격 동작 미연결: 현재 그림을 유지합니다.' : ''}</p>
    <p className="caption">앱이 계산한 미리보기입니다. 맵은 배경으로만 쓰고, 벽과 프롭은 이 한 줄 통로에서만 막습니다. 맵 위를 돌아다니는 시험은 ‘맵 전투’에서 합니다.</p>
  </section>
}

export function CombatReplay(props: Parameters<typeof LaneCombatReplay>[0]) {
  return props.scene.arena ? <ArenaReplay {...props} scene={{ ...props.scene, arena: props.scene.arena }} /> : <LaneCombatReplay {...props} />
}
