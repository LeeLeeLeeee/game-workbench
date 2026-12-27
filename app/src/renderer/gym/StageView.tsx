import { DEFAULT_COMBAT, type CombatView } from '../../shared/combat'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { isSkillGuidePath, pathPointAt, placePathPoint, skillPathRange, type SkillPathLink } from '../../shared/paths'
import type { MotionView, StageTarget, WeaponItem } from '../../shared/types'
import { playWindows, type EffectPalettes, soundWindows, type EffectFile, type PlayWindow, type SkillFile, type SoundWindow } from '../../shared/playAssets'
import type { SoundAudio } from '../assets/sound/useSoundAudio'
import { actorSprite, useHeldWeapon } from './heldWeapon'
import { useSheetBitmap } from '../assets/sprite'
import { Spinner } from '../ui'
import { formatGameScale } from '../assets/assetScale'
import { ignoreKey } from './keys'
import { controlTarget } from '../ui/decisionKeys'
import {
  activeEvents, baseAt, buildTimeline, effectWindows, frameAt, frozenAt, keepTime,
  layoutStage, phaseOf, resumeFrom, sceneAt, shapeAtScale, unionBox,
  type EffectProfile, type Scene, type SceneInput, type StageLayout, type Timeline
} from './effects'
import { motionDurations } from '../../shared/motionUse'
import type { PreviewResult } from '../../shared/skillFeedback'
import { feedbackProfile, feedbackSounds, feedbackWindows } from '../skills/feedbackPlay'
import type { Playhead } from './playback'
import { useOwnedBitmaps, useSheetInfo } from './stageAssets'
import { useStageControl } from './stageControl'
import { usePaintLoop } from './stageLoop'
import { activeWindows, type Live } from './stagePaint'
import { IntentLine, IntentPanel, Transport } from './StagePanels'
import { atGap, placeRadius, placeTarget } from './stagePlacement'
import { radiusJudgement, radiusPreview } from '../skills/skillSweep'
import { TimelineView } from './StageTimeline'

function pathGuidePaint(input: SceneInput, guide: SkillPathLink | undefined): Live['drawPathGuide'] {
  if (!guide || !isSkillGuidePath(guide.path)) return undefined
  const { tl, layout } = input
  const { path, placement, startFrame } = guide
  const start = tl.starts[startFrame]
  if (start === undefined) return undefined
  const from = baseAt(tl, start)
  const { end } = skillPathRange(path, from, baseAt(tl, tl.motionEnd))
  const originX = Math.round(sceneAt(input, start).attacker.x + layout.attacker.width / 2)
  const originY = Math.round(layout.floor)
  // The stage faces the attacker right. Its sprite flip only corrects the source pose.
  const place = (point: { x: number; y: number }) => placePathPoint(point, path, placement)
  const [first, ...rest] = path.points.map(place)
  return (ctx, time) => {
    ctx.save()
    ctx.translate(originX, originY)
    ctx.strokeStyle = '#76e3ff'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(first.x, first.y)
    for (const point of rest) ctx.lineTo(point.x, point.y)
    ctx.stroke()
    const now = baseAt(tl, time)
    if (now >= from && now <= end) {
      const point = place(pathPointAt(path.points, now - from))
      ctx.fillStyle = '#76e3ff'
      ctx.beginPath()
      ctx.arc(point.x, point.y, 2, 0, 2 * Math.PI)
      ctx.fill()
    }
    ctx.restore()
  }
}

const MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const subscribeMotion = (listener: () => void): (() => void) => {
  const media = window.matchMedia(MOTION_QUERY)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}
const subscribeResize = (listener: () => void): (() => void) => {
  window.addEventListener('resize', listener)
  return () => window.removeEventListener('resize', listener)
}

/** `scale`: the character's game scale (CharacterView.gameScale): its picture is drawn that size, as in the game; boxes and effects are not. */
export interface StageActor { title: string; motion: MotionView; facesLeft: boolean; item?: WeaponItem | null; gameId?: string; scale?: number }

/** A skill to play: its timing, phases, hitbox and effect references with the definitions and sheet images they use. */
export interface StagePlay {
  skill: SkillFile
  effects: ReadonlyMap<string, EffectFile>
  sheets: ReadonlyMap<string, string>
}

export interface StageViewProps {
  playhead: Playhead
  /** Who stands on the stage, and where. */
  cast: {
    attacker: StageActor | null
    target: StageActor | null
    /** Shown instead of the stage while actors load or are missing. */
    waiting: string | null
    hitFrame: number
    reaction?: { motion?: MotionView; hold: boolean }
    /** S5 조건 반복표의 거리(px): 피격자 발밑 가운데를 공격자 발밑 가운데(맞는 순간 자리)에서 이만큼 앞에 둔다. */
    targetGap?: number | null
    /** The skill sheet uses combat judgement for attack objects. */
    view?: CombatView
  }
  /** What plays. */
  show: {
    scene: Scene
    /** S4 결과(맞음·막힘·죽임·빗나감): 그 결과에서 일어나는 연출 조각만 재생. 없으면 scene에서(맞음/빗나감). */
    result?: PreviewResult
    seed: number
    /** Staging values. With `play`, its fixed ring/dust/sparks/trail are ignored: the skill's effects play instead. */
    profile: EffectProfile
    play: StagePlay | null
    /** A new value seeks to contact; otherwise changes keep the same moment. */
    seekKey: string
    showHitbox?: boolean
    pathGuide?: SkillPathLink
    /** Game, attacker and target palettes for effect colour ramps that name a palette slot. */
    palettes?: EffectPalettes
  }
  /** The placeholder hit sound and the skill's attached sounds. */
  sound: {
    on: boolean
    onSound: (volume: number) => void
    attachedAudio?: SoundAudio
    attachedOn?: boolean
  }
  /** Around the stage: the A/B slot and its switching, a tag, key hints, an outside timeline, app control. */
  extras: {
    slot: string | null
    alternate?: boolean
    onWrap?: () => void
    onSwap?: () => void
    /** Extra tag on the stage (e.g. 시도 2 결과). */
    tag?: string
    keyHints?: ReactNode
    /**
     * 스킬 화면 (Skill-Sheet.dc.html): the stage fills the column, what the frame does joins the play line, and this
     * draws the tabs under it with the stage timeline and result.
     */
    under?: (timeline: ReactNode, result: PreviewResult) => ReactNode
    /** S4: 스킬 화면이 그리는 끄는 타임라인. 주면 기본 타임라인 대신 이것을 그린다. */
    renderTimeline?: (context: StageTimelineContext) => ReactNode
    /** 자유 실험: handles over the picture, in the stage box. */
    over?: (context: StageOverContext) => ReactNode
    /** Registers this stage for Workbench MCP app control (Gym experiment review). */
    control?: StageTarget | null
  }
}

/** What handles over the picture are placed by. */
export interface StageOverContext { input: SceneInput; scale: number; windows: PlayWindow[] }

/** 바깥 타임라인이 무대와 같은 시계·커서를 쓰도록 넘기는 것. */
export interface StageTimelineContext {
  playhead: Playhead; tl: Timeline; profile: EffectProfile; result: PreviewResult; cursorRef: RefObject<HTMLDivElement | null>
  windows: PlayWindow[]; sounds: SoundWindow[]; phase: (frame: number) => string; onSeek: (t: number) => void; onFrame: (frame: number) => void
}

/** ` · 게임 배율 0.44배` after a frame size; nothing at 1. */
export const scaleNote = (scale: number): string => scale === 1 ? '' : ` · 게임 배율 ${formatGameScale(scale)}`

const effectFree = (profile: EffectProfile): EffectProfile => ({ ...profile, particles: 0, ring: false, trail: false, dust: false })
const EMPTY_SHEETS: ReadonlyMap<string, string> = new Map()

/** Stages on screen, oldest first: Space with the focus in no stage plays the newest (an effect panel over a skill). */
const openStages: string[] = []

export function StageView({ playhead, cast, show, sound, extras }: StageViewProps) {
  const stageId = useId()
  useEffect(() => {
    openStages.push(stageId)
    return () => {
      const at = openStages.indexOf(stageId)
      if (at >= 0) openStages.splice(at, 1)
    }
  }, [stageId])
  const { attacker, target, hitFrame, reaction } = cast
  const { seed, play } = show
  const { targetGap, view } = cast
  const [speed, setSpeed] = useState(1)
  const [loop, setLoop] = useState(true)
  const [stageWidth, setStageWidth] = useState(0)
  /** With `under` the stage fills its column: its height bounds the scale instead of a share of the window. */
  const [stageHeight, setStageHeight] = useState(0)
  const reduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(MOTION_QUERY).matches)
  const viewportHeight = useSyncExternalStore(subscribeResize, () => window.innerHeight)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const cursorRef = useRef<HTMLDivElement>(null)
  const readoutRef = useRef<HTMLSpanElement>(null)
  const live = useRef<Live | null>(null)
  const previousTl = useRef<Timeline | null>(null)
  const previousKey = useRef<string | null>(null)
  const silentControl = useRef(false)

  const aMotion = attacker?.motion ?? null
  const tMotion = target?.motion ?? null
  const weapon = useHeldWeapon(attacker?.gameId, attacker?.item)
  const aBitmap = useSheetBitmap(aMotion?.sheet.image ?? null, aMotion?.weaponless)
  const tBitmap = useSheetBitmap(tMotion?.sheet.image ?? null)
  const reactionBitmap = useSheetBitmap(reaction?.motion?.sheet.image ?? null)
  const reactionMotion = reaction?.motion
  const reactionDurations = useMemo(() => reactionMotion ? motionDurations(reactionMotion) : null, [reactionMotion])
  const aInfo = useSheetInfo(aBitmap, aMotion)
  const tInfo = useSheetInfo(tBitmap, tMotion)
  const bitmaps = useOwnedBitmaps(play?.sheets ?? EMPTY_SHEETS)
  const aFacesLeft = attacker?.facesLeft ?? false
  const tFacesLeft = target?.facesLeft ?? false
  const aScale = attacker?.scale ?? 1
  const tScale = target?.scale ?? 1

  const durations = useMemo(() => aMotion ? motionDurations(aMotion) : null, [aMotion])
  const targetDurations = useMemo(() => tMotion ? motionDurations(tMotion) : null, [tMotion])
  const skill = play?.skill
  const radius = useMemo(() => skill && durations && tMotion && view
    ? radiusPreview(skill, durations, targetGap, view, tMotion, tMotion.hurtboxes) : null,
  [skill, durations, targetGap, view, tMotion])
  const missed = radius !== null && !radius.hit
  const measured = radius !== null && targetGap != null
  const scene = missed ? 'miss' : measured ? 'hit' : show.scene
  const result: PreviewResult = missed || measured ? scene : show.result ?? scene
  const profile = useMemo(() => skill ? feedbackProfile(effectFree(show.profile), skill, result) : show.profile, [skill, show.profile, result])

  const placed = useMemo(() => {
    if (!aMotion || !tMotion || !aInfo || !tInfo) return { layout: null, apart: null, circle: null }
    const base = layoutStage(
      shapeAtScale({ width: aMotion.sheet.frameWidth, height: aMotion.sheet.frameHeight, box: aInfo.bounds[hitFrame] ?? null, facesLeft: aFacesLeft }, aScale),
      shapeAtScale({ width: tMotion.sheet.frameWidth, height: tMotion.sheet.frameHeight, box: unionBox(tInfo.bounds), facesLeft: tFacesLeft }, tScale))
    if (radius) return { ...placeRadius(base, radius.distance, radius.circle, radius.contact), apart: null }
    const fitted = skill ? placeTarget(base, skill, hitFrame, tMotion.hurtboxes) : { layout: base, apart: null }
    return targetGap == null ? { ...fitted, circle: null } : { layout: atGap(fitted.layout, targetGap), apart: null, circle: null }
  }, [aMotion, tMotion, aInfo, tInfo, hitFrame, aFacesLeft, tFacesLeft, aScale, tScale, skill, targetGap, radius])
  const { layout, circle } = placed
  const radiusView = radius ? view : undefined
  const contact = scene === 'hit'
  const reactionHold = contact && (reaction?.hold ?? false)
  const playbackLoop = loop && !reactionHold
  const windows = useMemo(() => play && durations ? [...playWindows(play.skill, play.effects, durations, profile.hitstop, contact),
    ...feedbackWindows(play.skill, play.effects, durations, profile.hitstop, result)] : [], [play, durations, profile.hitstop, contact, result])
  const sounds = useMemo(() => play && durations ? [...soundWindows(play.skill, durations, profile.hitstop, contact),
    ...feedbackSounds(play.skill, durations, profile.hitstop, result)].sort((a, b) => a.t0 - b.t0) : [], [play, durations, profile.hitstop, contact, result])
  const decoded = sound.attachedAudio?.items
  const knock = play ? play.skill.combat ?? DEFAULT_COMBAT : undefined
  const tl = useMemo(() => {
    const end = windows.reduce((end, w) => Math.max(end, w.t1), 0)
    if (!durations) return null
    const reactionEnd = contact && reactionDurations
      ? durations.slice(0, hitFrame).reduce((total, ms) => total + ms, profile.hitstop) + reactionDurations.reduce((total, ms) => total + ms, 0)
      : 0
    return buildTimeline(durations, hitFrame, profile, contact, Math.max(sound.attachedAudio?.end(sounds, end) ?? end, reactionEnd), knock)
  }, [durations, hitFrame, profile, contact, windows, sounds, decoded, knock, reactionDurations])
  const soundKey = JSON.stringify([play?.skill, show.profile, extras.tag, extras.slot, show.seekKey, scene, result, speed, playbackLoop, sound.attachedOn])
  useLayoutEffect(() => {
    const audio = sound.attachedAudio
    audio?.stop()
    playhead.silence = () => audio?.stop()
    return () => { audio?.stop(); playhead.silence = () => undefined }
  }, [playhead, sound.attachedAudio, soundKey])
  const phase = (frame: number): string => {
    if (!play || !tl) return tl ? phaseOf(tl, frame) : ''
    return frame < play.skill.activeStart ? '준비' : frame <= play.skill.activeEnd ? '발동' : '회복'
  }

  const phaseRef = useRef(phase)
  phaseRef.current = phase
  /** Latest render facts for the app-control handle (read outside React). */
  const infoRef = useRef({ motion: aMotion, waiting: cast.waiting, tag: extras.tag ?? '' })
  infoRef.current = { motion: aMotion, waiting: cast.waiting, tag: extras.tag ?? '' }
  const paintRef = useRef<() => boolean>(() => false)

  const room = extras.under ? Math.max(48, stageHeight - 4) : Math.max(200, viewportHeight * 0.42)
  const fit = Math.min(stageWidth / (layout?.width ?? 1), room / (layout?.height ?? 1))
  // Whole steps up to 6; a stage wider or taller than its box shrinks to fit instead of being cut at both ends.
  const scale = fit >= 1 ? Math.min(6, Math.floor(fit)) : Math.max(0.1, fit)

  useLayoutEffect(() => {
    const element = stageRef.current
    if (!element) return
    const measure = (): void => { setStageWidth(element.clientWidth); setStageHeight(element.clientHeight) }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])

  // Same moment across A/B, hit-stop and hit/miss changes; a new seekKey (actor, motion, hit frame, load) starts at contact.
  useLayoutEffect(() => {
    if (!tl) return
    const previous = previousTl.current
    if (previousKey.current !== show.seekKey || !previous) {
      previousKey.current = show.seekKey
      playhead.seek(tl.hitAt)
    } else if (previous !== tl) playhead.t = keepTime(previous, tl, playhead.t)
    previousTl.current = tl
  }, [tl, playhead, show.seekKey])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !layout) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(layout.width * scale * dpr)
    canvas.height = Math.round(layout.height * scale * dpr)
  }, [layout, scale])

  const callbacks = useRef({ onWrap: extras.onWrap, onSound: sound.onSound })
  callbacks.current = { onWrap: extras.onWrap, onSound: sound.onSound }

  // The paint's inputs only: an unrelated parent render does not ask for another frame.
  useLayoutEffect(() => {
    const input = tl && layout && targetDurations ? { tl, profile, layout, scene, seed, targetDurations } : null
    live.current = input && tl && aBitmap && tBitmap && aMotion && tMotion && tInfo ? {
      input, windows, play, drawPathGuide: pathGuidePaint(input, show.pathGuide), bitmaps, reduced, scale, speed, loop: playbackLoop,
      soundOn: sound.on, alternate: extras.alternate ?? false, showHitbox: show.showHitbox ?? false, hurtboxes: tMotion.hurtboxes, palettes: show.palettes, radiusView, circle,
      sounds, attachedAudio: sound.attachedAudio, attachedOn: sound.attachedOn ?? false,
      attacker: actorSprite(aBitmap, aMotion, weapon, aScale),
      target: actorSprite(tBitmap, tMotion, undefined, tScale),
      reaction: reactionBitmap && reactionMotion && reactionDurations ? {
        sprite: actorSprite(reactionBitmap, reactionMotion, undefined, tScale),
        durations: reactionDurations, hold: reactionHold, hurtboxes: reactionMotion.hurtboxes
      } : undefined,
      sparks: tInfo.sparks,
      sound: effectWindows(tl.hitAt, tl.hitstop, profile, tl.contact, tl.knock).sound
    } : null
    playhead.describe = (t) => {
      if (!tl) return ''
      const names = activeWindows(windows, t).map((w) => w.index).join('.')
      return `${frameAt(tl, t)}|${frozenAt(tl, t) ? 1 : 0}|${activeEvents(tl, profile, t).join(',')}|${names}|${t <= 0 || t >= tl.total - 0.5 ? 1 : 0}`
    }
    playhead.request()
  }, [tl, layout, aBitmap, tBitmap, weapon, aMotion, tMotion, aScale, tScale, tInfo, targetDurations, profile, scene, seed, windows, play, bitmaps, reduced, scale, speed, playbackLoop, reactionBitmap, reactionMotion, reactionDurations, reactionHold,
    sound.on, extras.alternate, show.showHitbox, show.pathGuide, show.palettes, radiusView, circle, sounds, sound.attachedAudio, sound.attachedOn, playhead])

  // One rAF loop: moves the clock while playing, paints, then stops when paused (no idle redraws).
  usePaintLoop({ playhead, live, callbacks, silentControl, phaseRef, paintRef, canvasRef, cursorRef, readoutRef })

  // Workbench MCP: the same stage and clock, driven by app-control commands.
  useStageControl(extras.control ?? null, { playhead, live, info: infoRef, phaseRef, paintRef, canvasRef, stageRef, silentControl, setLoop, setSpeed })

  const togglePlay = (): void => {
    if (!tl) return
    if (!playhead.playing && sound.attachedOn && sound.attachedAudio?.loading) return
    silentControl.current = false
    if (sound.attachedOn) sound.attachedAudio?.unlock()
    if (playhead.playing) playhead.seek(playhead.t)
    else playhead.play(resumeFrom(playhead.t, tl.total))
  }
  const goFrame = (frame: number): void => {
    if (tl) playhead.seek(tl.starts[Math.max(0, Math.min(tl.frames - 1, frame))])
  }
  const step = (direction: number): void => {
    if (tl) goFrame(frameAt(tl, playhead.t) + direction)
  }

  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keys.current = (event) => {
    if (ignoreKey(event) || !tl) return
    // One stage takes a key: the one holding the focus, else the newest on screen (V2 re-review P2-3; ←→ Home X too).
    const target = event.target instanceof Element ? event.target : null
    const owner = target?.closest('[data-stage]')?.getAttribute('data-stage') ?? null
    if (owner !== null ? owner !== stageId : openStages.at(-1) !== stageId) return
    if (event.key === ' ') {
      // A focused control keeps Space (모든 값's summary; a timeline frame moves there), except the play
      // button, where Space plays and pauses.
      if (controlTarget(target) && target?.closest('.fx-play') === null) return
      event.preventDefault()
      togglePlay()
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      step(event.key === 'ArrowRight' ? 1 : -1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      playhead.seek(0)
    } else if ((event.key === 'x' || event.key === 'X') && extras.onSwap) extras.onSwap()
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => keys.current(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const aTitle = attacker?.title ?? ''
  const tTitle = target?.title ?? ''
  const ready = Boolean(tl && layout && aBitmap && tBitmap)
  const under = extras.under
  const missScene = (measured ? scene : show.scene) === 'miss'
  const judgement = show.showHitbox && (radius
    ? missScene && radius.hit ? `반경 ${radius.radius}px` : radiusJudgement(radius.radius, radius.hit)
    : scene === 'hit' ? placed.apart : null)
  const stageTags = [extras.tag, missScene ? '빗나감 장면' : '', judgement].filter(Boolean).join(' · ')
  const timeline = tl && (extras.renderTimeline?.({ playhead, tl, profile, result, cursorRef, windows, sounds, phase, onSeek: (t) => playhead.seek(t), onFrame: goFrame })
    ?? <TimelineView playhead={playhead} tl={tl} profile={profile} cursorRef={cursorRef} play={play} windows={windows} phase={phase}
      sound={{ on: sound.on, windows: sounds, attachedAudio: sound.attachedAudio, attachedOn: sound.attachedOn ?? false }} nav={{ onSeek: (t) => playhead.seek(t), onFrame: goFrame }} />)
  return <>
    <section className={`fx-stage-card${under ? ' fx-stage-fill' : ''}`} aria-label="무대" data-stage={stageId}>
      <div className="fx-stage-bar">
        <span className="fx-cast">공격자 <b>{aTitle}</b> {aMotion?.name ?? ''}{aMotion && scaleNote(aScale)}{attacker?.item && <span> · 들고 있는 무기: {attacker.item.displayName ?? attacker.item.name}</span>} <span aria-hidden="true">→</span> 피격자 <b>{tTitle}</b> {tMotion?.name ?? ''}{tMotion && scaleNote(tScale)}</span>
        {play && !under && <span className="fx-skill-tag">스킬 <b>{play.skill.name}</b></span>}
        <span className="fx-grow" />
        {/* The warning stays on every stage, 스킬 화면's too, so a chosen 맞음 is not read as a real hit. */}
        <span className="fx-tag">앱 미리보기 · 실제 충돌 계산 아님</span>
        {layout && <span>화면 {formatGameScale(scale)}</span>}
      </div>
      <div className="fx-stage" ref={stageRef}>
        <canvas ref={canvasRef} role="img" aria-label={`공격자 ${aTitle}, 피격자 ${tTitle} 연출 미리보기`}
          data-contact-x={layout ? layout.contact.x * scale : undefined} data-world-width={layout?.width}
          style={layout ? { width: layout.width * scale, height: layout.height * scale } : { width: 0, height: 0 }} />
        {ready && tl && layout && targetDurations && extras.over?.({ input: { tl, profile, layout, scene, seed, targetDurations }, scale, windows })}
        {extras.slot && <span className="fx-slot-mark" aria-label={`지금 보는 쪽 ${extras.slot}`}>{extras.slot}</span>}
        {stageTags && <span className="fx-miss-tag">{stageTags}</span>}
        {(!ready || cast.waiting) && <span className="fx-stage-wait" role="status">{(cast.waiting ?? '').endsWith('중…') || !cast.waiting ? <Spinner /> : null}{cast.waiting ?? '스프라이트 읽는 중…'}</span>}
      </div>
      {show.pathGuide && <p className="caption tr-path-meaning">미리 보기 참고선 · {show.pathGuide.path.meaning}</p>}
      {!under && <div className="fx-cast-row">
        <span>공격자 · {aTitle} {aMotion && `${aMotion.name} ${aMotion.sheet.frameWidth}×${aMotion.sheet.frameHeight}${scaleNote(aScale)}`}</span>
        <span>피격자 · {tTitle} {tMotion && `${tMotion.name} ${tMotion.sheet.frameWidth}×${tMotion.sheet.frameHeight}${scaleNote(tScale)}`}</span>
      </div>}
      {tl && !under && <Transport stageId={stageId} playhead={playhead} tl={tl} readoutRef={readoutRef} speed={speed} loop={playbackLoop} loopDisabled={reactionHold} onSpeed={setSpeed} onLoop={setLoop}
        onToggle={togglePlay} onRestart={() => playhead.seek(0)} onStep={step} />}
    </section>
    {tl && under && <Transport stageId={stageId} playhead={playhead} tl={tl} readoutRef={readoutRef} speed={speed} loop={playbackLoop} loopDisabled={reactionHold} onSpeed={setSpeed} onLoop={setLoop}
      onToggle={togglePlay} onRestart={() => playhead.seek(0)} onStep={step} />}
    {tl && under && <IntentLine playhead={playhead} tl={tl} profile={profile} motion={aMotion} windows={windows} phase={phase} />}
    {sound.attachedOn && sound.attachedAudio?.loading && <p className="caption" role="status"><Spinner />소리 읽는 중</p>}
    {sound.attachedOn && [...(decoded?.values() ?? [])].some((item) => item.problem) && <p className="caption fx-problem" role="status">{[...new Set([...(decoded?.values() ?? [])].flatMap((item) => item.problem ? [item.problem] : []))].join(' · ')}</p>}
    {tl && !under && <IntentPanel playhead={playhead} tl={tl} profile={profile} motion={aMotion} windows={windows} phase={phase} skill={play !== null} />}
    {under ? under(timeline, result) : timeline}
    {extras.keyHints}
  </>
}

export type { StageLayout }
