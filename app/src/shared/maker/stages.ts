// User stages follow the steps saved in the manifest, including the old combined gate.
import { STALL_MS, type JobStep, type MakeJob } from './job'
import { stepById, type StepId } from './steps'
import type { ReadyAssetKind } from './kinds'

export type StageId = 'design' | 'pixel' | 'joints' | 'parts' | 'finish' | 'complete'
export type StageState = 'before_run' | 'agent_turn' | 'running' | 'stale' | 'review' | 'done' | 'failed' | 'waiting'

export const USER_STAGES: readonly { id: StageId; label: string; objectParticle: '을' | '를'; steps: readonly StepId[] }[] = [
  { id: 'design', label: '디자인', objectParticle: '을', steps: ['01-design'] },
  { id: 'pixel', label: '픽셀 그림', objectParticle: '을', steps: ['02-pixel', '03-clean', '04-touch'] },
  { id: 'joints', label: '관절', objectParticle: '을', steps: ['05-joints'] },
  { id: 'parts', label: '부위', objectParticle: '를', steps: ['06-parts'] },
  { id: 'complete', label: '완성', objectParticle: '을', steps: [] }
]

export const LEGACY_USER_STAGES = [
  ...USER_STAGES.slice(0, 2),
  { id: 'parts' as const, label: '관절·부위', objectParticle: '를' as const, steps: ['05-split'] as const },
  USER_STAGES[USER_STAGES.length - 1]
]

export const ITEM_USER_STAGES = [
  ...USER_STAGES.slice(0, 2),
  { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-item'] as const },
  USER_STAGES[USER_STAGES.length - 1]
]
export const PROP_USER_STAGES = [...ITEM_USER_STAGES.slice(0, 2), { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-prop'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const MATERIAL_USER_STAGES = [...ITEM_USER_STAGES.slice(0, 2), { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-material'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const TILESET_USER_STAGES = [...ITEM_USER_STAGES.slice(0, 2), { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-tileset'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const MAP_USER_STAGES = [USER_STAGES[0], { id: 'pixel' as const, label: '칸 색상표', objectParticle: '를' as const, steps: ['02-pixel'] as const }, { id: 'finish' as const, label: '배치 초안', objectParticle: '을' as const, steps: ['05-map'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const KIND_USER_STAGES: Readonly<Record<ReadyAssetKind, typeof USER_STAGES>> = { character: USER_STAGES, item: ITEM_USER_STAGES, prop: PROP_USER_STAGES, material: MATERIAL_USER_STAGES, tileset: TILESET_USER_STAGES, map: MAP_USER_STAGES }

export const STAGE_STATES: Record<StageState, string> = {
  before_run: '실행 전',
  agent_turn: '에이전트 차례',
  running: '에이전트 작업 중',
  stale: '멈춘 것 같음',
  review: '내 확인 차례',
  done: '완료',
  failed: '실패',
  waiting: '대기'
}

export const STAGE_TIERS = {
  before_run: 'review', agent_turn: 'review', running: 'review', stale: 'attention',
  review: 'attention', done: 'done', failed: 'attention', waiting: 'notyet'
} as const

/** A short pause after prepare or between steps is still agent work. */
export const PENDING_GRACE_MS = 3 * 60 * 1000

export const stageLabel = (id: StepId, kind?: ReadyAssetKind): string => id === '05-split' ? '관절·부위' : (kind && KIND_USER_STAGES[kind].find((s) => s.steps.includes(id))?.label) || Object.values(KIND_USER_STAGES).flat().find((s) => s.steps.includes(id))!.label

/** Keep the pixel substep useful without exposing its protocol number. */
export function requestStepLabel(id: StepId, kind?: ReadyAssetKind): string {
  if (id === '02-pixel' && kind === 'map') return '칸 색상표'
  if (id === '02-pixel') return '픽셀 그림 · 변환'
  if (id === '03-clean') return '픽셀 그림 · 자동 정리'
  if (id === '04-touch') return '픽셀 그림 · 손질'
  return stageLabel(id, kind)
}

export interface MakerStage {
  kind?: ReadyAssetKind
  id: StageId
  label: string
  objectParticle: '을' | '를'
  steps: readonly StepId[]
  state: StageState
  /** The step needing attention, or the last result when this stage is done. */
  step: JobStep | null
  reason: string | null
}

/** An unhandled decision takes precedence over old results, including a redo of an already completed step. */
export function makerStages(job: MakeJob, now: string): MakerStage[] {
  const registered = KIND_USER_STAGES[job.kind]
  const definitions = job.steps.some((s) => s.id === '05-split') ? LEGACY_USER_STAGES : registered.filter((s) => s.id === 'complete' || job.steps.some((step) => s.steps.includes(step.id)))
  const focus = job.steps.find((s) => s.waiting !== null) ?? job.steps.find((s) => s.state !== 'done')
  const active = focus === undefined ? definitions.length - 1 : definitions.findIndex((s) => s.steps.includes(focus.id))
  return definitions.map((def, i) => {
    const steps = job.steps.filter((s) => def.steps.includes(s.id))
    const step = steps.find((s) => s.waiting !== null) ?? steps.find((s) => s.state !== 'done') ?? steps[steps.length - 1] ?? null
    const stage = { ...def, kind: job.kind, step, reason: step?.state === 'failed' ? (step.message ?? '이유가 기록되지 않았습니다.') : null }
    if (i < active) return { ...stage, state: 'done' }
    if (i > active || !job.sent) return { ...stage, state: 'waiting' }
    if (def.id === 'complete') return { ...stage, state: 'done' }
    if (!job.started) return { ...stage, state: 'before_run' }
    if (step?.waiting) return { ...stage, state: 'agent_turn' }
    if (step?.state === 'running') {
      const stale = job.updatedAt !== null && Date.parse(now) - Date.parse(job.updatedAt) > STALL_MS
      return { ...stage, state: stale ? 'stale' : 'running' }
    }
    if (step?.state === 'needs_review') return { ...stage, state: 'review' }
    if (step?.state === 'failed') return { ...stage, state: 'failed' }
    if (job.updatedAt !== null && Date.parse(now) - Date.parse(job.updatedAt) <= PENDING_GRACE_MS) return { ...stage, state: 'running' }
    return { ...stage, state: 'agent_turn' }
  })
}

export const currentStage = (stages: readonly MakerStage[]): MakerStage => stages.find((s) => s.state !== 'done') ?? stages[stages.length - 1]

/** Picture failures cannot be repaired by moving a final marker. */
export function failureRedoStep(step: JobStep | null, kind?: ReadyAssetKind): StepId | null {
  if (step?.state !== 'failed') return null
  const route = stepById(step.id, kind).failureRedo
  if (!route || (route.checks && !step.checks.some((c) => route.checks?.includes(c.id) && !c.ok))) return null
  return route.step
}

/** One next action, independent of which past stage the user is looking at. */
export function stageTask(stage: MakerStage): string {
  if (stage.state === 'waiting') return '요청을 먼저 저장하세요'
  if (stage.state === 'before_run') return '에이전트에게 제작을 시작하라고 하세요'
  if (stage.state === 'agent_turn') {
    const kind = stage.step?.waiting?.kind
    const saved = kind === 'confirm' ? '확정했습니다. ' : kind === 'pick' ? '후보를 골랐습니다. ' : kind === 'redo' ? '다시 요청을 저장했습니다. ' : kind === 'fix' ? '수정 요청을 저장했습니다. ' : ''
    return `${saved}에이전트에게 이어서 하라고 하세요`
  }
  if (stage.state === 'stale') return '오래 걸리는 작업일 수 있습니다. 에이전트가 멈췄는지 확인한 뒤 이어서 하라고 하세요'
  if (stage.state === 'running') return `에이전트가 ${stage.label}${stage.objectParticle} 만들고 있습니다`
  if (stage.state === 'failed' && stage.step && failureRedoStep(stage.step, stage.kind)) return stepById(stage.step.id, stage.kind).failureRedo!.task
  if (stage.state === 'failed') return `${stage.label} 제작이 실패했습니다. 이유를 보고 다시 요청하세요`
  if (stage.state === 'done') return stage.kind === 'map' ? '배치 초안이 완성됐습니다. 그림을 확인하고 Godot에서 직접 배치하세요' : '제작이 끝났습니다. 완성한 그림을 확인하세요'
  if (stage.step?.canPick) return stage.step.candidates.length === 1 ? '견본을 확인하고 고르세요' : `디자인 후보 ${stage.step.candidates.length}장 중 하나를 고르세요`
  if (stage.step?.id === '05-tileset' && stage.step.checks.some((check) => !check.ok) && stage.step.checks.filter((check) => !check.ok).every((check) => check.id === 'aseprite')) return '편집 파일을 만들지 못했습니다. 에이전트에게 도구 실행을 확인하고 마무리를 다시 하라고 하세요'
  const definition = stage.step && stepById(stage.step.id, stage.kind)
  if (definition?.reviewTask && stage.step?.checks.some((check) => (!definition.reviewTaskChecks || definition.reviewTaskChecks.includes(check.id)) && (!check.ok || check.severity === 'warning'))) return definition.reviewTask
  return `${stage.label}${stage.objectParticle} 확인하고 확정하거나 다시 요청하세요`
}
