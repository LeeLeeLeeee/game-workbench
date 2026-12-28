import { statusFieldProblems } from './status/status'
import type { BodyStatus } from './status/statusRules'
import { arenaProblems, deliveryProblems, simulateArena, type ArenaRules, type ArenaShape, type ArenaState, type CombatEvent } from './arena'
import { arenaRules, feedbackTimeBudget, itemDamage, laneArena, singleCast, warnShapes } from './arenaCombat'
import { attackBoxes, castLead, castLength, deliveryOf, frameAt, shotsOf } from './play/combatPrimitives'
import { COMBAT_FLOOR, DEFAULT_COMBAT, MAX_BOX, type ArenaPoint, type ArenaScene, type CombatBox, type CombatScene, type CombatView, type SkillFile } from './play/types'
import { HEX_COLOR, isRecord } from './validators'

export { frameAt } from './play/combatPrimitives'
export { COMBAT_FLOOR, COMBAT_WIDTH, DEFAULT_COMBAT, DEFAULT_SCENE } from './play/types'
export type { CombatBox, CombatScene, CombatSettings, CombatView, FrameBox } from './play/types'

export function combatPlacementProblems(scene: CombatScene, obstacle: CombatBox | null): string[] {
  if (!obstacle || obstacle.y >= COMBAT_FLOOR + 4 || obstacle.y + obstacle.height <= COMBAT_FLOOR - 4) return []
  const inside = [scene.attackerX, scene.targetX].some((x, i) => {
    const half = i ? Math.max(2, scene.hurtbox.width / 2) : 7
    return x + half > obstacle.x && x - half < obstacle.x + obstacle.width
  })
  return inside ? ['시작 위치가 충돌 소품 안에 있습니다. 위치를 바꾸세요.'] : []
}
export interface CombatSample {
  time: number; attackerX: number; targetX: number; attackerTime: number; targetTime: number
  frame: number; hp: number; cooldown: number; active: boolean
  targetState: 'idle' | 'stunned' | 'dead'
  phase: string; next: string; hitstop: boolean; targetCanAct: boolean
  hitbox: CombatBox; hurtbox: CombatBox
  attackShapes?: ArenaShape[]; hurtShapes?: ArenaShape[]; warnShapes?: ArenaShape[]; targetClock?: number; shots?: import('./arena').ArenaShot[]
  targetStatus?: BodyStatus
}
export interface CombatReplayData {
  samples: CombatSample[]; hitAt: number | null; wallAt: number | null; total: number
  events: { time: number; label: string }[]
  contacts?: CombatEvent[]; frameEntries?: CombatEvent[]
}
export function overlaps(a: CombatBox, b: CombatBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}
export function worldBox(box: CombatBox, x: number, direction = 1): CombatBox {
  return { ...box, x: x + (direction > 0 ? box.x : -box.x - box.width), y: COMBAT_FLOOR + box.y }
}
export const MAX_WINDOW_MS = 15000, MIN_WINDOW_MS = 20, MAX_WARN_LEAD_MS = 3000

const whole = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max

export function combatSettingsProblems(value: unknown, version = 1): string[] {
  if (!isRecord(value)) return ['combat: 객체여야 합니다']
  const v = value
  const errors: string[] = []
  if (v.tremor !== undefined && v.tremor !== 1 && v.tremor !== 2) errors.push('combat.tremor: 1 또는 2px로 적습니다')
  if (v.stand !== undefined && v.stand !== true) errors.push('combat.stand: 켤 때만 true로 적습니다')
  const ranges = { dashDistance: [0, 256], dashMs: [1, 2000], stunMs: [0, 3000], recoveryMs: [0, 3000], knockMs: [1, 2000], flashStrength: [0, 100] }
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const n = v[key]
    if (version === 2 && n === undefined && (key === 'dashMs' || key === 'dashDistance') &&
        !(typeof v.delivery === 'object' && v.delivery !== null && 'kind' in v.delivery && v.delivery.kind === 'dash')) continue
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) errors.push(`combat.${key}: ${min}–${max} 정수여야 합니다`)
  }
  for (const [key, values] of Object.entries({ hitstopTarget: ['both', 'attacker', 'target'], knockEase: ['linear', 'out'], knockDirection: ['away', 'toward'], reaction: ['light', 'heavy', 'down'] })) {
    if (!values.includes(String(v[key]))) errors.push(`combat.${key}: ${values.join('/')} 중 하나여야 합니다`)
  }
  if (v.launch !== undefined) {
    const l = v.launch
    if (!isRecord(l) || !['away', 'keys', 'up'].includes(String(l.to)) || !['stop', 'bounce', 'return'].includes(String(l.wall)) ||
      !whole(l.speed, 1, 2000) || !whole(l.ms, 1, 10000) || !isRecord(l.hit) || !whole(l.hit.damage, 0, 9999) ||
      !whole(l.hit.most, 0, 100) || !whole(l.hit.pass, 0, 100) ||
      (l.again !== undefined && (!isRecord(l.again) ||
        (l.again.returning !== undefined && l.again.returning !== 'all' && l.again.returning !== 'last') ||
        (l.again.missHurts !== undefined && !whole(l.again.missHurts, 0, 99))))) errors.push('combat.launch: 날리는 방향, 속도, 시간과 충돌 값을 확인하세요.')
  }
  if (typeof v.flashColor !== 'string' || !HEX_COLOR.test(v.flashColor)) errors.push('combat.flashColor: #rrggbb 색이어야 합니다')
  if (version === 2 || v.delivery != null) errors.push(...deliveryProblems(v.delivery, version))
  if (version === 2 && typeof v.delivery === 'object' && v.delivery !== null && 'kind' in v.delivery && v.delivery.kind === 'dash' && v.dashDistance === 0) errors.push('combat.dashDistance: 돌진 거리는 0보다 커야 합니다.')
  if (version === 2) errors.push(...skillAdditionProblems(v))
  return errors
}

function skillAdditionProblems(v: Record<string, unknown>): string[] {
  const errors: string[] = []
  for (const key of ['safe', 'guard', 'warn', 'trail'] as const) {
    const value = v[key]
    if (value === undefined) continue
    const min = key === 'warn' ? -MAX_WARN_LEAD_MS : 0
    if (!isRecord(value) || !whole(value.fromMs, min, MAX_WINDOW_MS) || !whole(value.toMs, min, MAX_WINDOW_MS) || value.toMs - value.fromMs < MIN_WINDOW_MS) {
      errors.push(`combat.${key}: ${min}–${MAX_WINDOW_MS}ms 안에서 끝이 시작보다 ${MIN_WINDOW_MS}ms 이상 늦어야 합니다`)
    }
  }
  if (v.shots !== undefined) {
    const shots = isRecord(v.shots) ? v.shots : {}
    if (!whole(shots.count, 2, 16)) errors.push('combat.shots.count: 2–16 정수여야 합니다')
    if (shots.spreadDeg !== undefined && !whole(shots.spreadDeg, 0, 360)) errors.push('combat.shots.spreadDeg: 0–360 정수여야 합니다')
    if (shots.gapMs !== undefined && !whole(shots.gapMs, 0, 600)) errors.push('combat.shots.gapMs: 0–600 정수여야 합니다')
  }
  if (v.shotHeight !== undefined && !whole(v.shotHeight, 0, 256)) errors.push('combat.shotHeight: 0–256 정수여야 합니다')
  if (v.aim !== undefined && v.aim !== 'mouse') errors.push('combat.aim: mouse이거나 없어야 합니다')
  if (v.status !== undefined) errors.push(...statusFieldProblems(v.status))
  return errors
}

/** 한 번 맞히기's fight on its lane, for the replay and for the skill stage. Null for a skill without a way of attacking or rules to judge it by. */
export function laneFight(skill: SkillFile, scene: CombatScene, durations: number[], obstacle: CombatBox | null = null, facing = 1, rules?: ArenaRules, aimX?: number): { states: ArenaState[]; length: number; lane: ArenaScene; rules: ArenaRules } | null {
  const c: NonNullable<SkillFile['combat']> = skill.combat ?? DEFAULT_COMBAT
  const times = durations.length ? durations : [100]
  const start = times.slice(0, skill.activeStart).reduce((a, b) => a + b, 0)
  const lead = castLead(skill), motionEnd = lead + castLength(skill, times), { count, gapMs } = shotsOf(skill)
  const total = Math.max(motionEnd + c.recoveryMs + skill.staging.hitstop, skill.cooldownMs, lead + start + c.dashMs + c.stunMs + c.knockMs + 500)
  const delivery = deliveryOf(skill)
  const activeRules = rules ?? (skill.version === 2 ? arenaRules('side', scene) : undefined)
  if (!activeRules || !delivery) return null
  const object = delivery.kind === 'projectile' || delivery.kind === 'area'
  const groups = object ? skill.version === 2 ? skill.hits?.length ?? 1 : 1 : new Set(attackBoxes(skill).map(({ group }) => group)).size
  const base = object ? Math.max(total, lead + start + (count - 1) * gapMs + delivery.lifetimeMs + c.knockMs + c.stunMs + skill.staging.hitstop) :
    total + Math.max(0, groups - 1) * skill.staging.hitstop
  const length = skill.version === 2 ? Math.min(15000, base + feedbackTimeBudget(skill, groups * count) + (activeRules.status?.ms ?? 0)) : base
  const far = laneArena(scene, length + 1, obstacle, facing), aim = { x: aimX ?? far.aim.x, y: far.aim.y }
  const lane = aimX === undefined ? far : { ...far, aim, inputs: singleCast(aim) }
  return { states: simulateArena(skill, c, lane, times, activeRules, false, true), length, lane, rules: activeRules }
}

/** Single cast on a horizontal lane. 1ms integration prevents a fast dash tunnelling through a narrow hurtbox.
 * Visual preview only; Godot's independent physics probe is run separately. Timers use their own actor clocks.
 */
export function simulateCombat(skill: SkillFile, scene: CombatScene, durations: number[], obstacle: CombatBox | null = null, facing = 1, rules?: ArenaRules, aimX?: number): CombatReplayData {
  const c: NonNullable<SkillFile['combat']> = skill.combat ?? DEFAULT_COMBAT
  const times = durations.length ? durations : [100]
  const start = times.slice(0, skill.activeStart).reduce((a, b) => a + b, 0)
  const lead = castLead(skill), motionEnd = lead + castLength(skill, times)
  const total = Math.max(motionEnd + c.recoveryMs + skill.staging.hitstop, skill.cooldownMs, lead + start + c.dashMs + c.stunMs + c.knockMs + 500)
  const fight = laneFight(skill, scene, durations, obstacle, facing, rules, aimX)
  if (fight) {
    const { states, length, lane, rules: activeRules } = fight
    const final = states.at(-1)!
    const contacts = final.eventsV2 ?? []
    const hitAt = contacts.find((event) => event.kind === 'hit')?.time ?? null
    const wallAt = contacts.find((event) => event.kind === 'wall')?.time ?? null
    const samples = states.map((state): CombatSample => {
      const target = state.targets[0], clock = state.clock ?? 0
      const hitstop = (state.stopUntil > 0 && state.time <= state.stopUntil) || (target.stopUntil > 0 && state.time <= target.stopUntil)
      const targetState = target.hp === 0 ? 'dead' : state.time < target.stunUntil ? 'stunned' : 'idle'
      const active = !!state.attackShapes?.length
      const phase = hitstop ? '타격 정지' : clock < start ? '준비' : targetState === 'dead' ? '사망' :
        targetState === 'stunned' ? '피격·밀려남' : active ? '발동' : state.time < state.readyAt ? '회복' : '대기'
      return { time: state.time, attackerX: state.x, targetX: target.x, attackerTime: clock, targetTime: target.age ?? 0,
        frame: frameAt(clock, times), hp: target.hp, cooldown: Math.max(0, state.readyAt - state.time), active,
        targetState, phase, next: targetState === 'dead' ? '사망 유지' : targetState === 'stunned' ? `${target.stunUntil - state.time}ms 후 행동 가능` :
          active ? '공격 판정 중' : state.time < state.readyAt ? '다시 시전할 수 있을 때까지 대기' : '다시 시전 가능',
        hitstop, targetCanAct: targetState === 'idle' && state.time >= target.stopUntil,
        hitbox: worldBox(skill.hitbox, state.x, facing), hurtbox: worldBox(scene.hurtbox, target.x),
        attackShapes: state.attackShapes, hurtShapes: state.hurtShapes, ...(c.warn && { warnShapes: warnShapes(state, lane, skill, times, activeRules.view) }), targetClock: target.clock, shots: state.shots, targetStatus: target.status }
    })
    return { samples, hitAt, wallAt, total: length, events: contacts, contacts, frameEntries: final.frameEntries }
  }
  let ax = scene.attackerX, tx = scene.targetX, at = 0, tt = 0, hp = scene.targetHp
  let hitAt: number | null = null, wallAt: number | null = null, knockOrigin = tx, contactClock = 0
  const samples: CombatSample[] = [], events: CombatReplayData['events'] = [{ time: 0, label: '준비' }]
  const bodyHalf = Math.max(2, scene.hurtbox.width / 2)
  const clampMove = (from: number, to: number, half: number): number => {
    let result = Math.max(half, Math.min(scene.wallX - half, to))
    if (!obstacle) return result
    // A prop only blocks this lane when its collision rectangle intersects its ground body.
    if (obstacle.y >= COMBAT_FLOOR + 4 || obstacle.y + obstacle.height <= COMBAT_FLOOR - 4) return result
    if (from + half <= obstacle.x && result + half > obstacle.x) result = obstacle.x - half
    if (from - half >= obstacle.x + obstacle.width && result - half < obstacle.x + obstacle.width) result = obstacle.x + obstacle.width + half
    return result
  }
  let previousPhase = ''
  for (let t = 0; t <= total; t++) {
    const elapsed = hitAt === null ? -1 : t - hitAt
    const stopped = elapsed >= 0 && elapsed < skill.staging.hitstop
    const aStopped = stopped && c.hitstopTarget !== 'target'
    const tStopped = stopped && c.hitstopTarget !== 'attacker'
    if (t > 0 && !aStopped) at++
    if (t > 0 && !tStopped) tt++
    const dashT = Math.max(0, Math.min(c.dashMs, at - start))
    const wanted = scene.attackerX + facing * c.dashDistance * dashT / c.dashMs
    ax = clampMove(ax, wanted, 7)
    const frame = frameAt(at, times)
    const active = at < motionEnd && frame >= skill.activeStart && frame <= skill.activeEnd
    const hitbox = worldBox(skill.hitbox, ax, facing)
    let hurtbox = worldBox(scene.hurtbox, tx)
    if (active && hitAt === null && hp > 0 && overlaps(hitbox, hurtbox)) {
      hitAt = t; knockOrigin = tx; contactClock = tt; hp = Math.max(0, hp - itemDamage(skill.damage, rules?.itemDamage))
      events.push({ time: t, label: hp === 0 ? '접촉 · 사망' : '접촉 · 피해' })
    }
    const reactionTime = hitAt === null ? 0 : tt - contactClock
    if (hitAt !== null) {
      const p = Math.min(1, reactionTime / c.knockMs)
      const eased = c.knockEase === 'out' ? 1 - (1 - p) ** 3 : p
      const distance = skill.staging.knockback * (1 - scene.resistance / 100) * facing * (c.knockDirection === 'away' ? 1 : -1)
      const next = knockOrigin + distance * eased
      const moved = clampMove(tx, next, bodyHalf)
      if (Math.abs(moved - next) > 0.01 && wallAt === null) { wallAt = t; events.push({ time: t, label: '벽/소품 정지' }) }
      tx = moved
      hurtbox = worldBox(scene.hurtbox, tx)
    }
    const targetState = hp === 0 ? 'dead' : hitAt !== null && reactionTime < c.stunMs ? 'stunned' : 'idle'
    const phase = stopped ? '타격 정지' : at < start ? '준비' : targetState === 'dead' ? '사망' : targetState === 'stunned' ? '피격·밀려남' : at < start + c.dashMs ? '돌진·발동' : at < motionEnd + c.recoveryMs ? '회복' : '대기'
    const next = targetState === 'dead' ? '사망 유지 · 대기로 돌아가지 않음' : targetState === 'stunned' ? `${Math.max(0, c.stunMs - reactionTime)}ms 후 행동 가능` : active ? '공격 영역이 닿으면 한 번 맞음' : at < start ? '돌진 시작, 공격 영역 켜짐' : '다음 실행은 새 시전으로 시작'
    if (phase !== previousPhase) { events.push({ time: t, label: phase }); previousPhase = phase }
    if (t % 8 === 0 || t === hitAt || t === wallAt || t === total) samples.push({ time: t, attackerX: ax, targetX: tx, attackerTime: at, targetTime: reactionTime, frame, hp,
      cooldown: Math.max(0, skill.cooldownMs - t), active, targetState, phase, next, hitstop: stopped, targetCanAct: targetState === 'idle' && !tStopped, hitbox, hurtbox })
  }
  return { samples, hitAt, wallAt, total, events: events.filter((e, i, all) => !all.slice(0, i).some((p) => p.time === e.time && p.label === e.label)) }
}
export function combatSample(replay: CombatReplayData, time: number): CombatSample {
  // Hit/wall samples are inserted between the normal 8ms samples.
  let low = 0, high = replay.samples.length - 1
  while (low < high) { const mid = Math.ceil((low + high) / 2); if (replay.samples[mid].time <= time) low = mid; else high = mid - 1 }
  return replay.samples[low]
}

export interface TargetExpectation {
  hpAfter?: number; damageTaken?: number; hitCount?: number; blockCount?: number
  endX?: number; endY?: number; unchangedPosition?: boolean
}
interface EventExpectation {
  kind: CombatEvent['kind']; targetId?: string; group?: number; frame?: number; motionId?: string; count: number
}
export interface Expectation {
  targets?: Record<string, TargetExpectation>
  events?: EventExpectation[]
  wall?: { targetId: string; edgeX?: number; edgeY?: number }
}
export interface SkillCase {
  id: string; name: string; view: CombatView; targetAsset: string; scene: ArenaScene; expect: Expectation
}
export interface CaseActual {
  x: number; y: number; targets: (ArenaPoint & { id: string; hp: number; hits: number })[]; events: CombatEvent[]
}
export interface UnavailableCase { id: string; name: string; view: CombatView; reason: string }

export interface SkillChecksFile {
  version: 1; cases: SkillCase[]; unavailable?: UnavailableCase[]; skillSha256?: string; createdAt?: string
}
export interface SkillChecksAdoptCommand {
  kind: 'adopt'
  caseId: string
  skillSha256: string
  proposedAt?: string
}
export type CombatPrepareResult = { ok: false; message: string } | {
  ok: true; saved: boolean; cases: SkillCase[]; unavailable: UnavailableCase[]; fingerprint: string
  placementOutdated: boolean; createdAt?: string; skillSha256: string
}
export interface CombatProgressEvent {
  gameId: string; requestId: string; done: number; total: number; check: CombatCheck
}
export interface CombatRunInput {
  bundle: import('./playAssets').PlayBundle
  scene: CombatScene
  target: string
  requestId?: string
  /** G5: where to run. 'workbench' (default) is the temporary test project; 'game' runs the game's own combat scene through addons/workbench_play. */
  venue?: 'workbench' | 'game'
}
export interface CombatCheck {
  name: string; passed: boolean; detail: string
  scope?: 'skill' | 'common'; caseId?: string; skillId?: string; view?: CombatView
  status?: 'not-applicable'; expected?: unknown; actual?: unknown; expectedPassed?: boolean; parity?: boolean
  appActual?: CaseActual; godotActual?: CaseActual; differenceIndex?: number
  inputPath?: string; logPath?: string
}
export type CombatRunResult = { ok: false; message: string; cancelled?: boolean } | { ok: true; dir: string; passed: boolean; checks: CombatCheck[]; fingerprint?: string; outdated?: boolean; changed?: string[] }

export function combatSceneProblems(value: unknown): string[] {
  if (!isRecord(value)) return ['장면 설정이 없습니다.']
  const s = value
  const errors: string[] = []
  if (s.arena !== undefined) errors.push(...arenaProblems(s.arena))
  for (const [key, min, max] of [['attackerX', 8, 312], ['targetX', 8, 312], ['wallX', 16, 312], ['propX', 8, 312], ['targetHp', 1, 9999], ['resistance', 0, 100]] as const) {
    const n = s[key]
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) errors.push(`${key}: ${min}–${max} 정수여야 합니다`)
  }
  for (const key of ['map', 'prop']) if (s[key] !== null && (typeof s[key] !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(s[key] as string))) errors.push(`${key}: 등록 에셋 이름이 아닙니다`)
  const box = s.hurtbox
  if (!isRecord(box)) return [...errors, '피격 영역이 없습니다.']
  const b = box
  for (const key of ['x', 'y', 'width', 'height']) {
    const n = b[key], min = key === 'width' || key === 'height' ? 1 : -MAX_BOX
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > MAX_BOX) errors.push(`hurtbox.${key}: ${min}–${MAX_BOX} 정수여야 합니다`)
  }
  const reactions = s.reactions
  if (!isRecord(reactions)) return [...errors, '피격 동작 연결 정보가 없습니다.']
  for (const key of ['light', 'heavy', 'down', 'death']) {
    const name = reactions[key]
    if (name !== null && (typeof name !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(name))) errors.push(`reactions.${key}: 동작 이름이 아닙니다`)
  }
  if (typeof s.wallX === 'number' && typeof s.attackerX === 'number' && s.attackerX + 7 > s.wallX) errors.push('공격자는 벽 안쪽에서 시작해야 합니다.')
  if (typeof s.wallX === 'number' && typeof s.targetX === 'number' && typeof b.width === 'number' && s.targetX + b.width / 2 > s.wallX) errors.push('피격자는 벽 안쪽에서 시작해야 합니다.')
  if (typeof s.targetX === 'number' && typeof b.width === 'number' && s.targetX < Math.max(2, b.width / 2)) errors.push('피격자는 왼쪽 벽 안쪽에서 시작해야 합니다.')
  return errors
}
