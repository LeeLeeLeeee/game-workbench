import type { CombatBox } from '../../shared/combat'
import { DEFAULT_COMBAT, type CombatView } from '../../shared/combat'
import { cutAt, cutStarts, hitFramePatch } from '../../shared/skillStage'
import { MIN_HIT_MS, TOP_HURTBOX } from '../../shared/play/types'
import { deliveryOf, type Delivery } from '../../shared/arena'
import { attackBoxes, skillEffectReferences, type AnchorKey, type AttackBox, type SkillFile } from '../../shared/playAssets'

// 스킬 화면 S1·S2·S3: 공격 방식 말, 한 줄 요약, 프레임별 공격 범위 편집, 프레임 미터의 계산 (설명용, 판정 계산은 shared/combat).

export const DELIVERY_WORDS: Record<Delivery['kind'], { name: string; hint: string; layout: string }> = {
  melee: { name: '직접 때림', hint: '그 프레임 공격 범위에 닿으면 맞음', layout: '앞발 안쪽에 피격자 한 명, 끝 바로 바깥에 한 명' },
  dash: { name: '돌진해서 때림', hint: '몸이 앞으로 움직이며 닿으면 맞음', layout: '돌진 끝 안쪽에 피격자 한 명, 바로 바깥에 한 명' },
  projectile: { name: '날려서 맞힘', hint: '투사체가 날아가 닿으면 맞음', layout: '날아가는 길 중간에 벽, 그 뒤에 피격자' },
  area: { name: '바닥에 깔림', hint: '정한 자리에 범위가 남아 여러 번 맞힘', layout: '범위 안과 밖에 피격자 한 명씩' }
}
export const DELIVERY_KINDS = Object.keys(DELIVERY_WORDS) as Delivery['kind'][]

/** Default side-view hurt box (the contract's compatibility value) when the target motion has none. */
export const DEFAULT_HURTBOX: CombatBox = { x: -12, y: -30, width: 24, height: 30 }
/** The hurt box the game uses when a motion has none: body height from the side, a footprint at the feet from above. */
export const defaultHurtbox = (view: CombatView = 'side'): CombatBox => ({ ...(view === 'top' ? TOP_HURTBOX : DEFAULT_HURTBOX) })

/**
 * A target's hurt box in the attacker's frame, the target standing `distance` px straight ahead and facing back.
 * From the side only x turns round; from above the box turns half a circle, so y turns round too (as the game places it).
 */
export function facingBack(box: CombatBox, distance: number, view: CombatView = 'side'): CombatBox {
  if (view === 'top' && box.turn === false) return { ...box, x: distance + box.x }
  return { x: distance - box.x - box.width, y: view === 'top' ? -box.y - box.height : box.y, width: box.width, height: box.height }
}

/** The skill's way of attacking (v1 too, as the checks read it: deliveryOf), or null only when the file never named one. */
export function wayOf(skill: SkillFile): Delivery['kind'] | null {
  return deliveryOf(skill)?.kind ?? null
}

/** v1 투사체·장판의 반복 타격(maxHits > 1)은 고정 시간표로 옮기면 늦게 들어온 대상의 결과가 달라져 새 형식으로 옮길 수 없다(계약 1절). */
export function legacyRepeat(skill: SkillFile): boolean {
  const delivery = deliveryOf(skill)
  return skill.version === 1 && (delivery?.kind === 'area' || delivery?.kind === 'projectile') && delivery.maxHits > 1
}

export const ms = (durations: readonly number[], from: number, to: number): number => durations.slice(from, to).reduce((a, b) => a + b, 0)
/** Game frames at 60 per second. */
export const gameFrames = (value: number): number => Math.round(value * 60 / 1000)
const seconds = (value: number): string => (value / 1000).toFixed(2)

/** Farthest forward edge of every attack box. */
export function reachOf(skill: SkillFile): number {
  const boxes = attackBoxes(skill)
  return boxes.length ? Math.max(...boxes.map((b) => b.box.x + b.box.width)) : 0
}

export interface Timing { prep: number; active: number; recovery: number; motion: number; readyMiss: number; readyHit: number }
/** 준비·판정·회복 (ms) and the real next-cast time with and without the attacker's hit-stop. */
export function timingOf(skill: SkillFile, durations: readonly number[]): Timing {
  const motion = ms(durations, 0, durations.length)
  const prep = ms(durations, 0, skill.activeStart)
  const active = ms(durations, skill.activeStart, skill.activeEnd + 1)
  const recover = (skill.combat ?? DEFAULT_COMBAT).recoveryMs
  const stop = (skill.combat ?? DEFAULT_COMBAT).hitstopTarget === 'target' ? 0 : skill.staging.hitstop
  return { prep, active, recovery: motion - prep - active, motion,
    readyMiss: Math.max(skill.cooldownMs, motion + recover), readyHit: Math.max(skill.cooldownMs, motion + stop + recover) }
}

export function skillEffectsSummary(skill: SkillFile, nameOf: (id: string) => string | undefined): string {
  const names = skillEffectReferences(skill).map((id) => nameOf(id) ?? `${id} (파일 없음)`)
  return [`${names.length}개`, names.join(', ')].filter(Boolean).join(' · ')
}

/** 제목 아래 한 줄. */
export function summaryLine(skill: SkillFile, durations: readonly number[] | null, nameOf: (id: string) => string | undefined): string {
  const way = wayOf(skill)
  const parts = [way ? DELIVERY_WORDS[way].name : '공격 방식 미정', `판정 ${skill.activeStart + 1}~${skill.activeEnd + 1}번`, `대표 컷 ${skill.hitFrame + 1}`]
  if (way !== 'projectile' && way !== 'area') parts.push(`닿는 거리 ${reachOf(skill)}px`)
  parts.push(`피해 ${skill.damage}`)
  if (durations) {
    const t = timingOf(skill, durations)
    parts.push(`다음 공격까지 ${t.readyMiss === t.readyHit ? seconds(t.readyHit) : `${seconds(t.readyMiss)}~${seconds(t.readyHit)}`}초`)
  }
  parts.push(`이펙트 ${skillEffectsSummary(skill, nameOf)}`)
  return parts.join(' · ')
}

/** Why the next cast waits longer than the written cooldown, in words. */
export function readyReason(skill: SkillFile, durations: readonly number[], hit: boolean): string {
  const t = timingOf(skill, durations)
  const ready = hit ? t.readyHit : t.readyMiss
  if (ready === skill.cooldownMs) return '적은 재사용 시간 그대로'
  const stop = hit ? ready - t.motion - (skill.combat ?? DEFAULT_COMBAT).recoveryMs : 0
  return `적은 값 ${seconds(skill.cooldownMs)}초보다 동작 ${seconds(t.motion)}${stop ? ` + 정지 ${seconds(stop)}` : ''} + 회복 ${seconds((skill.combat ?? DEFAULT_COMBAT).recoveryMs)}이 더 김`
}

// ── 공격 범위 편집 (S2) ─────────────────────────────

/** Boxes the editor works on: v1's single box becomes one group-1 box over the active frames (not written until edited). */
export function editableBoxes(skill: SkillFile): AttackBox[] {
  return attackBoxes(skill).map((b) => ({ ...b, box: { ...b.box } }))
}
export const isActive = (skill: SkillFile, frame: number): boolean => frame >= skill.activeStart && frame <= skill.activeEnd
export const boxesAt = (skill: SkillFile, frame: number, boxes = editableBoxes(skill)): AttackBox[] => isActive(skill, frame) ? boxes.filter((b) => frame >= b.from && frame <= b.to) : []
export function nextBoxId(boxes: readonly { id: string }[], stem = 'box'): string {
  for (let n = boxes.length + 1; ; n++) if (!boxes.some((b) => b.id === `${stem}-${n}`)) return `${stem}-${n}`
}

/** The cuts `from`~`to` of a box, no longer than it hits now; null when it is over before them. */
export function boxPart(b: AttackBox, from: number, to: number, cuts: readonly number[]): AttackBox | null {
  if (from > to) return null
  if (b.hitMs === undefined) return { ...b, from, to }
  const { hitMs, ...whole } = b, starts = cutStarts(cuts), end = starts[b.from] + hitMs
  if (starts[from] >= end) return null
  return end >= starts[to + 1] ? { ...whole, from, to } : { ...whole, from, to: cutAt(cuts, end - 1), hitMs: Math.max(MIN_HIT_MS, end - starts[from]) }
}

/** Splits `id` so `frame` gets its own copy (same group): 4~5번 → 4번 + 5번. */
export function splitBox(boxes: readonly AttackBox[], id: string, frame: number, cuts: readonly number[]): AttackBox[] {
  const index = boxes.findIndex((b) => b.id === id)
  const b = boxes[index]
  if (!b || b.from === b.to || frame < b.from || frame > b.to) return [...boxes]
  const parts: AttackBox[] = []
  const used = [...boxes]
  const piece = (from: number, to: number, keep: boolean): void => {
    const part = boxPart(b, from, to, cuts)
    if (!part) return
    const next = { ...part, box: { ...b.box }, id: keep ? b.id : nextBoxId(used) }
    if (!keep) used.push(next)
    parts.push(next)
  }
  piece(b.from, frame - 1, true)
  piece(frame, frame, b.from === frame)
  piece(frame + 1, b.to, false)
  return [...boxes.slice(0, index), ...parts, ...boxes.slice(index + 1)]
}

/** Turning a frame's judgement on or off: only at the ends, so the active span stays one run. Null when not allowed. */
export function toggleActive(skill: SkillFile, frame: number, on: boolean): Pick<SkillFile, 'activeStart' | 'activeEnd'> & ReturnType<typeof hitFramePatch> | null {
  let { activeStart: start, activeEnd: end } = skill
  if (on) {
    if (frame === start - 1) start = frame
    else if (frame === end + 1) end = frame
    else return null
  } else {
    if (start === end) return null
    if (frame === start) start++
    else if (frame === end) end--
    else return null
  }
  return { activeStart: start, activeEnd: end, ...hitFramePatch(skill, Math.min(end, Math.max(start, skill.hitFrame))) }
}

/** Boxes reaching outside the active span: the v2 parser rejects them, so saving waits until they are fixed. */
export function outsideBoxes(skill: SkillFile, boxes = editableBoxes(skill)): AttackBox[] {
  return boxes.filter((b) => b.from < skill.activeStart || b.to > skill.activeEnd)
}

/** The ground point at a frame (keys carry forward; before the first key it is the foot). */
export function groundAt(skill: SkillFile, frame: number): AnchorKey & { set: boolean } {
  let found: AnchorKey | null = null
  for (const key of skill.anchors?.ground ?? []) if (key.frame <= frame) found = key
  return found ? { ...found, set: true } : { frame, x: 0, y: 0, set: false }
}
export function setGround(skill: SkillFile, key: AnchorKey): Record<string, AnchorKey[]> {
  const keys = (skill.anchors?.ground ?? []).filter((k) => k.frame !== key.frame)
  return { ...skill.anchors, ground: [...keys, key].sort((a, b) => a.frame - b.frame) }
}

const overlap = (a: CombatBox, b: CombatBox): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** First attacker frame whose boxes touch a target standing `distance` px ahead (foot to foot), facing back. */
export function firstContact(skill: SkillFile, distance: number, hurt: readonly CombatBox[], boxes = editableBoxes(skill), view: CombatView = 'side'): number | null {
  for (let f = skill.activeStart; f <= skill.activeEnd; f++) {
    for (const b of boxesAt(skill, f, boxes)) {
      if (hurt.some((h) => overlap(b.box, facingBack(h, distance, view)))) return f
    }
  }
  return null
}

/** Where the editor stands the target: inside the reach (about 0.8 of it), at least a little ahead. */
export const insideDistance = (skill: SkillFile): number => Math.max(16, Math.round(reachOf(skill) * 0.8))
