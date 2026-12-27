import { attackBoxes, deliveryOf } from '../../../shared/play/combatPrimitives'
import { DEFAULT_COMBAT, type SkillFile, type SkillEffect, type SkillSound } from '../../../shared/play/types'
import { effectLayers, withDelivery, type EffectFile } from '../../../shared/playAssets'
import { cutAt, cutStarts, setWindow } from '../../../shared/skillStage'
import { effectPeak, type Fight } from './skillFight'
import type { WeaponCuts } from './weaponCuts'

export const weights = ['가볍게', '보통', '묵직하게'] as const
export type Weight = typeof weights[number]

/** Retain authored multi-hit windows and ranged attacks. Only a single close strike can move. */
export function weighted(skill: SkillFile, original: readonly number[], tips: WeaponCuts, weight: Weight, enemy = false) {
  const count = original.length, before = cutStarts(original)
  const i = weights.indexOf(weight)
  const boxes = attackBoxes(skill), kind = deliveryOf(skill)?.kind
  const single = boxes.length === 1 && boxes[0].from === boxes[0].to && (kind === 'melee' || kind === 'dash')
  const hit = single && skill.hitFrame > 0 && tips?.suggest != null && (!enemy || tips.suggest > 0) ? tips.suggest : skill.hitFrame
  // Hold the pose before the last four swing cuts. Spread a heavy windup over the preceding poses too.
  // In a multi-hit or ranged attack the first danger can precede the marked hit.
  const hold = Math.max(0, Math.min(hit - 5, enemy && !single ? skill.activeStart - 1 : hit))
  const windup = Math.max([220, 250, 410][i], enemy ? before[skill.hitFrame] : 0, hit * 20)
  let extra = windup - hit * 20
  const step = Math.max(0, hit - 4)
  const body = tips?.cuts[hit]?.body
  const dash = single && kind === 'melee' && hit > 0 && body && body.gap > 0 && body.edge.x > body.point.x
  const durations = Array.from({ length: count }, (_, frame) => {
    const offset = frame - hit
    if (frame < hold && weight === '묵직하게') {
      const add = Math.min(extra, frame === hold - 1 ? 20 : 10)
      extra -= add
      return 20 + add
    }
    if (offset < 0) return frame === hold ? 20 + extra : 20
    if (offset === 0) return [50, 90, 140][i]
    return frame === count - 1 ? [60, 100, 180][i] : [40, 60, 100][i]
  })
  const starts = cutStarts(durations)
  const base = dash ? withDelivery(skill, 'dash') : skill
  const follow = <T extends SkillEffect | SkillSound>(ref: T): T => {
    if (ref.at !== 'frame' || ref.frame < skill.hitFrame) return ref
    return { ...ref, frame: Math.min(count - 1, hit + ref.frame - skill.hitFrame) }
  }
  const followEffect = (ref: SkillEffect): SkillEffect => {
    if (ref.peak || ref.at === 'hit') return follow(ref)
    const moved = ref.at === 'frame' && ref.frame < skill.hitFrame
      ? { ...ref, frame: Math.min(ref.frame, Math.max(0, hit - 1)) } : follow(ref)
    if (!ref.delayMs) return moved
    const from = ref.at === 'start' ? 0 : ref.frame
    const duration = durations[ref.at === 'start' ? 0 : moved.frame]
    const delayMs = Math.min(duration - 1, Math.round(ref.delayMs * duration / original[from]))
    return { ...moved, delayMs: delayMs || undefined }
  }
  let next: SkillFile = { ...base, hitFrame: hit, effects: base.effects.map(followEffect),
    ...(base.sounds && { sounds: base.sounds.map(follow) }), cooldownMs: [350, 450, 700][i],
    ...(single && { activeStart: dash ? step : kind === 'dash' ? Math.min(skill.activeStart, hit) : hit,
      activeEnd: hit, hitboxes: [{ ...boxes[0], from: hit, to: hit }] }),
    staging: { ...skill.staging, hitstop: [40, 80, 130][i], flash: [60, 90, 110][i],
      knockback: [6, 12, 24][i], shake: [1, 3, 5][i], shakeMs: [100, 160, 240][i] },
    combat: { ...DEFAULT_COMBAT, ...base.combat, recoveryMs: 0, knockMs: [120, 180, 240][i],
      stunMs: [200, 320, 480][i], flashStrength: [55, 70, 80][i],
      ...(single && { trail: { fromMs: starts[step], toMs: starts[hit] + durations[hit] } }),
      ...(dash && { dashMs: 80, dashDistance: [6, 12, 18][i] }) } }
  const retime = (ms: number) => {
    const frame = cutAt(original, ms)
    return starts[frame] + durations[frame] * Math.min(1, (ms - before[frame]) / original[frame])
  }
  for (const key of ['safe', 'guard'] as const) {
    const window = skill.combat?.[key]
    if (window) next = setWindow(next, key, { fromMs: Math.min(starts[count] - 20, retime(window.fromMs)), toMs: retime(window.toMs) })
  }
  return { skill: next, durations }
}

export function alignPeaks(skill: SkillFile, effects: ReadonlyMap<string, EffectFile>, fight: Fight, count: number) {
  if (fight.forPeaks && skill.effects.some(ref => ref.peak)) fight = fight.forPeaks()
  const peaks: { name: string; delta?: number }[] = []
  const refs = skill.effects.map(ref => {
    const effect = effects.get(ref.effect)
    if (!ref.peak || !effect) return ref
    const layer = effectLayers(effect).find(l => l.id === ref.peak?.layer)
    if (!layer || layer.hidden || layer.style !== 'sheet') return ref
    const peak = ref.peak.frame
    const measure = (item: SkillEffect, offsetMs = 0) => effectPeak(skill, item, fight, layer, peak, count, offsetMs)
    const { move } = measure(ref, ref.peak.offsetMs)
    // A hit-only cut keeps its distance from the hit. A contact still fires on every hit.
    const next = move && (ref.when === 'always' || ref.at === 'hit') ? { ...ref, ...move } : ref
    peaks.push({ name: effect.name, delta: measure(next).match?.delta })
    return next
  })
  return { skill: { ...skill, effects: refs }, peaks }
}
