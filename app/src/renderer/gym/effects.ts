/**
 * 연출 실험 model: an app-side preview of one attack between two registered sprites.
 * Pure (no DOM): time line with hit-stop, preview stage layout, seeded effects and saved lab state.
 * Nothing here is a Godot result; contact and paths are preview assumptions.
 */
import type { CombatSettings } from '../../shared/combat'
import type { FrameIntent } from '../../shared/types'

export type Slot = 'A' | 'B'
export type Scene = 'hit' | 'miss'
export type GroupId = 'hit' | 'fx' | 'screen' | 'sound'

export interface EffectProfile {
  /** Both actors' animation time stops at contact (ms). */
  hitstop: number
  /** Target slides away after the hit-stop (px). */
  knockback: number
  /** Target only, from contact (ms). */
  flash: number
  /** Sparks from the contact point after the hit-stop. */
  particles: number
  ring: boolean
  /** Shock ring radius at the contact point (px). */
  ringSize: number
  trail: boolean
  /** Attacker after-images while it moves in. */
  trailCount: number
  dust: boolean
  /** Puffs at the target's feet after the hit-stop. */
  dustCount: number
  /** Whole stage, from contact (px). */
  shake: number
  shakeMs: number
  /** White over the whole stage at contact (%). */
  screenFlash: number
  /** Synthesized hit sound relative to contact (ms). */
  soundOffset: number
  volume: number
}

type NumberKey = { [K in keyof EffectProfile]: EffectProfile[K] extends number ? K : never }[keyof EffectProfile]
type ToggleKey = { [K in keyof EffectProfile]: EffectProfile[K] extends boolean ? K : never }[keyof EffectProfile]

export interface ParamSpec {
  key: NumberKey
  group: GroupId
  label: string
  short: string
  unit: string
  min: number
  max: number
  step: number
  /** Effect switched on/off as a whole; the number is its strength. */
  toggle?: ToggleKey
}

export const GROUPS: { id: GroupId; label: string }[] = [
  { id: 'hit', label: '타격' },
  { id: 'fx', label: '이펙트' },
  { id: 'screen', label: '화면' },
  { id: 'sound', label: '소리' }
]

// Legacy keys keep step 1 and the old limits so saved values survive unchanged.
export const PARAMS: ParamSpec[] = [
  { key: 'hitstop', group: 'hit', label: '타격 정지', short: '정지', unit: 'ms', min: 0, max: 200, step: 1 },
  { key: 'knockback', group: 'hit', label: '밀림', short: '밀림', unit: 'px', min: 0, max: 40, step: 1 },
  { key: 'flash', group: 'fx', label: '피격 번쩍임', short: '번쩍임', unit: 'ms', min: 0, max: 240, step: 1 },
  { key: 'particles', group: 'fx', label: '접촉 파편', short: '파편', unit: '개', min: 0, max: 30, step: 1 },
  { key: 'ringSize', toggle: 'ring', group: 'fx', label: '충격파 고리', short: '고리', unit: 'px', min: 4, max: 32, step: 1 },
  { key: 'trailCount', toggle: 'trail', group: 'fx', label: '이동 잔상', short: '잔상', unit: '개', min: 1, max: 5, step: 1 },
  { key: 'dustCount', toggle: 'dust', group: 'fx', label: '바닥 먼지', short: '먼지', unit: '개', min: 1, max: 12, step: 1 },
  { key: 'shake', group: 'screen', label: '흔들림 크기', short: '흔들림', unit: 'px', min: 0, max: 12, step: 1 },
  { key: 'shakeMs', group: 'screen', label: '흔들림 시간', short: '흔들림 시간', unit: 'ms', min: 0, max: 400, step: 10 },
  { key: 'screenFlash', group: 'screen', label: '화면 번쩍임', short: '화면 번쩍임', unit: '%', min: 0, max: 80, step: 5 },
  { key: 'soundOffset', group: 'sound', label: '시점 보정', short: '소리', unit: 'ms', min: -60, max: 120, step: 5 },
  { key: 'volume', group: 'sound', label: '음량', short: '음량', unit: '%', min: 0, max: 100, step: 5 }
]

export const PRESETS: { name: string; profile: EffectProfile }[] = [
  { name: '가볍게', profile: { hitstop: 40, knockback: 4, flash: 60, particles: 5, ring: true, ringSize: 8, trail: false, trailCount: 2,
    dust: false, dustCount: 3, shake: 1, shakeMs: 100, screenFlash: 0, soundOffset: 0, volume: 50 } },
  { name: '기본', profile: { hitstop: 70, knockback: 8, flash: 90, particles: 10, ring: true, ringSize: 12, trail: true, trailCount: 2,
    dust: true, dustCount: 4, shake: 2, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 } },
  { name: '강하게', profile: { hitstop: 120, knockback: 16, flash: 140, particles: 20, ring: true, ringSize: 20, trail: true, trailCount: 4,
    dust: true, dustCount: 8, shake: 5, shakeMs: 260, screenFlash: 30, soundOffset: 0, volume: 70 } }
]
export const DEFAULT_A: EffectProfile = PRESETS[0].profile
export const DEFAULT_B: EffectProfile = PRESETS[1].profile

export function formatValue(spec: ParamSpec, value: number): string {
  return `${spec.key === 'soundOffset' && value > 0 ? '+' : ''}${value}${spec.unit}`
}

export function profileSummary(profile: EffectProfile, group: GroupId): string {
  return PARAMS.filter((spec) => spec.group === group)
    .map((spec) => spec.toggle && !profile[spec.toggle] ? `${spec.short} 끔` : `${spec.short} ${formatValue(spec, profile[spec.key])}`).join(', ')
}

/** Keys whose value differs between A and B (a switched-off effect differs from a switched-on one). */
export function differingParams(a: EffectProfile, b: EffectProfile): ParamSpec[] {
  return PARAMS.filter((spec) => a[spec.key] !== b[spec.key] || (spec.toggle !== undefined && a[spec.toggle] !== b[spec.toggle]))
}

// ───────────────────────── Stored lab state ─────────────────────────

export interface ActorPick {
  name: string
  motion: string
  /** The drawing faces left; the stage mirrors it so the actors face each other. */
  facesLeft: boolean
}

export interface SavedExperiment {
  name: string
  memo: string
  pick: Slot
  A: EffectProfile
  B: EffectProfile
  scene: Scene
  attacker: ActorPick
  target: ActorPick
  hitFrame: number
  seed: number
  savedAt: string
}

export interface LabState {
  version: 1
  A: EffectProfile
  B: EffectProfile
  saved: SavedExperiment[]
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function parse(text: string | null): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Unknown/invalid keys fall back to `base`; numbers are clamped to the slider range. */
export function readProfile(value: unknown, base: EffectProfile): EffectProfile {
  const result = { ...base }
  if (!isRecord(value)) return result
  for (const spec of PARAMS) {
    const number = value[spec.key]
    if (typeof number === 'number' && Number.isFinite(number)) result[spec.key] = Math.round(Math.max(spec.min, Math.min(spec.max, number)))
    const flag = spec.toggle ? value[spec.toggle] : undefined
    if (spec.toggle && typeof flag === 'boolean') result[spec.toggle] = flag
  }
  return result
}

function readActor(value: unknown): ActorPick | null {
  if (!isRecord(value) || typeof value.name !== 'string' || typeof value.motion !== 'string') return null
  return { name: value.name, motion: value.motion, facesLeft: value.facesLeft === true }
}

function readSaved(value: unknown): SavedExperiment | null {
  if (!isRecord(value) || typeof value.name !== 'string' || !value.name.trim()) return null
  const attacker = readActor(value.attacker)
  const target = readActor(value.target)
  if (!attacker || !target) return null
  const whole = (n: unknown, fallback: number): number => typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : fallback
  return {
    name: value.name.trim().slice(0, 40),
    memo: typeof value.memo === 'string' ? value.memo : '',
    pick: value.pick === 'A' ? 'A' : 'B',
    A: readProfile(value.A, DEFAULT_A),
    B: readProfile(value.B, DEFAULT_B),
    scene: value.scene === 'miss' ? 'miss' : 'hit',
    attacker,
    target,
    hitFrame: whole(value.hitFrame, 0),
    seed: whole(value.seed, 1),
    savedAt: typeof value.savedAt === 'string' ? value.savedAt : ''
  }
}

/**
 * Lab state for a game. Without the new key, the old 5-value `wb-effects:<game>` profile becomes B
 * (A starts light) so earlier saved values are kept.
 */
export function readLab(stored: string | null, legacy: string | null): LabState {
  const value = parse(stored)
  if (isRecord(value) && value.version === 1) {
    const saved = Array.isArray(value.saved) ? value.saved.map(readSaved).filter((item): item is SavedExperiment => item !== null) : []
    return { version: 1, A: readProfile(value.A, DEFAULT_A), B: readProfile(value.B, DEFAULT_B), saved }
  }
  return { version: 1, A: { ...DEFAULT_A }, B: readProfile(parse(legacy), DEFAULT_B), saved: [] }
}

// ───────────────────────── Time line ─────────────────────────

export interface Segment {
  /** frame = attacker frame playing; freeze = hit-stop (time stops); hold = last pose kept while effects finish. */
  kind: 'frame' | 'freeze' | 'hold'
  frame: number
  t0: number
  t1: number
}

type KnockSettings = Pick<CombatSettings, 'knockMs' | 'knockDirection' | 'knockEase'>

export interface Timeline {
  knock: KnockSettings
  durations: number[]
  segs: Segment[]
  /** Per attacker frame, real-time span; the hit frame's span includes its hit-stop. */
  starts: number[]
  ends: number[]
  frames: number
  hitFrame: number
  /** Real time of contact (start of the hit frame). */
  hitAt: number
  /** Animation (base) time of contact. */
  hitBase: number
  /** 0 when the attack misses. */
  hitstop: number
  contact: boolean
  motionEnd: number
  total: number
}

const FREE_KNOCK: KnockSettings = { knockMs: 140, knockEase: 'out', knockDirection: 'away' }
const PARTICLE_LIFE = 420
const RING_MS = 220
const DUST_DELAY = 100
const DUST_LIFE = 450
const SCREEN_FLASH_MS = 70
export const TRAIL_GAP = 40

export type LaneKey = 'hitstop' | 'flash' | 'knock' | 'particles' | 'ring' | 'trail' | 'dust' | 'shake' | 'screenFlash'
export type Windows = Record<LaneKey, [number, number] | null> & { sound: number | null }

/**
 * When each effect is active (real time). Flash, shake and screen flash start at contact;
 * knockback, sparks and dust start when the hit-stop ends. A miss only keeps the attacker's trail.
 */
export function effectWindows(hitAt: number, hitstop: number, profile: EffectProfile, contact: boolean, knock = FREE_KNOCK): Windows {
  const resume = hitAt + hitstop
  const on = (enabled: boolean, t0: number, t1: number): [number, number] | null => enabled && t1 > t0 ? [t0, t1] : null
  return {
    trail: on(profile.trail, 0, resume + profile.trailCount * TRAIL_GAP),
    hitstop: on(contact, hitAt, resume),
    flash: on(contact, hitAt, hitAt + profile.flash),
    shake: on(contact && profile.shake > 0, hitAt, hitAt + profile.shakeMs),
    screenFlash: on(contact && profile.screenFlash > 0, hitAt, hitAt + SCREEN_FLASH_MS),
    ring: on(contact && profile.ring, hitAt, resume + RING_MS),
    knock: on(contact && profile.knockback > 0, resume, resume + knock.knockMs),
    particles: on(contact && profile.particles > 0, resume, resume + PARTICLE_LIFE),
    dust: on(contact && profile.dust, resume, resume + DUST_DELAY + DUST_LIFE),
    sound: contact ? Math.max(0, hitAt + profile.soundOffset) : null
  }
}

/** The motion's own per-frame times (asset.json durations), else its FPS. */
export function motionDurations(motion: { durations?: number[]; fps: number; frameCount: number }): number[] {
  const { durations, frameCount } = motion
  if (durations && durations.length === frameCount && durations.every((ms) => Number.isFinite(ms) && ms > 0)) return durations
  return Array.from({ length: Math.max(1, frameCount) }, () => Math.round(1000 / Math.max(1, motion.fps)))
}

/** The hit-stop is inserted at the start of the hit frame; a miss has none. The last pose holds while effects finish. */
export function buildTimeline(durations: readonly number[], hitFrame: number, profile: EffectProfile, contact: boolean, minEnd = 0, knock = FREE_KNOCK): Timeline {
  const frames = durations.length
  const hit = Math.max(0, Math.min(frames - 1, hitFrame))
  const hitstop = contact ? profile.hitstop : 0
  const segs: Segment[] = []
  const starts: number[] = []
  const ends: number[] = []
  let t = 0
  let hitAt = 0
  for (let frame = 0; frame < frames; frame++) {
    starts[frame] = t
    if (frame === hit) {
      hitAt = t
      if (hitstop > 0) {
        segs.push({ kind: 'freeze', frame, t0: t, t1: t + hitstop })
        t += hitstop
      }
    }
    segs.push({ kind: 'frame', frame, t0: t, t1: t + durations[frame] })
    t += durations[frame]
    ends[frame] = t
  }
  const motionEnd = t
  const windows = effectWindows(hitAt, hitstop, profile, contact, knock)
  let end = Math.max(motionEnd, minEnd)
  for (const key of Object.keys(windows) as (keyof Windows)[]) {
    const value = windows[key]
    if (Array.isArray(value)) end = Math.max(end, value[1])
    else if (typeof value === 'number') end = Math.max(end, value + 1)
  }
  if (end > motionEnd) segs.push({ kind: 'hold', frame: frames - 1, t0: motionEnd, t1: end })
  return { knock, durations: [...durations], segs, starts, ends, frames, hitFrame: hit, hitAt, hitBase: hitAt, hitstop, contact, motionEnd, total: end }
}

export function segmentAt(tl: Timeline, t: number): Segment {
  for (const seg of tl.segs) if (t < seg.t1) return seg
  return tl.segs[tl.segs.length - 1]
}

/** Attacker frame shown at real time t. */
export function frameAt(tl: Timeline, t: number): number {
  return segmentAt(tl, t).frame
}

export function frozenAt(tl: Timeline, t: number): boolean {
  return tl.hitstop > 0 && t >= tl.hitAt && t < tl.hitAt + tl.hitstop
}

/** Animation time: real time minus the part of the hit-stop already passed. */
export function baseAt(tl: Timeline, t: number): number {
  if (t <= tl.hitAt) return t
  return t - Math.min(tl.hitstop, t - tl.hitAt)
}

/** Frame of a looping strip at animation time `base`. */
export function loopFrame(durations: readonly number[], base: number): number {
  const total = durations.reduce((sum, ms) => sum + ms, 0)
  let rest = ((base % total) + total) % total
  for (let frame = 0; frame < durations.length; frame++) {
    if (rest < durations[frame]) return frame
    rest -= durations[frame]
  }
  return 0
}

/** Attacker frame at animation time (no hit-stop), held on the last frame. */
export function frameAtBase(durations: readonly number[], base: number): number {
  let rest = base
  for (let frame = 0; frame < durations.length; frame++) {
    if (rest < durations[frame]) return frame
    rest -= durations[frame]
  }
  return durations.length - 1
}

export type PreviewPhase = '준비' | '타격' | '회복'

/** Preview phases from the chosen hit frame (not game data). */
export function phaseOf(tl: Timeline, frame: number): PreviewPhase {
  if (frame < tl.hitFrame) return '준비'
  return frame === tl.hitFrame ? '타격' : '회복'
}

/**
 * Same moment on a new time line (A/B switch, hit-stop change, hit/miss): same attacker frame and the same
 * time since that frame began (for the hit frame: time since contact), clamped to the new span.
 */
export function keepTime(previous: Timeline, next: Timeline, t: number): number {
  if (t >= previous.motionEnd) return Math.min(next.total - 0.01, next.motionEnd + (t - previous.motionEnd))
  const frame = Math.min(frameAt(previous, t), next.frames - 1)
  const offset = t - (previous.starts[frame] ?? 0)
  const span = next.ends[frame] - next.starts[frame]
  return next.starts[frame] + Math.max(0, Math.min(offset, span - 0.01))
}

/** One clock step while playing; `wrapped` when a loop restarted, `ended` when playback stops at the end. */
export function advance(t: number, dt: number, speed: number, total: number, loop: boolean): { t: number; wrapped: boolean; ended: boolean } {
  const next = t + dt * speed
  if (next < total) return { t: next, wrapped: false, ended: false }
  return loop ? { t: 0, wrapped: true, ended: false } : { t: total, wrapped: false, ended: true }
}

/**
 * Whether a played step covers the sound time. Each step covers [previous, end): end is the new time, or the
 * time line's end when the loop wrapped. Contiguous steps never overlap, so a 0ms sound plays once from the
 * start and once per loop, and a zero-length step (first tick, dt 0) plays nothing.
 */
export function soundDue(at: number | null, previous: number, step: { t: number; wrapped: boolean }, total: number): boolean {
  if (at === null) return false
  return at >= previous && at < (step.wrapped ? total : step.t)
}

/** Resume continues from the paused time; only a finished run starts over. */
export function resumeFrom(t: number, total: number): number {
  return t >= total - 0.5 ? 0 : t
}

// ───────────────────────── Stage layout ─────────────────────────

/** Opaque bounds in frame pixels; x1/y1 exclusive. */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Opaque bounds of each frame of a horizontal strip (RGBA bytes of the whole sheet). */
export function frameBounds(data: Uint8ClampedArray, sheetWidth: number, frameWidth: number, frameHeight: number, frameCount: number): (Box | null)[] {
  const boxes: (Box | null)[] = []
  for (let frame = 0; frame < frameCount; frame++) {
    let x0 = frameWidth
    let y0 = frameHeight
    let x1 = 0
    let y1 = 0
    for (let y = 0; y < frameHeight; y++) {
      for (let x = 0; x < frameWidth; x++) {
        if (data[(y * sheetWidth + frame * frameWidth + x) * 4 + 3] === 0) continue
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        x1 = Math.max(x1, x + 1)
        y1 = Math.max(y1, y + 1)
      }
    }
    boxes.push(x1 > x0 ? { x0, y0, x1, y1 } : null)
  }
  return boxes
}

export function unionBox(boxes: readonly (Box | null)[]): Box | null {
  let out: Box | null = null
  for (const box of boxes) {
    if (!box) continue
    out = out ? { x0: Math.min(out.x0, box.x0), y0: Math.min(out.y0, box.y0), x1: Math.max(out.x1, box.x1), y1: Math.max(out.y1, box.y1) } : { ...box }
  }
  return out
}

function mirror(box: Box | null, width: number, height: number, flip: boolean): Box {
  const b = box ?? { x0: 0, y0: 0, x1: width, y1: height }
  return flip ? { x0: width - b.x1, y0: b.y0, x1: width - b.x0, y1: b.y1 } : b
}

export interface ActorShape {
  width: number
  height: number
  /** Attacker: bounds of the hit frame. Target: bounds over its frames. */
  box: Box | null
  facesLeft: boolean
}

export interface StageLayout {
  width: number
  height: number
  floor: number
  attacker: { y: number; flip: boolean; width: number; height: number; path: Record<Scene, { start: number; hit: number }> }
  target: { x: number; y: number; flip: boolean; width: number; height: number; front: number; feetWidth: number }
  contact: { x: number; y: number }
}

const MARGIN = 12
const TOP = 18
const GROUND = 14
const APPROACH = 28
const OVERLAP = 3
const MISS_GAP = 20
/** Room behind the target for the largest knockback. */
const KNOCK_ROOM = 40

/**
 * Preview placement (not a game path): both frames stand on one floor, the attacker faces right and moves in
 * so its hit-frame front edge overlaps the target's front edge by a few pixels; a miss stops short.
 * Every frame keeps its own size.
 */
export function layoutStage(attacker: ActorShape, target: ActorShape): StageLayout {
  const aFlip = attacker.facesLeft
  const tFlip = !target.facesLeft
  const hb = mirror(attacker.box, attacker.width, attacker.height, aFlip)
  const tb = mirror(target.box, target.width, target.height, tFlip)
  const floor = TOP + Math.max(attacker.height, target.height)
  const ay = floor - attacker.height
  const ty = floor - target.height
  const start = MARGIN + MISS_GAP + OVERLAP
  const hit = start + APPROACH
  const tx = Math.max(hit + hb.x1 - OVERLAP - tb.x0, MARGIN)
  const width = Math.max(tx + target.width, tx + tb.x1 + KNOCK_ROOM, hit + attacker.width) + MARGIN
  const lo = Math.max(ay + hb.y0, ty + tb.y0)
  const hi = Math.min(ay + hb.y1, ty + tb.y1)
  return {
    width,
    height: floor + GROUND,
    floor,
    attacker: { y: ay, flip: aFlip, width: attacker.width, height: attacker.height,
      path: { hit: { start, hit }, miss: { start: start - MISS_GAP - OVERLAP, hit: hit - MISS_GAP - OVERLAP } } },
    target: { x: tx, y: ty, flip: tFlip, width: target.width, height: target.height, front: tx + tb.x0, feetWidth: Math.max(4, Math.round((tb.x1 - tb.x0) * 0.6)) },
    contact: { x: Math.round((hit + hb.x1 + tx + tb.x0) / 2), y: Math.round((lo + hi) / 2) }
  }
}

/** Attacker x: eases in (a lunge) until contact, then holds. */
export function attackerX(layout: StageLayout, scene: Scene, base: number, hitBase: number): number {
  const { start, hit } = layout.attacker.path[scene]
  const p = hitBase <= 0 ? 1 : Math.max(0, Math.min(1, base / hitBase))
  return Math.round(start + (hit - start) * p * p * p)
}

// ───────────────────────── Seeded effects ─────────────────────────

export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const easeOut = (x: number): number => 1 - Math.pow(1 - x, 3)
const inside = (window: [number, number] | null, t: number): boolean => window !== null && t >= window[0] && t < window[1]

export interface SceneFrame {
  frozen: boolean
  attacker: { x: number; frame: number }
  /** Attacker after-images: earlier positions/frames while it moved. */
  ghosts: { x: number; frame: number; alpha: number }[]
  target: { x: number; frame: number; flash: boolean }
  shake: [number, number]
  shaking: boolean
  /** 0–1 white over the stage. */
  screenFlash: number
  ring: { x: number; y: number; r: number; alpha: number } | null
  /** tone 0–1 picks a colour from the target's own palette. */
  particles: { x: number; y: number; tone: number; size: number }[]
  dust: { x: number; y: number; r: number; alpha: number }[]
}

export interface SceneInput {
  tl: Timeline
  profile: EffectProfile
  layout: StageLayout
  scene: Scene
  seed: number
  targetDurations: readonly number[]
}

/** Everything drawn at real time t. Deterministic: the same input and seed give the same shapes. */
export function sceneAt(input: SceneInput, t: number): SceneFrame {
  const { tl, profile, layout, scene, seed } = input
  const windows = effectWindows(tl.hitAt, tl.hitstop, profile, tl.contact, tl.knock)
  const base = baseAt(tl, t)
  const resume = tl.hitAt + tl.hitstop
  const sinceHit = t - tl.hitAt
  const after = t - resume
  const ax = attackerX(layout, scene, base, tl.hitBase)

  const ghosts: SceneFrame['ghosts'] = []
  if (inside(windows.trail, t)) {
    for (let k = 1; k <= profile.trailCount; k++) {
      const earlier = base - k * TRAIL_GAP
      if (earlier < 0) break
      const x = attackerX(layout, scene, earlier, tl.hitBase)
      if (Math.abs(x - ax) < 2) continue
      ghosts.push({ x, frame: frameAtBase(tl.durations, earlier), alpha: 0.34 * (1 - (k - 1) / profile.trailCount) })
    }
  }

  const slide = (elapsed: number): number => {
    const p = Math.min(1, elapsed / tl.knock.knockMs)
    return profile.knockback * (tl.knock.knockDirection === 'toward' ? -1 : 1) * (tl.knock.knockEase === 'out' ? easeOut(p) : p)
  }
  const knock = !windows.knock || after < 0 ? 0 : slide(after)
  let shake: [number, number] = [0, 0]
  const shaking = inside(windows.shake, t)
  if (shaking) {
    const amount = profile.shake * (1 - sinceHit / profile.shakeMs)
    shake = [Math.round(Math.sin((sinceHit / 16) * 2.1) * amount), Math.round(Math.cos((sinceHit / 16) * 1.7) * amount * 0.5)]
  }

  const { contact } = layout
  let ring: SceneFrame['ring'] = null
  if (inside(windows.ring, t)) {
    const p = after < 0 ? 0 : Math.min(1, after / RING_MS)
    ring = { x: contact.x, y: contact.y, r: 2 + (profile.ringSize - 2) * easeOut(p), alpha: after < 0 ? 0.9 : 0.9 * (1 - p) }
  }

  const particles: SceneFrame['particles'] = []
  if (inside(windows.particles, t)) {
    const random = rng(seed * 31 + 7)
    for (let i = 0; i < profile.particles; i++) {
      const angle = ((-170 + random() * 160) * Math.PI) / 180
      const speed = 45 + random() * 85
      const life = 220 + random() * 200
      const tone = random()
      const size = random() < 0.3 ? 2 : 1
      if (after >= life) continue
      const s = after / 1000
      particles.push({ x: contact.x + Math.cos(angle) * speed * s, y: contact.y + Math.sin(angle) * speed * s + 150 * s * s, tone, size })
    }
  }

  const dust: SceneFrame['dust'] = []
  if (inside(windows.dust, t)) {
    const random = rng(seed * 17 + 3)
    for (let i = 0; i < profile.dustCount; i++) {
      const delay = random() * DUST_DELAY
      const life = 300 + random() * (DUST_LIFE - 300)
      const across = random()
      const vx = -(12 + random() * 28)
      const vy = -(6 + random() * 12)
      const size = 1 + random()
      const age = after - delay
      if (age < 0 || age >= life) continue
      const s = age / 1000
      const slid = slide(delay)
      dust.push({ x: layout.target.front + across * layout.target.feetWidth + slid + vx * s, y: layout.floor - 1 + vy * s,
        r: size * 0.6 + 1.2 * (age / life), alpha: 0.5 * (1 - age / life) })
    }
  }

  return {
    frozen: frozenAt(tl, t),
    attacker: { x: ax, frame: frameAt(tl, t) },
    ghosts,
    target: { x: layout.target.x + Math.round(knock), frame: loopFrame(input.targetDurations, base), flash: inside(windows.flash, t) },
    shake,
    shaking,
    screenFlash: inside(windows.screenFlash, t) ? (profile.screenFlash / 100) * (1 - sinceHit / SCREEN_FLASH_MS) : 0,
    ring,
    particles,
    dust
  }
}

/** Labels of what happens at t, for the intent panel (changes only at window edges). */
export function activeEvents(tl: Timeline, profile: EffectProfile, t: number): string[] {
  const w = effectWindows(tl.hitAt, tl.hitstop, profile, tl.contact, tl.knock)
  const events: string[] = []
  if (inside(w.trail, t) && t <= tl.hitAt + tl.hitstop) events.push('공격자 잔상')
  if (inside(w.hitstop, t)) events.push('타격 정지')
  if (inside(w.flash, t)) events.push('피격자 번쩍임')
  if (inside(w.screenFlash, t)) events.push('화면 번쩍임')
  if (inside(w.shake, t)) events.push('화면 흔들림')
  if (inside(w.knock, t)) events.push('피격자 밀림')
  if (inside(w.ring, t)) events.push('충격파')
  if (inside(w.particles, t)) events.push('접촉 파편')
  if (inside(w.dust, t)) events.push('바닥 먼지')
  if (!tl.contact && frameAt(tl, t) === tl.hitFrame) events.push('빗나감: 접촉 없음')
  return events
}

// ───────────────────────── Default actors ─────────────────────────

export interface ActorCandidate {
  name: string
  kind: string
  motions: { name: string; frameCount: number; frameIntents?: FrameIntent[] }[]
}

/** Attack-like motion for the attacker; the standing pose (idle, then 기준그림) for the target. */
export function defaultMotion(candidate: ActorCandidate, role: 'attacker' | 'target'): string {
  const names = candidate.motions.map((motion) => motion.name)
  const order = role === 'attacker' ? ['attack'] : ['idle', '기준그림']
  for (const name of order) if (names.includes(name)) return name
  if (role === 'attacker') return candidate.motions.find((motion) => motion.frameCount > 1)?.name ?? names[0] ?? ''
  return names[0] ?? ''
}

/** First frame whose intent names the strike (타격), else the middle frame. */
export function defaultHitFrame(frameCount: number, intents?: FrameIntent[]): number {
  const index = intents?.findIndex((item) => item.intent.includes('타격')) ?? -1
  if (index >= 0 && index < frameCount) return index
  return Math.floor(Math.max(0, frameCount - 1) / 2)
}

function score(candidate: ActorCandidate, role: 'attacker' | 'target'): number {
  const names = new Set(candidate.motions.map((motion) => motion.name))
  let value = candidate.kind === 'character' ? 8 : 0
  if (role === 'attacker' && names.has('attack')) value += 4
  if (names.has('idle')) value += 2
  if (names.has('기준그림')) value += 1
  return value
}

/**
 * Default pair from what is registered: the given attacker (from the asset page) or the best attack-capable
 * character, against another character with a standing pose. One asset alone plays both roles.
 */
export function chooseActors(candidates: readonly ActorCandidate[], preferred: string | null): { attacker: string; target: string } | null {
  if (candidates.length === 0) return null
  const best = (list: readonly ActorCandidate[], role: 'attacker' | 'target'): ActorCandidate =>
    list.reduce((top, item) => score(item, role) > score(top, role) ? item : top, list[0])
  const attacker = candidates.find((item) => item.name === preferred) ?? best(candidates, 'attacker')
  const others = candidates.filter((item) => item.name !== attacker.name)
  return { attacker: attacker.name, target: others.length ? best(others, 'target').name : attacker.name }
}
