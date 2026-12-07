// User stages follow the steps saved in the manifest (a character without parts has no 관절·부위 stages).
import type { Decision } from './files'
import { canRetryTouch, confirmCheckRefusal, STALL_MS, type JobStep, type MakeJob } from './job'
import { stepById, type FailureRoute, type StepId } from './steps'
import type { ReadyAssetKind } from './kinds'

export type StageId = 'design' | 'pixel' | 'joints' | 'parts' | 'finish' | 'poses' | 'directions' | 'complete'
export type MakerStageState = 'before_run' | 'agent_turn' | 'running' | 'stale' | 'review' | 'done' | 'failed' | 'waiting'

export const USER_STAGES: readonly { id: StageId; label: string; objectParticle: '을' | '를'; steps: readonly StepId[] }[] = [
  { id: 'design', label: '디자인', objectParticle: '을', steps: ['01-design'] },
  { id: 'pixel', label: '픽셀 그림', objectParticle: '을', steps: ['02-pixel', '03-clean', '04-touch'] },
  { id: 'joints', label: '관절', objectParticle: '을', steps: ['05-joints'] },
  { id: 'parts', label: '부위', objectParticle: '를', steps: ['06-parts'] },
  { id: 'directions', label: '방향 그림', objectParticle: '을', steps: ['07-directions'] },
  { id: 'complete', label: '완성', objectParticle: '을', steps: [] }
]

export const ITEM_USER_STAGES = [
  ...USER_STAGES.slice(0, 2),
  { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-item'] as const },
  { id: 'poses' as const, label: '무기 자세', objectParticle: '를' as const, steps: ['06-poses'] as const },
  USER_STAGES[USER_STAGES.length - 1]
]
export const PROP_USER_STAGES = [...ITEM_USER_STAGES.slice(0, 2), { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-prop'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const MATERIAL_USER_STAGES = [...ITEM_USER_STAGES.slice(0, 2), { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-material'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const TILESET_USER_STAGES = [...ITEM_USER_STAGES.slice(0, 2), { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-tileset'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const MAP_USER_STAGES = [{ ...USER_STAGES[0], label: '방 콘셉트', objectParticle: '를' as const }, { id: 'pixel' as const, label: '칸 색상표', objectParticle: '를' as const, steps: ['02-pixel'] as const }, { id: 'finish' as const, label: '배치 초안', objectParticle: '을' as const, steps: ['05-map'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const WALL_USER_STAGES = [...ITEM_USER_STAGES.slice(0, 2), { id: 'finish' as const, label: '마무리', objectParticle: '를' as const, steps: ['05-wall'] as const }, USER_STAGES[USER_STAGES.length - 1]]
export const KIND_USER_STAGES: Readonly<Record<ReadyAssetKind, typeof USER_STAGES>> = { character: USER_STAGES, item: ITEM_USER_STAGES, prop: PROP_USER_STAGES, material: MATERIAL_USER_STAGES, tileset: TILESET_USER_STAGES, wall: WALL_USER_STAGES, map: MAP_USER_STAGES }

/** Status labels shown before execution and during work or review. */
export const STAGE_STATES: Record<MakerStageState, string> = {
  before_run: '실행 기다림',
  agent_turn: '실행 기다림',
  running: '작업 중',
  stale: '멈춤',
  review: '내 차례',
  done: '완료',
  failed: '멈춤',
  waiting: '대기'
}

/** Detail shown beside the status badge. */
export const STAGE_NOTES: Partial<Record<MakerStageState, string>> = {
  before_run: '실행 전',
  agent_turn: '에이전트 차례',
  stale: '응답 없음',
  failed: '실패'
}

/**
 * What I do at a stage once the agent is done with it (에셋 한 장's 다음에 내가 할 일). `last`: it is the last confirm, as
 * the pixel picture is for a character made without parts.
 */
export function stageUserAction(id: StageId, kind?: ReadyAssetKind, last = false): string {
  if (id === 'design') return '디자인 후보를 보고 하나를 고릅니다'
  if (id === 'pixel' && kind === 'wall') return '벽 조각의 윤곽과 색을 보고 픽셀 그림을 확정합니다'
  if (id === 'pixel' && kind === 'map') return '칸 색상표를 보고 확정합니다'
  if (id === 'pixel' && kind === 'tileset') return '타일의 이음과 색을 보고 확정합니다'
  if (id === 'pixel' && kind === 'material') return '재질의 무늬와 색을 보고 확정합니다'
  if (id === 'pixel') {
    const details = kind === 'character' || kind === undefined ? '얼굴, 외곽선, 색' : '외곽선과 색'
    return `픽셀 그림의 ${details}을 보고 확정${last ? '하면 게임에 들어갑니다' : '합니다'}`
  }
  if (id === 'joints') return '관절 위치를 보고 확정합니다'
  if (id === 'parts') return last ? '나눈 부위를 보고 확정하면 게임에 들어갑니다' : '나눈 부위를 보고 확정합니다'
  if (kind === 'material' && id === 'finish') return '이음새를 보고 확정하면 등록합니다'
  if (kind === 'material' && id === 'complete') return '재질을 등록합니다'
  if (id === 'finish' && kind === 'wall') return '견본 방에서 벽 이음과 인물 가림을 확인합니다. 확정하면 게임에 들어갑니다'
  if (id === 'directions') return '기준 그림과 방향 그림을 나란히 보고 확정하면 게임에 들어갑니다'
  if (id === 'poses') return '네 자세의 잡는 점과 끝점을 확인합니다. 확정하면 게임에 들어갑니다'
  if (id === 'finish' && kind === 'item' && !last) return '아이콘의 잡는 점을 보고 확정합니다'
  if (id === 'finish') return kind === 'map' ? '배치 초안을 보고 확정하면 게임에 들어갑니다' : '마무리한 그림을 보고 확정하면 게임에 들어갑니다'
  return '게임에 넣습니다'
}

export function finishReviewNote(kind: 'item' | 'prop', held = false): string {
  if (kind === 'prop') return '바닥 기준점과 부딪히는 영역을 정했습니다. 놓일 자리와 영역이 맞는지 보세요.'
  return held ? '아이콘 크기와 잡는 점을 정했습니다. 손에 쥘 점이 맞는지 보세요.'
    : '아이콘 크기를 정했습니다. 이 크기에서 물건이 잘 보이는지 보세요.'
}

/** A last confirm that is recorded but not in the game yet (no agent needed: 게임에 넣기 again). */
export const finishing = (stage: Pick<MakerStage, 'state' | 'final' | 'step'>): boolean =>
  stage.state === 'agent_turn' && stage.final === true && stage.step?.waiting?.kind === 'confirm'

/** The note beside a stage's badge. A recorded last confirm waits for 게임에 넣기. */
export const stageNote = (stage: Pick<MakerStage, 'state' | 'final' | 'step'>): string | undefined =>
  finishing(stage) ? '게임에 넣기 전' : STAGE_NOTES[stage.state]

/** 내 차례 is a white fill; 멈춤 a dashed outline, so the two never look alike. */
export const STAGE_TIERS = {
  before_run: 'stopped', agent_turn: 'stopped', running: 'review', stale: 'stopped',
  review: 'attention', done: 'done', failed: 'stopped', waiting: 'notyet'
} as const

/**
 * What the app-launched agent says about this job (shared/agents.ts agentLiveness): `alive` while its process runs,
 * `gone` once it ended, null when there is no app run for the current work.
 */
export type AgentLiveness = 'alive' | 'gone' | null

/** Confirming the colour map in the app prepares 05 without starting an agent. */
export function mapPlacementPending(job: MakeJob): boolean {
  return job.kind === 'map' && job.started && job.current === '05-map'
    && job.steps.some((step) => step.id === '05-map' && step.state === 'pending')
}

export function attachedStepPending(step: JobStep | null): boolean {
  return step?.attached === true && step.state === 'pending' && step.startedAt === null
}

/** A short pause after prepare or between steps is still agent work. */
export const PENDING_GRACE_MS = 3 * 60 * 1000

export const stageLabel = (id: StepId, kind?: ReadyAssetKind): string => (kind && KIND_USER_STAGES[kind].find((s) => s.steps.includes(id))?.label) || Object.values(KIND_USER_STAGES).flat().find((s) => s.steps.includes(id))!.label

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
  state: MakerStageState
  /** The step needing attention, or the last result when this stage is done. */
  step: JobStep | null
  reason: string | null
  /** `step` is the job's last step: its confirm needs no agent, the app puts the asset in the game. */
  final?: boolean
  /** The pick or confirm of the stage before that the agent has not recorded yet: this stage is its next work. */
  decided?: Decision | null
}

/**
 * The step whose pick or confirm the agent has not recorded yet (status.json is the agent's): until it does, that step
 * reads as done and the next one as the agent's (2026-11-15). Not the last step: 게임에 넣기 records that confirm.
 * Nor one the agent cannot record: no status.json yet, or a confirm the step's checks now refuse; that step stays.
 */
function decidedStep(job: MakeJob): JobStep | undefined {
  if (!job.started) return undefined
  const held = job.steps.find((s) => s.waiting !== null)
  if (held?.waiting?.kind !== 'pick' && held?.waiting?.kind !== 'confirm') return undefined
  if (held.waiting.kind === 'confirm' && confirmCheckRefusal(job.kind, held) !== null) return undefined
  return held === job.steps[job.steps.length - 1] ? undefined : held
}

/**
 * An unhandled decision takes precedence over old results, including a redo of an already completed step; a pick or
 * confirm moves on to the next stage (decidedStep).
 * `agent` is the app-launched process: while it runs, the agent's turn is work in progress and never 멈춘 것 같음;
 * once the process for a step still marked `running` ended, that step was cut off.
 */
export function makerStages(job: MakeJob, now: string, agent: AgentLiveness = null): MakerStage[] {
  const registered = KIND_USER_STAGES[job.kind]
  const definitions = registered.filter((s) => s.id === 'complete' || job.steps.some((step) => s.steps.includes(step.id)))
  const decided = decidedStep(job)
  const focus = (decided && job.steps[job.steps.indexOf(decided) + 1]) ?? job.steps.find((s) => s.waiting !== null) ?? job.steps.find((s) => s.state !== 'done')
  const active = focus === undefined ? definitions.length - 1 : definitions.findIndex((s) => s.steps.includes(focus.id))
  return definitions.map((def, i) => {
    const steps = job.steps.filter((s) => def.steps.includes(s.id))
    const step = steps.find((s) => s.waiting !== null) ?? steps.find((s) => s.state !== 'done') ?? steps[steps.length - 1] ?? null
    const stage = { ...def, kind: job.kind, step, reason: step?.state === 'failed' ? (step.message ?? '이유가 기록되지 않았습니다.') : null, final: step !== null && step.id === job.steps[job.steps.length - 1]?.id }
    if (i < active) return { ...stage, state: 'done' }
    if (i > active || !job.sent) return { ...stage, state: 'waiting' }
    if (def.id === 'complete') return { ...stage, state: 'done' }
    const alive = agent === 'alive'
    if (!job.started) return { ...stage, state: alive ? 'running' : 'before_run' }
    if (step?.waiting) return { ...stage, state: alive ? 'running' : 'agent_turn' }
    if (decided) return { ...stage, decided: decided.waiting, state: alive ? 'running' : 'agent_turn' }
    if (step?.state === 'running') {
      const stale = agent === 'gone' || (!alive && job.updatedAt !== null && Date.parse(now) - Date.parse(job.updatedAt) > STALL_MS)
      return { ...stage, state: stale ? 'stale' : 'running' }
    }
    if (step?.state === 'needs_review') return { ...stage, state: 'review' }
    if (step?.state === 'failed') return { ...stage, state: 'failed' }
    // The grace guesses at a manual run between steps; an app-launched process that ended is known to be gone.
    if (alive || (agent !== 'gone' && !mapPlacementPending(job) && !attachedStepPending(step) && job.updatedAt !== null && Date.parse(now) - Date.parse(job.updatedAt) <= PENDING_GRACE_MS)) return { ...stage, state: 'running' }
    return { ...stage, state: 'agent_turn' }
  })
}

export const currentStage = (stages: readonly MakerStage[]): MakerStage => stages.find((s) => s.state !== 'done') ?? stages[stages.length - 1]

/**
 * Where a failed step is asked again from, and what the user is told; null = the step itself, with the usual words.
 * Picture failures cannot be repaired by moving a final marker. A recorded cause can send it elsewhere: a 02 that could
 * not fit the canvas or whose tool broke reruns 02 with the same design; a design failure (or none recorded) goes to 01.
 */
export function failureRoute(step: JobStep | null, kind?: ReadyAssetKind): FailureRoute | null {
  if (step?.state !== 'failed') return null
  if (canRetryTouch(step)) {
    const palette = step.checks.some((check) => check.id === 'palette' && !check.ok) || /팔레트|palette/i.test(step.message ?? '')
    const task = palette ? '제작 팔레트에서 가까운 색으로 맞추도록 다시 요청하세요'
      : 'Aseprite를 확인한 뒤 현재 손질 파일로 재시도하세요'
    return { step: '04-touch', task }
  }
  const route = stepById(step.id, kind).failureRedo
  if (!route || (route.checks && !step.checks.some((c) => route.checks?.includes(c.id) && !c.ok))) return null
  const byCause = step.cause === null ? undefined : route.causes?.[step.cause]
  return byCause ?? { step: route.step, task: route.task }
}

export const failureRedoStep = (step: JobStep | null, kind?: ReadyAssetKind): StepId | null => failureRoute(step, kind)?.step ?? null

export function canRecheckDesign(
  step: Pick<JobStep, 'id' | 'state' | 'waiting'> | null | undefined,
  kind: ReadyAssetKind,
  designFiles?: readonly string[],
): boolean {
  return (kind === 'material' || kind === 'tileset') && step?.id === '01-design' && step.state === 'failed'
    && step.waiting === null && Boolean(designFiles?.length)
}

interface StageTaskOptions {
  canPickRejected?: boolean
  canRecheckFailedDesign?: boolean
  /** The parts screen on this attempt: 'edit' moves and erases cells, 'prepare' first readies an older attempt, null
   *  neither (an Aseprite save after the check turns cell moves off). Unknown (not read yet) counts as null. */
  partEdit?: PartEdit
}

export type PartEdit = 'edit' | 'prepare' | null

/** partEdit from the parts review snapshot (partEdits.ts readPartReview): no problem = edit; else prepare when it can. */
export const partEditOf = (snapshot: { problem: string | null; canPrepare: boolean } | null | undefined): PartEdit =>
  !snapshot ? null : snapshot.problem === null ? 'edit' : snapshot.canPrepare ? 'prepare' : null

/** Failed checks the user can act on in the app without asking the agent to run again. */
export function failedStageUserTask(stage: Pick<MakerStage, 'state' | 'step'>, options?: StageTaskOptions): string | null {
  if (stage.state !== 'failed' || stage.step === null) return null
  if (options?.canRecheckFailedDesign) {
    return options.canPickRejected ? '지금 후보를 다시 검사하거나, 제외된 후보를 이대로 쓰거나, 이유를 보고 다시 요청하세요'
      : '지금 후보를 다시 검사하거나, 이유를 보고 다시 요청하세요'
  }
  const { id, checks } = stage.step
  const failures = checks.filter((check) => !check.ok && check.severity !== 'warning')
  if (failures.length === 0) return null
  if (id === '06-parts' && options?.partEdit && stage.step.canFix && failures.every((check) => check.id === 'crumbs') &&
      checks.some((check) => check.id === 'recompose' && check.ok) &&
      checks.some((check) => check.id === 'aseprite' && check.ok)) {
    return options.partEdit === 'prepare' ? '부스러기가 남았습니다. 부위 화면에서 이 시도를 준비한 뒤 칸을 옮기거나 지워 고치세요'
      : '부스러기가 남았습니다. 부위 화면에서 칸을 옮기거나 지워 고치세요'
  }
  if (id === '01-design' && options?.canPickRejected && failures.every((check) => check.id === 'visualExclusion')) {
    return '후보를 모두 뺐습니다. 이유를 보고 직접 고르거나 다시 요청하세요'
  }
  return null
}

export function remainingFlawCount(step: Pick<JobStep, 'id' | 'checks'> | null | undefined): number {
  if (step?.id !== '06-poses' && step?.id !== '07-directions') return 0
  return step.checks.reduce((sum, check) => sum + (check.severity === 'warning' ? check.count ?? 0 : 0), 0)
}

/**
 * One next action, independent of which past stage the user is looking at. Both automatic execution settings
 * point to 실행 when the user needs to start the agent. A queued run waits for its turn. After a start failure the
 * user checks 설정 before trying 실행 again.
 */
export function stageTask(stage: MakerStage, agent: AgentLiveness = null, auto = false, queued = false, startFailed = false, options?: StageTaskOptions): string {
  const kind = (stage.step?.waiting ?? stage.decided)?.kind
  const saved = kind === 'confirm' ? '확정했습니다. ' : kind === 'pick' ? '후보를 골랐습니다. ' : kind === 'redo' ? '다시 요청을 저장했습니다. ' : kind === 'fix' ? '수정 요청을 저장했습니다. ' : ''
  if (stage.state === 'waiting') return '아직 시작하지 않았습니다. ‘만들기 시작’을 누르세요'
  if (stage.state === 'stale' && agent === 'gone') return '에이전트는 끝났는데 이 단계를 마쳤다는 기록이 없습니다. ‘실행’을 다시 누르세요'
  if (queued && (stage.state === 'before_run' || stage.state === 'agent_turn')) return `${saved}차례를 기다리는 중입니다. 앞 작업이 끝나면 시작합니다`
  if (startFailed && (stage.state === 'before_run' || (stage.state === 'agent_turn' && !finishing(stage)))) return `${saved}에이전트를 실행하지 못했습니다. 설정(⚙)에서 에이전트 실행 방법을 확인한 뒤 ‘실행’을 누르세요`
  if (stage.state === 'before_run') return auto ? '실행을 눌러 제작을 시작하세요' : '실행을 눌러 다음 단계를 시작하세요'
  if (stage.state === 'agent_turn') {
    if (finishing(stage)) return '확정했지만 게임에 넣지 못했습니다. 게임에 넣기를 다시 누르세요'
    return `${saved}${auto ? '실행을 눌러 이어서 하세요' : '실행을 눌러 다음 단계를 시작하세요'}`
  }
  if (stage.state === 'stale') return '한동안 소식이 없습니다. 오래 걸리는 작업일 수 있습니다. 에이전트 창에서 멈췄는지 보고, 멈췄으면 ‘실행’을 다시 누르세요'
  // A decision the agent is taking up: the stage's own picture is done, so not "making" it again.
  if (stage.state === 'running' && saved !== '') return `${saved}에이전트가 이어서 하고 있습니다`
  if (stage.state === 'running') return `에이전트가 ${stage.label}${stage.objectParticle} 만들고 있습니다`
  if (stage.state === 'failed') return failedStageUserTask(stage, options) ?? failureRoute(stage.step, stage.kind)?.task
    ?? `에이전트가 ‘${stage.label}’ 단계를 마치지 못했습니다. 아래 이유를 보고 다시 요청하세요`
  if (stage.state === 'done') return stage.kind === 'map' ? '배치 초안이 완성됐습니다. 그림을 확인하고 Godot에서 직접 배치하세요' : '제작이 끝났습니다. 완성한 그림을 확인하세요'
  if (stage.step?.canPick) return stage.step.candidates.length === 1 ? '후보가 하나입니다. 확인하고 고르세요' : `디자인 후보 ${stage.step.candidates.length}장 중 하나를 고르세요`
  if (stage.step?.id === '05-tileset' && stage.step.checks.some((check) => !check.ok) && stage.step.checks.filter((check) => !check.ok).every((check) => check.id === 'aseprite')) return 'Aseprite 파일을 만들지 못했습니다. Aseprite가 설치돼 있는지 확인하고 마무리를 다시 요청하세요'
  const definition = stage.step && stepById(stage.step.id, stage.kind)
  if (definition?.reviewTask && stage.step?.checks.some((check) => (!definition.reviewTaskChecks || definition.reviewTaskChecks.includes(check.id)) && (!check.ok || check.severity === 'warning'))) return definition.reviewTask
  if (stage.step?.id === '05-wall') return stageUserAction('finish', 'wall')
  const flaws = remainingFlawCount(stage.step)
  const task = `${stage.label}${stage.objectParticle} 확인하고 확정하거나 다시 요청하세요`
  return flaws > 0 ? `${task} · 남은 흠 ${flaws}칸` : task
}
