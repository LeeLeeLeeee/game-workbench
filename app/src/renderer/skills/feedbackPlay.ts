import { effectLife, playTiming, type EffectFile, type PlayWindow, type SkillFile, type SoundWindow } from '../../shared/playAssets'
import { eventBase, fires, pieceAsEffectRef, pieceAsSoundRef, replacedDefaults, type Feedback, type FeedbackFields, type PreviewResult } from '../../shared/skillFeedback'
import type { EffectProfile } from '../gym/effects'

// S4 앱 미리 보기: 동작 사건·연출 조각을 지금 무대의 재생 경로(이펙트 창·소리 창·연출 값)로 옮긴다.
// 이펙트·소리 조각은 사건 시각 + 지연에 재생되고, 타격 정지·번쩍임·흔들림 조각은 대체한 기본값 대신 그 값으로 맞는 순간에 그린다.

type Skill = SkillFile & FeedbackFields

/** 조각 창 번호: 스킬 이펙트 참조(0부터)와 섞이지 않게 이 값부터 쓴다. */
export const PIECE_INDEX = 1000

/** 이 결과에서 일어나는 조각과 그 동작 시각(정지 제외, ms). 일어나지 않으면 base null. */
export function pieceTimes(skill: Skill, durations: readonly number[], result: PreviewResult): { piece: Feedback; index: number; base: number | null }[] {
  const events = skill.motionEvents ?? []
  return (skill.feedbacks ?? []).map((piece, index) => {
    const at = fires(piece.trigger, result, events) ? eventBase(piece.trigger, durations, skill.hitFrame, events) : null
    return { piece, index, base: at === null ? null : at + piece.delayMs }
  })
}

export function feedbackWindows(skill: Skill, effects: ReadonlyMap<string, EffectFile>, durations: readonly number[], hitstop: number, result: PreviewResult): PlayWindow[] {
  const contact = result !== 'miss'
  const { motionEnd, real } = playTiming(skill, durations, hitstop, contact)
  return pieceTimes(skill, durations, result).flatMap(({ piece, index, base }) => {
    if (piece.kind !== 'effect' || base === null) return []
    const effect = effects.get(piece.effect)
    if (!effect) return []
    const endBase = base + effectLife(effect, motionEnd - base)
    return [{ index: PIECE_INDEX + index, ref: pieceAsEffectRef(piece), effect, startBase: base, endBase, t0: real(base, true), t1: real(endBase, false) }]
  })
}

export function feedbackSounds(skill: Skill, durations: readonly number[], hitstop: number, result: PreviewResult): SoundWindow[] {
  const { real } = playTiming(skill, durations, hitstop, result !== 'miss')
  return pieceTimes(skill, durations, result).flatMap(({ piece, index, base }) =>
    piece.kind === 'sound' && base !== null ? [{ index: PIECE_INDEX + index, ref: pieceAsSoundRef(piece), t0: real(base, true) }] : [])
}

/** 대체된 기본 연출을 그 결과의 조각 값으로 바꾼 연출 값. 합성 타격음을 대체하면 소리를 끈다. */
export function feedbackProfile(profile: EffectProfile, skill: Skill, result: PreviewResult): EffectProfile {
  const pieces = (skill.feedbacks ?? []).filter((piece) => piece.trigger.kind !== 'motion' && fires(piece.trigger, result))
  const replaced = replacedDefaults(pieces, result)
  if (!replaced.size) return profile
  const first = <K extends Feedback['kind']>(kind: K): Extract<Feedback, { kind: K }> | undefined =>
    pieces.find((piece): piece is Extract<Feedback, { kind: K }> => piece.kind === kind)
  const next = { ...profile }
  const stop = first('hitstop'), shake = first('shake'), flash = first('flash')
  // 미리 보기 무대는 정지를 둘 다에 건다(대상 구분은 Godot·맵 검사에서).
  if (replaced.has('hitstop') && stop) next.hitstop = stop.ms
  if (replaced.has('shake') && shake) { next.shake = shake.amount; next.shakeMs = shake.ms }
  if (replaced.has('flash') && flash) next.flash = flash.target === 'target' ? flash.ms : 0
  if (replaced.has('sound')) next.volume = 0
  return next
}
