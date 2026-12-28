import type { DisplaySpec } from '../display'
import { reactionMotion } from '../motionUse'
import type { PathSource } from '../paths'
import type { SkillStatus } from '../status/status'

export interface CombatSettings {
  delivery?: SkillDelivery | null
  stand?: true
  tremor?: 1 | 2
  dashDistance: number
  dashMs: number
  hitstopTarget: 'both' | 'attacker' | 'target'
  stunMs: number
  recoveryMs: number
  launch?: {
    to: 'away' | 'keys' | 'up'
    speed: number
    ms: number
    hit: { damage: number; most: number; pass: number }
    wall: 'stop' | 'bounce' | 'return'
    again?: { missHurts?: number; returning?: 'all' | 'last' }
  }
  knockMs: number
  knockEase: 'linear' | 'out'
  knockDirection: 'away' | 'toward'
  reaction: 'light' | 'heavy' | 'down'
  flashColor: string
  flashStrength: number
}
/** Optional additions to a v2 skill. They sit right under `combat` because older apps keep unknown names here when they save. */
export interface SkillAdditions {
  /** Nothing hits the attacker in this time. */
  safe?: SkillWindow
  /** The attacker blocks in this time. */
  guard?: SkillWindow
  /** Shows where the attack will land. A negative start waits on the first frame before the motion begins. */
  warn?: SkillWindow
  /** Draws afterimages in this time. */
  trail?: SkillWindow
  /** Projectiles only: more than one shot per cast. */
  shots?: SkillShots
  /** Top and quarter views: how high the shot's picture floats. The hit test stays on the floor. */
  shotHeight?: number
  /** Missing: aims where the character looks. */
  aim?: 'mouse'
  /** What a hit leaves on its target for a while: this skill's own, or the ID of a shared one. */
  status?: string | SkillStatus
}
/** [fromMs, toMs) on the cast's own clock: 0 is the first frame, and hitstop does not count. */
export interface SkillWindow { fromMs: number; toMs: number }
export interface SkillShots { count: number; spreadDeg?: number; gapMs?: number }
export const DEFAULT_COMBAT: CombatSettings = {
  dashDistance: 48, dashMs: 180, hitstopTarget: 'both', stunMs: 320, recoveryMs: 180,
  knockMs: 220, knockEase: 'out', knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55
}
/** Room for a boss a few hundred px tall. Apps before W158 refuse a file with a box past 256. */
export const MAX_BOX = 1024
export interface CombatBox {
  x: number; y: number; width: number; height: number
  /** Unscaled sheet row used as y=0 when the box was proposed. */
  groundY?: number
  /** From above a box turns with where its owner looks. `false` keeps it as it lies on the screen, like the picture above it. */
  turn?: false
}
export type CombatView = 'side' | 'top'
export interface FrameBox { id: string; from: number; to: number; box: CombatBox }
export type ReactionKey = 'light' | 'heavy' | 'down' | 'death'
export const REACTION_LABELS: Record<ReactionKey, string> = {
  light: '피격(가벼움)', heavy: '피격(무거움)', down: '넘어짐', death: '쓰러짐'
}
export interface CombatScene {
  arena?: ArenaScene
  attackerX: number
  targetX: number
  targetHp: number
  resistance: number
  hurtbox: CombatBox
  wallX: number
  map: string | null
  prop: string | null
  propX: number
  /** Actual registered motion names; null means no drawing is linked. */
  reactions: Record<ReactionKey, string | null>
}
export function targetReactions(target: { motions: { name: string }[]; reactions?: Partial<CombatScene['reactions']> } | null | undefined): CombatScene['reactions'] {
  if (!target || target.reactions !== undefined) return { ...DEFAULT_SCENE.reactions, ...target?.reactions }
  return {
    ...DEFAULT_SCENE.reactions,
    light: reactionMotion(target.motions, 'hurt'),
    death: reactionMotion(target.motions, 'die')
  }
}

export const DEFAULT_SCENE: CombatScene = {
  attackerX: 60, targetX: 150, targetHp: 30, resistance: 0,
  hurtbox: { x: -12, y: -30, width: 24, height: 30 }, wallX: 280,
  map: null, prop: null, propX: 230, reactions: { light: null, heavy: null, down: null, death: null }
}
/** Top view (a quarter-view game too): the hurt box when a motion has none, a footprint around the feet. */
export const TOP_HURTBOX: CombatBox = { x: -8, y: -8, width: 16, height: 16 }
export const COMBAT_WIDTH = 320
export const COMBAT_FLOOR = 146

export interface Delivery {
  kind: 'melee' | 'dash' | 'projectile' | 'area'
  speed: number; lifetimeMs: number; radius: number; pierce: boolean
  intervalMs: number; maxHits: number
  origin?: string
  bodyEffect?: string
  endEffect?: string
}
export type SkillDelivery = (Delivery | Pick<Delivery, 'kind'> & { kind: 'melee' | 'dash' } |
  Pick<Delivery, 'radius' | 'lifetimeMs' | 'origin'> & { kind: 'area' } |
  Pick<Delivery, 'speed' | 'radius' | 'lifetimeMs' | 'pierce' | 'origin' | 'bodyEffect'> & { kind: 'projectile' }) & Pick<Delivery, 'endEffect'>
export const DEFAULT_DELIVERY: Delivery = { kind: 'projectile', speed: 160, lifetimeMs: 1600, radius: 6, pierce: false, intervalMs: 240, maxHits: 1 }
export interface ArenaPoint { x: number; y: number }
export interface ArenaTarget extends ArenaPoint { id: string; hp: number; resistance: number; defense: 'normal' | 'block' | 'invincible'; blockPercent: number; invincibleMs: number; facing?: ArenaPoint
  /** A boss or the hero: a status stops it for a while only (STATUS_STOP_LIMIT). */
  stopLimited?: boolean }
export interface ArenaInput { time: number; dx: number; dy: number; fire: boolean; aimX: number; aimY: number }
export interface ArenaArea { width: number; top: number; /** Missing: ARENA_H. */ bottom?: number }
export interface ArenaScene {
  attacker: { x: number; y: number }; aim: { x: number; y: number }
  targets: ArenaTarget[]; obstacles: (CombatBox & { kind: 'terrain' | 'prop' })[]
  inputs: ArenaInput[]; durationMs: number
  /** Missing: ARENA_W by ARENA_H. A character's own stage is wider, and open above for tall ones. */
  area?: ArenaArea
}
export const ARENA_W = 320, ARENA_H = 208, ARENA_STEP = 8

export type ProceduralStyle = 'ring' | 'dust' | 'sparks' | 'trail' | 'slash' | 'lines' | 'orb' | 'streak'
export type EffectStyle = ProceduralStyle | 'sheet' | 'stroke'

export interface RingParams { color: string; lifeMs: number; startRadius: number; endRadius: number; thickness: number; squash: number }
export interface DustParams { color: string; lifeMs: number; count: number; spread: number; rise: number; size: number }
export interface SparksParams {
  /** fixed = `colors`; target = the hit character's own vivid colours (falls back to `colors`). */
  colorSource: 'fixed' | 'target'
  colors: string[]
  lifeMs: number; count: number; speed: number; gravity: number; spreadDeg: number; size: number
  /** star = four-point twinkle that shrinks; square = flying chip. */
  shape: 'square' | 'star'
}
export interface TrailParams { lifeMs: number; count: number; gapMs: number; alpha: number; tint: string; tintAmount: number }
// E5 새 재료(물결 3). 각도는 0° = 바라보는 앞, +는 아래로(화면 y가 아래로 늘어남).
/** 휘두르기 궤적: fromDeg에서 toDeg로 쓸고 지나가는 호. 수명의 sweep%에 끝까지 쓸고, 남은 시간에 꼬리부터 줄어든다. */
export interface SlashParams { color: string; lifeMs: number; radius: number; thickness: number; fromDeg: number; toDeg: number; sweep: number; squash: number }
/** 충격선: 한 점에서 바깥으로 뻗어 나가며 짧아지는 선. */
export interface LinesParams { color: string; lifeMs: number; count: number; inner: number; length: number; speed: number; spreadDeg: number }
/** 투사체 몸통: 공격 물체 자리의 둥근 덩어리. 가운데 색(core)과 맥동. */
export interface OrbParams { color: string; core: string; lifeMs: number; radius: number; pulse: number; pulseMs: number }
/** 투사체 꼬리: 나아가는 방향 뒤로 끌리는 줄. 끝으로 갈수록 옅어진다. */
export interface StreakParams { color: string; lifeMs: number; length: number; thickness: number; fade: number }
export interface SheetSpec extends DisplaySpec {
  file: 'sheet.png' | `layers/${string}.png`
  frameWidth: number; frameHeight: number; frameCount: number
  durations: number[]
  loop: boolean
  /** Pixel in the frame placed on the attach point. */
  anchor: { x: number; y: number }
}

export type EffectBody =
  | { style: 'ring'; params: RingParams }
  | { style: 'dust'; params: DustParams }
  | { style: 'sparks'; params: SparksParams }
  | { style: 'trail'; params: TrailParams }
  | { style: 'slash'; params: SlashParams }
  | { style: 'lines'; params: LinesParams }
  | { style: 'orb'; params: OrbParams }
  | { style: 'streak'; params: StreakParams }
  | { style: 'sheet'; sheet: SheetSpec }
  | import('../effectStroke').StrokeBody

export type EffectAt = 'start' | 'frame' | 'hit'
export type EffectWhen = 'always' | 'hit'
export type EffectAttach = 'attacker' | 'target' | 'contact' | 'ground' | 'weapon'
export const EFFECT_EVENTS = ['cast', 'hit', 'block', 'kill', 'miss'] as const
export const EFFECT_PALETTES = ['game', 'attacker', 'target'] as const
export type EffectEventKind = typeof EFFECT_EVENTS[number]
export type EffectTrigger = 'inherit' | { kind: EffectEventKind } | { kind: 'motion'; id: string }
export type EffectPalette = typeof EFFECT_PALETTES[number]
export type EffectColor = string | { palette: EffectPalette; index: number }
export type EffectPalettes = Partial<Record<EffectPalette, readonly string[]>>
export interface CurvePoint { t: number; value: number }
export interface ColorStop { t: number; color: EffectColor }
export type EffectLasts = 'once' | 'cast' | { ms: number }
export type EffectLayer = EffectBody & {
  id: string; trigger: EffectTrigger; delayMs: number; attach?: EffectAttach; follow: 'world' | 'anchor'
  order: number; offsetX: number; offsetY: number; scale: number
  hidden?: boolean
  lasts?: EffectLasts
  blend?: 'add'
  curves?: { size?: CurvePoint[]; opacity?: CurvePoint[] }; colorRamp?: ColorStop[]
}
export type EffectHeader = { id: string; name: string; description: string; pathSource?: PathSource; seed?: number }
export type LayerEffectDefinition = EffectHeader & { version: 2; layers: EffectLayer[] }
// The representative material keeps existing labels and single-material readers working.
export type EffectFile = (EffectHeader & { version: 1 } & EffectBody) | (LayerEffectDefinition & EffectBody)

export interface SkillEffect {
  /** Real milliseconds after this placement's trigger, including hitstop. */
  delayMs?: number
  /** offsetMs preserves a manual drag relative to the hit when retiming the motion. */
  peak?: { layer: string; frame: number; offsetMs?: number }
  effect: string
  at: EffectAt
  /** 0-based attacker frame when `at` is `frame`. */
  frame: number
  when: EffectWhen
  attach: EffectAttach
  /** px; +x = the attacker's facing direction, +y = down. */
  offsetX: number
  offsetY: number
  scale: number
  flip: boolean
}

export interface SkillStaging {
  hitstop: number; flash: number; knockback: number; shake: number; shakeMs: number; screenFlash: number; soundOffset: number; volume: number
}

export interface SkillSound {
  sound: string
  at: EffectAt
  frame: number
  when: EffectWhen
  volume: number
}

export const MIN_HIT_MS = 34 // One 30 Hz frame, rounded up. Never extend the selected cuts.
export interface AttackBox extends FrameBox {
  group: number
  /** Cast time from the start of 'from'. Absent means through the end of 'to'. */
  hitMs?: number
}
export interface AnchorKey { frame: number; x: number; y: number }

/** S4 필드(motionEvents·hits·feedbacks)는 FeedbackFields. v2에서만 읽는다. */
export interface SkillFile extends FeedbackFields {
  version: 1 | 2
  id: string
  name: string
  description: string
  character: string
  motion: string
  activeStart: number
  activeEnd: number
  hitFrame: number
  /** Relative to the attacker's feet: +x forward, +y down (px). */
  hitbox: CombatBox
  hitboxes?: AttackBox[]
  anchors?: Record<string, AnchorKey[]>
  damage: number
  cooldownMs: number
  staging: SkillStaging
  effects: SkillEffect[]
  sounds?: SkillSound[]
  /** Optional for older visual-only skills. Used by the Gym dash collision test. */
  combat?: CombatSettings & SkillAdditions
}

/** A skill with the effect definitions it plays: what the Gym and an experiment attempt replay. */
export interface PlayBundle { skill: SkillFile; effects: EffectFile[] }

export interface MotionEvent {
  /** 시전당 그 프레임에 들어갈 때 한 번(예: foot_down). */
  id: string
  /** 0부터 센 공격자 동작 프레임. */
  frame: number
  /** `anchors`의 이름(예: ground). 없으면 발밑. */
  anchor?: string
  /** 화면에 보이는 이름(1–24자). 판정·Godot는 id만 쓴다. 없으면 MOTION_WORDS 이름표, 그것도 없으면 id. */
  name?: string
}

export interface SkillHit {
  group: number
  /** 없으면 스킬 공통 피해. */
  damage?: number
  /** 투사체·장판: 공격 물체 나이 [fromAgeMs, toAgeMs) 동안 이 번호가 켜짐. */
  fromAgeMs?: number
  toAgeMs?: number
}

export const TRIGGER_KINDS = ['motion', 'cast', 'hit', 'block', 'kill', 'miss'] as const
export type TriggerKind = typeof TRIGGER_KINDS[number]
export type FeedbackTrigger = { kind: 'motion'; id: string } | { kind: Exclude<TriggerKind, 'motion'> }

export const FEEDBACK_KINDS = ['effect', 'sound', 'hitstop', 'shake', 'flash'] as const
export type FeedbackKind = typeof FEEDBACK_KINDS[number]

interface FeedbackBase { id: string; trigger: FeedbackTrigger; delayMs: number }
export type Feedback = FeedbackBase & (
  | { kind: 'effect'; effect: string; attach: EffectAttach; offsetX: number; offsetY: number; scale: number; flip: boolean }
  | { kind: 'sound'; sound: string; volume: number }
  | { kind: 'hitstop'; target: 'both' | 'attacker' | 'target'; ms: number }
  | { kind: 'shake'; amount: number; ms: number }
  | { kind: 'flash'; target: 'attacker' | 'target'; color: string; ms: number })

export interface FeedbackFields { motionEvents?: MotionEvent[]; hits?: SkillHit[]; feedbacks?: Feedback[] }
