import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { CharacterView, StageTarget, WeaponItem } from '../../shared/types'
import { ARENA_H, ARENA_STEP, ARENA_W, createArena, deliveryOf, stepArena, type ArenaInput, type ArenaScene, type ArenaState, type CombatEvent } from '../../shared/arena'
import { DEFAULT_COMBAT, frameAt, type CombatCheck, type CombatScene, type CombatView } from '../../shared/combat'
import type { PlayBundle } from '../../shared/playAssets'
import type { SkillLookCapture } from '../../shared/skillAgentTools'
import { registerStage, type PlaybackChange } from '../control/appControl'
import { Button } from '../ui'
import { arenaShake, drawArena, drawArenaGhost, drawArenaGround, bodyFrame, rehearsalFrame, openArena, openFight, sampleArena, useArenaPicture, type ArenaMarks, type ArenaPicture, type ArenaPose } from './arenaPicture'
import { fightCamera, seenState, type FightCamera, type FightLook } from './fightCamera'
import { Playhead, usePlayhead } from './playback'
import { CombatEvents, CombatHpGraph } from './ValueGraph'
import { attachedEffectEvents, useCombatView } from './combatPlayback'
import type { NamedStatuses } from './useSkillStatus'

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
  rangeCheck?: boolean; inspect?: boolean; caseView?: CombatView; placementOnly?: boolean; comparison?: CombatCheck; focus?: { time: number; event: CombatEvent | null }
  onLookFrames?: (frames: SkillLookCapture[]) => void
  /** 맵에서 싸워 보기: the event list also names the skill's attached effects where the scene draws them. */
  effectRows?: boolean
  /** The words on the button that ends playing by hand. */
  stopWord?: string
  /** What lies behind the figures while a fight is recorded: they are then as large as when it is looked at again. */
  recordLook?: Omit<FightLook, 'extent'>
  onRecord?: (arena: ArenaScene) => void
}

/** The fight drawn beside or under this one, by the values it was recorded with. */
export interface PastArena {
  picture: ArenaPicture; mode: 'over' | 'side'; label: string
  look: FightLook
  /** Drawn over one side: `state` is what it shows, `under` the past drawn beneath it, `before` that it is the past side. */
  drawMarks: (marks: ArenaMarks, state: ArenaState, under: ArenaState | null, before: boolean) => void
}
interface ArenaStageProps extends Omit<ArenaReplayProps, 'bundle' | 'scene' | 'attacker' | 'target' | 'item' | 'named' | 'map' | 'prop' | 'effectSheets'> {
  picture: ArenaPicture
  past?: PastArena | null
  /** Handles over the stage; places are in per cent of it, by the camera. Not while it is played by hand. */
  handles?: (state: ArenaState, camera: Pick<FightCamera, 'x' | 'y' | 'width' | 'height'>) => ReactNode
  /** Under the time slider, in place of the hit points and the event list. */
  under?: ReactNode
  onLive?: (live: boolean) => void
}

export function ArenaReplay({ bundle, scene, attacker, target, item, named, map, prop, effectSheets, ...rest }: ArenaReplayProps & { scene: CombatScene & { arena: ArenaScene } }) {
  const gameView = useCombatView(rest.gameId)
  const picture = useArenaPicture(rest.gameId, { bundle, scene, attacker, target, item, named, map, prop, effectSheets }, rest.caseView ?? gameView, !!rest.inspect && !!deliveryOf(bundle.skill), rest.placementOnly)
  return <ArenaStage {...rest} picture={picture} />
}

export function ArenaStage({ picture, past = null, handles, under, stopWord = '조작 끝내기 (기록 저장)', onLive, recordLook, playhead, control, onRecord, inspect, rangeCheck, caseView, placementOnly, comparison, focus, onLookFrames, quiet, layout, effectRows }: ArenaStageProps) {
  const { bundle, arena, view, rules, durations, replay, attack, attackImage, targetImage } = picture
  const skill = bundle.skill, c = skill.combat ?? DEFAULT_COMBAT
  const paintRef = useRef<(at?: number) => boolean>(() => false)
  const captured = useRef(false)
  const canvas = useRef<HTMLCanvasElement>(null), liveState = useRef<ArenaState | null>(null)
  const overlayCanvas = useRef<HTMLCanvasElement>(null)
  const pastCanvas = useRef<HTMLCanvasElement>(null), pastOverlay = useRef<HTMLCanvasElement>(null)
  const livePoses = useRef<ArenaPose[]>([])
  const keys = useRef(new Set<string>()), aim = useRef(arena.aim), inputs = useRef<ArenaInput[]>([])
  const [live, setLive] = useState(false), [, setLiveTick] = useState(0), [showBoxes, setBoxes] = useState(!past)
  const boxes = showBoxes && !onLookFrames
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
  const sided = !live && past?.mode === 'side', look = live ? null : past?.look ?? null, liveLook = live ? past?.look ?? recordLook : undefined
  const [size, setSize] = useState({ width: 0, height: 0 })
  const fitted = useMemo(() => look && size.width && size.height ? fightCamera(look.extent, size, window.devicePixelRatio || 1) : null, [look, size])
  const liveView = liveLook ? recordView(picture) : WHOLE_MAP
  const camera = useMemo(() => caseView ? caseCamera(picture, godotEvents ?? EMPTY_EVENTS) : null, [picture, caseView, godotEvents])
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
    keys.current.clear(); setLive(false); onLive?.(false)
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
          livePoses.current.push({ time: s.time, x: s.x, y: s.y, aimX: s.aimX, aimY: s.aimY, clock: s.clock, castAt: s.castAt,
            facing: s.facing, targets: s.targets.map(({ id, x, y }) => ({ id, x, y })),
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
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = stage
      setSize((was) => was.width === width && was.height === height ? was : { width, height })
      paintRef.current()
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [onLookFrames, look !== null])
  /** Each side by its own values, all in the one view that holds both fights. */
  const paintFight = (at: number, state: ArenaState): void => {
    if (!past || !fitted) return
    const was = past.picture.ready ? sampleArena(past.picture.replay, at, arena.durationMs) : null
    const side = (base: HTMLCanvasElement | null, over: HTMLCanvasElement | null, main: ArenaPicture, moment: ArenaState, under: ArenaState | null): void => {
      const to = base?.getContext('2d')
      if (!base || !to) return
      const pixels = window.devicePixelRatio || 1, width = Math.round(size.width * pixels), height = Math.round(size.height * pixels)
      if (base.width !== width) base.width = width
      if (base.height !== height) base.height = height
      const shake = arenaShake(main, moment), seen = seenState(moment, fitted), before = under && seenState(under, fitted), marks = marksOn(over, fitted, shake)
      const room = openFight(to, fitted, past.look, shake, seen)
      drawArenaGround(to, main, boxes ? marks : null, boxes, room)
      if (before) drawArenaGhost(to, past.picture, { at, state: before, game: true }, arenaShake(past.picture, under), fitted, width / fitted.width)
      drawArena(to, main, { at, state: seen, marks: boxes ? marks : null, boxes, inspect, game: true })
      if (marks) past.drawMarks(marks, seen, before, main === past.picture)
    }
    if (was && sided) side(pastCanvas.current, pastOverlay.current, past.picture, was, null)
    side(canvas.current, overlayCanvas.current, picture, state, sided ? null : was)
  }
  useEffect(() => {
    paintRef.current = (at = playhead.t) => {
    const state = live && liveState.current ? liveState.current : sampleArena(replay, at, arena.durationMs)
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !picture.ready) return false
    const shake = arenaShake(picture, state, selected)
    if (past && fitted && !live) {
      paintFight(at, state)
      return true
    }
    const marks = marksOn(overlayCanvas.current, liveLook ? liveView : camera, shake)
    const room = liveLook ? openFight(ctx, liveView, liveLook, shake, state) : false
    if (!liveLook) openArena(ctx, camera, shake)
    drawArenaGround(ctx, picture, marks, boxes, room)
    drawArena(ctx, picture, { at, state, poses: live ? livePoses.current : null, marks, boxes, game: !!liveLook, selected, rangeCheck: rangeCheck && !live, caseView: !!caseView, inspect, hp: targetHp })
    return true
    }
    if (!onLookFrames) { paintRef.current(); return }
    const image = canvas.current
    if (captured.current || !image || !picture.complete) return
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
      stage: <section className="combat-replay arena-replay" aria-label={caseView ? '스킬 판정 재생' : '맵 전투 재생'}><div className="combat-stage"><div className="arena-stage-paint" style={{ '--arena-ratio': (camera?.width ?? ARENA_W) / (camera?.height ?? ARENA_H) } as CSSProperties}><canvas ref={canvas} width={(camera?.width ?? ARENA_W) * 3} height={(camera?.height ?? ARENA_H) * 3} tabIndex={placementOnly ? undefined : 0} aria-label={caseView ? '스킬 판정 화면' : '맵 전투 화면'} onKeyDown={(e) => { if (!live) return; if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd'].includes(e.key)) { e.preventDefault(); keys.current.add(e.key) } }} onKeyUp={(e) => keys.current.delete(e.key)} onBlur={() => keys.current.clear()} onPointerMove={(e) => { if (!live) return; const r = e.currentTarget.getBoundingClientRect(); aim.current = { x: Math.max(6, Math.min(314, (e.clientX - r.left) / r.width * ARENA_W)), y: Math.max(6, Math.min(202, (e.clientY - r.top) / r.height * ARENA_H)) } }} /><canvas ref={overlayCanvas} className="arena-stage-overlay" aria-hidden="true" />{!live && handles?.(state, camera ?? WHOLE_MAP)}</div></div></section>,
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
    {inspect && !caseView && !look && <p className="caption combat-view-mode">{view === 'side' ? '옆보기' : '위보기'}</p>}
    <div className="combat-stage" data-side={sided || undefined} data-fight={look ? true : undefined}>{sided && <div className="arena-stage-paint" style={{ '--arena-ratio': ARENA_W / ARENA_H } as CSSProperties}><canvas ref={pastCanvas} aria-label="기록할 때의 화면" /><canvas ref={pastOverlay} className="arena-stage-overlay" aria-hidden="true" /><span className="fight-side">{past?.label}</span></div>}<div className="arena-stage-paint" style={{ '--arena-ratio': (camera?.width ?? ARENA_W) / (camera?.height ?? ARENA_H) } as CSSProperties}><canvas ref={canvas} key={look ? 'fight' : 'map'} width={look ? undefined : (camera?.width ?? ARENA_W) * 3} height={look ? undefined : (camera?.height ?? ARENA_H) * 3} tabIndex={placementOnly ? undefined : 0} aria-label={caseView ? '스킬 판정 화면' : '맵 전투 화면'} onKeyDown={(e) => { if (!live) return; if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd'].includes(e.key)) { e.preventDefault(); keys.current.add(e.key) } }} onKeyUp={(e) => keys.current.delete(e.key)} onBlur={() => keys.current.clear()} onPointerMove={(e) => { if (!live) return; const r = e.currentTarget.getBoundingClientRect(); aim.current = { x: Math.max(6, Math.min(314, (e.clientX - r.left) / r.width * ARENA_W)), y: Math.max(6, Math.min(202, liveView.y + (e.clientY - r.top) / r.height * ARENA_H)) } }} /><canvas ref={overlayCanvas} className="arena-stage-overlay" aria-hidden="true" />{!live && past && <span className="fight-side">{sided ? '지금' : <><b data-side="past">파랑 = 전</b> · 제 색 = 지금</>}{fitted && fitted.hidden.size > 0 && ` · 화면 밖: ${[...fitted.hidden].join(', ')}`}</span>}{fitted && handles?.(state, fitted)}</div></div>
    {placementOnly ? <div className="combat-readout"><b>실행 전 배치</b>{arena.targets.map((t) => <span key={t.id}>{t.id} · HP {t.hp}</span>)}</div> : <>
    <div className="combat-toolbar"><Button disabled={live} onClick={() => playhead.playing ? playhead.seek(playhead.t) : playhead.play(playhead.t >= arena.durationMs ? 0 : playhead.t)}>{playhead.playing ? '일시정지' : '기록 재생'}</Button><Button disabled={live} variant="text" onClick={() => playhead.seek(0)}>처음</Button>{onRecord && <Button onClick={() => { if (live) { stop(); return }; playhead.seek(0); liveState.current = createArena(arena); livePoses.current = []; inputs.current = []; aim.current = arena.aim; setLive(true); onLive?.(true); canvas.current?.focus() }}>{live ? stopWord : '직접 조작해 기록하기'}</Button>}<label className="fx-check"><input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} />공격·피격 범위 보기</label></div>
    {onRecord && (live || !quiet) && <p className="caption">{live ? '장면 한 번 누르기 → WASD·방향키 이동 · 마우스 조준 · Space 발사(누르고 있으면 계속) · 15초 뒤 끝남' : '기록 재생 · 직접 조작해 기록하기'}</p>}
    {!live && <input type="range" aria-label={caseView ? '스킬 시점' : '맵 전투 시점'} min={0} max={arena.durationMs} value={Math.min(time, arena.durationMs)} onChange={(e) => playhead.seek(Number(e.target.value))} />}
    {!live && under ? under : <>
    <div className="combat-readout"><b>{Math.round(hpEvents ? time : state.time)}ms</b><span>재사용까지 {Math.max(0, state.readyAt - state.time)}ms</span>{state.targets.map((t) => <span key={t.id}>{t.id} · HP {Math.round((selected?.targetId === t.id ? selected.hpAfter : null) ?? targetHp(t, time))} · {t.hits}회 접촉{state.time < t.stunUntil ? ' · 경직' : ''}</span>)}</div>
    {inspect && !live ? <>
      <CombatEvents effects={bundle.effects} motionEvents={bundle.skill.version === 2 ? bundle.skill.motionEvents : undefined} events={listed} selected={selected} compare={comparison} quiet={quiet} onSelect={(event) => { setPicked(event); playhead.seek(event.timeMs) }} />
      <CombatHpGraph targets={arena.targets} events={hpEvents ?? events}
        selected={selected} time={Math.min(time, arena.durationMs)} total={arena.durationMs} />
    </> : <div className="arena-log" aria-label="맵 전투 접촉 기록">{state.events.slice(-8).map((e, i) => <span key={`${e.time}-${i}`}>{e.time}ms · {e.label}</span>)}</div>}
    </>}</>}
  </section>
}

const EMPTY_EVENTS: CombatEvent[] = []
const WHOLE_MAP = { x: 0, y: 0, width: ARENA_W, height: ARENA_H }
/** While recording the map keeps its size on screen. From the side nobody moves up or down, so it goes up as far as the highest head needs and the lowest feet allow. */
function recordView({ arena, view, attack, victim, scale }: ArenaPicture): typeof WHOLE_MAP {
  if (view !== 'side' || !attack || !victim) return WHOLE_MAP
  const head = Math.min(arena.attacker.y - bodyFrame(attack, scale.attacker, true).top, ...arena.targets.map(({ y }) => y - bodyFrame(victim, scale.target, true).top))
  const feet = Math.max(arena.attacker.y, ...arena.targets.map(({ y }) => y))
  return { ...WHOLE_MAP, y: Math.min(0, Math.max(Math.floor(head) - 4, feet + 24 - ARENA_H)) }
}

function caseCamera(picture: ArenaPicture, events: CombatEvent[]) {
  const { arena, attack, victim } = picture
  const above = Math.max(52, attack && picture.view === 'top' && picture.attacker?.directions ? rehearsalFrame(picture, attack, 'attacker').top + 4 : 0,
    victim && picture.view === 'top' && picture.target?.directions ? rehearsalFrame(picture, victim, 'target').top + 4 : 0)
  const points = [arena.attacker, ...arena.targets]
  for (const event of events) for (const key of ['attacker', 'target', 'projectile']) {
    const point = event.anchors[key]
    if (point) points.push(point)
  }
  const left = Math.min(...points.map((point) => point.x)) - 28, right = Math.max(...points.map((point) => point.x)) + 28
  const top = Math.min(...points.map((point) => point.y)) - above, bottom = Math.max(...points.map((point) => point.y)) + 25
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

/** The annotation canvas at the screen's own resolution, cleared; null without one on screen. */
function marksOn(surface: HTMLCanvasElement | null, camera: ReturnType<typeof caseCamera> | null, shake: { x: number; y: number }): ArenaMarks | null {
  const ctx = surface?.getContext('2d'), width = surface?.clientWidth ?? 0, height = surface?.clientHeight ?? 0
  if (!surface || !ctx || !width || !height) return null
  const scale = width / (camera?.width ?? ARENA_W), sy = height / (camera?.height ?? ARENA_H)
  const pixelRatio = window.devicePixelRatio || 1
  const pixelsWide = Math.round(width * pixelRatio), pixelsHigh = Math.round(height * pixelRatio)
  if (surface.width !== pixelsWide) surface.width = pixelsWide
  if (surface.height !== pixelsHigh) surface.height = pixelsHigh
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  return { ctx, width, height, overlay: { width, below: true, point: ({ x, y }) => ({
    x: Math.round((x + shake.x - (camera?.x ?? 0)) * scale) + 0.5,
    y: Math.round((y + shake.y - (camera?.y ?? 0)) * sy) + 0.5
  }) } }
}
