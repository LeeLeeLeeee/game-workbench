import type { AnchorKey, AttackBox, EffectAttach, SkillEffect, SkillSound } from './playAssets'

// S4 (물결 3): 스킬 v2의 동작 사건(motionEvents), 여러 타(hits), 연출 조각(feedbacks).
// 읽기·검증은 parseSkill이, 저장은 그대로(정의에 필드가 있으면 남음) 한다. 이 파일은 형식과 결과별 실행 규칙만 둔다.
// playAssets와 값을 주고받지 않도록 타입만 가져온다(순환 실행 의존 없음).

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

// ───────────────────────── 화면 말 ─────────────────────────

export const FEEDBACK_LABEL: Record<FeedbackKind, string> = { effect: '이펙트', sound: '소리', hitstop: '타격 정지', shake: '흔들림', flash: '번쩍임' }
export const TRIGGER_LABEL: Record<Exclude<TriggerKind, 'motion'>, string> = { cast: '시전', hit: '맞음', block: '막힘', kill: '죽임', miss: '빗나감' }
/** 동작 사건 코드 이름 → 사람 말(알려진 것만). 모르는 이름은 코드 이름 그대로. */
export const MOTION_WORDS: Record<string, string> = { foot_down: '발이 바닥에 닿음', swing: '휘두름', release: '손을 놓음', land: '착지' }
export const motionWord = (id: string): string => MOTION_WORDS[id] ?? id
/** 사건의 보이는 이름: 적어 둔 name → 미리 정한 이름표 → 코드 이름. */
export const eventWord = (event: MotionEvent): string => event.name ?? motionWord(event.id)
export function triggerText(trigger: FeedbackTrigger, events: readonly MotionEvent[] = []): string {
  if (trigger.kind !== 'motion') return TRIGGER_LABEL[trigger.kind]
  const event = events.find((item) => item.id === trigger.id)
  return event ? eventWord(event) : motionWord(trigger.id)
}
export const EVENT_NAME_MAX = 24
/** 보이는 이름을 적을 때: 미리 정한 이름표와 같으면 name을 넣지 않는다(옛 파일과 같은 모양). */
export function withEventName(event: MotionEvent, name: string): MotionEvent {
  const { name: _old, ...rest } = event
  const text = name.trim().slice(0, EVENT_NAME_MAX)
  return text && text !== motionWord(event.id) ? { ...rest, name: text } : rest
}

// 한글 보이는 이름 → 코드 이름(로마자, 받침 소리 이음은 하지 않음). 예: 꼬리 휘두름 → kkori_hwidureum.
const INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h']
const MEDIAL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i']
const FINAL = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't']
function romanize(text: string): string {
  let out = ''
  for (const char of text.toLowerCase()) {
    const code = char.codePointAt(0) ?? 0
    if (code >= 0xac00 && code <= 0xd7a3) {
      const n = code - 0xac00
      out += INITIAL[Math.floor(n / 588)] + MEDIAL[Math.floor((n % 588) / 28)] + FINAL[n % 28]
    } else out += /[a-z0-9]/.test(char) ? char : '_'
  }
  return out
}
/** 보이는 이름에서 코드 이름을 만든다. 겹치면 _2, _3… */
export function eventIdFor(name: string, taken: readonly string[]): string {
  let base = romanize(name).replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 44).replace(/_$/, '')
  if (!base) base = 'event'
  else if (!/^[a-z]/.test(base)) base = `event_${base}`.slice(0, 44)
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(`${base}_${n}`)) return `${base}_${n}`
}

// ───────────────────────── 읽기·검증 ─────────────────────────

const EVENT_ID = /^[a-z][a-z0-9_]{0,47}$/
const PIECE_ID = /^[a-z][a-z0-9-]{0,47}$/
const HEX = /^#[0-9a-f]{6}$/
const ATTACH = ['attacker', 'target', 'contact', 'ground'] as const
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

class Fields {
  constructor(readonly source: Record<string, unknown>, readonly path: string, readonly problems: string[]) {}
  private fail(key: string, why: string): void { this.problems.push(`${this.path}${key}: ${why}`) }
  int(key: string, min: number, max: number): number {
    const v = this.source[key]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) { this.fail(key, `${min}–${max} 정수여야 합니다`); return min }
    return v
  }
  optInt(key: string, min: number, max: number): number | undefined { return this.source[key] === undefined ? undefined : this.int(key, min, max) }
  num(key: string, min: number, max: number): number {
    const v = this.source[key]
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) { this.fail(key, `${min}–${max} 숫자여야 합니다`); return min }
    return v
  }
  match(key: string, pattern: RegExp, why: string): string {
    const v = this.source[key]
    if (typeof v !== 'string' || !pattern.test(v)) { this.fail(key, why); return 'invalid' }
    return v
  }
  oneOf<T extends string>(key: string, options: readonly T[]): T {
    const found = options.find((option) => option === this.source[key])
    if (found === undefined) { this.fail(key, `${options.join(' / ')} 중 하나여야 합니다`); return options[0] }
    return found
  }
  bool(key: string, fallback: boolean): boolean {
    const v = this.source[key]
    if (v === undefined) return fallback
    if (typeof v !== 'boolean') { this.fail(key, '참/거짓이어야 합니다'); return fallback }
    return v
  }
}

function list(value: unknown, key: string, max: number, problems: string[]): unknown[] {
  if (!Array.isArray(value)) { problems.push(`${key}: 목록이어야 합니다`); return [] }
  if (value.length > max) problems.push(`${key}: ${max}개 이하여야 합니다`)
  return value.slice(0, max)
}

/** 스킬 v2 정의에서 S4 필드를 읽는다. 없는 필드는 결과에 넣지 않는다(옛 파일 그대로). */
export function readFeedbackFields(value: Record<string, unknown>, context: {
  hitboxes: readonly AttackBox[]; anchors: Readonly<Record<string, AnchorKey[]>> | undefined
  delivery: 'melee' | 'dash' | 'projectile' | 'area' | null; lifetimeMs: number | null
}, problems: string[]): FeedbackFields {
  const out: FeedbackFields = {}
  if (value.motionEvents !== undefined) {
    const ids = new Set<string>()
    out.motionEvents = list(value.motionEvents, 'motionEvents', 32, problems).map((item, index) => {
      const f = new Fields(isRecord(item) ? item : {}, `motionEvents[${index}].`, problems)
      const id = f.match('id', EVENT_ID, '영문 소문자로 시작하는 a-z·0-9·_ 이름이어야 합니다')
      if (ids.has(id)) problems.push(`motionEvents[${index}].id: 중복 이름입니다`)
      ids.add(id)
      const event: MotionEvent = { id, frame: f.int('frame', 0, 63) }
      if (f.source.anchor !== undefined) {
        event.anchor = f.match('anchor', /^[a-z][a-z0-9_-]{0,47}$/, '기준점 이름이어야 합니다')
        if (!Object.hasOwn(context.anchors ?? {}, event.anchor)) problems.push(`motionEvents[${index}].anchor: 등록한 기준점이 아닙니다`)
      }
      if (f.source.name !== undefined) {
        const name = typeof f.source.name === 'string' ? f.source.name.trim() : ''
        if (!name || name.length > EVENT_NAME_MAX) problems.push(`motionEvents[${index}].name: 1–${EVENT_NAME_MAX}자 이름이어야 합니다`)
        else event.name = name
      }
      return event
    })
  }
  if (value.hits !== undefined) {
    const groups = new Set<number>()
    const boxGroups = new Set(context.hitboxes.map((box) => box.group))
    const object = context.delivery === 'projectile' || context.delivery === 'area'
    out.hits = list(value.hits, 'hits', 32, problems).map((item, index) => {
      const path = `hits[${index}].`
      const f = new Fields(isRecord(item) ? item : {}, path, problems)
      const hit: SkillHit = { group: f.int('group', 1, 9999) }
      if (groups.has(hit.group)) problems.push(`${path}group: 중복 번호입니다`)
      groups.add(hit.group)
      const damage = f.optInt('damage', 0, 9999)
      if (damage !== undefined) hit.damage = damage
      const from = f.optInt('fromAgeMs', 0, 600000), to = f.optInt('toAgeMs', 0, 600000)
      if (!object) {
        if (!boxGroups.has(hit.group)) problems.push(`${path}group: 이 번호를 쓰는 공격 상자가 없습니다`)
        if (from !== undefined || to !== undefined) problems.push(`${path}: 직접 때림·돌진은 구간을 쓰지 않습니다(상자의 프레임이 정함)`)
      } else if (from !== undefined || to !== undefined) {
        if (from === undefined || to === undefined || to <= from) problems.push(`${path}: fromAgeMs < toAgeMs 둘 다 적어야 합니다`)
        else if (context.lifetimeMs !== null && to > context.lifetimeMs) problems.push(`${path}toAgeMs: 공격 물체 수명(${context.lifetimeMs}ms) 안이어야 합니다`)
        hit.fromAgeMs = from; hit.toAgeMs = to
      }
      return hit
    })
  }
  if (value.feedbacks !== undefined) {
    const ids = new Set<string>()
    const events = new Set((out.motionEvents ?? []).map((event) => event.id))
    out.feedbacks = list(value.feedbacks, 'feedbacks', 64, problems).map((item, index) => {
      const path = `feedbacks[${index}].`
      const f = new Fields(isRecord(item) ? item : {}, path, problems)
      const id = f.match('id', PIECE_ID, '영문 소문자·숫자·- ID여야 합니다')
      if (ids.has(id)) problems.push(`${path}id: 중복 ID입니다`)
      ids.add(id)
      const t = new Fields(isRecord(f.source.trigger) ? f.source.trigger : {}, `${path}trigger.`, problems)
      const kind = t.oneOf('kind', TRIGGER_KINDS)
      let trigger: FeedbackTrigger
      if (kind === 'motion') {
        const motion = t.match('id', EVENT_ID, '동작 사건 이름이어야 합니다')
        if (!events.has(motion)) problems.push(`${path}trigger.id: motionEvents에 없는 동작 사건입니다`)
        trigger = { kind, id: motion }
      } else trigger = { kind }
      const base = { id, trigger, delayMs: f.int('delayMs', 0, 10000) }
      const piece = f.oneOf('kind', FEEDBACK_KINDS)
      if (piece === 'effect') return { ...base, kind: piece, effect: f.match('effect', PIECE_ID, '이펙트 ID여야 합니다'), attach: f.oneOf('attach', ATTACH),
        offsetX: f.int('offsetX', -128, 128), offsetY: f.int('offsetY', -128, 128), scale: f.num('scale', 0.25, 4), flip: f.bool('flip', false) }
      if (piece === 'sound') return { ...base, kind: piece, sound: f.match('sound', PIECE_ID, '소리 ID여야 합니다'), volume: f.int('volume', 0, 100) }
      if (piece === 'hitstop') return { ...base, kind: piece, target: f.oneOf('target', ['both', 'attacker', 'target'] as const), ms: f.int('ms', 0, 1000) }
      if (piece === 'shake') return { ...base, kind: piece, amount: f.int('amount', 0, 32), ms: f.int('ms', 0, 2000) }
      const flash = { ...base, kind: piece, target: f.oneOf('target', ['attacker', 'target'] as const), color: f.match('color', HEX, '#rrggbb 색이어야 합니다'), ms: f.int('ms', 0, 2000) }
      return flash
    })
  }
  return out
}

/** 동작·이펙트를 알아야 하는 검사(skillIssues가 부름). */
export function feedbackIssues(fields: FeedbackFields, frameCount: number | null, hasEffect: (id: string) => boolean): string[] {
  const issues: string[] = []
  for (const event of fields.motionEvents ?? []) {
    if (frameCount !== null && event.frame >= frameCount) issues.push(`동작 사건 ${eventWord(event)}: 프레임 ${event.frame + 1}이 동작에 없습니다`)
  }
  for (const piece of fields.feedbacks ?? []) {
    if (piece.kind === 'effect' && !hasEffect(piece.effect)) issues.push(`연출 조각 ${piece.id}: '${piece.effect}' 이펙트가 없습니다`)
  }
  return issues
}

export const feedbackEffectIds = (fields: FeedbackFields): string[] => (fields.feedbacks ?? []).flatMap((piece) => piece.kind === 'effect' ? [piece.effect] : [])
export const feedbackSoundIds = (fields: FeedbackFields): string[] => (fields.feedbacks ?? []).flatMap((piece) => piece.kind === 'sound' ? [piece.sound] : [])
/** 스킬이 쓰는 모든 소리 ID(옛 소리 연결 + 연출 조각). 저장·시도 묶음 검증이 이것으로 소리 파일을 확인한다(계약 1절). */
export const skillSoundIds = (skill: FeedbackFields & { sounds?: readonly { sound: string }[] }): string[] =>
  [...new Set([...(skill.sounds ?? []).map((ref) => ref.sound), ...feedbackSoundIds(skill)])]

// ───────────────────────── 결과별 실행 ─────────────────────────

/** 앱 미리 보기의 결과 전환: 맞음 · 막힘 · 죽임 · 빗나감. */
export const PREVIEW_RESULTS = ['hit', 'block', 'kill', 'miss'] as const
export type PreviewResult = typeof PREVIEW_RESULTS[number]
export const RESULT_LABEL: Record<PreviewResult, string> = { hit: '맞음', block: '막힘', kill: '죽임', miss: '빗나감' }
/** 결과마다 일어나는 사건. 죽임은 그 명중(hit) 뒤에 기록되므로 둘 다 일어난다(HP는 명중에서 한 번). */
export const RESULT_EVENTS: Record<PreviewResult, readonly Exclude<TriggerKind, 'motion'>[]> = {
  hit: ['cast', 'hit'], block: ['cast', 'block'], kill: ['cast', 'hit', 'kill'], miss: ['cast', 'miss']
}
const CONTACT: readonly TriggerKind[] = ['hit', 'block', 'kill']

/** 이 결과에서 조각이 일어나는가. 동작 사건은 결과와 상관없이 일어난다. */
export function fires(trigger: FeedbackTrigger, result: PreviewResult, events: readonly MotionEvent[] = []): boolean {
  return trigger.kind === 'motion' ? events.some((event) => event.id === trigger.id) : RESULT_EVENTS[result].includes(trigger.kind)
}

/** 기본 연출(옛 staging 숫자) 중 조각이 대신할 수 있는 것. 밀림·화면 번쩍임은 조각 종류가 없어 늘 기본. */
export type DefaultRole = 'hitstop' | 'flash' | 'shake' | 'sound'
export const DEFAULT_ROLE_LABEL: Record<DefaultRole, string> = { hitstop: '타격 정지', flash: '피격 번쩍임', shake: '흔들림', sound: '합성 타격음' }

/**
 * 계약: 같은 사건·종류에 조각을 더하면 같은 역할의 기본 연출을 대체한다. 기본 연출은 접촉(맞음·막힘·죽임)에서 난다.
 * 그 결과에서 일어나는 접촉 사건에 같은 종류 조각이 하나라도 있으면 그 기본값은 대체된다.
 */
export function replacedDefaults(feedbacks: readonly Feedback[], result: PreviewResult): Set<DefaultRole> {
  const out = new Set<DefaultRole>()
  for (const piece of feedbacks) {
    if (piece.kind === 'effect' || piece.trigger.kind === 'motion') continue
    if (CONTACT.includes(piece.trigger.kind) && RESULT_EVENTS[result].includes(piece.trigger.kind)) out.add(piece.kind)
  }
  return out
}

/** 시간 계산(앱 미리 보기 시계): 프레임 시작 ms, 맞는 프레임 시작, 사건의 동작 시각(정지 제외). */
export function eventBase(trigger: FeedbackTrigger, durations: readonly number[], hitFrame: number, events: readonly MotionEvent[]): number | null {
  const startOf = (frame: number): number => durations.slice(0, Math.max(0, Math.min(frame, durations.length))).reduce((sum, ms) => sum + ms, 0)
  if (trigger.kind === 'cast') return 0
  if (trigger.kind === 'motion') {
    const event = events.find((item) => item.id === trigger.id)
    return event ? startOf(event.frame) : null
  }
  // 미리 보기는 맞음·막힘·죽임·빗나감을 모두 맞는 프레임 시작에 둔다(실제 명중 시각은 Godot·맵 검사가 잼).
  return startOf(hitFrame)
}

/** 미리 보기용 이펙트 연결: 조각을 기존 스킬 이펙트 참조 모양으로 바꿔 같은 그리기 경로를 쓴다. */
export function pieceAsEffectRef(piece: Extract<Feedback, { kind: 'effect' }>): SkillEffect {
  return { effect: piece.effect, at: 'start', frame: 0, when: 'always', attach: piece.attach, offsetX: piece.offsetX, offsetY: piece.offsetY, scale: piece.scale, flip: piece.flip }
}
export function pieceAsSoundRef(piece: Extract<Feedback, { kind: 'sound' }>): SkillSound {
  return { sound: piece.sound, at: 'start', frame: 0, when: 'always', volume: piece.volume }
}

/** 새 조각의 기본값. 사건은 고른 결과의 접촉(빗나감이면 빗나감). */
export function newFeedback(kind: FeedbackKind, id: string, trigger: FeedbackTrigger, defaults: { effect?: string; sound?: string; hitstop: number; shake: number; shakeMs: number; flash: number; flashColor: string }): Feedback {
  const base = { id, trigger, delayMs: 0 }
  if (kind === 'effect') return { ...base, kind, effect: defaults.effect ?? 'invalid', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }
  if (kind === 'sound') return { ...base, kind, sound: defaults.sound ?? 'invalid', volume: 80 }
  if (kind === 'hitstop') return { ...base, kind, target: 'both', ms: defaults.hitstop || 70 }
  if (kind === 'shake') return { ...base, kind, amount: defaults.shake || 2, ms: defaults.shakeMs || 160 }
  return { ...base, kind, target: 'target', color: defaults.flashColor, ms: defaults.flash || 90 }
}

export function nextPieceId(feedbacks: readonly { id: string }[], kind: string): string {
  for (let n = 1; ; n++) if (!feedbacks.some((piece) => piece.id === `${kind}-${n}`)) return `${kind}-${n}`
}

/** 조각이 시간을 차지하는 길이(ms). 이펙트·소리는 그리는 쪽이 정하므로 null. */
export const pieceLength = (piece: Feedback): number | null => piece.kind === 'hitstop' || piece.kind === 'shake' || piece.kind === 'flash' ? piece.ms : null

// ───────────────────────── 바뀐 곳 (에이전트 제안 비교) ─────────────────────────

/** 조각 한 줄: `피격 번쩍임 · 맞음 · 피격자 120ms`. */
export function pieceText(piece: Feedback, events: readonly MotionEvent[] = []): string {
  const value = piece.kind === 'effect' ? `${piece.effect} · ${piece.attach}` : piece.kind === 'sound' ? `${piece.sound} · 크기 ${piece.volume}`
    : piece.kind === 'hitstop' ? `${piece.ms}ms` : piece.kind === 'shake' ? `${piece.amount}px ${piece.ms}ms` : `${piece.target === 'target' ? '피격자' : '공격자'} ${piece.color} ${piece.ms}ms`
  return `${FEEDBACK_LABEL[piece.kind]} · ${triggerText(piece.trigger, events)}${piece.delayMs ? ` 뒤 ${piece.delayMs}ms` : ''} · ${value}`
}

/** 동작 사건·공격 번호별 피해·연출 조각이 바뀐 곳을 사람 말로(사건 이름과 함께). */
export function feedbackDiff(before: FeedbackFields & { damage: number }, after: FeedbackFields & { damage: number }): string[] {
  const out: string[] = []
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
  const eventText = (event: MotionEvent): string => `${eventWord(event)} ${event.frame + 1}번 그림${event.anchor ? ` · ${event.anchor}` : ''}`
  for (const id of new Set([...(before.motionEvents ?? []), ...(after.motionEvents ?? [])].map((event) => event.id))) {
    const a = before.motionEvents?.find((event) => event.id === id), b = after.motionEvents?.find((event) => event.id === id)
    if (same(a, b)) continue
    out.push(`동작 사건 · ${a ? eventText(a) : '없음'} → ${b ? eventText(b) : '없음'}`)
  }
  for (const group of new Set([...(before.hits ?? []), ...(after.hits ?? [])].map((hit) => hit.group))) {
    const a = before.hits?.find((hit) => hit.group === group), b = after.hits?.find((hit) => hit.group === group)
    if (same(a, b)) continue
    out.push(`공격 ${group} 피해 ${a?.damage ?? before.damage} → ${b?.damage ?? after.damage}`)
  }
  for (const id of new Set([...(before.feedbacks ?? []), ...(after.feedbacks ?? [])].map((piece) => piece.id))) {
    const a = before.feedbacks?.find((piece) => piece.id === id), b = after.feedbacks?.find((piece) => piece.id === id)
    if (same(a, b)) continue
    const was = before.motionEvents ?? [], now = after.motionEvents ?? []
    out.push(a && b ? `${pieceText(a, was)} → ${pieceText(b, now)}` : a ? `빠짐 · ${pieceText(a, was)}` : `추가 · ${pieceText(b!, now)}`)
  }
  return out
}
