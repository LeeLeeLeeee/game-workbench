import type { CombatBox, CombatSettings } from './combat'
import type { SkillFile } from './playAssets'

export interface Delivery {
  kind: 'melee' | 'projectile' | 'area'
  speed: number; lifetimeMs: number; radius: number; pierce: boolean
  intervalMs: number; maxHits: number
}
export const DEFAULT_DELIVERY: Delivery = { kind: 'projectile', speed: 160, lifetimeMs: 1600, radius: 6, pierce: false, intervalMs: 240, maxHits: 1 }
export interface ArenaTarget { id: string; x: number; y: number; hp: number; resistance: number; defense: 'normal' | 'block' | 'invincible'; blockPercent: number; invincibleMs: number }
export interface ArenaInput { time: number; dx: number; dy: number; fire: boolean; aimX: number; aimY: number }
export interface ArenaScene {
  attacker: { x: number; y: number }; aim: { x: number; y: number }
  targets: ArenaTarget[]; obstacles: (CombatBox & { kind: 'terrain' | 'prop' })[]
  inputs: ArenaInput[]; durationMs: number
}
export const ARENA_W = 320, ARENA_H = 208, ARENA_STEP = 8
export const DEFAULT_ARENA: ArenaScene = {
  attacker: { x: 50, y: 112 }, aim: { x: 210, y: 112 }, durationMs: 4000,
  targets: [
    { id: 'A', x: 205, y: 112, hp: 60, resistance: 0, defense: 'normal', blockPercent: 75, invincibleMs: 1500 },
    { id: 'B', x: 235, y: 94, hp: 60, resistance: 0, defense: 'block', blockPercent: 75, invincibleMs: 1500 },
    { id: 'C', x: 235, y: 138, hp: 60, resistance: 0, defense: 'invincible', blockPercent: 75, invincibleMs: 1500 }
  ], obstacles: [], inputs: [{ time: 0, dx: 0, dy: 0, fire: true, aimX: 210, aimY: 112 }]
}
export interface ArenaVictim extends ArenaTarget { stunUntil: number; stopUntil: number; hits: number; lastHit: number; vx: number; vy: number }
export interface ArenaShot { id: number; kind: Delivery['kind']; x: number; y: number; vx: number; vy: number; born: number; hits: Record<string, { time: number; count: number }> }
export interface ArenaEvent { time: number; label: string; target?: string; damage?: number; x: number; y: number; kind: 'cast' | 'hit' | 'block' | 'invincible' | 'wall' | 'cooldown' }
export interface ArenaState {
  time: number; x: number; y: number; aimX: number; aimY: number; castAt: number; readyAt: number; stopUntil: number
  shots: ArenaShot[]; targets: ArenaVictim[]; events: ArenaEvent[]; serial: number
}
export const deliveryOf = (skill: SkillFile): Delivery => skill.combat?.delivery ?? DEFAULT_DELIVERY
export function createArena(scene: ArenaScene): ArenaState {
  return { time: 0, x: scene.attacker.x, y: scene.attacker.y, aimX: scene.aim.x, aimY: scene.aim.y, castAt: -10000, readyAt: 0, stopUntil: 0,
    shots: [], targets: scene.targets.map((t) => ({ ...t, stunUntil: 0, stopUntil: 0, hits: 0, lastHit: -10000, vx: 0, vy: 0 })), events: [], serial: 0 }
}
export const blocked = (x: number, y: number, radius: number, boxes: CombatBox[]): boolean => x < radius || y < radius || x > ARENA_W - radius || y > ARENA_H - radius || boxes.some((b) => x + radius > b.x && x - radius < b.x + b.width && y + radius > b.y && y - radius < b.y + b.height)
/** Substeps prevent fast movement crossing a thin terrain wall. Sliding is resolved per axis. */
export function moveArena(p: { x: number; y: number }, dx: number, dy: number, radius: number, boxes: CombatBox[]): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2))
  for (let i = 0; i < steps; i++) {
    if (!blocked(p.x + dx / steps, p.y, radius, boxes)) p.x += dx / steps
    if (!blocked(p.x, p.y + dy / steps, radius, boxes)) p.y += dy / steps
  }
}
const unit = (x: number, y: number): [number, number] => { const d = Math.hypot(x, y); return d ? [x / d, y / d] : [1, 0] }
/** Fixed 8ms rules used by the interactive stage and immutable input replay. Each cast owns its own hit ledger. */
export function stepArena(s: ArenaState, scene: ArenaScene, skill: SkillFile, c: CombatSettings, durations: number[], input: ArenaInput): void {
  const d = deliveryOf(skill), dt = ARENA_STEP / 1000
  const start = durations.slice(0, skill.activeStart).reduce((a, b) => a + b, 0)
  const end = durations.slice(0, skill.activeEnd + 1).reduce((a, b) => a + b, 0)
  s.aimX = input.aimX; s.aimY = input.aimY
  if (s.time >= s.stopUntil) {
    const [mx, my] = input.dx || input.dy ? unit(input.dx, input.dy) : [0, 0]
    moveArena(s, mx * 75 * dt, my * 75 * dt, 6, scene.obstacles)
    if (input.fire && s.time >= s.readyAt) {
      s.castAt = s.time; s.readyAt = s.time + Math.max(skill.cooldownMs, durations.reduce((a, b) => a + b, 0) + c.recoveryMs)
      const [ux, uy] = unit(s.aimX - s.x, s.aimY - s.y)
      const x = d.kind === 'area' ? s.aimX : s.x, y = d.kind === 'area' ? s.aimY : s.y
      s.shots.push({ id: ++s.serial, kind: d.kind, x, y, vx: ux * d.speed, vy: uy * d.speed, born: s.time + start, hits: {} })
      s.events.push({ time: s.time, label: '시전', kind: 'cast', x: s.x, y: s.y })
    }
    if (d.kind === 'melee' && s.time >= s.castAt + start && s.time < s.castAt + start + c.dashMs) {
      const [ux, uy] = unit(s.aimX - s.x, s.aimY - s.y)
      moveArena(s, ux * c.dashDistance / c.dashMs * ARENA_STEP, uy * c.dashDistance / c.dashMs * ARENA_STEP, 6, scene.obstacles)
    }
  }
  for (const t of s.targets) {
    if (s.time < t.stopUntil) continue
    moveArena(t, t.vx * dt, t.vy * dt, 8, scene.obstacles)
    const fade = Math.max(0, 1 - ARENA_STEP / c.knockMs * 3)
    t.vx *= fade; t.vy *= fade
  }
  const survivors: ArenaShot[] = []
  for (const shot of s.shots) {
    const age = s.time - shot.born
    if (age < 0) { survivors.push(shot); continue }
    if (age >= (shot.kind === 'melee' ? Math.max(ARENA_STEP, end - start) : d.lifetimeMs)) continue
    if (shot.kind === 'melee') {
      const [ux, uy] = unit(s.aimX - s.x, s.aimY - s.y)
      shot.x = s.x + ux * (skill.hitbox.x + skill.hitbox.width / 2)
      shot.y = s.y + uy * (skill.hitbox.x + skill.hitbox.width / 2)
    }
    if (shot.kind === 'projectile') {
      const distance = Math.hypot(shot.vx * dt, shot.vy * dt), steps = Math.max(1, Math.ceil(distance / 2))
      let wall = false
      for (let i = 0; i < steps; i++) {
        shot.x += shot.vx * dt / steps; shot.y += shot.vy * dt / steps
        if (blocked(shot.x, shot.y, d.radius, scene.obstacles)) { wall = true; break }
      }
      if (wall) { s.events.push({ time: s.time, label: '투사체 · 지형에서 소멸', kind: 'wall', x: shot.x, y: shot.y }); continue }
    }
    let consumed = false
    for (const t of s.targets) {
      if (t.hp <= 0 || Math.hypot(t.x - shot.x, t.y - shot.y) > d.radius + 8) continue
      const last = shot.hits[t.id]
      if (last && (last.count >= d.maxHits || s.time - last.time < d.intervalMs)) continue
      shot.hits[t.id] = { time: s.time, count: (last?.count ?? 0) + 1 }
      const invincible = t.defense === 'invincible' && s.time < t.invincibleMs
      const damage = invincible ? 0 : t.defense === 'block' ? Math.round(skill.damage * (1 - t.blockPercent / 100)) : skill.damage
      const kind = invincible ? 'invincible' : t.defense === 'block' ? 'block' : 'hit'
      t.hp = Math.max(0, t.hp - damage); t.hits++; t.lastHit = s.time
      s.events.push({ time: s.time, label: `${t.id} · ${invincible ? '무적' : kind === 'block' ? '방어' : '명중'} −${damage}${t.hp === 0 ? ' · 사망' : ''}`, target: t.id, damage, kind, x: t.x, y: t.y })
      if (!invincible) {
        t.stunUntil = s.time + c.stunMs + skill.staging.hitstop
        if (c.hitstopTarget !== 'attacker') t.stopUntil = s.time + skill.staging.hitstop
        if (c.hitstopTarget !== 'target') s.stopUntil = s.time + skill.staging.hitstop
        const [ux, uy] = unit(t.x - s.x, t.y - s.y), dir = c.knockDirection === 'away' ? 1 : -1
        const force = skill.staging.knockback * (1 - t.resistance / 100) * 3000 / c.knockMs * dir
        t.vx = ux * force; t.vy = uy * force
      }
      if (shot.kind === 'projectile' && !d.pierce) { consumed = true; break }
    }
    if (!consumed) survivors.push(shot)
  }
  s.shots = survivors; s.time += ARENA_STEP
}
export function simulateArena(skill: SkillFile, c: CombatSettings, scene: ArenaScene, durations: number[]): ArenaState[] {
  const state = createArena(scene), samples: ArenaState[] = [structuredClone(state)]
  let cursor = 0
  for (let time = 0; time < scene.durationMs; time += ARENA_STEP) {
    while (cursor + 1 < scene.inputs.length && scene.inputs[cursor + 1].time <= time) cursor++
    const recorded = scene.inputs[cursor]
    const input = recorded && recorded.time <= time ? recorded : { time: 0, dx: 0, dy: 0, fire: false, aimX: scene.aim.x, aimY: scene.aim.y }
    stepArena(state, scene, skill, c, durations, input)
    samples.push(structuredClone(state))
  }
  return samples
}
export function arenaProblems(value: unknown): string[] {
  if (!value || typeof value !== 'object') return ['맵 전투 설정이 없습니다.']
  const a = value as Record<string, unknown>, errors: string[] = []
  const finite = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  const point = (v: unknown): boolean => obj(v) && finite(v.x, 6, 314) && finite(v.y, 6, 202)
  if (!point(a.attacker) || !point(a.aim)) errors.push('공격자·조준점은 맵 안에 있어야 합니다.')
  if (!finite(a.durationMs, 500, 15000)) errors.push('재생 시간: 500–15000ms')
  if (!Array.isArray(a.targets) || a.targets.length < 1 || a.targets.length > 8) errors.push('대상은 1–8개 필요합니다.')
  else {
    const ids = new Set<string>()
    for (const t of a.targets) {
      if (!obj(t) || !point(t) || typeof t.id !== 'string' || !/^[A-Z0-9]{1,4}$/.test(t.id) || ids.has(t.id) || !finite(t.hp, 1, 9999) || !finite(t.resistance, 0, 100) || !['normal', 'block', 'invincible'].includes(String(t.defense)) || !finite(t.blockPercent, 0, 100) || !finite(t.invincibleMs, 0, 15000)) { errors.push('대상 위치·HP·방어 설정이 올바르지 않습니다.'); continue }
      ids.add(t.id)
    }
  }
  if (!Array.isArray(a.obstacles) || a.obstacles.length > 512 || a.obstacles.some((b) => !obj(b) || !finite(b.x, 0, 320) || !finite(b.y, 0, 208) || !finite(b.width, 1, 320) || !finite(b.height, 1, 208) || !['terrain', 'prop'].includes(String(b.kind)))) errors.push('충돌 지형 설정이 올바르지 않습니다.')
  if (!Array.isArray(a.inputs) || a.inputs.length > 2000 || a.inputs.some((i, n, all) => !obj(i) || !finite(i.time, 0, 15000) || (n > 0 && i.time < all[n - 1].time) || !finite(i.dx, -1, 1) || !finite(i.dy, -1, 1) || typeof i.fire !== 'boolean' || !finite(i.aimX, 6, 314) || !finite(i.aimY, 6, 202))) errors.push('조작 기록이 올바르지 않습니다.')
  if (!errors.length) {
    const scene = value as ArenaScene
    if ([scene.attacker, ...scene.targets].some((p) => blocked(p.x, p.y, 8, scene.obstacles))) errors.push('시작 위치가 지형 안에 있습니다.')
  }
  return errors
}
export function deliveryProblems(v: unknown): string[] {
  if (!v || typeof v !== 'object') return ['combat.delivery: 객체여야 합니다.']
  const d = v as Record<string, unknown>, errors: string[] = []
  if (!['melee', 'projectile', 'area'].includes(String(d.kind)) || typeof d.pierce !== 'boolean') errors.push('공격 방식·관통 설정이 올바르지 않습니다.')
  for (const [key, min, max] of [['speed', 10, 600], ['lifetimeMs', 40, 6000], ['radius', 1, 120], ['intervalMs', 40, 3000], ['maxHits', 1, 20]] as const) {
    const n = d[key]
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) errors.push(`delivery.${key}: ${min}–${max} 정수여야 합니다.`)
  }
  return errors
}

export type ArenaPlayResult = { ok: true; dir: string } | { ok: false; message: string }
