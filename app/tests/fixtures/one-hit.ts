import { DEFAULT_COMBAT, DEFAULT_SCENE, type CombatReplayData, type CombatScene } from '../../src/shared/combat'
import type { CombatBox, CombatSettings, Delivery, SkillFile } from '../../src/shared/play/types'
import { DEFAULT_DELIVERY } from '../../src/shared/play/types'

// The one-hit scene of 스킬·피격 실험, each way of attacking, in both skill formats.
const base = { id: 'one', name: '한 번', description: '', character: 'a', motion: 'attack', activeStart: 1, activeEnd: 2, hitFrame: 1,
  hitbox: { x: 2, y: -28, width: 26, height: 24 }, damage: 7, cooldownMs: 900, staging: { hitstop: 70, flash: 90, knockback: 18, shake: 2, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 }, effects: [] }
export const CUTS = [120, 80, 90, 150]

const skill = (version: 1 | 2, kind: Delivery['kind'], combat: Partial<CombatSettings> = {}, patch: Partial<SkillFile> = {}): SkillFile => ({
  ...base, version, ...(version === 2 && { hitboxes: kind === 'melee' || kind === 'dash' ? [{ id: 'attack', from: 1, to: 2, group: 1, box: base.hitbox }] : [] }), ...patch,
  // A delivery literal per kind would repeat the defaults four times; the kind picks which of them count.
  combat: { ...DEFAULT_COMBAT, dashDistance: kind === 'dash' ? 60 : 0, dashMs: 160, stunMs: 210, recoveryMs: 130, knockMs: 180, delivery: { ...DEFAULT_DELIVERY, kind, speed: 200, lifetimeMs: 700, radius: kind === 'area' ? 40 : 6 } as Delivery, ...combat }
})
const at = (patch: Partial<CombatScene>): CombatScene => ({ ...DEFAULT_SCENE, ...patch })

export interface OneHit { name: string; skill: SkillFile; scene: CombatScene; obstacle: CombatBox | null }
const close: Record<Delivery['kind'], number> = { melee: 92, dash: 150, projectile: 170, area: 130 }
export const ONE_HITS: OneHit[] = ([1, 2] as const).flatMap((version) => (['melee', 'dash', 'projectile', 'area'] as const).flatMap((kind): OneHit[] => {
  const targetX = close[kind], name = `v${version} ${kind}`
  return [
    { name, skill: skill(version, kind), scene: at({ targetX }), obstacle: null },
    { name: `${name} · 죽음`, skill: skill(version, kind), scene: at({ targetX, targetHp: 5 }), obstacle: null },
    { name: `${name} · 저항과 벽`, skill: skill(version, kind, { hitstopTarget: 'target', knockEase: 'linear' }), scene: at({ targetX, wallX: targetX + 18, resistance: 40 }), obstacle: null },
    { name: `${name} · 당김과 소품`, skill: skill(version, kind, { hitstopTarget: 'attacker', knockDirection: 'toward' }), scene: at({ targetX, targetHp: 60 }), obstacle: { x: targetX + 20, y: 138, width: 10, height: 10 } },
    { name: `${name} · 빗나감`, skill: skill(version, kind), scene: at({ targetX: 270 }), obstacle: null }
  ]
}))

/** When it touches, how far it pushes, and how long each side stops: what the scene is there to show. */
export function oneHitValues({ samples, hitAt, wallAt, total, contacts }: Pick<CombatReplayData, 'samples' | 'hitAt' | 'wallAt' | 'total' | 'contacts'>) {
  const changes = <T,>(read: (sample: CombatReplayData['samples'][number]) => T): [number, T][] => samples.reduce<[number, T][]>((all, sample) => {
    const value = read(sample)
    return all.length && all[all.length - 1][1] === value ? all : [...all, [sample.time, value]]
  }, [])
  const last = samples[samples.length - 1], round = (n: number): number => Math.round(n * 100) / 100
  return { hitAt, wallAt, total, hp: changes(({ hp }) => hp), state: changes(({ targetState }) => targetState), stop: changes(({ hitstop }) => hitstop), acts: changes(({ targetCanAct }) => targetCanAct),
    active: changes(({ active }) => active), readyAt: samples.findLast(({ cooldown }) => cooldown > 0)?.time ?? 0,
    moved: samples.filter(({ time }) => time % 48 === 0).map(({ targetX }) => round(targetX)).filter((x, index, all) => x !== all[index - 1]), ends: [round(last.attackerX), round(last.targetX)],
    events: (contacts ?? []).map(({ kind, time }) => `${kind} ${time}`) }
}
