import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { ARENA_H, arenaProblems, blocked, deliveryOf, simulateArena, type ArenaPoint, type ArenaRules, type ArenaScene, type ArenaShape, type ArenaTarget, type CombatEvent } from '../../shared/arena'
import { activeHurtboxes, damageForGroup, feedbackTimeBudget, itemDamage, objectHitGroups, shotStart, singleCast } from '../../shared/arenaCombat'
import { contactPoint, rectangle } from '../../shared/arenaGeometry'
import { DEFAULT_COMBAT, frameAt, type CaseActual, type Expectation, type SkillCase, type SkillChecksFile, type TargetExpectation, type UnavailableCase } from '../../shared/combat'
import { boxActive, castLead, castLength, shotsOf } from '../../shared/play/combatPrimitives'
import { attackBoxes, type SkillFile } from '../../shared/playAssets'

const eventNames: Record<CombatEvent['kind'], string> = { cast: '시전', spawn: '공격 물체 생성', motion: '동작 사건', hit: '명중', block: '방어',
  invincible: '무적', kill: '사망', miss: '빗나감', wall: '벽 접촉', ready: '재사용 가능', cooldown: '재사용 대기', feedback: '연출 조각',
  status: '상태 걸림', 'status-damage': '상태 피해', 'status-end': '상태 끝' }
const targetNames: Record<keyof TargetExpectation, string> = { hpAfter: '남은 HP', damageTaken: '받은 피해', hitCount: '명중 횟수',
  blockCount: '막은 횟수', endX: '끝 가로 위치', endY: '끝 세로 위치', unchangedPosition: '자리 그대로' }
const targetKeys = Object.keys(targetNames)
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const count = (v: unknown): boolean => number(v) && Number.isInteger(v) && v >= 0
const id = (v: unknown): v is string => typeof v === 'string' && /^[\p{L}\p{N}_.-]+$/u.test(v) && v !== '.' && v !== '..'

function validExpect(v: unknown, ids: Set<string>): boolean {
  if (!obj(v) || Object.keys(v).some((k) => !['targets', 'events', 'wall'].includes(k))) return false
  const { targets, events, wall } = v
  if (targets !== undefined && (!obj(targets) || Object.entries(targets).some(([key, e]) =>
    !ids.has(key) || !obj(e) || !Object.keys(e).length || Object.entries(e).some(([k, val]) =>
      !targetKeys.includes(k) || !(k === 'unchangedPosition' ? val === true : k === 'endX' || k === 'endY' ? number(val) : count(val)))))) return false
  if (events !== undefined && (!Array.isArray(events) || events.some((e) =>
    !obj(e) || typeof e.kind !== 'string' || !Object.hasOwn(eventNames, e.kind) || !count(e.count) ||
    (e.targetId !== undefined && (!id(e.targetId) || !ids.has(e.targetId))) ||
    (e.group !== undefined && (!count(e.group) || e.group === 0)) || (e.frame !== undefined && !count(e.frame)) ||
    (e.motionId !== undefined && (e.kind !== 'motion' || !id(e.motionId)))))) return false
  if (wall !== undefined && (!obj(wall) || !id(wall.targetId) || !ids.has(wall.targetId) ||
    (wall.edgeX !== undefined && !number(wall.edgeX)) || (wall.edgeY !== undefined && !number(wall.edgeY)))) return false
  return !!(Object.keys(targets ?? {}).length || (Array.isArray(events) && events.length) || wall)
}

export function readSkillCases(path: string): SkillChecksFile | null {
  if (!existsSync(path)) return null
  if (!lstatSync(path).isFile()) throw new Error('checks.json은 일반 파일이어야 합니다.')
  return parseSkillCases(JSON.parse(readFileSync(path, 'utf8')))
}

export function parseSkillCases(raw: unknown): SkillChecksFile {
  if (!obj(raw) || raw.version !== 1 || !Array.isArray(raw.cases) || !raw.cases.length || raw.cases.length > 100) throw new Error('checks.json의 사례 목록이 올바르지 않습니다.')
  const ids = new Set<string>()
  const cases = raw.cases.map((entry: unknown, i: number): SkillCase => {
    if (!obj(entry) || !id(entry.id) || ids.has(entry.id) || typeof entry.name !== 'string' || !entry.name.trim() ||
      !id(entry.targetAsset) || (entry.view !== 'side' && entry.view !== 'top')) throw new Error(`checks.json 사례 ${i + 1}의 식별자·이름·피격자·시점을 확인하세요.`)
    const problems = arenaProblems(entry.scene)
    if (problems.length) throw new Error(`checks.json ${entry.id} · ${problems.join(' · ')}`)
    const scene = entry.scene as ArenaScene
    if (!validExpect(entry.expect, new Set(scene.targets.map((t) => t.id)))) throw new Error(`checks.json ${entry.id}의 기대값이 올바르지 않습니다.`)
    ids.add(entry.id)
    return { id: entry.id, name: entry.name, view: entry.view, targetAsset: entry.targetAsset, scene, expect: entry.expect as Expectation }
  })
  const { skillSha256, createdAt } = raw
  if (skillSha256 !== undefined && (typeof skillSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(skillSha256))) throw new Error('checks.json의 스킬 해시가 올바르지 않습니다.')
  if (createdAt !== undefined && (typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)))) throw new Error('checks.json의 생성 날짜가 올바르지 않습니다.')
  if (raw.unavailable !== undefined && (!Array.isArray(raw.unavailable) || raw.unavailable.length + cases.length > 100)) throw new Error('checks.json의 적용 불가 목록이 올바르지 않습니다.')
  const unavailable = (raw.unavailable as unknown[] | undefined)?.map((entry): UnavailableCase => {
    if (!obj(entry) || !id(entry.id) || ids.has(entry.id) || typeof entry.name !== 'string' || !entry.name.trim() ||
      typeof entry.reason !== 'string' || !entry.reason.trim() || (entry.view !== 'side' && entry.view !== 'top')) throw new Error('checks.json의 적용 불가 사례가 올바르지 않습니다.')
    ids.add(entry.id)
    return { id: entry.id, name: entry.name, view: entry.view, reason: entry.reason }
  })
  return { version: 1, cases, unavailable, skillSha256, createdAt }
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.15

export function checkExpectation(expect: Expectation, scene: ArenaScene, actual: CaseActual): string[] {
  const problems: string[] = []
  const events = actual.events
  for (const [id, values] of Object.entries(expect.targets ?? {})) {
    const start = scene.targets.find((t) => t.id === id)!, end = actual.targets.find((t) => t.id === id)
    if (!end) { problems.push(`${id} 대상 없음`); continue }
    const facts = { hpAfter: end.hp, damageTaken: start.hp - end.hp, hitCount: events.filter((e) => e.kind === 'hit' && e.targetId === id).length,
      blockCount: events.filter((e) => e.kind === 'block' && e.targetId === id).length, endX: end.x, endY: end.y,
      unchangedPosition: near(start.x, end.x) && near(start.y, end.y) }
    for (const key of Object.keys(values) as (keyof TargetExpectation)[]) {
      const wanted = values[key], value = facts[key]
      if (wanted === undefined) continue
      if ((key === 'endX' || key === 'endY') && typeof wanted === 'number' && typeof value === 'number' ? near(wanted, value) : wanted === value) continue
      problems.push(key === 'unchangedPosition' ? `${id} 위치가 바뀜` : `${id} ${targetNames[key]} ${value} · 기대 ${wanted}`)
    }
  }
  for (const e of expect.events ?? []) {
    const n = events.filter((a) => a.kind === e.kind && (e.targetId === undefined || e.targetId === a.targetId) &&
      (e.group === undefined || e.group === a.group) && (e.frame === undefined || e.frame === a.animFrame) &&
      (e.motionId === undefined || e.motionId === a.motionId)).length
    if (n !== e.count) problems.push(`${e.targetId ? e.targetId + ' ' : ''}${eventNames[e.kind]} ${n}회 · 기대 ${e.count}회`)
  }
  const wall = expect.wall
  if (wall) {
    const end = actual.targets.find((t) => t.id === wall.targetId)
    if (!end || !events.some((e) => e.kind === 'wall' && e.targetId === wall.targetId) ||
      (wall.edgeX !== undefined && end.x + 8 > wall.edgeX + 0.15) ||
      (wall.edgeY !== undefined && end.y + 8 > wall.edgeY + 0.15)) problems.push(`${wall.targetId} 벽 경계 도달 조건 실패`)
  }
  return problems
}

export function appActual(skill: SkillFile, scene: ArenaScene, durations: number[], rules: ArenaRules): CaseActual {
  const s = simulateArena(skill, skill.combat ?? DEFAULT_COMBAT, scene, durations, rules, true)[0]
  return { x: s.x, y: s.y, targets: s.targets.map(({ id, x, y, hp, hits }) => ({ id, x, y, hp, hits })), events: s.eventsV2 ?? [] }
}

export function compareActual(a: unknown, b: unknown, key = ''): boolean {
  if (typeof a === 'number' && typeof b === 'number' && (key === 'x' || key === 'y')) return near(a, b)
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => compareActual(v, b[i]))
  if (obj(a) && obj(b)) {
    const keys = Object.keys(a).filter((k) => k !== 'label')
    return keys.length === Object.keys(b).filter((k) => k !== 'label').length && keys.every((k) => compareActual(a[k], b[k], k))
  }
  return a === b
}

type TimedShape = { at: number; group: number; shape: ArenaShape }
const sum = (ns: number[]): number => ns.reduce((a, b) => a + b, 0)
const pointAt = (x: number, y: number): ArenaPoint => ({ x, y })

/** Build expectations from unobstructed geometry before either simulator executes the cases. */
export function defaultSkillCases(skill: SkillFile, targetAsset: string, durations: number[], rules: ArenaRules, intent?: string) {
  const d = deliveryOf(skill)!, c = skill.combat ?? DEFAULT_COMBAT, { view } = rules
  const direct = d.kind === 'melee' || d.kind === 'dash'
  // How often it hits is not known ahead: the target is pushed between two hits.
  const legacyMulti = !direct && skill.version === 1 && d.maxHits > 1, many = legacyMulti || shotsOf(skill).count > 1
  const misses = d.kind === 'dash' && !attackBoxes(skill).length ? 0 : 1 // A roll has nobody to miss.
  const preferredY = view === 'side' ? rules.floorY : ARENA_H / 2
  const attacker = { x: 110, y: preferredY }, aim = { x: 155, y: preferredY }
  const facing = { x: 1, y: 0 }, targetFacing = { x: -1, y: 0 }
  const { count, gapMs } = shotsOf(skill), lead = castLead(skill)
  const start = lead + sum(durations.slice(0, skill.activeStart))
  const end = lead + sum(durations.slice(0, skill.activeEnd + 1))
  const groupsForTiming = direct ? new Set(attackBoxes(skill).map(({ group }) => group)).size : skill.version === 2 ? skill.hits?.length ?? 1 : 1
  const recovery = lead + castLength(skill, durations) + c.recoveryMs + skill.staging.hitstop * groupsForTiming
  const feedbackTime = feedbackTimeBudget(skill, groupsForTiming * count)
  const scene: ArenaScene = { attacker, aim, targets: [], obstacles: [], inputs: singleCast(aim),
    durationMs: Math.min(15000, Math.max(500, recovery + c.knockMs + c.stunMs + feedbackTime + 1, skill.cooldownMs + 1,
      start + (direct ? end - start + skill.staging.hitstop + 1 : (count - 1) * gapMs + d.lifetimeMs + feedbackTime + 1))) }
  const boxes: TimedShape[] = []
  if (direct) {
    const definitions = attackBoxes(skill)
    for (let t = start; t < end; t++) {
      const frame = frameAt(t - lead, durations)
      const distance = d.kind === 'dash' ? c.dashDistance * Math.min(1, (t - start) / c.dashMs) : 0
      const origin = pointAt(Math.min(314, attacker.x + distance), attacker.y)
      for (const entry of definitions) {
        if (!boxActive(entry, frame, t - lead, durations)) continue
        const { box, group } = entry
        boxes.push({ at: t, group, shape: rectangle(skill.version === 1 && view === 'top' ? { ...box, y: -box.height / 2 } : box, origin, facing, view) })
      }
    }
  } else for (let i = 0; i < count; i++) {
    const at = start + i * gapMs, { at: origin, way: f } = shotStart({ aim, facing }, attacker, skill, view, frameAt(at - lead, durations), i)
    for (let age = 0; age < d.lifetimeMs; age++) {
      const x = origin.x + (d.kind === 'area' ? 0 : f.x * d.speed * age / 1000)
      const y = origin.y + (d.kind === 'area' ? 0 : f.y * d.speed * age / 1000)
      if (d.kind === 'projectile' && blocked(x, y, d.radius, [])) break
      for (const group of objectHitGroups(skill, age, d.lifetimeMs)) boxes.push({ at: at + age, group, shape: { kind: 'circle', x, y, radius: d.radius } })
    }
  }
  const cases: SkillCase[] = [], unavailable: UnavailableCase[] = []
  const skip = (id: string, name: string, reason: string) => unavailable.push({ id, name, reason, view })
  const add = (id: string, name: string, boundary: ArenaScene, expect: Expectation): void => {
    const problems = arenaProblems(boundary)
    if (problems.length) { skip(id, name, problems.join(' · ')); return }
    cases.push({ id, name, view, targetAsset, scene: boundary, expect })
  }
  const damageFor = (group: number): number => itemDamage(damageForGroup(skill, group), rules.itemDamage)
  const groups = [...new Set(boxes.map((entry) => entry.group))]
  const maxDamage = legacyMulti ? damageFor(1) * d.maxHits : sum(groups.map(damageFor)) * count
  const burns = rules.status ? rules.status.damagePerSecond * Math.ceil(scene.durationMs / 1000) : 0
  const hp = Math.max(60, maxDamage + burns + 1)
  const target = ({ x, y }: ArenaPoint): ArenaTarget => ({ x, y, id: 'A', hp, resistance: 0, defense: 'normal', blockPercent: 0, invincibleMs: 0, facing: targetFacing })
  const hurtAt = (at: number) => activeHurtboxes({ ...target(pointAt(0, 0)), clock: at, hits: 0, lastHit: -1, stunUntil: 0, stopUntil: 0, vx: 0, vy: 0 }, rules)
  const hit = (entry: TimedShape, p: ArenaPoint) => hurtAt(entry.at).some(({ box }) => !!contactPoint(entry.shape, rectangle(box, p, targetFacing, view)))
  const candidates = [...Array(298)].map((_, i) => pointAt(12 + i, preferredY))
  // Test the first active shape first, and allow top-view assets with lateral offsets.
  if (view === 'top') for (let dy = 4; dy < 96; dy += 4) {
    for (const sign of [-1, 1]) for (let x = 12; x <= 309; x += 3) candidates.push(pointAt(x, preferredY + sign * dy))
  }
  let inside: ArenaPoint | undefined
  let first: TimedShape | undefined
  for (const entry of boxes) {
    inside = candidates.find((p) => Math.abs(p.x - attacker.x) >= 14 && hit(entry, p))
    if (inside) { first = entry; break }
  }
  if (inside && first) {
    const groups = [...new Set(boxes.filter((entry) => hit(entry, inside!)).map((entry) => entry.group))]
    const expected: Expectation = many ? { events: [{ kind: 'miss', count: 0 }] } :
      { events: [{ kind: 'hit', targetId: 'A', group: first.group, count: 1 }] }
    if (!many && groups.length === 1) {
      expected.targets = { A: { ...(!burns && { damageTaken: damageFor(first.group) }), hitCount: 1 } }
    }
    add('inside', '앞발 안', { ...scene, targets: [target(inside)] }, expected)
  } else skip('inside', '앞발 안', '장면 안에서 대상의 맞는 상자와 겹치는 첫 배치를 찾을 수 없습니다.')

  const extent = (shape: ArenaShape): [number, number, number, number] => shape.kind === 'circle'
    ? [shape.x - shape.radius, shape.x + shape.radius, shape.y - shape.radius, shape.y + shape.radius]
    : [Math.min(...shape.corners.map((p) => p.x)), Math.max(...shape.corners.map((p) => p.x)), Math.min(...shape.corners.map((p) => p.y)), Math.max(...shape.corners.map((p) => p.y))]
  const boundaries = boxes.map(({ at, shape }) => ({ at, extent: extent(shape) }))
  const left = boundaries.reduce((min, b) => Math.min(min, b.extent[0]), attacker.x)
  const right = boundaries.reduce((max, b) => Math.max(max, b.extent[1]), attacker.x)
  const hurtExtents = [...new Set(boxes.map((entry) => entry.at))].flatMap((at) => hurtAt(at))
    .map(({ box }) => extent(rectangle(box, pointAt(0, 0), targetFacing, view)))
  const hLeft = hurtExtents.reduce((min, b) => Math.min(min, b[0]), 0)
  const hRight = hurtExtents.reduce((max, b) => Math.max(max, b[1]), 0)
  const outside = [Math.ceil(right - hLeft + 1), Math.floor(left - hRight - 1)].find((x) => x >= 8 && x <= 312 && Math.abs(x - attacker.x) >= 14)
  if (outside !== undefined) add('outside', '끝 밖', { ...scene, targets: [target(pointAt(outside, preferredY))] },
    { targets: { A: { damageTaken: 0, hitCount: 0, unchangedPosition: true } }, events: [{ kind: 'miss', count: misses }] })
  else skip('outside', '끝 밖', '장면 경계 안에 1px 여유를 둔 위치가 없습니다.')

  if (d.kind === 'projectile') {
    const x = attacker.x + Math.max(12, d.radius + 4), far = Math.max(x + 24, inside?.x ?? 0)
    if (right > far && far < 312 && boxes[0]?.shape.kind === 'circle' && boxes[0].shape.x + d.radius <= x && boxes.some((b) => hit(b, pointAt(far, preferredY)))) {
      add('wall', '벽 앞', { ...scene, targets: [target(pointAt(far, preferredY))], obstacles: [{ x, y: 0, width: 5, height: ARENA_H, kind: 'terrain' }] },
        { targets: { A: { damageTaken: 0, unchangedPosition: true } }, ...(many ? {} : { events: [{ kind: 'wall' as const, count: 1 }] }) })
    } else skip('wall', '벽 앞', '투사체 원점과 도달 가능한 대상 사이에 벽을 배치할 공간이 없습니다.')
  } else if (inside && inside.x >= attacker.x + 14 && inside.x <= 304 && c.knockDirection === 'away' && skill.staging.knockback > 2 && c.knockMs) {
    const wallX = inside.x + 9
    const events: Expectation['events'] = many ? [{ kind: 'miss', count: 0 }] :
      [{ kind: 'hit', targetId: 'A', group: first!.group, count: 1 }]
    add('wall', '벽 앞', { ...scene, targets: [target(inside)], obstacles: [{ x: wallX, y: 0, width: 7, height: ARENA_H, kind: 'terrain' }] },
      { wall: { targetId: 'A', edgeX: wallX }, events })
  } else skip('wall', '벽 앞', '맞는 위치 뒤에 벽을 두고 밀림을 확인할 수 없습니다.')
  add('empty', '빈 바닥', scene, { events: [{ kind: 'hit', count: 0 }, { kind: 'block', count: 0 }, { kind: 'invincible', count: 0 }, { kind: 'miss', count: misses }] })
  if (intent !== undefined) {
    const namedFrame = intent.match(/(\d+)\s*(?:번|프레임)/)
    const expectedFrame = namedFrame ? Number(namedFrame[1]) - 1 : skill.hitFrame
    const before = sum(durations.slice(0, Math.max(0, expectedFrame)))
    const early = direct && expectedFrame > 0 && expectedFrame < durations.length
      ? boxes.filter((box) => box.at < before).map((box) => candidates.find((p) => Math.abs(p.x - attacker.x) >= 14 &&
        hit(box, p) && !boxes.some((other) => other.at >= before && hit(other, p)))).find((p) => p !== undefined) : undefined
    if (early) {
      add('early-overlap', `${expectedFrame + 1}번 전에만 공격과 겹침`, { ...scene, targets: [target(early)] },
        { targets: { A: { hitCount: 0, damageTaken: 0 } } })
    } else skip('early-overlap', '너무 이른 명중', '기대한 프레임 전에만 겹치는 배치를 찾을 수 없습니다.')

    const byTime = new Map<string, TimedShape[]>()
    if (direct && attackBoxes(skill).length > 1) for (const box of boxes) {
      const key = `${box.at}:${box.group}`
      const at = byTime.get(key) ?? []
      at.push(box)
      byTime.set(key, at)
    }
    const shared = [...byTime.values()].filter((at) => at.length > 1).map((at) => candidates.find((p) =>
      Math.abs(p.x - attacker.x) >= 14 && at.filter((box) => hit(box, p)).length > 1)).find((p) => p !== undefined)
    if (shared) add('shared-overlap', '공격 상자 두 개에 함께 겹침', { ...scene, targets: [target(shared)] }, { targets: { A: { hitCount: 1 } } })
    else skip('shared-overlap', '겹친 상자에서 피해 두 번', '같은 프레임에 대상과 겹치는 공격 상자 두 개를 찾을 수 없습니다.')

    const reach = direct ? candidates.find((p) => p.x > Math.max(attacker.x + 30, right + 4) && p.x < attacker.x + 145 &&
      p.y === preferredY && !boxes.some((box) => hit(box, p)) && hurtAt(start).some(({ box }) =>
        !!contactPoint({ kind: 'circle', x: p.x, y: attacker.y, radius: 8 }, rectangle(box, p, targetFacing, view)))) : undefined
    if (reach) add('projectile-only', '직접 공격 밖 · 투사체는 닿는 자리', { ...scene, targets: [target(reach)] },
      { targets: { A: { hitCount: 0, damageTaken: 0 } } })
    else skip('projectile-only', '잘못된 공격 방식', '직접 공격은 빗나가고 투사체만 닿는 배치를 찾을 수 없습니다.')
  }
  return { cases, unavailable }
}
