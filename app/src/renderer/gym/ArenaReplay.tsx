import { useEffect, useMemo, useRef, useState } from 'react'
import type { CharacterView, MotionView, StageTarget } from '../../shared/types'
import { ARENA_H, ARENA_STEP, ARENA_W, createArena, deliveryOf, simulateArena, stepArena, type ArenaInput, type ArenaScene, type ArenaState } from '../../shared/arena'
import { DEFAULT_COMBAT, frameAt, type CombatScene } from '../../shared/combat'
import type { PlayBundle } from '../../shared/playAssets'
import { useSheetBitmap } from '../assets/sprite'
import { registerStage, type PlaybackChange } from '../control/appControl'
import { Button } from '../ui'
import { Playhead, usePlayhead } from './StageView'
import { sprite } from './effectsDraw'
import { decodeImage, drawEffect } from './playDraw'

export interface ArenaReplayProps {
  bundle: PlayBundle; scene: CombatScene; attacker: CharacterView | null; target: CharacterView | null
  map?: CharacterView | null; prop?: CharacterView | null; playhead: Playhead
  effectSheets?: ReadonlyMap<string, string>; control?: StageTarget | null
  onRecord?: (arena: ArenaScene) => void; onCell?: (x: number, y: number) => void
}
const durationsOf = (m: MotionView): number[] => m.durations ?? Array.from({ length: m.sheet.frameCount }, () => Math.round(1000 / (m.fps || 10)))
const EMPTY = new Map<string, string>()
export function ArenaReplay({ bundle, scene, attacker, target, map = null, prop = null, playhead, effectSheets = EMPTY, control, onRecord, onCell }: ArenaReplayProps & { scene: CombatScene & { arena: ArenaScene } }) {
  const arena = scene.arena, skill = bundle.skill, c = skill.combat ?? DEFAULT_COMBAT, d = deliveryOf(skill)
  const attack = attacker?.motions.find((m) => m.name === skill.motion) ?? null
  const idle = attacker?.motions.find((m) => m.name === 'idle') ?? attack
  const victim = target?.motions.find((m) => m.name === 'idle') ?? target?.motions[0] ?? null
  const attackImage = useSheetBitmap(attack?.sheet.image ?? null), idleImage = useSheetBitmap(idle?.sheet.image ?? null)
  const targetImage = useSheetBitmap(victim?.sheet.image ?? null), propImage = useSheetBitmap(prop?.motions[0]?.sheet.image ?? null)
  const durations = useMemo(() => attack ? durationsOf(attack) : [100], [attack])
  const replay = useMemo(() => simulateArena(skill, c, arena, durations), [skill, c, arena, durations])
  const paintRef = useRef<() => boolean>(() => false)
  const canvas = useRef<HTMLCanvasElement>(null), liveState = useRef<ArenaState | null>(null)
  const keys = useRef(new Set<string>()), aim = useRef(arena.aim), inputs = useRef<ArenaInput[]>([])
  const [live, setLive] = useState(false), [liveTick, setLiveTick] = useState(0), [boxes, setBoxes] = useState(true)
  const [effectImages, setEffectImages] = useState<ReadonlyMap<string, ImageBitmap>>(new Map())
  const [speed, setSpeed] = useState(1), [loop, setLoop] = useState(false)
  const settings = useRef({ speed, loop }); settings.current = { speed, loop }
  const time = usePlayhead(playhead)
  const state = live && liveState.current ? liveState.current : replay[Math.min(replay.length - 1, Math.max(0, Math.floor(time / ARENA_STEP)))]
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
    let alive = true; const loaded: ImageBitmap[] = []
    void Promise.all([...effectSheets].map(async ([id, src]) => { const image = await decodeImage(src); if (image) loaded.push(image); return [id, image] as const })).then((items) => {
      if (alive) setEffectImages(new Map(items.flatMap(([id, image]) => image ? [[id, image]] : [])))
      else loaded.forEach((image) => image.close())
    })
    return () => { alive = false; loaded.forEach((image) => image.close()) }
  }, [effectSheets])
  useEffect(() => {
    let raf = 0, last = 0, budget = 0
    playhead.describe = (t) => `${Math.floor(t / 40)}`
    playhead.request = () => playhead.publish()
    const tick = (now: number): void => {
      const delta = last ? Math.min(80, now - last) : 0; last = now
      if (live && liveState.current) {
        budget += delta
        while (budget >= ARENA_STEP && liveState.current.time < 15000) {
          const k = keys.current, s = liveState.current
          const input: ArenaInput = { time: s.time, dx: Number(k.has('d') || k.has('ArrowRight')) - Number(k.has('a') || k.has('ArrowLeft')), dy: Number(k.has('s') || k.has('ArrowDown')) - Number(k.has('w') || k.has('ArrowUp')), fire: k.has(' '), aimX: aim.current.x, aimY: aim.current.y }
          const prev = inputs.current.at(-1)
          if (!prev || prev.dx !== input.dx || prev.dy !== input.dy || prev.fire !== input.fire || Math.hypot(prev.aimX - input.aimX, prev.aimY - input.aimY) >= 1) inputs.current.push(input)
          stepArena(s, arena, skill, c, durations, input); budget -= ARENA_STEP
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
  }, [live, arena, skill, c, durations, playhead])
  useEffect(() => {
    paintRef.current = () => {
    const state = live && liveState.current ? liveState.current : replay[Math.min(replay.length - 1, Math.max(0, Math.floor(playhead.t / ARENA_STEP)))]
    const ctx = canvas.current?.getContext('2d'); if (!ctx || !attackImage || !targetImage) return false
    ctx.setTransform(3, 0, 0, 3, 0, 0); ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#121b24'; ctx.fillRect(0, 0, ARENA_W, ARENA_H)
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
      if (boxes) { ctx.strokeStyle = '#dca773'; ctx.strokeRect(b.x, b.y, b.width, b.height) }
    }
    const actor = (image: ImageBitmap | null, m: MotionView | null, x: number, y: number, clock: number, flip: boolean, flash = 0, alpha = 1): void => {
      if (!image || !m) return
      ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(0.5, 0.5)
      sprite(ctx, { bitmap: image, frameWidth: m.sheet.frameWidth, frameHeight: m.sheet.frameHeight }, frameAt(clock, durationsOf(m)), -m.sheet.frameWidth / 2, -m.sheet.frameHeight, flip, flash, alpha)
      ctx.restore()
    }
    for (const t of [...state.targets].sort((a, b) => a.y - b.y)) {
      const invincible = t.defense === 'invincible' && state.time < t.invincibleMs
      const color = invincible ? '#c08cf2' : t.defense === 'block' ? '#f2ce78' : '#88bede'
      ctx.strokeStyle = color; ctx.beginPath(); ctx.ellipse(t.x, t.y, 9, 4, 0, 0, Math.PI * 2); ctx.stroke()
      const cycle = victim ? durationsOf(victim).reduce((a, b) => a + b, 0) : 100
      actor(targetImage, victim, t.x, t.y, state.time < t.stunUntil ? 0 : state.time % cycle, true, state.time - t.lastHit < skill.staging.flash ? c.flashStrength / 100 : 0, t.hp ? 1 : 0.2)
      ctx.fillStyle = '#0c1118'; ctx.fillRect(t.x - 12, t.y + 4, 24, 2)
      ctx.fillStyle = color; ctx.fillRect(t.x - 12, t.y + 4, 24 * t.hp / (arena.targets.find((v) => v.id === t.id)?.hp ?? 1), 2)
      ctx.font = '5px sans-serif'; ctx.fillText(`${t.id} ${Math.round(t.hp)}`, t.x - 12, t.y + 13)
    }
    const casting = state.time - state.castAt < durations.reduce((a, b) => a + b, 0)
    const idleDur = idle ? durationsOf(idle).reduce((a, b) => a + b, 0) : 100
    actor(casting ? attackImage : idleImage, casting ? attack : idle, state.x, state.y, casting ? state.time - state.castAt : state.time % idleDur, state.aimX < state.x)
    ctx.strokeStyle = '#92dbb7'; ctx.beginPath(); ctx.ellipse(state.x, state.y, 6, 3, 0, 0, Math.PI * 2); ctx.stroke()
    for (const shot of state.shots) {
      const age = state.time - shot.born
      ctx.beginPath(); ctx.arc(shot.x, shot.y, d.radius, 0, Math.PI * 2)
      ctx.strokeStyle = age < 0 ? '#ffc15f88' : '#ffbd60'; ctx.fillStyle = '#ed743c33'
      if (shot.kind === 'area') { ctx.fill(); ctx.stroke() }
      else if (age >= 0) {
        ctx.fillStyle = '#ed743c'; ctx.beginPath(); ctx.arc(shot.x, shot.y - 12, d.radius, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#ffe4a0'; ctx.fillRect(shot.x - 2, shot.y - 14, 3, 3)
        if (boxes) { ctx.strokeStyle = '#ffbd6066'; ctx.beginPath(); ctx.arc(shot.x, shot.y, d.radius, 0, Math.PI * 2); ctx.stroke() }
      }
    }
    ctx.strokeStyle = '#d4e5ed99'; ctx.beginPath(); ctx.moveTo(state.aimX - 4, state.aimY); ctx.lineTo(state.aimX + 4, state.aimY); ctx.moveTo(state.aimX, state.aimY - 4); ctx.lineTo(state.aimX, state.aimY + 4); ctx.stroke()
    for (const event of state.events.filter((e) => state.time - e.time < 1000)) {
      const age = state.time - event.time
      for (const [i, ref] of skill.effects.entries()) {
        if (event.kind !== 'hit' && event.kind !== 'block' && !(event.kind === 'cast' && ref.at === 'start')) continue
        if (event.kind !== 'cast' && ref.at !== 'hit') continue
        const effect = bundle.effects.find((e) => e.id === ref.effect)
        if (effect) drawEffect(ctx, effect, age, { x: event.x + ref.offsetX, y: event.y - 12 + ref.offsetY }, { seed: 42 + i, scale: ref.scale, flip: ref.flip, targetColors: target?.paletteSwatches ?? [], sheet: effectImages.get(effect.id) ?? null })
      }
      if (event.damage === undefined || age > 700) continue
      ctx.fillStyle = event.kind === 'invincible' ? '#bf91ef' : '#ffe6b8'; ctx.font = '7px sans-serif'
      ctx.fillText(event.kind === 'invincible' ? '무적' : `−${event.damage}`, event.x - 6, event.y - 28 - age / 50)
    }
    ctx.fillStyle = '#a5b2be'; ctx.font = '5px sans-serif'; ctx.fillText('평면 충돌 맵 · 조준점은 바닥 좌표', 5, 8)
    return true
    }
    paintRef.current()
  }, [live, replay, playhead, state, liveTick, arena, attack, idle, victim, attackImage, idleImage, targetImage, propImage, map, target, skill, c, d, bundle, durations, boxes, effectImages])
  useEffect(() => {
    if (!control) return
    return registerStage({ target: control,
      status: () => attackImage && targetImage ? { ready: true } : { ready: false, reason: '그림을 불러오는 중입니다.', hard: false },
      state: () => {
        const sample = live && liveState.current ? liveState.current : replay[Math.min(replay.length - 1, Math.max(0, Math.floor(playhead.t / ARENA_STEP)))]
        const age = sample.time - sample.castAt, casting = age < durations.reduce((a, b) => a + b, 0)
        const frame = casting ? frameAt(age, durations) : 0, intent = casting ? attack?.frameIntents?.[frame] : null
        return { target: control, showing: '맵 전투', playing: live || playhead.playing, loop, speed, timeMs: sample.time, totalMs: arena.durationMs, animFrame: frame + 1, frames: durations.length,
          phase: casting ? '시전 동작' : sample.shots.length ? '공격 진행' : '이동·대기', frozen: sample.time < sample.stopUntil, intent: intent?.intent ?? null, next: intent?.next ?? null,
          events: [...sample.targets.map((t) => `${t.id} · HP ${t.hp} · ${t.hits}회 접촉`), ...sample.events.filter((e) => sample.time - e.time < 500).map((e) => e.label)], scene: sample.events.some((e) => e.target) ? 'hit' : 'miss' }
      },
      timeline: () => ({ contactMs: replay.at(-1)?.events.find((e) => e.kind === 'hit')?.time ?? -1, hitstopMs: skill.staging.hitstop, totalMs: arena.durationMs, frames: [], effects: [] }),
      timeFor: (at) => {
        if (at.timeMs !== null) return Math.max(0, Math.min(arena.durationMs, at.timeMs))
        if (at.animFrame !== null) return at.animFrame >= 1 && at.animFrame <= durations.length ? durations.slice(0, at.animFrame - 1).reduce((a, b) => a + b, 0) : '프레임 범위를 넘습니다.'
        if (at.moment === 'start') return 0
        if (at.moment === 'end') return arena.durationMs
        const contact = replay.at(-1)?.events.find((e) => e.target)?.time
        if (!at.moment) return playhead.t
        if (contact === undefined) return '이 기록에는 접촉이 없습니다.'
        if (at.moment === 'before-contact') return Math.max(0, contact - ARENA_STEP)
        return Math.min(arena.durationMs, contact + (at.moment === 'after-hitstop' ? skill.staging.hitstop + 80 : 0))
      },
      apply: (change: PlaybackChange) => { if (change.speed !== null) setSpeed(change.speed); if (change.loop !== null) setLoop(change.loop); if (change.action === 'play') playhead.play(playhead.t >= arena.durationMs ? 0 : playhead.t); if (change.action === 'pause') playhead.seek(playhead.t) },
      applied: (change) => (change.loop === null || settings.current.loop === change.loop) && (change.speed === null || settings.current.speed === change.speed), reveal: () => canvas.current?.scrollIntoView({ block: 'nearest' }),
      seek: (t) => playhead.seek(t), paint: () => paintRef.current(),
      png: () => canvas.current?.toDataURL('image/png').split(',')[1] ?? null
    })
  }, [control, attackImage, targetImage, attack, live, playhead, arena.durationMs, durations, replay, skill.staging.hitstop, loop, speed])
  return <div className="combat-replay arena-replay">
    <div className="combat-stage"><canvas ref={canvas} width={ARENA_W * 3} height={ARENA_H * 3} tabIndex={0} aria-label="맵 전투 화면" onKeyDown={(e) => { if (!live) return; if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd'].includes(e.key)) { e.preventDefault(); keys.current.add(e.key) } }} onKeyUp={(e) => keys.current.delete(e.key)} onBlur={() => keys.current.clear()} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); aim.current = { x: Math.max(6, Math.min(314, (e.clientX - r.left) / r.width * ARENA_W)), y: Math.max(6, Math.min(202, (e.clientY - r.top) / r.height * ARENA_H)) } }} onClick={(e) => { if (live || !onCell) return; const r = e.currentTarget.getBoundingClientRect(); onCell((e.clientX - r.left) / r.width * ARENA_W, (e.clientY - r.top) / r.height * ARENA_H) }} /></div>
    <div className="combat-toolbar"><Button disabled={live} onClick={() => playhead.playing ? playhead.seek(playhead.t) : playhead.play(playhead.t >= arena.durationMs ? 0 : playhead.t)}>{playhead.playing ? '일시정지' : '기록 재생'}</Button><Button disabled={live} variant="text" onClick={() => playhead.seek(0)}>처음</Button>{onRecord && <Button onClick={() => { if (live) { stop(); return }; playhead.seek(0); liveState.current = createArena(arena); inputs.current = []; aim.current = arena.aim; setLive(true); canvas.current?.focus() }}>{live ? '조작 끝내기 (기록 저장)' : '직접 조작해 기록하기'}</Button>}<label className="fx-check"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} />공격·피격 영역 보기</label></div>
    <p className="caption">{live ? '장면을 한 번 클릭한 뒤 조작하세요 · WASD/방향키 이동 · 마우스 조준 · Space 발사(누르고 있으면 계속 쏨) · 15초 뒤 저절로 끝남' : '조작 기록을 재생하거나 직접 움직여 보세요. 지형 편집 중에는 칸을 눌러 통행을 막습니다.'}</p>
    {!live && <input type="range" aria-label="맵 전투 시점" min={0} max={arena.durationMs} value={Math.min(time, arena.durationMs)} onChange={(e) => playhead.seek(Number(e.target.value))} />}
    <div className="combat-readout"><b>{Math.round(state.time)}ms</b><span>재사용까지 {Math.max(0, state.readyAt - state.time)}ms</span>{state.targets.map((t) => <span key={t.id}>{t.id} · HP {Math.round(t.hp)} · {t.hits}회 접촉{state.time < t.stunUntil ? ' · 경직' : ''}</span>)}</div>
    <div className="arena-log" aria-label="맵 전투 접촉 기록">{state.events.slice(-8).map((e, i) => <span key={`${e.time}-${i}`}>{e.time}ms · {e.label}</span>)}</div>
  </div>
}
