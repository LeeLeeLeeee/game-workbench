/**
 * Effect and skill assets (docs/design/gym-workbench/effect-skill-assets-implementation.md).
 * Pure: file shapes, strict validation (never clamps a stored file), timing of a skill's effect instances and the
 * seeded shapes of procedural effects. Shared by main (files), renderer (editors, Gym) and tests.
 */

import { DEFAULT_COMBAT, combatSettingsProblems, type CombatBox, type CombatSettings, type FrameBox } from './combat'
import { DEFAULT_DELIVERY, deliveryOf, type Delivery, type SkillDelivery } from './arena'
import { feedbackEffectIds, feedbackIssues, readFeedbackFields, type FeedbackFields } from './skillFeedback'

export const PLAY_ID = /^[a-z][a-z0-9-]{0,47}$/
export const HEX = /^#[0-9a-f]{6}$/

export type ProceduralStyle = 'ring' | 'dust' | 'sparks' | 'trail' | 'slash' | 'lines' | 'orb' | 'streak'
export type EffectStyle = ProceduralStyle | 'sheet'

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
export interface SheetSpec {
  file: 'sheet.png'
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

export type EffectAt = 'start' | 'frame' | 'hit'
export type EffectWhen = 'always' | 'hit'
export type EffectAttach = 'attacker' | 'target' | 'contact' | 'ground'
export const EFFECT_EVENTS = ['cast', 'hit', 'block', 'kill', 'miss'] as const
export const EFFECT_PALETTES = ['game', 'attacker', 'target'] as const
export type EffectEventKind = typeof EFFECT_EVENTS[number]
export type EffectTrigger = 'inherit' | { kind: EffectEventKind } | { kind: 'motion'; id: string }
export type EffectPalette = typeof EFFECT_PALETTES[number]
export type EffectColor = string | { palette: EffectPalette; index: number }
export type EffectPalettes = Partial<Record<EffectPalette, readonly string[]>>
export interface CurvePoint { t: number; value: number }
export interface ColorStop { t: number; color: EffectColor }
export type EffectLayer = EffectBody & {
  id: string; trigger: EffectTrigger; delayMs: number; attach?: EffectAttach; follow: 'world' | 'anchor'
  order: number; offsetX: number; offsetY: number; scale: number
  curves?: { size?: CurvePoint[]; opacity?: CurvePoint[] }; colorRamp?: ColorStop[]
}
type EffectHeader = { id: string; name: string; description: string }
type LayerEffectDefinition = EffectHeader & { version: 2; layers: EffectLayer[] }
// The representative material keeps existing labels and single-material readers working.
export type EffectFile = (EffectHeader & { version: 1 } & EffectBody) | (LayerEffectDefinition & EffectBody)

export function newEffectLayer(id: string, material: EffectBody): EffectLayer {
  const body: EffectBody = material.style === 'sheet' ? { style: material.style, sheet: material.sheet }
    : { style: material.style, params: material.params } as EffectBody
  return { ...body, id, trigger: 'inherit', delayMs: 0, follow: 'world', order: material.style === 'trail' ? -1 : 0, offsetX: 0, offsetY: 0, scale: 1 }
}

export function effectLayers(effect: EffectFile): readonly EffectLayer[] {
  return effect.version === 2 ? effect.layers : [newEffectLayer('layer-1', effect)]
}

export function withEffectLayers(effect: EffectHeader, layers: EffectLayer[]): LayerEffectDefinition & EffectBody {
  const primary = layers.find((layer) => layer.style === 'sheet') ?? layers.find((layer) => layer.style !== 'trail') ?? layers[0]
  const body = primary.style === 'sheet' ? { style: primary.style, sheet: primary.sheet }
    : { style: primary.style, params: primary.params } as EffectBody
  return { id: effect.id, name: effect.name, description: effect.description, version: 2, layers, ...body }
}

export function effectDefinition(effect: EffectFile): LayerEffectDefinition | (EffectHeader & { version: 1 } & EffectBody) {
  if (effect.version === 1) return effect
  const { version, id, name, description, layers } = effect
  return { version, id, name, description, layers }
}

export interface SkillEffect {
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

export interface AttackBox extends FrameBox { group: number }
export interface AnchorKey { frame: number; x: number; y: number }

/** S4 필드(motionEvents·hits·feedbacks)는 FeedbackFields(shared/skillFeedback.ts). v2에서만 읽는다. */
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
  /** Relative to the attacker frame's bottom centre: +x forward, +y down (px). */
  hitbox: { x: number; y: number; width: number; height: number }
  hitboxes?: AttackBox[]
  anchors?: Record<string, AnchorKey[]>
  damage: number
  cooldownMs: number
  staging: SkillStaging
  effects: SkillEffect[]
  sounds?: SkillSound[]
  /** Optional for older visual-only skills. Used by the Gym dash collision test. */
  combat?: CombatSettings
}

/** A skill with the effect definitions it plays: what the Gym and an experiment attempt replay. */
export interface PlayBundle { skill: SkillFile; effects: EffectFile[] }

// ───────────────────────── Ranges ─────────────────────────

export interface NumSpec { key: string; label: string; unit: string; min: number; max: number; step: number }

export const STYLE_LABEL: Record<EffectStyle, string> = { ring: '충격파 고리', dust: '바닥 먼지', sparks: '반짝임·접촉 파편', trail: '이동 잔상',
  slash: '휘두르기 궤적', lines: '충격선', orb: '투사체 몸통', streak: '투사체 꼬리', sheet: '프레임 이미지' }
/** 종류 고르기의 한 줄 설명. */
export const STYLE_HINT: Record<EffectStyle, string> = {
  ring: '타격 지점의 퍼지는 고리', dust: '착지·밀림 때 바닥에서 이는 먼지', sparks: '접촉점에서 튀는 반짝임·파편', trail: '빠르게 움직이는 캐릭터 뒤의 잔상',
  slash: '무기 끝이 지나간 호. 무기 그림과 다른 층(fx.<이름>)에 둡니다', lines: '맞은 자리에서 바깥으로 뻗는 짧은 선',
  orb: '날아가는 공격 물체의 몸통. 스킬의 날아가는 몸통 이펙트로 씁니다', streak: '날아가는 공격 물체 뒤로 끌리는 꼬리. 몸통과 같은 이펙트의 다른 층으로 둡니다',
  sheet: '직접 그린 PNG 프레임 시트'
}

export const PARAM_SPECS: Record<ProceduralStyle, NumSpec[]> = {
  ring: [
    { key: 'lifeMs', label: '수명', unit: 'ms', min: 40, max: 2000, step: 10 },
    { key: 'startRadius', label: '시작 크기', unit: 'px', min: 0, max: 32, step: 1 },
    { key: 'endRadius', label: '끝 크기', unit: 'px', min: 2, max: 64, step: 1 },
    { key: 'thickness', label: '두께', unit: 'px', min: 1, max: 4, step: 1 },
    { key: 'squash', label: '세로 비율', unit: '%', min: 20, max: 100, step: 5 }
  ],
  dust: [
    { key: 'lifeMs', label: '수명', unit: 'ms', min: 80, max: 2000, step: 10 },
    { key: 'count', label: '덩어리 수', unit: '개', min: 1, max: 24, step: 1 },
    { key: 'spread', label: '퍼짐', unit: 'px', min: 2, max: 64, step: 1 },
    { key: 'rise', label: '떠오름', unit: 'px', min: 0, max: 32, step: 1 },
    { key: 'size', label: '크기', unit: 'px', min: 1, max: 6, step: 1 }
  ],
  sparks: [
    { key: 'lifeMs', label: '수명', unit: 'ms', min: 60, max: 2000, step: 10 },
    { key: 'count', label: '입자 수', unit: '개', min: 1, max: 40, step: 1 },
    { key: 'speed', label: '속도', unit: 'px/s', min: 10, max: 300, step: 5 },
    { key: 'gravity', label: '중력', unit: 'px/s²', min: 0, max: 800, step: 10 },
    { key: 'spreadDeg', label: '퍼짐 각도', unit: '°', min: 10, max: 360, step: 5 },
    { key: 'size', label: '크기', unit: 'px', min: 1, max: 4, step: 1 }
  ],
  trail: [
    { key: 'lifeMs', label: '수명', unit: 'ms', min: 60, max: 2000, step: 10 },
    { key: 'count', label: '잔상 수', unit: '개', min: 1, max: 6, step: 1 },
    { key: 'gapMs', label: '간격', unit: 'ms', min: 10, max: 160, step: 5 },
    { key: 'alpha', label: '진하기', unit: '%', min: 5, max: 80, step: 5 },
    { key: 'tintAmount', label: '색 입힘', unit: '%', min: 0, max: 100, step: 5 }
  ],
  slash: [
    { key: 'lifeMs', label: '수명', unit: 'ms', min: 60, max: 1000, step: 10 },
    { key: 'radius', label: '반지름', unit: 'px', min: 4, max: 64, step: 1 },
    { key: 'thickness', label: '두께', unit: 'px', min: 1, max: 6, step: 1 },
    { key: 'fromDeg', label: '시작 각도', unit: '°', min: -180, max: 180, step: 5 },
    { key: 'toDeg', label: '끝 각도', unit: '°', min: -180, max: 180, step: 5 },
    { key: 'sweep', label: '쓸고 가는 시간', unit: '%', min: 10, max: 100, step: 5 },
    { key: 'squash', label: '세로 비율', unit: '%', min: 20, max: 100, step: 5 }
  ],
  lines: [
    { key: 'lifeMs', label: '수명', unit: 'ms', min: 60, max: 1000, step: 10 },
    { key: 'count', label: '선 수', unit: '개', min: 2, max: 16, step: 1 },
    { key: 'inner', label: '안쪽 빈 곳', unit: 'px', min: 0, max: 32, step: 1 },
    { key: 'length', label: '선 길이', unit: 'px', min: 2, max: 48, step: 1 },
    { key: 'speed', label: '뻗는 속도', unit: 'px/s', min: 0, max: 300, step: 5 },
    { key: 'spreadDeg', label: '퍼짐 각도', unit: '°', min: 20, max: 360, step: 5 }
  ],
  orb: [
    { key: 'lifeMs', label: '수명', unit: 'ms', min: 100, max: 6000, step: 50 },
    { key: 'radius', label: '반지름', unit: 'px', min: 1, max: 12, step: 1 },
    { key: 'pulse', label: '맥동', unit: '%', min: 0, max: 100, step: 5 },
    { key: 'pulseMs', label: '맥동 주기', unit: 'ms', min: 40, max: 1000, step: 10 }
  ],
  streak: [
    { key: 'lifeMs', label: '수명', unit: 'ms', min: 100, max: 6000, step: 50 },
    { key: 'length', label: '길이', unit: 'px', min: 2, max: 64, step: 1 },
    { key: 'thickness', label: '두께', unit: 'px', min: 1, max: 4, step: 1 },
    { key: 'fade', label: '끝 옅어짐', unit: '%', min: 0, max: 100, step: 5 }
  ]
}

export const STAGING_SPECS: (NumSpec & { key: keyof SkillStaging })[] = [
  { key: 'hitstop', label: '타격 정지', unit: 'ms', min: 0, max: 200, step: 1 },
  { key: 'flash', label: '피격 번쩍임', unit: 'ms', min: 0, max: 240, step: 1 },
  { key: 'knockback', label: '밀림', unit: 'px', min: 0, max: 40, step: 1 },
  { key: 'shake', label: '흔들림 크기', unit: 'px', min: 0, max: 12, step: 1 },
  { key: 'shakeMs', label: '흔들림 시간', unit: 'ms', min: 0, max: 400, step: 10 },
  { key: 'screenFlash', label: '화면 번쩍임', unit: '%', min: 0, max: 80, step: 5 },
  { key: 'soundOffset', label: '타격음 시점 보정', unit: 'ms', min: -60, max: 120, step: 5 },
  { key: 'volume', label: '타격음 음량', unit: '%', min: 0, max: 100, step: 5 }
]

export const DEFAULT_STAGING: SkillStaging = { hitstop: 70, flash: 90, knockback: 8, shake: 2, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 }

export const TEMPLATES: { [S in ProceduralStyle]: Extract<EffectBody, { style: S }> } = {
  ring: { style: 'ring', params: { color: '#ffffff', lifeMs: 220, startRadius: 2, endRadius: 14, thickness: 1, squash: 80 } },
  dust: { style: 'dust', params: { color: '#c4bcb0', lifeMs: 420, count: 6, spread: 18, rise: 6, size: 2 } },
  sparks: { style: 'sparks', params: { colorSource: 'target', colors: ['#ffd27a', '#ffffff'], lifeMs: 380, count: 12, speed: 90, gravity: 300, spreadDeg: 160, size: 1, shape: 'star' } },
  trail: { style: 'trail', params: { lifeMs: 420, count: 3, gapMs: 40, alpha: 35, tint: '#9fb4ff', tintAmount: 30 } },
  slash: { style: 'slash', params: { color: '#ffffff', lifeMs: 220, radius: 20, thickness: 3, fromDeg: -70, toDeg: 70, sweep: 40, squash: 100 } },
  lines: { style: 'lines', params: { color: '#ffffff', lifeMs: 240, count: 8, inner: 6, length: 10, speed: 60, spreadDeg: 360 } },
  orb: { style: 'orb', params: { color: '#f4b56c', core: '#ffffff', lifeMs: 1600, radius: 3, pulse: 30, pulseMs: 200 } },
  streak: { style: 'streak', params: { color: '#f4b56c', lifeMs: 1600, length: 14, thickness: 2, fade: 80 } }
}

export const ATTACH_LABEL: Record<EffectAttach, string> = { attacker: '공격자', target: '피격자', contact: '접촉점', ground: '바닥(접촉 아래)' }
export const AT_LABEL: Record<EffectAt, string> = { start: '동작 시작', frame: '선택 프레임', hit: '맞는 순간' }
export const WHEN_LABEL: Record<EffectWhen, string> = { always: '항상', hit: '맞았을 때' }

/** Which attach points make sense for a style; trails need the attacker's drawing, dust stands on a floor. */
export function allowedAttach(style: EffectStyle): EffectAttach[] {
  if (style === 'trail') return ['attacker']
  if (style === 'dust') return ['attacker', 'target', 'ground']
  return ['attacker', 'target', 'contact', 'ground']
}

export function defaultAttach(style: EffectStyle): EffectAttach {
  return style === 'trail' || style === 'slash' || style === 'orb' || style === 'streak' ? 'attacker' : style === 'dust' ? 'ground' : 'contact'
}

// ───────────────────────── Validation ─────────────────────────

export type Parsed<T> = { ok: true; value: T } | { ok: false; problems: string[] }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

class Reader {
  problems: string[] = []
  constructor(private readonly source: Record<string, unknown>, private readonly where: string) {}
  private fail(key: string, why: string): void { this.problems.push(`${this.where}${key}: ${why}`) }
  text(key: string, min: number, max: number): string {
    const value = this.source[key]
    if (typeof value !== 'string' || value.trim().length < min || value.length > max) { this.fail(key, `${min}–${max}자 글자여야 합니다`); return '' }
    return value
  }
  int(key: string, min: number, max: number): number {
    const value = this.source[key]
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) { this.fail(key, `${min}–${max} 정수여야 합니다`); return min }
    return value
  }
  num(key: string, min: number, max: number): number {
    const value = this.source[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) { this.fail(key, `${min}–${max} 숫자여야 합니다`); return min }
    return value
  }
  bool(key: string): boolean {
    const value = this.source[key]
    if (typeof value !== 'boolean') { this.fail(key, '참/거짓이어야 합니다'); return false }
    return value
  }
  color(key: string): string {
    const value = this.source[key]
    if (typeof value !== 'string' || !HEX.test(value)) { this.fail(key, '#rrggbb 색이어야 합니다'); return '#ffffff' }
    return value
  }
  oneOf<T extends string>(key: string, options: readonly T[]): T {
    const value = this.source[key]
    const found = options.find((option) => option === value)
    if (found === undefined) { this.fail(key, `${options.join(' / ')} 중 하나여야 합니다`); return options[0] }
    return found
  }
  id(key: string): string {
    const value = this.source[key]
    if (typeof value !== 'string' || !PLAY_ID.test(value)) { this.fail(key, '영문 소문자·숫자·- ID여야 합니다'); return 'invalid' }
    return value
  }
  record(key: string): Record<string, unknown> {
    const value = this.source[key]
    if (!isRecord(value)) { this.fail(key, '객체여야 합니다'); return {} }
    return value
  }
  list(key: string, max: number): unknown[] {
    const value = this.source[key]
    if (!Array.isArray(value) || value.length > max) { this.fail(key, `최대 ${max}개 목록이어야 합니다`); return [] }
    return value
  }
}

function readParams(style: ProceduralStyle, source: Record<string, unknown>, out: string[]): EffectBody {
  const r = new Reader(source, 'params.')
  const nums = Object.fromEntries(PARAM_SPECS[style].map((spec) => [spec.key, r.int(spec.key, spec.min, spec.max)]))
  let body: EffectBody
  if (style === 'ring') {
    body = { style, params: { color: r.color('color'), lifeMs: nums.lifeMs, startRadius: nums.startRadius, endRadius: nums.endRadius, thickness: nums.thickness, squash: nums.squash } }
    if (nums.startRadius >= nums.endRadius) r.problems.push('params: 시작 크기는 끝 크기보다 작아야 합니다')
  } else if (style === 'dust') {
    body = { style, params: { color: r.color('color'), lifeMs: nums.lifeMs, count: nums.count, spread: nums.spread, rise: nums.rise, size: nums.size } }
  } else if (style === 'sparks') {
    const colors = r.list('colors', 4)
    if (colors.length === 0 || !colors.every((c) => typeof c === 'string' && HEX.test(c))) r.problems.push('params.colors: #rrggbb 색 1–4개여야 합니다')
    body = { style, params: { colorSource: r.oneOf('colorSource', ['fixed', 'target'] as const), colors: colors.filter((c): c is string => typeof c === 'string'),
      lifeMs: nums.lifeMs, count: nums.count, speed: nums.speed, gravity: nums.gravity, spreadDeg: nums.spreadDeg, size: nums.size, shape: r.oneOf('shape', ['square', 'star'] as const) } }
  } else if (style === 'slash') {
    body = { style, params: { color: r.color('color'), lifeMs: nums.lifeMs, radius: nums.radius, thickness: nums.thickness, fromDeg: nums.fromDeg, toDeg: nums.toDeg, sweep: nums.sweep, squash: nums.squash } }
    if (nums.fromDeg === nums.toDeg) r.problems.push('params: 시작 각도와 끝 각도가 달라야 합니다')
  } else if (style === 'lines') {
    body = { style, params: { color: r.color('color'), lifeMs: nums.lifeMs, count: nums.count, inner: nums.inner, length: nums.length, speed: nums.speed, spreadDeg: nums.spreadDeg } }
  } else if (style === 'orb') {
    body = { style, params: { color: r.color('color'), core: r.color('core'), lifeMs: nums.lifeMs, radius: nums.radius, pulse: nums.pulse, pulseMs: nums.pulseMs } }
  } else if (style === 'streak') {
    body = { style, params: { color: r.color('color'), lifeMs: nums.lifeMs, length: nums.length, thickness: nums.thickness, fade: nums.fade } }
  } else {
    body = { style, params: { lifeMs: nums.lifeMs, count: nums.count, gapMs: nums.gapMs, alpha: nums.alpha, tint: r.color('tint'), tintAmount: nums.tintAmount } }
  }
  out.push(...r.problems)
  return body
}

function readSheet(source: Record<string, unknown>, out: string[]): SheetSpec {
  const r = new Reader(source, 'sheet.')
  if (source.file !== 'sheet.png') r.problems.push('sheet.file: sheet.png여야 합니다')
  const frameWidth = r.int('frameWidth', 1, 1024)
  const frameHeight = r.int('frameHeight', 1, 1024)
  const frameCount = r.int('frameCount', 1, 64)
  const durations = r.list('durations', 64)
  if (durations.length !== frameCount || !durations.every((ms) => typeof ms === 'number' && Number.isInteger(ms) && ms >= 20 && ms <= 60000)) {
    r.problems.push(`sheet.durations: 프레임 수(${frameCount})만큼 20–60000ms 정수가 필요합니다`)
  }
  const anchor = r.record('anchor')
  const a = new Reader(anchor, 'sheet.anchor.')
  const spec: SheetSpec = { file: 'sheet.png', frameWidth, frameHeight, frameCount, durations: durations.filter((ms): ms is number => typeof ms === 'number'),
    loop: r.bool('loop'), anchor: { x: a.int('x', 0, frameWidth), y: a.int('y', 0, frameHeight) } }
  out.push(...r.problems, ...a.problems)
  return spec
}

/** Strict: a value out of range is a problem, never silently clamped. */
function readEffectBody(r: Reader, problems: string[]): EffectBody {
  const style = r.oneOf('style', ['ring', 'dust', 'sparks', 'trail', 'slash', 'lines', 'orb', 'streak', 'sheet'] as const)
  return style === 'sheet' ? { style, sheet: readSheet(r.record('sheet'), problems) } : readParams(style, r.record('params'), problems)
}

function checkTimes(points: readonly { t: number }[], label: string, problems: string[]): void {
  if (points[0]?.t !== 0 || points.at(-1)?.t !== 1 || points.some(({ t }, index) => index > 0 && t <= points[index - 1].t)) {
    problems.push(`${label}: 시간은 0에서 1까지 순서대로 늘어나야 합니다`)
  }
}

function readEffectLayer(value: unknown, index: number, out: string[]): EffectLayer {
  const source = isRecord(value) ? value : {}
  const r = new Reader(source, '')
  const body = readEffectBody(r, r.problems)
  let trigger: EffectTrigger = 'inherit'
  if (source.trigger !== undefined && source.trigger !== 'inherit') {
    const reader = new Reader(r.record('trigger'), 'trigger.')
    const kind = reader.oneOf('kind', [...EFFECT_EVENTS, 'motion'] as const)
    trigger = kind === 'motion' ? { kind, id: reader.text('id', 1, 48) } : { kind }
    r.problems.push(...reader.problems)
  }
  const attach = source.attach === undefined ? undefined : r.oneOf('attach', ['attacker', 'target', 'contact', 'ground'] as const)
  if (attach !== undefined && !allowedAttach(body.style).includes(attach)) r.problems.push(`attach: ${STYLE_LABEL[body.style]}에 ${ATTACH_LABEL[attach]}을 쓸 수 없습니다`)
  const layer: EffectLayer = {
    ...body, id: r.id('id'), trigger, delayMs: r.int('delayMs', 0, Number.MAX_SAFE_INTEGER),
    ...(attach === undefined ? {} : { attach }), follow: r.oneOf('follow', ['world', 'anchor'] as const),
    order: r.int('order', -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    offsetX: r.num('offsetX', -Infinity, Infinity), offsetY: r.num('offsetY', -Infinity, Infinity),
    scale: r.num('scale', Number.MIN_VALUE, Infinity)
  }
  if (source.curves !== undefined) {
    const curves = r.record('curves')
    layer.curves = {}
    for (const property of ['size', 'opacity'] as const) {
      if (curves[property] === undefined) continue
      const key = `curves.${property}`
      const raw = curves[property]
      if (!Array.isArray(raw) || raw.length !== 3) { r.problems.push(`${key}: 점 3개가 필요합니다`); continue }
      const points = raw.map((point, i) => {
        const reader = new Reader(isRecord(point) ? point : {}, `${key}[${i}].`)
        const result = { t: reader.num('t', 0, 1), value: reader.num('value', 0, property === 'opacity' ? 1 : Infinity) }
        r.problems.push(...reader.problems)
        return result
      })
      checkTimes(points, key, r.problems)
      layer.curves[property] = points
    }
  }
  if (source.colorRamp !== undefined) {
    if (body.style === 'sheet') r.problems.push('colorRamp: 프레임 이미지는 시트 색을 씁니다')
    layer.colorRamp = r.list('colorRamp', Infinity).map((stop, i) => {
      const reader = new Reader(isRecord(stop) ? stop : {}, `colorRamp[${i}].`)
      const t = reader.num('t', 0, 1)
      let color: EffectColor
      if (isRecord(stop) && isRecord(stop.color)) {
        const slot = new Reader(stop.color, `colorRamp[${i}].color.`)
        color = { palette: slot.oneOf('palette', EFFECT_PALETTES), index: slot.int('index', 0, Number.MAX_SAFE_INTEGER) }
        r.problems.push(...slot.problems)
      } else color = reader.color('color')
      r.problems.push(...reader.problems)
      return { t, color }
    })
    checkTimes(layer.colorRamp, 'colorRamp', r.problems)
  }
  out.push(...r.problems.map((problem) => `layers[${index}].${problem}`))
  return layer
}

export function resolveEffectColor(color: EffectColor, palettes: EffectPalettes): string | null {
  const hex = typeof color === 'string' ? color : palettes[color.palette]?.[color.index]
  return hex && HEX.test(hex) ? hex : null
}

export function effectPaletteProblems(effect: EffectFile, palettes: EffectPalettes): string[] {
  return effectLayers(effect).flatMap((layer) => (layer.colorRamp ?? []).flatMap(({ color }) =>
    typeof color !== 'string' && palettes[color.palette] && !resolveEffectColor(color, palettes)
      ? [`${layer.id}: ${color.palette} 팔레트 ${color.index + 1}번 없음`] : []))
}

/** Strict: a value out of range is a problem, never silently clamped. */
export function parseEffect(value: unknown): Parsed<EffectFile> {
  if (!isRecord(value)) return { ok: false, problems: ['JSON 객체가 아닙니다'] }
  const r = new Reader(value, '')
  const problems: string[] = []
  const head = { id: r.id('id'), name: r.text('name', 1, 40), description: typeof value.description === 'string' ? value.description.slice(0, 300) : '' }
  if (value.version === 2) {
    const layers = r.list('layers', Infinity).map((layer, index) => readEffectLayer(layer, index, problems))
    if (!layers.length) problems.push('layers: 층이 하나 이상 필요합니다')
    if (new Set(layers.map(({ id }) => id)).size !== layers.length) problems.push('layers: 층 ID가 겹칩니다')
    problems.unshift(...r.problems)
    return problems.length ? { ok: false, problems } : { ok: true, value: withEffectLayers(head, layers) }
  }
  if (value.version !== 1) problems.push('version: 1 또는 2여야 합니다')
  const body = readEffectBody(r, problems)
  problems.unshift(...r.problems)
  return problems.length ? { ok: false, problems } : { ok: true, value: { ...head, version: 1, ...body } }
}

function readSkillEffect(value: unknown, index: number, out: string[]): SkillEffect {
  const r = new Reader(isRecord(value) ? value : {}, `effects[${index + 1}].`)
  const item: SkillEffect = {
    effect: r.id('effect'), at: r.oneOf('at', ['start', 'frame', 'hit'] as const), frame: r.int('frame', 0, 63), when: r.oneOf('when', ['always', 'hit'] as const),
    attach: r.oneOf('attach', ['attacker', 'target', 'contact', 'ground'] as const), offsetX: r.int('offsetX', -128, 128), offsetY: r.int('offsetY', -128, 128),
    scale: r.num('scale', 0.25, 4), flip: r.bool('flip')
  }
  out.push(...r.problems)
  return item
}

const DEFAULT_BOX: CombatBox = { x: 8, y: -40, width: 24, height: 28 }

function readBox(value: Record<string, unknown>, path: string, problems: string[]): CombatBox {
  const r = new Reader(value, path)
  const box = { x: r.int('x', -256, 256), y: r.int('y', -256, 256), width: r.int('width', 1, 256), height: r.int('height', 1, 256) }
  problems.push(...r.problems)
  return box
}

export function attackBoxes(skill: SkillFile): AttackBox[] {
  return skill.version === 1 ? [{ id: 'legacy', from: skill.activeStart, to: skill.activeEnd, group: 1, box: skill.hitbox }] : skill.hitboxes ?? []
}

export function skillEffectIds(skill: SkillFile): string[] {
  const body = deliveryOf(skill)?.bodyEffect
  return [...new Set([...skill.effects.map((item) => item.effect), ...feedbackEffectIds(skill), ...(body ? [body] : [])])]
}

export function withDelivery(skill: SkillFile, kind: Delivery['kind']): SkillFile {
  const previous = deliveryOf(skill) ?? DEFAULT_DELIVERY
  const { speed, radius, lifetimeMs, pierce, origin, bodyEffect } = previous
  const delivery: SkillDelivery = kind === 'projectile' ? { kind, speed, radius, lifetimeMs, pierce, origin, bodyEffect } :
    kind === 'area' ? { kind, radius, lifetimeMs, origin } : { kind }
  const combat = { ...DEFAULT_COMBAT, ...skill.combat, delivery }
  if (kind === 'dash' && !combat.dashDistance) combat.dashDistance = DEFAULT_COMBAT.dashDistance
  const retime = <T extends Pick<SkillEffect, 'at' | 'frame' | 'when'>>(ref: T): T =>
    skill.version === 1 && ref.at === 'hit' && ref.when === 'always' ? { ...ref, at: 'frame', frame: skill.hitFrame } : ref
  const boxes = attackBoxes(skill)
  return { ...skill, version: 2, combat, effects: skill.effects.map(retime), sounds: skill.sounds?.map(retime),
    hitboxes: kind === 'projectile' || kind === 'area' ? [] : boxes.length ? boxes : [{ id: 'attack', from: skill.activeStart, to: skill.activeEnd, group: 1, box: skill.hitbox }] }
}

/** The single-box preview is derived when v2 is read and is not part of the v2 disk format. */
export function skillDefinition(skill: SkillFile): Omit<SkillFile, 'hitbox'> & { hitbox?: CombatBox } {
  if (skill.version === 1) return skill
  const { hitbox: _preview, ...definition } = skill
  return definition
}

export function parseSkill(value: unknown): Parsed<SkillFile> {
  if (!isRecord(value)) return { ok: false, problems: ['JSON 객체가 아닙니다'] }
  const r = new Reader(value, '')
  const problems: string[] = []
  if (value.version !== 1 && value.version !== 2) problems.push('version: 1 또는 2여야 합니다')
  const version = value.version === 2 ? 2 : 1
  const st = new Reader(r.record('staging'), 'staging.')
  const staging = Object.fromEntries(STAGING_SPECS.map((spec) => [spec.key, st.int(spec.key, spec.min, spec.max)])) as unknown as SkillStaging // keys come from STAGING_SPECS
  const skill: SkillFile = {
    version, id: r.id('id'), name: r.text('name', 1, 40), description: typeof value.description === 'string' ? value.description.slice(0, 300) : '',
    character: r.text('character', 1, 120), motion: r.text('motion', 1, 120),
    activeStart: r.int('activeStart', 0, 63), activeEnd: r.int('activeEnd', 0, 63), hitFrame: r.int('hitFrame', 0, 63),
    hitbox: version === 1 ? readBox(r.record('hitbox'), 'hitbox.', problems) : { ...DEFAULT_BOX },
    damage: r.int('damage', 0, 9999), cooldownMs: r.int('cooldownMs', 0, 60000), staging,
    effects: r.list('effects', 16).map((item, index) => readSkillEffect(item, index, problems))
  }
  if (value.sounds !== undefined) {
    skill.sounds = r.list('sounds', 16).map((value, index) => {
      const s = new Reader(isRecord(value) ? value : {}, `sounds[${index + 1}].`)
      const sound: SkillSound = { sound: s.id('sound'), at: s.oneOf('at', ['start', 'frame', 'hit'] as const),
        frame: s.int('frame', 0, 63), when: s.oneOf('when', ['always', 'hit'] as const), volume: s.int('volume', 0, 100) }
      problems.push(...s.problems)
      return sound
    })
  }
  if (!(skill.activeStart <= skill.hitFrame && skill.hitFrame <= skill.activeEnd)) problems.push('발동 시작 ≤ 맞는 프레임 ≤ 발동 끝이어야 합니다')
  if (version === 2 || value.combat !== undefined) {
    const combatProblems = combatSettingsProblems(value.combat, version)
    problems.push(...combatProblems)
    if (!combatProblems.length) skill.combat = version === 2
      ? { ...DEFAULT_COMBAT, ...structuredClone(value.combat) as CombatSettings }
      : structuredClone(value.combat) as CombatSettings
  }
  if (version === 2) {
    const kind = skill.combat?.delivery?.kind
    const ids = new Set<string>()
    skill.hitboxes = r.list('hitboxes', 256).map((item, index) => {
      const path = `hitboxes[${index}].`
      const b = new Reader(isRecord(item) ? item : {}, path)
      const id = b.id('id'), from = b.int('from', skill.activeStart, skill.activeEnd), to = b.int('to', from, skill.activeEnd)
      const group = b.int('group', 1, Number.MAX_SAFE_INTEGER)
      if (ids.has(id)) problems.push(`${path}id: 중복 ID입니다`)
      ids.add(id)
      const box = readBox(b.record('box'), `${path}box.`, problems)
      problems.push(...b.problems)
      return { id, from, to, group, box }
    })
    if ((kind === 'melee' || kind === 'dash') && !skill.hitboxes.length) problems.push('hitboxes: 공격 상자를 한 개 이상 지정하세요')
    if ((kind === 'projectile' || kind === 'area') && skill.hitboxes.length) problems.push('hitboxes: 투사체와 장판은 빈 배열을 사용합니다')
    skill.hitbox = skill.hitboxes[0]?.box ?? skill.hitbox
    if (value.anchors !== undefined) {
      skill.anchors = Object.fromEntries(Object.entries(r.record('anchors')).map(([name, keys]) => {
        if (!/^[a-z][a-z0-9_-]{0,47}$/.test(name)) problems.push(`anchors.${name}: 기준점 이름이 올바르지 않습니다`)
        if (!Array.isArray(keys)) { problems.push(`anchors.${name}: 목록이어야 합니다`); return [name, []] }
        let previous = -1
        const parsed = keys.map((item, index) => {
          const a = new Reader(isRecord(item) ? item : {}, `anchors.${name}[${index}].`)
          const frame = a.int('frame', previous + 1, 63)
          previous = frame
          const key = { frame, x: a.num('x', -256, 256), y: a.num('y', -256, 256) }
          problems.push(...a.problems)
          return key
        })
        return [name, parsed]
      }))
    }
    const delivery = deliveryOf(skill)
    if (delivery?.origin !== undefined && (typeof delivery.origin !== 'string' || !Object.hasOwn(skill.anchors ?? {}, delivery.origin))) problems.push('combat.delivery.origin: 등록한 기준점이 필요합니다')
    if (delivery?.bodyEffect !== undefined && (typeof delivery.bodyEffect !== 'string' || !PLAY_ID.test(delivery.bodyEffect))) problems.push('combat.delivery.bodyEffect: 이펙트 ID가 올바르지 않습니다')
    Object.assign(skill, readFeedbackFields(value, { hitboxes: skill.hitboxes, anchors: skill.anchors, delivery: delivery?.kind ?? null,
      lifetimeMs: delivery && (delivery.kind === 'projectile' || delivery.kind === 'area') ? delivery.lifetimeMs : null }, problems))
  }
  problems.unshift(...r.problems, ...st.problems)
  return problems.length ? { ok: false, problems } : { ok: true, value: skill }
}

/**
 * Problems that need the character and effects: frames beyond the motion, missing effects, attach/condition rules.
 * `frameCount` null = the character/motion is not available (reported by the caller).
 */
export function skillIssues(skill: SkillFile, frameCount: number | null, effects: ReadonlyMap<string, EffectFile>): string[] {
  const issues: string[] = []
  if (frameCount !== null && skill.activeEnd >= frameCount) issues.push(`발동 끝이 동작의 프레임 수(${frameCount})를 넘습니다`)
  for (const [name, keys] of Object.entries(skill.anchors ?? {})) {
    if (frameCount !== null && keys.some((key) => key.frame >= frameCount)) issues.push(`anchors.${name}: 동작에 없는 프레임입니다`)
  }
  const body = deliveryOf(skill)?.bodyEffect
  if (body && !effects.has(body)) issues.push(`combat.delivery.bodyEffect: '${body}' 이펙트가 없습니다`)
  skill.effects.forEach((item, index) => {
    const name = `이펙트 ${index + 1}`
    const effect = effects.get(item.effect)
    if (!effect) { issues.push(`${name}: '${item.effect}' 이펙트가 없습니다`); return }
    for (const layer of effectLayers(effect)) {
      const attach = layer.attach ?? item.attach
      if (!allowedAttach(layer.style).includes(attach)) issues.push(`${name}(${effect.name}): ${STYLE_LABEL[layer.style]}은 ${ATTACH_LABEL[attach]}에 붙일 수 없습니다`)
    }
    if (item.at === 'frame' && frameCount !== null && item.frame >= frameCount) issues.push(`${name}(${effect.name}): 프레임 ${item.frame + 1}이 동작에 없습니다`)
    const before = item.at === 'start' || (item.at === 'frame' && item.frame < skill.hitFrame)
    if (item.when === 'hit' && before) issues.push(`${name}(${effect.name}): 맞았을 때 조건은 맞는 순간 이후에만 둘 수 있습니다`)
  })
  skill.sounds?.forEach((item, index) => {
    const name = `소리 ${index + 1}`
    if (item.at === 'frame' && frameCount !== null && item.frame >= frameCount) issues.push(`${name}: 프레임 ${item.frame + 1}이 동작에 없습니다`)
    const before = item.at === 'start' || (item.at === 'frame' && item.frame < skill.hitFrame)
    if (item.when === 'hit' && before) issues.push(`${name}: 맞았을 때 조건은 맞는 순간 이후에만 둘 수 있습니다`)
  })
  issues.push(...feedbackIssues(skill, frameCount, (id) => effects.has(id)))
  return issues
}

// ───────────────────────── Timing ─────────────────────────

export function effectLife(effect: EffectFile, untilEnd: number): number {
  return Math.max(...effectLayers(effect).map((layer) => layer.delayMs + materialLife(layer, untilEnd - layer.delayMs)))
}

export function materialLife(body: EffectBody, untilEnd = 0): number {
  if (body.style !== 'sheet') return body.params.lifeMs
  const once = body.sheet.durations.reduce((sum, ms) => sum + ms, 0)
  return body.sheet.loop ? Math.max(once, untilEnd) : once
}

export interface PlayWindow {
  index: number
  ref: SkillEffect
  effect: EffectFile
  /** Animation time (hit-stop excluded). */
  startBase: number
  endBase: number
  /** Real time on the time line (hit-stop included). */
  t0: number
  t1: number
}

/** Shared conversion from animation frames to the existing preview clock. */
export function playTiming(skill: SkillFile, durations: readonly number[], hitstop: number, contact: boolean): {
  motionEnd: number; start: (ref: Pick<SkillEffect, 'at' | 'frame'>) => number; real: (base: number, start: boolean) => number
} {
  const startOf = (frame: number): number => durations.slice(0, Math.max(0, Math.min(frame, durations.length))).reduce((sum, ms) => sum + ms, 0)
  const hitBase = startOf(skill.hitFrame)
  const stop = contact ? hitstop : 0
  return { motionEnd: startOf(durations.length), start: (ref) => ref.at === 'start' ? 0 : ref.at === 'hit' ? hitBase : startOf(ref.frame),
    real: (base, start) => base < hitBase || (start && base === hitBase) ? base : base + stop }
}

export interface SoundWindow { index: number; ref: SkillSound; t0: number }

export function soundWindows(skill: SkillFile, durations: readonly number[], hitstop: number, contact: boolean): SoundWindow[] {
  const timing = playTiming(skill, durations, hitstop, contact)
  return (skill.sounds ?? []).flatMap((ref, index) => ref.when === 'hit' && !contact ? [] : [{ index, ref, t0: timing.real(timing.start(ref), true) }])
}

/** Omitted optional connections from an older writer preserve the saved skill; [] explicitly removes them. */
export function preserveSkillSounds(skill: SkillFile, previous: SkillFile): SkillFile {
  if (skill.sounds !== undefined || previous.sounds === undefined) return skill
  return { ...skill, sounds: structuredClone(previous.sounds) }
}

/**
 * When each referenced effect plays. Effects run on animation time, so they hold during the hit-stop; a hit-only
 * effect does not play on a miss; a missing effect is skipped (callers report it).
 */
export function playWindows(skill: SkillFile, effects: ReadonlyMap<string, EffectFile>, durations: readonly number[], hitstop: number, contact: boolean): PlayWindow[] {
  const { motionEnd, start, real } = playTiming(skill, durations, hitstop, contact)
  const hitBase = start({ at: 'hit', frame: 0 })
  const out: PlayWindow[] = []
  skill.effects.forEach((ref, index) => {
    const effect = effects.get(ref.effect)
    if (!effect || (ref.when === 'hit' && !contact)) return
    const startBase = start(ref)
    const endBase = effectLayers(effect).reduce((end, layer) => {
      const trigger = layer.trigger
      const eventAt = trigger === 'inherit' || trigger.kind === 'motion' ? startBase
        : trigger.kind === 'cast' ? 0 : trigger.kind === (contact ? 'hit' : 'miss') ? hitBase : -1
      if (eventAt < startBase) return end
      const began = eventAt + layer.delayMs
      return Math.max(end, began + materialLife(layer, motionEnd - began))
    }, startBase)
    if (endBase === startBase) return
    out.push({ index, ref, effect, startBase, endBase, t0: real(startBase, true), t1: real(endBase, false) })
  })
  return out
}

// ───────────────────────── Procedural shapes (relative to the attach point) ─────────────────────────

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

export function ringAt(p: RingParams, age: number, scale: number): { r: number; alpha: number } | null {
  if (age < 0 || age >= p.lifeMs) return null
  const k = age / p.lifeMs
  return { r: (p.startRadius + (p.endRadius - p.startRadius) * easeOut(k)) * scale, alpha: 0.95 * (1 - k * k) }
}

/** Puffs born on the floor (y ≤ 0 is above it), drifting outward along it, rising a little, growing and fading. */
export function dustAt(p: DustParams, age: number, seed: number, scale: number, flip: boolean): { x: number; y: number; r: number; alpha: number }[] {
  const random = rng(seed * 17 + 3)
  const out: { x: number; y: number; r: number; alpha: number }[] = []
  for (let i = 0; i < p.count; i++) {
    const delay = random() * p.lifeMs * 0.2
    const life = p.lifeMs * (0.6 + random() * 0.4)
    const side = (i % 2 === 0 ? 1 : -1) * (flip ? -1 : 1)
    const reach = (0.35 + random() * 0.65) * p.spread
    const lift = (0.3 + random() * 0.7) * p.rise
    const a = age - delay
    if (a < 0 || a >= life) continue
    const k = easeOut(a / life)
    const r = (p.size * (0.6 + 0.8 * (a / life))) * scale
    out.push({ x: side * reach * k * scale, y: -(r + lift * k * scale), r, alpha: 0.6 * (1 - a / life) })
  }
  return out
}

/** Sparks from one point: upward fan by default (`spreadDeg` around up), gravity pulls them down, stars twinkle. */
export function sparksAt(p: SparksParams, age: number, seed: number, scale: number, flip: boolean): { x: number; y: number; size: number; tone: number; alpha: number }[] {
  const random = rng(seed * 31 + 7)
  const out: { x: number; y: number; size: number; tone: number; alpha: number }[] = []
  for (let i = 0; i < p.count; i++) {
    const angle = ((-90 + (random() - 0.5) * p.spreadDeg) * Math.PI) / 180
    const speed = p.speed * (0.45 + random() * 0.55)
    const life = p.lifeMs * (0.55 + random() * 0.45)
    const tone = random()
    if (age < 0 || age >= life) continue
    const s = age / 1000
    const k = age / life
    const dx = Math.cos(angle) * speed * s * (flip ? -1 : 1)
    const dy = Math.sin(angle) * speed * s + 0.5 * p.gravity * s * s
    const size = p.shape === 'star' ? Math.max(1, Math.round(p.size * (1 + (1 - k) * 1.5))) : p.size
    out.push({ x: dx * scale, y: dy * scale, size: Math.max(1, Math.round(size * scale)), tone, alpha: p.shape === 'star' ? 1 - k * 0.6 : 1 })
  }
  return out
}

export function sheetFrameAt(sheet: SheetSpec, age: number): number {
  const total = sheet.durations.reduce((sum, ms) => sum + ms, 0)
  let rest = sheet.loop ? ((age % total) + total) % total : Math.min(age, total - 0.01)
  for (let frame = 0; frame < sheet.frameCount; frame++) {
    if (rest < sheet.durations[frame]) return frame
    rest -= sheet.durations[frame]
  }
  return sheet.frameCount - 1
}

// ───────────────────────── Small helpers ─────────────────────────

/** Canonical JSON (sorted keys) for hashing and change detection. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (isRecord(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

/** Numbers to 12 significant digits, so 0.1 + 0.2 and 0.3 are one value. */
function rounded(value: unknown): unknown {
  if (typeof value === 'number') return Number(value.toPrecision(12))
  if (Array.isArray(value)) return value.map(rounded)
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rounded(item)]))
  return value
}

/** The same JSON value: key order does not count, numbers within float noise are equal. */
export const sameValue = (a: unknown, b: unknown): boolean => canonical(rounded(a)) === canonical(rounded(b))

function merged(base: unknown, mine: unknown, theirs: unknown, onlyConflicts: boolean): unknown {
  if (sameValue(theirs, base)) return mine
  if (sameValue(mine, base)) return onlyConflicts ? mine : theirs
  if (!isRecord(base) || !isRecord(mine) || !isRecord(theirs)) return theirs
  const keys = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])]
  return Object.fromEntries(keys.flatMap((key) => {
    const value = merged(base[key], mine[key], theirs[key], onlyConflicts)
    return value === undefined ? [] : [[key, value]]
  }))
}

/**
 * Three-way merge of one JSON shape: what `theirs` changed from `base` replaces `mine`, the rest of `mine` stays.
 * Objects merge key by key; arrays and other values as a whole, `theirs` winning where both changed.
 * `onlyConflicts`: take `theirs` only where `mine` changed too (what a merge overrides in `mine`).
 */
export function mergeChanges<T>(base: T, mine: T, theirs: T, onlyConflicts = false): T {
  return merged(base, mine, theirs, onlyConflicts) as T // the same JSON shape as its three inputs
}

/**
 * A proposal on top of the values as they are now (`base` is what the proposal started from): the skill merged field
 * by field, and each effect definition the proposal changed from `base`, the current one otherwise.
 */
export function mergeBundles(base: PlayBundle, current: PlayBundle, proposal: PlayBundle, onlyConflicts = false): PlayBundle {
  const skill = mergeChanges(base.skill, current.skill, proposal.skill, onlyConflicts)
  const defs = new Map<string, EffectFile>()
  for (const effect of current.effects) defs.set(effect.id, effect)
  for (const effect of proposal.effects) {
    const before = base.effects.find((item) => item.id === effect.id)
    const now = defs.get(effect.id)
    if (!now) { defs.set(effect.id, effect); continue }
    if (before && sameValue(before, effect)) continue
    if (onlyConflicts && before && sameValue(before, now)) continue
    defs.set(effect.id, effect)
  }
  return bundleOf(skill, defs)
}

/** A skill with the effect definitions it references (missing ones are left out; callers report them). */
export function bundleOf(skill: SkillFile, effects: ReadonlyMap<string, EffectFile>): PlayBundle {
  const used = skillEffectIds(skill).flatMap((id) => effects.get(id) ?? [])
  return { skill, effects: used }
}

export function newSkill(id: string, name: string, character: string, motion: string, frameCount: number, hitFrame: number, kind?: Delivery['kind']): SkillFile {
  const hit = Math.max(0, Math.min(frameCount - 1, hitFrame))
  const skill: SkillFile = { version: 1, id, name, description: '', character, motion, activeStart: hit, activeEnd: hit, hitFrame: hit,
    hitbox: { ...DEFAULT_BOX }, damage: 1, cooldownMs: 600, staging: { ...DEFAULT_STAGING }, effects: [] }
  return kind ? withDelivery(skill, kind) : skill
}
