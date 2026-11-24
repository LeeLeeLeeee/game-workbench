import { DEFAULT_COMBAT } from '../../shared/combat'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import type { CaptureMoment, MotionView, StageState, StageTarget, StageTimeline } from '../../shared/types'
import { registerStage, type PlaybackChange } from '../control/appControl'
import { AT_LABEL, ATTACH_LABEL, playWindows, soundWindows, WHEN_LABEL, type EffectFile, type PlayWindow, type SkillFile, type SoundWindow } from '../../shared/playAssets'
import type { SoundAudio } from '../assets/sound/useSoundAudio'
import { readPixels, useSheetBitmap } from '../assets/sprite'
import { Button, Icon, Spinner } from '../ui'
import { ignoreKey } from './GymItemPage'
import {
  activeEvents, advance, attackerX, baseAt, buildTimeline, effectWindows, formatValue, frameAt, frameAtBase, frameBounds, frozenAt, keepTime,
  layoutStage, motionDurations, PARAMS, phaseOf, resumeFrom, sceneAt, soundDue, unionBox,
  type Box, type EffectProfile, type Scene, type SceneInput, type StageLayout, type Timeline
} from './effects'
import { drawStage, sparkColors, sprite, type ActorSprite } from './effectsDraw'
import { decodeImage, drawEffect } from './playDraw'

const SOUND_OFFSET = PARAMS.find((spec) => spec.key === 'soundOffset') ?? PARAMS[0]

// ───────────────────────── Play position (outside React state) ─────────────────────────

/** The rAF loop moves `t`; subscribers re-render only when the coarse key (frame, freeze, events) changes. */
export class Playhead {
  t = 0
  /** Attacker frame and its phase (준비/타격·발동/회복) at t, kept by the paint loop. */
  frame = 0
  phase = ''
  playing = false
  last = 0
  private key = ''
  private listeners = new Set<() => void>()
  describe: (t: number) => string = () => ''
  request: () => void = () => undefined
  silence: () => void = () => undefined
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  snapshot = (): string => this.key
  publish(): void {
    const key = `${this.playing ? 1 : 0}|${this.describe(this.t)}`
    if (key === this.key) return
    this.key = key
    for (const listener of this.listeners) listener()
  }
  seek(t: number): void {
    this.silence()
    this.playing = false
    this.t = t
    this.request()
  }
  play(t: number): void {
    this.silence()
    this.t = t
    this.playing = true
    this.last = 0
    this.request()
  }
}

export function usePlayhead(playhead: Playhead): number {
  useSyncExternalStore(playhead.subscribe, playhead.snapshot)
  return playhead.t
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

/** Synthesized placeholder hit sound. The AudioContext opens only from a user action. */
export function useHitSound(): { unlock: () => void; play: (volume: number) => void; problem: string } {
  const context = useRef<AudioContext | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => () => {
    void context.current?.close().catch(() => undefined)
    context.current = null
  }, [])
  const unlock = (): void => {
    try {
      context.current ??= new AudioContext()
      void context.current.resume().catch(() => setProblem('소리를 켜지 못했습니다. 화면 연출은 그대로 볼 수 있습니다.'))
    } catch {
      setProblem('이 환경에서 소리를 낼 수 없습니다. 화면 연출은 그대로 볼 수 있습니다.')
    }
  }
  const play = (volume: number): void => {
    const audio = context.current
    if (!audio || volume <= 0) return
    try {
      const now = audio.currentTime
      const tone = audio.createOscillator()
      const gain = audio.createGain()
      tone.type = 'square'
      tone.frequency.setValueAtTime(240, now)
      tone.frequency.exponentialRampToValueAtTime(70, now + 0.11)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(0.0001 + 0.2 * (volume / 100), now + 0.008)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
      tone.connect(gain).connect(audio.destination)
      tone.start(now)
      tone.stop(now + 0.15)
    } catch {
      setProblem('소리를 재생하지 못했습니다. 화면 연출은 그대로 볼 수 있습니다.')
    }
  }
  return { unlock, play, problem }
}

interface SheetInfo { bounds: (Box | null)[]; sparks: string[] }

function useSheetInfo(bitmap: ImageBitmap | null, motion: MotionView | null): SheetInfo | null {
  return useMemo(() => {
    if (!bitmap || !motion) return null
    const data = readPixels(bitmap)
    if (!data) return null
    const { frameWidth, frameHeight, frameCount } = motion.sheet
    return { bounds: frameBounds(data, bitmap.width, frameWidth, frameHeight, frameCount), sparks: sparkColors(data) }
  }, [bitmap, motion])
}

/** Bitmaps of frame-sheet effects by effect id. */
export function useBitmaps(images: ReadonlyMap<string, string>): ReadonlyMap<string, ImageBitmap> {
  const key = [...images.entries()].map(([id, src]) => `${id}:${src.length}:${src.slice(-24)}`).join('|')
  const [map, setMap] = useState<{ key: string; bitmaps: Map<string, ImageBitmap> }>({ key: '', bitmaps: new Map() })
  useEffect(() => {
    let alive = true
    void Promise.all([...images.entries()].map(async ([id, src]) => [id, await decodeImage(src)] as const)).then((list) => {
      if (alive) setMap({ key, bitmaps: new Map(list.flatMap(([id, bitmap]) => bitmap ? [[id, bitmap] as const] : [])) })
    })
    return () => { alive = false }
  }, [key]) // `key` summarises `images`
  return map.key === key ? map.bitmaps : EMPTY_BITMAPS
}
const EMPTY_BITMAPS: ReadonlyMap<string, ImageBitmap> = new Map()

/** A typed number in range is committed after this pause too, not only on Enter or leaving the field. */
const NUMBER_PAUSE_MS = 400

export function NumberInput({ id, value, min, max, label, disabled, onCommit }: {
  id?: string; value: number; min: number; max: number; label: string; disabled?: boolean; onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(pause.current), [])
  const commit = (text: string): void => {
    clearTimeout(pause.current)
    const number = Number(text)
    setDraft(null)
    if (text.trim() === '' || !Number.isFinite(number)) return
    const next = Math.round(Math.max(min, Math.min(max, number)))
    if (next === value) return
    onCommit(next)
  }
  const typed = (text: string): void => {
    setDraft(text)
    clearTimeout(pause.current)
    const number = Number(text)
    // A value out of range waits for Enter or leaving the field, which clamp it (no jump while typing past a minimum).
    if (text.trim() === '' || !Number.isFinite(number) || number < min || number > max) return
    pause.current = setTimeout(() => commit(text), NUMBER_PAUSE_MS)
  }
  return <input id={id} className="input fx-num" type="number" min={min} max={max} aria-label={label} disabled={disabled} value={draft ?? String(value)}
    onChange={(event) => typed(event.target.value)} onBlur={(event) => commit(event.target.value)}
    onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) commit(event.currentTarget.value) }} />
}

// ───────────────────────── Stage ─────────────────────────

export interface StageActor { title: string; motion: MotionView; facesLeft: boolean }

/** A skill to play: its timing, phases, hitbox and effect references with the definitions and sheet images they use. */
export interface StagePlay {
  skill: SkillFile
  effects: ReadonlyMap<string, EffectFile>
  sheets: ReadonlyMap<string, string>
}

export interface StageViewProps {
  playhead: Playhead
  attacker: StageActor | null
  target: StageActor | null
  /** Shown instead of the stage while actors load or are missing. */
  waiting: string | null
  hitFrame: number
  scene: Scene
  seed: number
  /** Staging values. With `play`, its fixed ring/dust/sparks/trail are ignored: the skill's effects play instead. */
  profile: EffectProfile
  play: StagePlay | null
  slot: string | null
  soundOn: boolean
  onSound: (volume: number) => void
  attachedAudio?: SoundAudio
  attachedOn?: boolean
  alternate?: boolean
  onWrap?: () => void
  onSwap?: () => void
  /** A new value seeks to contact; otherwise changes keep the same moment. */
  seekKey: string
  showHitbox?: boolean
  /** Extra tag on the stage (e.g. 시도 2 결과). */
  tag?: string
  keyHints?: ReactNode
  /** Registers this stage for Workbench MCP app control (Gym experiment review). */
  control?: StageTarget | null
}

interface Live {
  input: SceneInput
  windows: PlayWindow[]
  play: StagePlay | null
  bitmaps: ReadonlyMap<string, ImageBitmap>
  attacker: ActorSprite
  target: ActorSprite
  sparks: string[]
  reduced: boolean
  scale: number
  speed: number
  loop: boolean
  sound: number | null
  soundOn: boolean
  sounds: SoundWindow[]
  attachedAudio?: SoundAudio
  attachedOn: boolean
  alternate: boolean
  showHitbox: boolean
}

const effectFree = (profile: EffectProfile): EffectProfile => ({ ...profile, particles: 0, ring: false, trail: false, dust: false })

/** Real time → animation time window lookup for the effect windows active at t. */
function activeWindows(windows: PlayWindow[], t: number): PlayWindow[] {
  return windows.filter((w) => t >= w.t0 && t < w.t1)
}

export function StageView(props: StageViewProps) {
  const { playhead, attacker, target, hitFrame, scene, seed, play } = props
  const profile = useMemo(() => play ? effectFree(props.profile) : props.profile, [play, props.profile])
  const [speed, setSpeed] = useState(1)
  const [loop, setLoop] = useState(true)
  const [stageWidth, setStageWidth] = useState(0)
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
  const aBitmap = useSheetBitmap(aMotion?.sheet.image ?? null)
  const tBitmap = useSheetBitmap(tMotion?.sheet.image ?? null)
  const aInfo = useSheetInfo(aBitmap, aMotion)
  const tInfo = useSheetInfo(tBitmap, tMotion)
  const bitmaps = useBitmaps(play?.sheets ?? EMPTY_SHEETS)
  const aFacesLeft = attacker?.facesLeft ?? false
  const tFacesLeft = target?.facesLeft ?? false

  const layout = useMemo(() => {
    if (!aMotion || !tMotion || !aInfo || !tInfo) return null
    return layoutStage(
      { width: aMotion.sheet.frameWidth, height: aMotion.sheet.frameHeight, box: aInfo.bounds[hitFrame] ?? null, facesLeft: aFacesLeft },
      { width: tMotion.sheet.frameWidth, height: tMotion.sheet.frameHeight, box: unionBox(tInfo.bounds), facesLeft: tFacesLeft })
  }, [aMotion, tMotion, aInfo, tInfo, hitFrame, aFacesLeft, tFacesLeft])
  const durations = useMemo(() => aMotion ? motionDurations({ durations: aMotion.durations, fps: aMotion.fps, frameCount: aMotion.sheet.frameCount }) : null, [aMotion])
  const targetDurations = useMemo(() => tMotion ? motionDurations({ durations: tMotion.durations, fps: tMotion.fps, frameCount: tMotion.sheet.frameCount }) : null, [tMotion])
  const contact = scene === 'hit'
  const windows = useMemo(() => play && durations ? playWindows(play.skill, play.effects, durations, profile.hitstop, contact) : [], [play, durations, profile.hitstop, contact])
  const sounds = useMemo(() => play && durations ? soundWindows(play.skill, durations, profile.hitstop, contact) : [], [play, durations, profile.hitstop, contact])
  const decoded = props.attachedAudio?.items
  const knock = play ? play.skill.combat ?? DEFAULT_COMBAT : undefined
  const tl = useMemo(() => {
    const end = windows.reduce((end, w) => Math.max(end, w.t1), 0)
    return durations ? buildTimeline(durations, hitFrame, profile, contact, props.attachedAudio?.end(sounds, end) ?? end, knock) : null
  }, [durations, hitFrame, profile, contact, windows, sounds, decoded, knock])
  const soundKey = JSON.stringify([play?.skill, props.profile, props.tag, props.slot, props.seekKey, scene, speed, loop, props.attachedOn])
  useLayoutEffect(() => {
    const audio = props.attachedAudio
    audio?.stop()
    playhead.silence = () => audio?.stop()
    return () => { audio?.stop(); playhead.silence = () => undefined }
  }, [playhead, props.attachedAudio, soundKey])
  const phase = (frame: number): string => {
    if (!play || !tl) return tl ? phaseOf(tl, frame) : ''
    return frame < play.skill.activeStart ? '준비' : frame <= play.skill.activeEnd ? '발동' : '회복'
  }

  const phaseRef = useRef(phase)
  phaseRef.current = phase
  /** Latest render facts for the app-control handle (read outside React). */
  const infoRef = useRef({ motion: aMotion, waiting: props.waiting, tag: props.tag ?? '' })
  infoRef.current = { motion: aMotion, waiting: props.waiting, tag: props.tag ?? '' }
  const paintRef = useRef<() => boolean>(() => false)

  const fit = Math.min(stageWidth / (layout?.width ?? 1), Math.max(200, viewportHeight * 0.42) / (layout?.height ?? 1))
  const scale = Math.max(1, Math.min(6, Math.floor(fit)))

  useLayoutEffect(() => {
    const element = stageRef.current
    if (!element) return
    const observer = new ResizeObserver(() => setStageWidth(element.clientWidth))
    observer.observe(element)
    setStageWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])

  // Same moment across A/B, hit-stop and hit/miss changes; a new seekKey (actor, motion, hit frame, load) starts at contact.
  useLayoutEffect(() => {
    if (!tl) return
    const previous = previousTl.current
    if (previousKey.current !== props.seekKey || !previous) {
      previousKey.current = props.seekKey
      playhead.seek(tl.hitAt)
    } else if (previous !== tl) playhead.t = keepTime(previous, tl, playhead.t)
    previousTl.current = tl
  }, [tl, playhead, props.seekKey])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !layout) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(layout.width * scale * dpr)
    canvas.height = Math.round(layout.height * scale * dpr)
  }, [layout, scale])

  const callbacks = useRef({ onWrap: props.onWrap, onSound: props.onSound })
  callbacks.current = { onWrap: props.onWrap, onSound: props.onSound }

  useLayoutEffect(() => {
    live.current = tl && layout && aBitmap && tBitmap && aMotion && tMotion && tInfo && targetDurations ? {
      input: { tl, profile, layout, scene, seed, targetDurations }, windows, play, bitmaps, reduced, scale, speed, loop,
      soundOn: props.soundOn, alternate: props.alternate ?? false, showHitbox: props.showHitbox ?? false,
      sounds, attachedAudio: props.attachedAudio, attachedOn: props.attachedOn ?? false,
      attacker: { bitmap: aBitmap, frameWidth: aMotion.sheet.frameWidth, frameHeight: aMotion.sheet.frameHeight },
      target: { bitmap: tBitmap, frameWidth: tMotion.sheet.frameWidth, frameHeight: tMotion.sheet.frameHeight },
      sparks: tInfo.sparks,
      sound: effectWindows(tl.hitAt, tl.hitstop, profile, tl.contact, tl.knock).sound
    } : null
    playhead.describe = (t) => {
      if (!tl) return ''
      const names = activeWindows(windows, t).map((w) => w.index).join('.')
      return `${frameAt(tl, t)}|${frozenAt(tl, t) ? 1 : 0}|${activeEvents(tl, profile, t).join(',')}|${names}|${t <= 0 || t >= tl.total - 0.5 ? 1 : 0}`
    }
    playhead.request()
  })

  // One rAF loop: moves the clock while playing, paints, then stops when paused (no idle redraws).
  useEffect(() => {
    let raf = 0
    const tick = (now: number): void => {
      raf = 0
      const current = live.current
      if (current && playhead.playing) {
        const dt = playhead.last ? Math.min(64, now - playhead.last) : 0
        playhead.last = now
        const previous = playhead.t
        const step = advance(previous, dt, current.speed, current.input.tl.total, current.loop)
        if (!silentControl.current && current.soundOn && soundDue(current.sound, previous, step, current.input.tl.total)) callbacks.current.onSound(current.input.profile.volume)
        current.attachedAudio?.step(current.sounds, previous, step, current.input.tl.total, current.speed, current.attachedOn && !silentControl.current && !current.attachedAudio.loading)
        playhead.t = step.t
        if (step.ended) playhead.playing = false
        if (step.wrapped && current.alternate) callbacks.current.onWrap?.()
      }
      if (current) paint(current)
      playhead.publish()
      if (playhead.playing) raf = requestAnimationFrame(tick)
    }
    const paint = (current: Live): void => {
      const ctx = canvasRef.current?.getContext('2d')
      const t = playhead.t
      const { tl, layout: lay, scene: sc, seed: sd } = current.input
      const facing = lay.attacker.flip ? -1 : 1
      playhead.frame = frameAt(tl, t)
      playhead.phase = phaseRef.current(playhead.frame)
      if (ctx) {
        const frame = sceneAt(current.input, t)
        const base = baseAt(tl, t)
        const active = activeWindows(current.windows, t)
        const anchors = (w: PlayWindow): { x: number; y: number } => {
          const at = sceneAt(current.input, w.t0)
          const point = w.ref.attach === 'attacker' ? { x: at.attacker.x + lay.attacker.width / 2, y: lay.floor }
            : w.ref.attach === 'target' ? { x: at.target.x + lay.target.width / 2, y: lay.floor }
              : w.ref.attach === 'contact' ? lay.contact : { x: lay.contact.x, y: lay.floor }
          return { x: point.x + w.ref.offsetX * facing, y: point.y + w.ref.offsetY }
        }
        drawStage(ctx, current.scale * (window.devicePixelRatio || 1), {
          layout: lay, attacker: current.attacker, target: current.target, frame, sparks: current.sparks, reduced: current.reduced,
          under: (c) => {
            for (const w of active) {
              if (w.effect.style !== 'trail') continue
              const p = w.effect.params
              const age = base - w.startBase
              const fade = age > p.lifeMs * 0.7 ? 1 - (age - p.lifeMs * 0.7) / (p.lifeMs * 0.3) : 1
              const ax = attackerX(lay, sc, base, tl.hitBase)
              for (let k = 1; k <= p.count; k++) {
                const earlier = base - k * p.gapMs
                if (earlier < 0) break
                const x = attackerX(lay, sc, earlier, tl.hitBase)
                if (Math.abs(x - ax) < 2) continue
                const n = Number.parseInt(p.tint.slice(1), 16)
                sprite(c, current.attacker, frameAtBase(tl.durations, earlier), x + w.ref.offsetX * facing, lay.attacker.y + w.ref.offsetY, lay.attacker.flip,
                  p.tintAmount / 100, (p.alpha / 100) * (1 - (k - 1) / p.count) * fade, `${n >> 16},${(n >> 8) & 255},${n & 255}`)
              }
            }
          },
          over: (c) => {
            for (const w of active) {
              if (w.effect.style === 'trail') continue
              const origin = anchors(w)
              drawEffect(c, w.effect, base - w.startBase, origin, { seed: sd * 1009 + w.index, scale: w.ref.scale, flip: w.ref.flip !== lay.attacker.flip,
                targetColors: current.sparks, sheet: current.bitmaps.get(w.effect.id) ?? null })
            }
            if (current.showHitbox && current.play) {
              const { hitbox, activeStart, activeEnd } = current.play.skill
              const f = frameAt(tl, t)
              const left = frame.attacker.x + lay.attacker.width / 2 + (lay.attacker.flip ? -hitbox.x - hitbox.width : hitbox.x)
              const live = f >= activeStart && f <= activeEnd
              c.fillStyle = live ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)'
              c.fillRect(left, lay.floor + hitbox.y, hitbox.width, hitbox.height)
              c.fillStyle = live ? '#ffffff' : '#737373'
              c.fillRect(left, lay.floor + hitbox.y, hitbox.width, 1)
              c.fillRect(left, lay.floor + hitbox.y + hitbox.height - 1, hitbox.width, 1)
              c.fillRect(left, lay.floor + hitbox.y, 1, hitbox.height)
              c.fillRect(left + hitbox.width - 1, lay.floor + hitbox.y, 1, hitbox.height)
            }
          }
        })
      }
      cursorRef.current?.style.setProperty('--p', String(Math.min(1, t / tl.total)))
      if (readoutRef.current) {
        const frozen = frozenAt(tl, t) ? ` · 정지 ${Math.round(t - tl.hitAt)}/${tl.hitstop}ms` : ''
        readoutRef.current.textContent = `${Math.round(t)}/${Math.round(tl.total)}ms${frozen}`
      }
    }
    playhead.request = () => {
      if (!raf) raf = requestAnimationFrame(tick)
    }
    paintRef.current = () => {
      const current = live.current
      if (!current || !canvasRef.current?.width) return false
      paint(current)
      playhead.publish()
      return true
    }
    playhead.request()
    return () => {
      cancelAnimationFrame(raf)
      playhead.request = () => undefined
      paintRef.current = () => false
    }
  }, [playhead])

  // Workbench MCP: the same stage and clock, driven by app-control commands (src/renderer/control/appControl.ts).
  const control = props.control ?? null
  const controlKey = control ? JSON.stringify(control) : ''
  useEffect(() => {
    if (!control) return
    const windowsNow = (): PlayWindow[] => live.current?.windows ?? []
    const stateAt = (t: number): StageState => {
      const current = live.current
      if (!current) throw new Error('무대가 준비되지 않았습니다.')
      const { tl: line, profile: values, scene: sc } = current.input
      const frame = frameAt(line, t)
      const intent = infoRef.current.motion?.frameIntents?.[frame]
      return {
        target: control, showing: infoRef.current.tag, playing: playhead.playing, loop: current.loop, speed: current.speed,
        timeMs: Math.round(t), totalMs: Math.round(line.total), animFrame: frame + 1, frames: line.frames, phase: phaseRef.current(frame), frozen: frozenAt(line, t),
        intent: intent?.intent ?? null, next: intent?.next ?? null,
        events: [...activeEvents(line, values, t), ...activeWindows(windowsNow(), t).map((w) => w.effect.name)], scene: sc
      }
    }
    return registerStage({
      target: control,
      status: () => {
        if (infoRef.current.waiting) return { ready: false, reason: infoRef.current.waiting, hard: true }
        const current = live.current
        if (!current || !canvasRef.current?.width) return { ready: false, reason: '스프라이트를 불러오는 중입니다.', hard: false }
        for (const w of current.windows) {
          if (w.effect.style !== 'sheet') continue
          if (!current.play?.sheets.has(w.effect.id)) return { ready: false, reason: `이펙트 ${w.effect.name}의 시트 그림이 없습니다.`, hard: true }
          if (!current.bitmaps.has(w.effect.id)) return { ready: false, reason: `이펙트 ${w.effect.name}의 시트를 읽는 중입니다.`, hard: false }
        }
        return { ready: true }
      },
      state: () => stateAt(playhead.t),
      timeline: (): StageTimeline => {
        const current = live.current
        if (!current) throw new Error('무대가 준비되지 않았습니다.')
        const line = current.input.tl
        const intents = infoRef.current.motion?.frameIntents
        return {
          contactMs: Math.round(line.hitAt), hitstopMs: line.hitstop, totalMs: Math.round(line.total),
          frames: line.starts.map((start, index) => ({ animFrame: index + 1, startMs: Math.round(start), endMs: Math.round(line.ends[index]), phase: phaseRef.current(index), intent: intents?.[index]?.intent ?? null })),
          effects: current.windows.map((w) => ({ name: w.effect.name, effect: w.effect.id, at: w.ref.at, when: w.ref.when, attach: w.ref.attach, startMs: Math.round(w.t0), endMs: Math.round(w.t1) }))
        }
      },
      timeFor: (at: { timeMs: number | null; animFrame: number | null; moment: CaptureMoment | null }): number | string => {
        const line = live.current?.input.tl
        if (!line) return '무대가 준비되지 않았습니다.'
        const last = line.total - 0.01
        if (at.timeMs !== null) return Math.max(0, Math.min(last, at.timeMs))
        if (at.animFrame !== null) return at.animFrame > line.frames ? `이 동작은 프레임 ${line.frames}까지입니다.` : line.starts[at.animFrame - 1]
        if (at.moment === 'start') return 0
        if (at.moment === 'before-contact') return line.hitFrame > 0 ? line.starts[line.hitFrame - 1] : 0
        if (at.moment === 'contact') return Math.min(last, line.hitAt)
        if (at.moment === 'after-hitstop') return Math.min(last, line.hitAt + line.hitstop + 80)
        if (at.moment === 'end') return last
        return Math.min(last, playhead.t)
      },
      apply: (change: PlaybackChange) => {
        silentControl.current = true
        live.current?.attachedAudio?.stop()
        if (change.loop !== null) setLoop(change.loop)
        if (change.speed !== null) setSpeed(change.speed)
        const total = live.current?.input.tl.total ?? 0
        if (change.action === 'play') playhead.play(resumeFrom(playhead.t, total))
        if (change.action === 'pause') playhead.seek(playhead.t)
      },
      applied: (change: PlaybackChange) => {
        const current = live.current
        return Boolean(current) && (change.loop === null || current?.loop === change.loop) && (change.speed === null || current?.speed === change.speed)
      },
      reveal: () => stageRef.current?.scrollIntoView({ block: 'nearest' }),
      seek: (timeMs: number) => { silentControl.current = true; playhead.seek(timeMs) },
      paint: () => paintRef.current(),
      png: () => canvasRef.current?.toDataURL('image/png').split(',')[1] ?? null
    })
  }, [controlKey, playhead]) // controlKey stands for `control`

  const togglePlay = (): void => {
    if (!tl) return
    if (!playhead.playing && props.attachedOn && props.attachedAudio?.loading) return
    silentControl.current = false
    if (props.attachedOn) props.attachedAudio?.unlock()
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
    const onButton = event.target instanceof HTMLElement && event.target.closest('button') !== null
    if (event.key === ' ') {
      if (onButton) return
      event.preventDefault()
      togglePlay()
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      step(event.key === 'ArrowRight' ? 1 : -1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      playhead.seek(0)
    } else if ((event.key === 'x' || event.key === 'X') && props.onSwap) props.onSwap()
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => keys.current(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const aTitle = attacker?.title ?? ''
  const tTitle = target?.title ?? ''
  const ready = Boolean(tl && layout && aBitmap && tBitmap)
  return <>
    <section className="fx-stage-card" aria-label="무대">
      <div className="fx-stage-bar">
        <span className="fx-cast">공격자 <b>{aTitle}</b> {aMotion?.name ?? ''} <span aria-hidden="true">→</span> 피격자 <b>{tTitle}</b> {tMotion?.name ?? ''}</span>
        {play && <span className="fx-skill-tag">스킬 <b>{play.skill.name}</b></span>}
        <span className="fx-grow" />
        <span className="fx-tag">앱이 그린 미리보기 · 다가가는 길과 닿는 순간은 실제 계산이 아님</span>
      </div>
      <div className="fx-stage" ref={stageRef}>
        <canvas ref={canvasRef} role="img" aria-label={`공격자 ${aTitle}, 피격자 ${tTitle} 연출 미리보기`}
          data-contact-x={layout ? layout.contact.x * scale : undefined} data-world-width={layout?.width}
          style={layout ? { width: layout.width * scale, height: layout.height * scale } : { width: 0, height: 0 }} />
        {props.slot && <span className="fx-slot-mark" aria-label={`지금 보는 쪽 ${props.slot}`}>{props.slot}</span>}
        {(scene === 'miss' || props.tag) && <span className="fx-miss-tag">{[props.tag, scene === 'miss' ? '빗나감 장면' : ''].filter(Boolean).join(' · ')}</span>}
        {(!ready || props.waiting) && <span className="fx-stage-wait" role="status">{(props.waiting ?? '').endsWith('중…') || !props.waiting ? <Spinner /> : null}{props.waiting ?? '스프라이트를 불러오는 중…'}</span>}
      </div>
      <div className="fx-cast-row">
        <span>공격자 · {aTitle} {aMotion && `${aMotion.name} ${aMotion.sheet.frameWidth}×${aMotion.sheet.frameHeight}`}</span>
        <span>피격자 · {tTitle} {tMotion && `${tMotion.name} ${tMotion.sheet.frameWidth}×${tMotion.sheet.frameHeight}`}</span>
      </div>
      {tl && <Transport playhead={playhead} tl={tl} readoutRef={readoutRef} speed={speed} loop={loop} onSpeed={setSpeed} onLoop={setLoop}
        onToggle={togglePlay} onRestart={() => playhead.seek(0)} onStep={step} />}
    </section>
    {props.attachedOn && props.attachedAudio?.loading && <p className="caption" role="status"><Spinner />소리를 불러오는 중</p>}
    {props.attachedOn && [...(decoded?.values() ?? [])].some((item) => item.problem) && <p className="caption fx-problem" role="status">{[...new Set([...(decoded?.values() ?? [])].flatMap((item) => item.problem ? [item.problem] : []))].join(' · ')}</p>}
    {tl && <IntentPanel playhead={playhead} tl={tl} profile={profile} motion={aMotion} windows={windows} phase={phase} skill={play !== null} />}
    {tl && <TimelineView playhead={playhead} tl={tl} profile={profile} soundOn={props.soundOn} cursorRef={cursorRef} play={play} windows={windows} sounds={sounds} attachedAudio={props.attachedAudio} attachedOn={props.attachedOn ?? false}
      phase={phase} onSeek={(t) => playhead.seek(t)} onFrame={goFrame} />}
    {props.keyHints}
  </>
}
const EMPTY_SHEETS: ReadonlyMap<string, string> = new Map()

/** The current attacker frame (for links that open the same frame elsewhere). */
export function useCurrentFrame(playhead: Playhead, tl: Timeline | null): number {
  const t = usePlayhead(playhead)
  return tl ? frameAt(tl, t) : 0
}

function Transport({ playhead, tl, readoutRef, speed, loop, onSpeed, onLoop, onToggle, onRestart, onStep }: {
  playhead: Playhead; tl: Timeline; readoutRef: RefObject<HTMLSpanElement | null>; speed: number; loop: boolean
  onSpeed: (value: number) => void; onLoop: (value: boolean) => void; onToggle: () => void; onRestart: () => void; onStep: (direction: number) => void
}) {
  const t = usePlayhead(playhead)
  const frame = frameAt(tl, t)
  const playing = playhead.playing
  const name = playing ? '일시정지' : t <= 0 || t >= tl.total - 0.5 ? '재생' : '이어서 재생'
  return <div className="fx-transport">
    <Button variant="icon" aria-label="처음으로" icon={<Icon name="rewind" />} onClick={onRestart} />
    <Button variant="icon" aria-label="이전 프레임" icon={<Icon name="chevronLeft" />} onClick={() => onStep(-1)} />
    <Button variant="icon" className="fx-play" aria-label={name} icon={<Icon name={playing ? 'pause' : 'play'} />} onClick={onToggle} />
    <Button variant="icon" aria-label="다음 프레임" icon={<Icon name="chevronRight" />} onClick={() => onStep(1)} />
    <span className="fx-readout"><b>프레임 {frame + 1}</b><span className="secondary">/{tl.frames}</span><span ref={readoutRef} className="secondary" /></span>
    <span className="fx-grow" />
    <div className="fx-seg" role="group" aria-label="속도">
      {[0.25, 0.5, 1].map((value) => <Button key={value} variant="segment" pressed={speed === value} onClick={() => onSpeed(value)}>{value}×</Button>)}
    </div>
    <label className="fx-check"><input type="checkbox" checked={loop} onChange={(event) => onLoop(event.target.checked)} />반복</label>
  </div>
}

function IntentPanel({ playhead, tl, profile, motion, windows, phase, skill }: {
  playhead: Playhead; tl: Timeline; profile: EffectProfile; motion: MotionView | null; windows: PlayWindow[]; phase: (frame: number) => string; skill: boolean
}) {
  const t = usePlayhead(playhead)
  const frame = frameAt(tl, t)
  const frozen = frozenAt(tl, t)
  const intent = motion?.frameIntents?.[frame]
  const events = [...activeEvents(tl, profile, t), ...activeWindows(windows, t).map((w) => w.effect.name)]
  return <section className="fx-intent" aria-label="선택한 프레임">
    <div className="fx-int-cell"><span className="fx-lbl">어떤 단계</span><b className="fx-int-phase">{phase(frame)}</b>
      <span className="caption">프레임 {frame + 1} / {tl.frames} · {skill ? '스킬의 준비·발동·회복' : `맞는 프레임 ${tl.hitFrame + 1} 기준 미리보기`}</span></div>
    <div className="fx-int-cell"><span className="fx-lbl">지금 일어나는 일</span>
      <b>{frozen ? '타격 정지 중: ' : ''}{intent?.intent ?? '적어 둔 것 없음'}</b>
      <span className="caption" aria-live="polite">{events.length ? events.join(' · ') : '연출 없음'}</span></div>
    <div className="fx-int-cell"><span className="fx-lbl">다음 변화</span><span>{intent?.next ?? '적어 둔 것 없음'}</span></div>
  </section>
}

function TimelineView({ playhead, tl, profile, soundOn, cursorRef, play, windows, sounds, attachedAudio, attachedOn, phase, onSeek, onFrame }: {
  playhead: Playhead; tl: Timeline; profile: EffectProfile; soundOn: boolean; cursorRef: RefObject<HTMLDivElement | null>
  play: StagePlay | null; windows: PlayWindow[]; phase: (frame: number) => string; onSeek: (t: number) => void; onFrame: (frame: number) => void
  sounds: SoundWindow[]; attachedAudio?: SoundAudio; attachedOn: boolean
}) {
  const t = usePlayhead(playhead)
  const current = frameAt(tl, t)
  const body = useRef<HTMLDivElement>(null)
  const scrubbing = useRef(false)
  const w = effectWindows(tl.hitAt, tl.hitstop, profile, tl.contact, tl.knock)
  const pct = (ms: number): string => `${((ms / tl.total) * 100).toFixed(3)}%`
  const off = tl.contact ? '끔' : '빗나감 · 없음'
  const band = (win: [number, number] | null, text: string, cls = ''): ReactNode => win
    ? <span className={`fx-ev fx-band ${cls}`} style={{ left: pct(win[0]), width: pct(win[1] - win[0]) }}><i>{text}</i></span>
    : <span className="fx-lane-empty">{off}</span>
  const phases: { phase: string; t0: number; t1: number }[] = []
  for (const seg of tl.segs) {
    const name = seg.kind === 'hold' ? '회복' : phase(seg.frame)
    const last = phases[phases.length - 1]
    if (last && last.phase === name) last.t1 = seg.t1
    else phases.push({ phase: name, t0: seg.t0, t1: seg.t1 })
  }
  const seekAt = (clientX: number): void => {
    const track = body.current?.querySelector('.fx-lane-track')
    if (!track) return
    const rect = track.getBoundingClientRect()
    onSeek(Math.max(0, Math.min(tl.total - 0.01, ((clientX - rect.left) / rect.width) * tl.total)))
  }
  const ticks: ReactNode[] = []
  // Labels near the right edge sit left of their tick line, so they stay inside the track.
  for (let ms = 0; ms <= tl.total; ms += 100) ticks.push(<span key={ms} className={`fx-tick${ms % 200 === 0 ? ' lab' : ''}${ms > tl.total * 0.9 ? ' end' : ''}`} style={{ left: pct(ms) }}>{ms % 200 === 0 ? ms : ''}</span>)
  const lanes: [string, ReactNode][] = [
    [play ? '스킬 구간' : '미리보기 단계', phases.map((p) => <span key={p.t0} className={`fx-ev fx-phase ph-${p.phase === '타격' || p.phase === '발동' ? 'hit' : p.phase === '준비' ? 'prep' : 'rec'}`} style={{ left: pct(p.t0), width: pct(p.t1 - p.t0) }}><i>{p.phase}</i></span>)],
    ['프레임', tl.segs.map((seg) => seg.kind === 'frame'
      ? <button key={`f${seg.frame}`} type="button" className={`fx-ev fx-frame${seg.frame === current ? ' cur' : ''}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
        aria-label={`프레임 ${seg.frame + 1}로 이동, ${Math.round(seg.t1 - seg.t0)}ms`} aria-current={seg.frame === current ? 'true' : undefined} onClick={() => onFrame(seg.frame)}>{seg.frame + 1}</button>
      : <span key={seg.kind} className={`fx-ev ${seg.kind === 'freeze' ? 'fx-freeze' : 'fx-hold'}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
        title={seg.kind === 'freeze' ? `타격 정지 ${tl.hitstop}ms (프레임이 늘지 않음)` : '마지막 자세 유지: 효과가 끝날 때까지'}><i>{seg.kind === 'freeze' ? '정지' : '유지'}</i></span>)],
    ['접촉', <span key="c" className={`fx-mark${tl.contact ? '' : ' miss'}`} style={{ left: pct(tl.hitAt) }}><i>{tl.contact ? '접촉' : '빗나감'}</i></span>],
    ['타격 정지', band(w.hitstop, `${tl.hitstop}ms`, 'hatch')],
    ['피격 번쩍임', band(w.flash, `${profile.flash}ms`)],
    ['밀림', band(w.knock, `${profile.knockback}px`)]
  ]
  if (play) {
    play.skill.effects.forEach((ref, index) => {
      const effect = play.effects.get(ref.effect)
      const win = windows.find((item) => item.index === index)
      const text = `${AT_LABEL[ref.at]}${ref.at === 'frame' ? ` ${ref.frame + 1}` : ''} · ${WHEN_LABEL[ref.when]} · ${ATTACH_LABEL[ref.attach]}`
      lanes.push([effect?.name ?? ref.effect, !effect ? <span className="fx-lane-empty fx-lane-missing">없는 이펙트 · {ref.effect}</span>
        : win ? <span className="fx-ev fx-band soft fx-band-effect" style={{ left: pct(win.t0), width: pct(win.t1 - win.t0) }} title={text}><i>{text}</i></span>
          : <span className="fx-lane-empty">빗나가서 안 나옴</span>])
    })
    ;(play.skill.sounds ?? []).forEach((ref, index) => {
      const win = sounds.find((item) => item.index === index)
      const item = attachedAudio?.items.get(ref.sound)
      const text = `${item?.detail?.sound?.name ?? ref.sound} · ${AT_LABEL[ref.at]}${ref.at === 'frame' ? ` ${ref.frame + 1}` : ''} · ${WHEN_LABEL[ref.when]} · 크기 ${ref.volume}${attachedOn ? '' : ' · 꺼짐'}`
      lanes.push(['붙인 소리', item?.problem ? <span className="fx-lane-empty fx-lane-missing">{item.problem}</span>
        : win ? <span className="fx-sound" style={{ left: pct(win.t0) }} title={text}><i>{text}</i></span> : <span className="fx-lane-empty">빗나가서 안 나옴</span>])
    })
  } else {
    lanes.push(['접촉 파편', band(w.particles, `${profile.particles}개`, 'soft')], ['충격파', band(w.ring, `${profile.ringSize}px`, 'soft')],
      ['공격자 잔상', w.trail ? band(w.trail, `${profile.trailCount}개`, 'soft') : <span className="fx-lane-empty">끔</span>], ['바닥 먼지', band(w.dust, `${profile.dustCount}개`, 'soft')])
  }
  lanes.push(['카메라', band(w.shake, `흔들림 ${profile.shake}px`)], ['화면 번쩍임', band(w.screenFlash, `${profile.screenFlash}%`)],
    ['소리', w.sound === null ? <span className="fx-lane-empty">빗나감 · 없음</span>
      : <span className="fx-sound" style={{ left: pct(w.sound) }}><i>{soundOn ? '합성 임시음' : '소리 꺼짐'} {formatValue(SOUND_OFFSET, profile.soundOffset)}</i></span>])
  return <section className="fx-tl" aria-label="타임라인">
    <div className="fx-tl-head"><h2 className="h-section">타격과 연출 이벤트</h2>
      <span className="caption">폭은 실제 시간 비례. 빗금은 타격 정지(시간이 멈춤), 점선은 효과가 끝날 때까지 마지막 자세 유지.</span></div>
    <div className="fx-tl-body" ref={body}
      onPointerDown={(event) => {
        if (event.target instanceof HTMLElement && event.target.closest('button')) return
        if (!(event.target instanceof HTMLElement) || !event.target.closest('.fx-lane-track')) return
        scrubbing.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        seekAt(event.clientX)
      }}
      onPointerMove={(event) => { if (scrubbing.current) seekAt(event.clientX) }}
      onPointerUp={() => { scrubbing.current = false }}
      onPointerCancel={() => { scrubbing.current = false }}>
      {lanes.map(([name, content], index) => <div key={`${index}-${name}`} className={`fx-lane${name === '프레임' ? ' fx-lane-frames' : ''}`}><span className="fx-lane-lbl" title={name}>{name}</span><div className="fx-lane-track">{content}</div></div>)}
      <div className="fx-lane fx-lane-ruler"><span className="fx-lane-lbl">ms</span><div className="fx-lane-track">{ticks}</div></div>
      <div className="fx-tl-cursor" ref={cursorRef} aria-hidden="true" />
    </div>
  </section>
}

export type { StageLayout }
