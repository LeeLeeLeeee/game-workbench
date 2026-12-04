import { ANIMATION_PRESETS, fixedDirectionReference, motionDurations, type AnimationRequest, type AnimationView, type MotionPreset } from '../../shared/animation'
import type { CharacterView, DirectionId } from '../../shared/contracts/assets'

interface DirectionForm {
  preset: MotionPreset
  custom: boolean
  styleId: string | null
  purpose: string
  styleHint?: string
  hand?: boolean
}

type DirectionRequest = { form: DirectionForm } & (
  { request: AnimationRequest & { direction: DirectionId }; reason: null } | { request: null; reason: string }
)

export function directionRequest(character: Pick<CharacterView, 'motions' | 'directions'>, jobs: readonly Pick<AnimationView, 'state' | 'spec'>[],
  motion: string, direction: DirectionId): DirectionRequest {
  const matching = ANIMATION_PRESETS.find(p => p.id === motion)
  const published = jobs.find(job => job.state === 'published' && job.spec.motion === motion)?.spec
  const style = published?.style
  const savedStyle = matching?.styles.find(option => option.title === style?.title &&
    option.flow.join('\n') === style.flow.join('\n'))
  const form: DirectionForm = {
    preset: matching ?? ANIMATION_PRESETS[0],
    custom: !matching,
    styleId: style === null ? 'agent' : savedStyle?.id ?? null,
    purpose: published?.purpose ?? matching?.purpose ?? '',
    styleHint: style === null ? published?.styleHint : undefined,
    hand: published?.hand
  }

  if (!published) return { form, request: null, reason: '게임에 넣은 요청이 없습니다' }
  if (form.styleId === null) return { form, request: null, reason: '동작 방식을 정할 수 없습니다' }
  if (!published.purpose?.trim() && !published.brief.trim()) return { form, request: null, reason: '동작 목적과 설명이 비어 있습니다' }
  if (`${motion}-${direction}`.length > 48) return { form, request: null, reason: '방향을 붙인 동작 이름이 48자를 넘습니다' }

  const base = character.motions.find(m => m.name === motion && !m.of && m.sheet.frameCount >= 2 && m.sheet.frameCount <= 16)
  const reference = character.directions && fixedDirectionReference(character.motions, character.directions, direction)
  if (!base || !reference) return { form, request: null, reason: '기준 동작이나 방향 그림이 없습니다' }
  const durations = motionDurations(base)
  return { form, reason: null, request: {
    motion, direction, sourceMotion: reference.name, sourceFrame: 0, frameCount: durations.length, durationMs: durations[0],
    loop: base.loop ?? form.preset.loop, purpose: form.purpose, brief: published.brief, route: 'sheet',
    style: savedStyle ? { title: savedStyle.title, flow: [...savedStyle.flow] } : null, styleHint: form.styleHint, hand: form.hand
  } }
}
