import { COMBAT_FLOOR, DEFAULT_SCENE, simulateCombat, type CombatScene, type CombatView } from '../../shared/combat'
import { deliveryOf, type ArenaRules, type ArenaShape } from '../../shared/arena'
import { arenaRules, laneArena } from '../../shared/arenaCombat'
import type { SkillFile } from '../../shared/playAssets'
import type { FrameBox } from '../../shared/combat'
import type { SkillStatus } from '../../shared/status/status'

// S5 조건 반복표: 공격자와 피격자 사이 거리 × 피격자 HP를 바꿔 가며 앱 판정 계산(simulateCombat)을 한 번씩 돌린다.
// 판정 규칙은 shared/combat·arena를 그대로 쓰고, 여기서는 장면을 만들고 결과를 글자로 줄일 뿐이다.

/** 거리 0~96px, 8px 간격: 공격자 발밑 가운데에서 피격자 발밑 가운데까지. */
export const SWEEP_DISTANCES: readonly number[] = Array.from({ length: 13 }, (_, i) => i * 8)
/** 공격자가 서는 자리. 96px 뒤에도 밀림·투사체가 벽(280)에 닿기 전까지 여유가 있다. */
export const SWEEP_ATTACKER_X = 60

/** 피격자 HP 3단계: 한 번에 죽는 HP, 기본 장면 HP, 맵 시험 HP. */
export function sweepHps(damage: number): number[] {
  const one = Math.max(1, damage)
  return [one, Math.max(DEFAULT_SCENE.targetHp, one + 1), Math.max(60, one + 31)]
}

export type SweepOutcome = 'hit' | 'miss' | 'kill'
export const SWEEP_WORD: Record<SweepOutcome, string> = { hit: '맞음', miss: '빗나감', kill: '죽음' }

export interface SweepCell {
  distance: number
  hp: number
  outcome: SweepOutcome
  /** 맞은 횟수(바닥에 깔림은 여러 번일 수 있음). */
  hits: number
  hpAfter: number
  /** 첫 명중 시각(ms), 빗나가면 null. */
  hitAtMs: number | null
}

/** 반복표 한 칸의 장면: 기본 장면에서 피격자 자리와 HP만 바꾼다. */
export function sweepScene(distance: number, hp: number, base: CombatScene = DEFAULT_SCENE): CombatScene {
  return { ...base, arena: undefined, map: null, prop: null, attackerX: SWEEP_ATTACKER_X, targetX: SWEEP_ATTACKER_X + distance, targetHp: hp }
}

/** Where the game aims (side_fight.gd): a hero a step ahead, an enemy at its target. Without it, far ahead as in the Godot check. */
export type SweepAim = 'hero' | 'enemy'

/** The parts of a target motion the combat run reads (a registered MotionView fits). */
export interface HitTarget { name: string; durations?: number[]; fps: number; sheet: { frameCount: number }; loop?: boolean }

/**
 * The attacker frame of the first hit on a target standing `distance` px ahead, by the app's combat judgement (the same
 * run as the table above): the target's hurt boxes follow its animation and a dash moves the attacker, as in the game.
 * `hurtboxes` overrides the motion's own (an unsaved edit); null = no hit (W8-H1 review P2-2).
 */
export function firstHitFrame(skill: SkillFile, durations: number[], distance: number, view: CombatView, target: HitTarget | null, hurtboxes: FrameBox[] | undefined): number | null {
  return previewCombat(skill, durations, distance, view, target, hurtboxes).contacts?.find((event) => event.kind === 'hit')?.animFrame ?? null
}

function previewCombat(skill: SkillFile, durations: number[], distance: number, view: CombatView, target: HitTarget | null, hurtboxes: FrameBox[] | undefined) {
  const motions = target ? [{ ...target, hurtboxes }] : []
  return simulateCombat(skill, sweepScene(distance, 9999), durations, null, 1, arenaRules(view, DEFAULT_SCENE, { motions }))
}

export type RadiusCircle = Extract<ArenaShape, { kind: 'circle' }>

/** Standing gap, actual judgement, and the circle and contact point relative to the attacker's feet. */
export function radiusPreview(skill: SkillFile, durations: number[], gap: number | null | undefined, view: CombatView, target: HitTarget | null, hurtboxes: FrameBox[] | undefined) {
  const delivery = deliveryOf(skill)
  if (delivery?.kind !== 'area' && delivery?.kind !== 'projectile') return null
  const aim = laneArena(sweepScene(0, 9999), 0).aim
  const distance = gap ?? (delivery.kind === 'area' && !delivery.origin ? aim.x - SWEEP_ATTACKER_X : 16)
  const replay = previewCombat(skill, durations, distance, view, target, hurtboxes)
  const hit = replay.contacts?.find((event) => event.kind === 'hit')
  let shape = hit?.attackShape
  if (!shape) {
    for (const sample of replay.samples) {
      shape = sample.attackShapes?.find((shape) => shape.kind === 'circle')
      if (shape) break
    }
    shape ??= replay.contacts?.find((event) => event.kind === 'wall')?.attackShape
  }
  const circle = shape?.kind === 'circle' ? { ...shape, x: shape.x - SWEEP_ATTACKER_X, y: shape.y - COMBAT_FLOOR } : null
  const contact = hit?.contact ? { x: hit.contact.x - SWEEP_ATTACKER_X, y: hit.contact.y - COMBAT_FLOOR } : null
  return { distance, hit: Boolean(hit), circle, contact, radius: delivery.radius }
}

export function radiusJudgement(radius: number, hit: boolean): string {
  return hit ? `반경 ${radius}px 안의 피격자가 맞음` : `반경 ${radius}px · 이 자리에서는 빗나감`
}

/** 공격 방식이 정해진 스킬만 돌릴 수 있다(방식이 없으면 앱 판정이 옛 계산으로 빠진다). */
export const canSweep = (skill: SkillFile): boolean => skill.version === 2 && deliveryOf(skill) !== null

export function sweepCell(skill: SkillFile, durations: number[], distance: number, hp: number, rules: ArenaRules, aim?: SweepAim): SweepCell {
  const replay = simulateCombat(skill, sweepScene(distance, hp), durations, null, 1, rules, aim && SWEEP_ATTACKER_X + (aim === 'hero' ? 16 : distance))
  const contacts = replay.contacts ?? []
  // 죽음(kill)은 그 명중(hit) 뒤에 따로 기록되므로 명중만 센다.
  const hits = contacts.filter((event) => event.kind === 'hit').length
  const hpAfter = replay.samples.at(-1)?.hp ?? hp
  const outcome: SweepOutcome = replay.hitAt === null && hits === 0 ? 'miss' : hpAfter === 0 ? 'kill' : 'hit'
  return { distance, hp, outcome, hits, hpAfter, hitAtMs: replay.hitAt }
}

/** 피격자 동작(맞는 범위·경직 동작)을 반영한 판정 규칙. target은 등록 캐릭터 보기. */
export function sweepRules(view: CombatView, target: Parameters<typeof arenaRules>[2], status?: SkillStatus): ArenaRules {
  return { ...arenaRules(view, DEFAULT_SCENE, target), ...(status && { status }) }
}

/** 모든 칸의 계산 목록(행 = HP, 열 = 거리). 화면은 이것을 조금씩 나눠 돌려 진행을 보인다. */
export function sweepJobs(skill: SkillFile): { distance: number; hp: number }[] {
  return sweepHps(skill.damage).flatMap((hp) => SWEEP_DISTANCES.map((distance) => ({ distance, hp })))
}

/** 표 아래 한 줄: 맞음과 빗나감의 거리 구간을 가장 높은 HP 줄에서 읽는다. */
export function sweepSummary(cells: readonly SweepCell[]): string {
  const maxHp = Math.max(...cells.map((cell) => cell.hp))
  const row = cells.filter((cell) => cell.hp === maxHp).sort((a, b) => a.distance - b.distance)
  if (!row.length) return '계산한 칸이 없습니다'
  const lastHit = row.findLastIndex((cell) => cell.outcome !== 'miss')
  if (lastHit === -1) return '모든 거리에서 빗나감'

  if (row.slice(0, lastHit).every((cell) => cell.outcome !== 'miss')) {
    const far = row[lastHit].distance
    const next = row[lastHit + 1]
    return next ? `${far}px까지 맞음 · ${next.distance}px부터 빗나감` : `${far}px까지 모두 맞음`
  }

  const hits: string[] = []
  const misses: string[] = []
  let start = row[0].distance
  for (const [i, cell] of row.entries()) {
    const missed = cell.outcome === 'miss'
    const next = row[i + 1]
    if (next && (next.outcome === 'miss') === missed) continue
    const ranges = missed ? misses : hits
    ranges.push(start === cell.distance ? `${start}px` : `${start}~${cell.distance}px`)
    if (next) start = next.distance
  }
  return `${hits.join(', ')}에서 맞음 · ${misses.join(', ')}는 빗나감`
}
