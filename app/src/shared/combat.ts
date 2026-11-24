import type { SkillFile } from './playAssets'
import { arenaProblems, deliveryOf, deliveryProblems, simulateArena, type ArenaPoint, type ArenaScene, type ArenaRules, type ArenaShape, type CombatEvent, type SkillDelivery } from './arena'
import { arenaRules, feedbackTimeBudget, laneArena } from './arenaCombat'
import { attackBoxes } from './playAssets'

export interface CombatSettings {
  delivery?: SkillDelivery | null
  dashDistance: number
  dashMs: number
  hitstopTarget: 'both' | 'attacker' | 'target'
  stunMs: number
  recoveryMs: number
  knockMs: number
  knockEase: 'linear' | 'out'
  knockDirection: 'away' | 'toward'
  reaction: 'light' | 'heavy' | 'down'
  flashColor: string
  flashStrength: number
}
export const DEFAULT_COMBAT: CombatSettings = {
  dashDistance: 48, dashMs: 180, hitstopTarget: 'both', stunMs: 320, recoveryMs: 180,
  knockMs: 220, knockEase: 'out', knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55
}
export interface CombatBox { x: number; y: number; width: number; height: number }
export type CombatView = 'side' | 'top'
export interface FrameBox { id: string; from: number; to: number; box: CombatBox }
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
  reactions: Record<'light' | 'heavy' | 'down' | 'death', string | null>
}
export const DEFAULT_SCENE: CombatScene = {
  attackerX: 60, targetX: 150, targetHp: 30, resistance: 0,
  hurtbox: { x: -12, y: -30, width: 24, height: 30 }, wallX: 280,
  map: null, prop: null, propX: 230, reactions: { light: null, heavy: null, down: null, death: null }
}
export const COMBAT_WIDTH = 320
export const COMBAT_FLOOR = 146
export function combatPlacementProblems(scene: CombatScene, obstacle: CombatBox | null): string[] {
  if (!obstacle || obstacle.y >= COMBAT_FLOOR + 4 || obstacle.y + obstacle.height <= COMBAT_FLOOR - 4) return []
  const inside = [scene.attackerX, scene.targetX].some((x, i) => {
    const half = i ? Math.max(2, scene.hurtbox.width / 2) : 7
    return x + half > obstacle.x && x - half < obstacle.x + obstacle.width
  })
  return inside ? ['시작 위치가 충돌 프롭 안에 있습니다. 위치를 바꾸세요.'] : []
}
export interface CombatSample {
  time: number; attackerX: number; targetX: number; attackerTime: number; targetTime: number
  frame: number; hp: number; cooldown: number; active: boolean
  targetState: 'idle' | 'stunned' | 'dead'
  phase: string; next: string; hitstop: boolean; targetCanAct: boolean
  hitbox: CombatBox; hurtbox: CombatBox
  attackShapes?: ArenaShape[]; hurtShapes?: ArenaShape[]; targetClock?: number; shots?: import('./arena').ArenaShot[]
}
export interface CombatReplayData {
  samples: CombatSample[]; hitAt: number | null; wallAt: number | null; total: number
  events: { time: number; label: string }[]
  contacts?: CombatEvent[]; frameEntries?: CombatEvent[]
}
export function frameAt(time: number, durations: number[]): number {
  let edge = 0
  for (let i = 0; i < durations.length; i++) { edge += durations[i]; if (time < edge) return i }
  return Math.max(0, durations.length - 1)
}
export function overlaps(a: CombatBox, b: CombatBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}
export function worldBox(box: CombatBox, x: number, direction = 1): CombatBox {
  return { ...box, x: x + (direction > 0 ? box.x : -box.x - box.width), y: COMBAT_FLOOR + box.y }
}
export function combatSettingsProblems(value: unknown, version = 1): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ['combat: 객체여야 합니다']
  const v = value as Record<string, unknown>
  const errors: string[] = []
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
  if (typeof v.flashColor !== 'string' || !/^#[0-9a-f]{6}$/.test(v.flashColor)) errors.push('combat.flashColor: #rrggbb 색이어야 합니다')
  if (version === 2 || v.delivery != null) errors.push(...deliveryProblems(v.delivery, version))
  if (version === 2 && typeof v.delivery === 'object' && v.delivery !== null && 'kind' in v.delivery && v.delivery.kind === 'dash' && v.dashDistance === 0) errors.push('combat.dashDistance: 돌진 거리는 0보다 커야 합니다.')
  return errors
}

/** Single cast on a horizontal lane. 1ms integration prevents a fast dash tunnelling through a narrow hurtbox.
 * Visual preview only; Godot's independent physics probe is run separately. Timers use their own actor clocks.
 */
export function simulateCombat(skill: SkillFile, scene: CombatScene, durations: number[], obstacle: CombatBox | null = null, facing = 1, rules?: ArenaRules): CombatReplayData {
  const c = skill.combat ?? DEFAULT_COMBAT
  const times = durations.length ? durations : [100]
  const start = times.slice(0, skill.activeStart).reduce((a, b) => a + b, 0)
  const motionEnd = times.reduce((a, b) => a + b, 0)
  const total = Math.max(motionEnd + c.recoveryMs + skill.staging.hitstop, skill.cooldownMs, start + c.dashMs + c.stunMs + c.knockMs + 500)
  const delivery = deliveryOf(skill)
  const activeRules = rules ?? (skill.version === 2 ? arenaRules('side', scene) : undefined)
  if (activeRules && delivery) {
    const object = delivery.kind === 'projectile' || delivery.kind === 'area'
    const groups = object ? skill.version === 2 ? skill.hits?.length ?? 1 : 1 : new Set(attackBoxes(skill).map(({ group }) => group)).size
    const base = object ? Math.max(total, start + delivery.lifetimeMs + c.knockMs + c.stunMs + skill.staging.hitstop) :
      total + Math.max(0, groups - 1) * skill.staging.hitstop
    const length = skill.version === 2 ? Math.min(15000, base + feedbackTimeBudget(skill, groups)) : base
    const states = simulateArena(skill, c, laneArena(scene, length + 1, obstacle, facing), times, activeRules, false, true)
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
        attackShapes: state.attackShapes, hurtShapes: state.hurtShapes, targetClock: target.clock, shots: state.shots }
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
      hitAt = t; knockOrigin = tx; contactClock = tt; hp = Math.max(0, hp - skill.damage)
      events.push({ time: t, label: hp === 0 ? '접촉 · 사망' : '접촉 · 피해' })
    }
    const reactionTime = hitAt === null ? 0 : tt - contactClock
    if (hitAt !== null) {
      const p = Math.min(1, reactionTime / c.knockMs)
      const eased = c.knockEase === 'out' ? 1 - (1 - p) ** 3 : p
      const distance = skill.staging.knockback * (1 - scene.resistance / 100) * facing * (c.knockDirection === 'away' ? 1 : -1)
      const next = knockOrigin + distance * eased
      const moved = clampMove(tx, next, bodyHalf)
      if (Math.abs(moved - next) > 0.01 && wallAt === null) { wallAt = t; events.push({ time: t, label: '벽/프롭 정지' }) }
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
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ['장면 설정이 없습니다.']
  const s = value as Record<string, unknown>
  const errors: string[] = []
  if (s.arena !== undefined) errors.push(...arenaProblems(s.arena))
  for (const [key, min, max] of [['attackerX', 8, 312], ['targetX', 8, 312], ['wallX', 16, 312], ['propX', 8, 312], ['targetHp', 1, 9999], ['resistance', 0, 100]] as const) {
    const n = s[key]
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) errors.push(`${key}: ${min}–${max} 정수여야 합니다`)
  }
  for (const key of ['map', 'prop']) if (s[key] !== null && (typeof s[key] !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(s[key] as string))) errors.push(`${key}: 등록 에셋 이름이 아닙니다`)
  const box = s.hurtbox
  if (typeof box !== 'object' || box === null || Array.isArray(box)) return [...errors, '피격 영역이 없습니다.']
  const b = box as Record<string, unknown>
  for (const key of ['x', 'y', 'width', 'height']) {
    const n = b[key], min = key === 'width' || key === 'height' ? 1 : -256
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > 256) errors.push(`hurtbox.${key}: ${min}–256 정수여야 합니다`)
  }
  const reactions = s.reactions
  if (typeof reactions !== 'object' || reactions === null || Array.isArray(reactions)) return [...errors, '피격 동작 연결 정보가 없습니다.']
  for (const key of ['light', 'heavy', 'down', 'death']) {
    const name = (reactions as Record<string, unknown>)[key]
    if (name !== null && (typeof name !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(name))) errors.push(`reactions.${key}: 동작 이름이 아닙니다`)
  }
  if (typeof s.wallX === 'number' && typeof s.attackerX === 'number' && s.attackerX + 7 > s.wallX) errors.push('공격자는 벽 안쪽에서 시작해야 합니다.')
  if (typeof s.wallX === 'number' && typeof s.targetX === 'number' && typeof b.width === 'number' && s.targetX + b.width / 2 > s.wallX) errors.push('피격자는 벽 안쪽에서 시작해야 합니다.')
  if (typeof s.targetX === 'number' && typeof b.width === 'number' && s.targetX < Math.max(2, b.width / 2)) errors.push('피격자는 왼쪽 벽 안쪽에서 시작해야 합니다.')
  return errors
}
