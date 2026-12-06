// MakeJob aggregate = status.json (agent) + decisions.json (app) read together (architecture §1-4, §4-3).
// The app only ever appends a decision; every rule about when it may is here.
import { isFixEdits } from './files'
import type { FixEdits, Decision, DecisionKind, DecisionsFile, ManifestFile, SpecFile, StatusFile, StepCheck, StepOutput, StepRecord } from './files'
import type { MarkupRef } from './markupRef'
import { fail, ok, type Result } from './result'
import { KIND_POLICY, kindOf, READY_ASSET_KINDS, type ReadyAssetKind } from './kinds'
import { KIND_STEPS, requestSteps, stepById, type FailureCause, type StepId, type StepState } from './steps'

export interface JobStep {
  id: StepId
  label: string
  gate: string | null
  pick: boolean
  state: StepState
  /** 0 before status.json has the step. */
  attempt: number
  failureCount?: number
  startedAt?: string | null
  endedAt?: string | null
  attached?: boolean
  outputs: StepOutput[]
  candidates: string[]
  checks: StepCheck[]
  message: string | null
  /** A failed step's recorded cause (status.json); null when none was recorded, which routes as design. */
  cause: FailureCause | null
  /** A failed step's diagnosis .md, relative to the character folder; MakerView.diagnoses has its text. */
  diagnosis: string | null
  /** A saved decision for this step that the agent has not handled yet. */
  waiting: Decision | null
  tileTransformDecision?: string
  terrainRecovery?: boolean
  placementRecovery?: StepRecord['placementRecovery']
  placementDraft?: StepRecord['placementDraft']
  canConfirm: boolean
  canRedo: boolean
  canPick: boolean
  canFix: boolean
  fixable: boolean
}

export interface MakeJob {
  kind: ReadyAssetKind
  char: string
  /** requests/manifest.json exists. */
  sent: boolean
  /** status.json exists. */
  started: boolean
  updatedAt: string | null
  steps: JobStep[]
  decisions: Decision[]
  /** `기록이 이상합니다: …` when the agent broke the step order; every button is off. */
  broken: string | null
  /** A step is running and status.json has not changed for more than 20 minutes. */
  stalled: boolean
  /** First step that is not done; null when all are. */
  current: StepId | null
  /** One line: what the user does next. */
  hint: string
}

type BaseStep = Omit<JobStep, 'canConfirm' | 'canRedo' | 'canPick' | 'canFix'>

export const STALL_MS = 20 * 60 * 1000
const REDOABLE: readonly StepState[] = ['needs_review', 'done', 'failed']

export const makeCommand = (char: string): string => `/make ${char}`

/**
 * Why a decision of this kind cannot be added to this step now; null = it can. One waiting decision for the whole job:
 * /make handles a batch in id order without re-checking it, so a redo then a confirm could confirm a reset step.
 */
function refusal(job: Pick<MakeJob, 'kind' | 'char' | 'broken'> & { steps: readonly BaseStep[] }, s: BaseStep, kind: DecisionKind, edits?: FixEdits): string | null {
  const def = stepById(s.id, job.kind)
  if (job.broken !== null) return job.broken
  const mapReview = job.kind === 'map' && s.id === '02-pixel' && kind === 'confirm'
  if (mapReview && job.steps.some((x) => x.state === 'running')) return '맵 제작이 끝난 뒤 칸 색상표를 확정하세요.'
  if (job.steps.some((x) => x.waiting !== null) && !(mapReview && s.waiting?.kind === 'confirm')) return '저장한 결정이 아직 처리되지 않았습니다. 에이전트가 이어서 하면 처리됩니다.'
  if (s.placementRecovery && (kind === 'confirm' || kind === 'fix')) return s.placementRecovery.message
  if (def.localRedo && kind !== 'redo' && job.steps.slice(0, job.steps.indexOf(s)).some((x) => x.state !== 'done')) return '앞 단계가 끝난 뒤 확인할 수 있습니다.'
  if (kind === 'confirm' && s.gate === null) return '이 단계는 확정하는 단계가 아닙니다.'
  if (kind === 'confirm' && s.state !== 'needs_review' && !(mapReview && s.state === 'done')) return '내 차례일 때만 확정할 수 있습니다.'
  const checks = kind === 'confirm' ? confirmCheckRefusal(job.kind, s) : null
  if (checks !== null) return checks
  if (kind === 'pick' && (!s.pick || !(s.state === 'needs_review' || failedAfter(job.steps, s)) || s.candidates.length === 0)) return '고를 후보가 없습니다.'
  const finishedPropLight = job.kind === 'prop' && s.id === '05-prop' && s.state === 'done'
    && edits !== undefined && 'glow' in edits && Object.keys(edits).length === 1
  const failedParts = s.id === '06-parts' && s.state === 'failed'
  if (kind === 'fix' && (def.fix === null || !(s.state === 'needs_review' || failedParts || finishedPropLight || reopened(job.kind, job.steps, s)) || !s.fixable)) return '내 차례에만 위치를 고칠 수 있습니다.'
  const retryPlacement = s.state === 'pending' && job.steps.some((x) => x.placementRecovery?.step === s.id)
  if (kind === 'redo' && !REDOABLE.includes(s.state) && !retryPlacement) return '내 차례·완료·실패일 때만 다시 할 수 있습니다.'
  return null
}

/**
 * 관절로 돌아가기 (2026-11-18): a finished step whose next step is a local one waiting for my review (or failed) still takes a
 * fix, e.g. 관절 while 부위 is shown. prepare archives both and the agent fits the joints again, then cuts the parts again.
 */
export function reopened(kind: ReadyAssetKind | undefined, steps: readonly Pick<BaseStep, 'id' | 'state'>[], s: Pick<BaseStep, 'id' | 'state'>): boolean {
  const next = steps[steps.findIndex((x) => x.id === s.id) + 1]
  return s.state === 'done' && next !== undefined && stepById(next.id, kind).localRedo && (next.state === 'needs_review' || next.state === 'failed')
}

/**
 * A picked design whose conversion (02) failed: another candidate, or the same one, can be picked again. The agent then
 * archives the failed attempt as a redo does and reruns 02 with the new choice; the 01 candidates stay.
 */
function failedAfter(steps: readonly BaseStep[], s: BaseStep): boolean {
  const next = steps[steps.indexOf(s) + 1]
  return s.state === 'done' && next?.id === '02-pixel' && next.state === 'failed'
}

/**
 * Why the step's checks as they are now refuse a confirm; null = they do not. status.py refuses to record a confirm
 * the same way, so a saved one its checks now refuse does not move the job on (stages.ts decidedStep).
 */
export function confirmCheckRefusal(kind: ReadyAssetKind, s: Pick<JobStep, 'id' | 'checks'>): string | null {
  const def = stepById(s.id, kind)
  if (s.checks.some((c) => c.id === 'inputs' && !c.ok)) return '만든 뒤에 에셋 설정이 바뀌었습니다. 다시 요청하세요.'
  const gates = def.confirmChecks ?? ['fits']
  if (s.checks.some((c) => !c.ok && c.id !== def.confirmReason?.check && (gates === 'all' || gates.includes(c.id)))) return def.confirmMessage ?? '그림이 칸에 맞지 않습니다. 픽셀 그림을 다시 요청하세요.'
  return null
}

function orderProblem(steps: BaseStep[]): string | null {
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].state === 'pending') continue
    const early = steps.slice(0, i).find((s) => s.state !== 'done')
    if (early === undefined) continue
    return `기록이 이상합니다: ${steps[i].label} 단계가 ${early.label} 단계보다 먼저 진행됐습니다.`
  }
  return null
}

export function mergeJob(manifest: ManifestFile | null, status: StatusFile | null, decisions: DecisionsFile, now: string, asset?: ReadyAssetKind | SpecFile): MakeJob {
  // Without a spec, an old manifest names its kind by the finishing step only that kind has.
  const listed = (kind: ReadyAssetKind): boolean => manifest?.steps.some((s) => s.id === KIND_POLICY[kind].finishStepId) ?? false
  const kind = typeof asset === 'object' ? kindOf(asset) : asset ?? READY_ASSET_KINDS.find((k) => KIND_POLICY[k].finishStepId !== null && listed(k)) ?? 'character'
  const definitions = manifest?.steps.map((s) => ({ ...stepById(s.id, kind), gate: s.gate || (kind === 'map' && s.id === '02-pixel') ? stepById(s.id, kind).gate : null })) ?? (typeof asset === 'object' ? requestSteps(asset) : KIND_STEPS[kind])
  const handled = new Set(status === null ? [] : definitions.flatMap((s) => status.steps[s.id]?.handled ?? []))
  const base: BaseStep[] = definitions.map((def) => {
    const r = status?.steps[def.id]
    return {
      id: def.id,
      label: def.label,
      gate: def.gate,
      pick: def.pick,
      fixable: def.fix !== 'grip' || (typeof asset === 'object' && asset.kind === 'item' ? asset.item.held : true),
      state: r?.state ?? 'pending',
      attempt: r?.attempt ?? 0,
      ...(r?.failureCount !== undefined && { failureCount: r.failureCount }),
      startedAt: r?.startedAt ?? null,
      endedAt: r?.endedAt ?? null,
      ...(r?.attached && { attached: true }),
      outputs: r?.outputs ?? [],
      candidates: r?.candidates ?? [],
      checks: r?.checks ?? [],
      message: r?.message ?? null,
      cause: r?.state === 'failed' ? r.cause ?? null : null,
      diagnosis: r?.diagnosis ?? null,
      ...(r?.tileTransformDecision && { tileTransformDecision: r.tileTransformDecision }),
      ...(r?.terrainRecovery && { terrainRecovery: true }),
      ...(r?.placementRecovery && { placementRecovery: r.placementRecovery }),
      ...(r?.placementDraft && { placementDraft: r.placementDraft }),
      waiting: decisions.decisions.find((d) => d.step === def.id && !handled.has(d.id)) ?? null
    }
  })
  const missing = status !== null && definitions.some((s) => status.steps[s.id] === undefined)
  const broken = missing ? '기록이 이상합니다: 요청에 있는 단계가 빠졌습니다.' : orderProblem(base)
  const char = decisions.char
  const steps = base.map((s) => ({
    ...s,
    canConfirm: refusal({ kind, char, broken, steps: base }, s, 'confirm') === null,
    canRedo: refusal({ kind, char, broken, steps: base }, s, 'redo') === null,
    canPick: refusal({ kind, char, broken, steps: base }, s, 'pick') === null,
    canFix: refusal({ kind, char, broken, steps: base }, s, 'fix') === null
  }))
  const job: Omit<MakeJob, 'hint'> = {
    kind,
    char,
    sent: manifest !== null,
    started: status !== null,
    updatedAt: status?.updatedAt ?? null,
    steps,
    decisions: decisions.decisions,
    broken,
    stalled: status !== null && steps.some((s) => s.state === 'running') && Date.parse(now) - Date.parse(status.updatedAt) > STALL_MS,
    current: steps.find((s) => s.state !== 'done')?.id ?? null
  }
  return { ...job, hint: nextHint(job) }
}

export function nextHint(job: Omit<MakeJob, 'hint'>): string {
  if (job.broken !== null) return job.broken
  if (!job.sent) return '에셋 설정을 마치고 ‘만들기 시작’을 누르세요.'
  if (job.steps.some((s) => s.waiting !== null)) return '저장한 결정은 에이전트가 이어서 할 때 처리됩니다.'
  if (job.stalled) return '한동안 소식이 없습니다. 오래 걸리는 작업일 수 있습니다. 에이전트 창에서 멈췄는지 보고, 멈췄으면 ‘실행’을 다시 누르세요.'
  const cur = job.steps.find((s) => s.id === job.current)
  if (cur === undefined) return '제작이 끝났습니다. 완성한 그림을 확인하세요.'
  if (cur.state === 'running') return '에이전트가 제작하고 있습니다.'
  if (cur.state === 'needs_review' && cur.canPick) return cur.candidates.length === 1 ? '후보가 하나입니다. 확인하고 고르세요.' : '디자인 후보 중 하나를 고르세요.'
  if (cur.state === 'needs_review') return '결과를 확인하고 확정하거나 다시 요청하세요.'
  if (cur.state === 'failed') return '에이전트가 이 단계를 마치지 못했습니다. 아래 이유를 보고 다시 요청하세요.'
  return '에이전트가 제작을 시작하거나 이어서 할 차례입니다.'
}

/** Append only; ids are d1, d2, … in order. */
export function appendDecision(file: DecisionsFile, d: Omit<Decision, 'id'>): DecisionsFile {
  return { ...file, decisions: [...file.decisions, { id: `d${file.decisions.length + 1}`, ...d }] }
}

function decide(job: MakeJob, step: StepId, kind: DecisionKind, d: Omit<Decision, 'id' | 'step' | 'kind'>): Result<DecisionsFile> {
  const s = job.steps.find((x) => x.id === step)
  if (s === undefined) return fail([{ field: 'step', message: '모르는 단계입니다.' }])
  const why = refusal(job, s, kind, d.edits)
  if (why !== null) return fail([{ field: 'step', message: why }])
  return ok(appendDecision({ version: 1, char: job.char, decisions: job.decisions }, { step, kind, ...d }))
}

export function confirmationReason(step: JobStep | null, kind?: ReadyAssetKind) {
  if (step === null) return null
  const policy = stepById(step.id, kind).confirmReason
  if (!policy || !step.checks.some((c) => c.id === policy.check && (c.severity === 'fail' || (policy.legacyFail && !c.ok)))) return null
  return policy
}

export function confirmGate(job: MakeJob, step: StepId, at: string, reason = ''): Result<DecisionsFile> {
  const required = confirmationReason(job.steps.find((s) => s.id === step) ?? null, job.kind)
  const trimmed = reason.trim()
  if (required && trimmed.length === 0) return fail([{ field: 'reason', message: required.message }])
  return decide(job, step, 'confirm', { reason: required ? trimmed : null, choice: null, at })
}

export const TOUCH_RETRY_LABEL = '현재 손질 파일로 재시도'

export function canRetryTouch(step?: Pick<JobStep, 'id' | 'state' | 'cause'> | null): boolean {
  return step?.id === '04-touch' && step.state === 'failed' && step.cause === 'tool'
}

export function requestRedo(job: MakeJob, step: StepId, reason: string, at: string, discardPlacement = false, markup?: MarkupRef): Result<DecisionsFile> {
  if (markup && ((step !== '01-design' && step !== '04-touch') || job.steps.find(s => s.id === step)?.attempt !== markup.attempt)) {
    return fail([{ field: 'markup', message: '그림이 바뀌었습니다. 새 원본에서 다시 표시하세요.' }])
  }
  const resumeTouch = !markup && canRetryTouch(job.steps.find((s) => s.id === step))
  const trimmed = reason.trim() || (resumeTouch ? TOUCH_RETRY_LABEL : '')
  if (trimmed.length === 0) return fail([{ field: 'reason', message: '다시 할 이유를 적습니다.' }])
  if (discardPlacement && (job.kind !== 'map' || !job.steps.some((s) => s.id === '05-map' && s.placementRecovery?.step === step))) {
    return fail([{ field: 'step', message: '복구할 배치 다시 요청이 없습니다.' }])
  }
  return decide(job, step, 'redo', { reason: trimmed, choice: null, at, ...(discardPlacement && { discardPlacement }), ...(resumeTouch && { resumeTouch }), ...(markup && { markup }) })
}

/**
 * Why the skeleton cannot be changed after the start now; null = it can (뼈대 고치기, 2026-11-22). The change starts
 * again from the design, so it waits for a running step and for a decision the agent has not handled; any state of the
 * first step will do, a finished character too (its animations were made on the old skeleton).
 */
export function skeletonChangeRefusal(job: Pick<MakeJob, 'kind' | 'started' | 'broken' | 'steps'>): string | null {
  if (job.kind !== 'character') return '캐릭터만 뼈대를 고칠 수 있습니다.'
  if (!job.started) return '아직 시작하지 않았습니다. ‘뼈대 편집’에서 바로 고치면 됩니다.'
  if (job.broken !== null) return job.broken
  if (job.steps.some((s) => s.state === 'running')) return '에이전트가 작업하는 중입니다. 끝나거나 멈춘 뒤 뼈대를 고칩니다.'
  if (job.steps.some((s) => s.waiting !== null)) return '저장한 결정이 아직 처리되지 않았습니다. 에이전트가 이어서 하면 처리됩니다.'
  return null
}

/** The skeleton changed after the start: a redo of the first step that carries the new spec.json's hash. */
export function requestSkeletonChange(job: MakeJob, reason: string, at: string, specSha256: string): Result<DecisionsFile> {
  const why = skeletonChangeRefusal(job)
  if (why !== null) return fail([{ field: 'skeleton', message: why }])
  const first = job.steps[0]
  return ok(appendDecision({ version: 1, char: job.char, decisions: job.decisions }, {
    step: first.id, kind: 'redo', reason: reason.trim() || '뼈대를 고쳤습니다.', choice: null, at, skeletonChange: { specSha256 }
  }))
}

export function designReadyForRejectedPick(job: MakeJob): boolean {
  const [design, ...later] = job.steps
  return job.broken === null && design?.id === '01-design' &&
    (design.state === 'failed' || design.state === 'needs_review') &&
    job.steps.every((s) => s.waiting === null) &&
    later.every((s) => s.state === 'pending' && s.startedAt === null && s.endedAt === null)
}

export function pickCandidate(job: MakeJob, step: StepId, choice: string, at: string, rejectedReason?: string): Result<DecisionsFile> {
  if (rejectedReason !== undefined) {
    if (step !== '01-design' || !designReadyForRejectedPick(job) || job.steps[0].candidates.includes(choice) || !rejectedReason.trim()) {
      return fail([{ field: 'choice', message: '지금 이 후보를 고를 수 없습니다. 후보를 다시 확인하세요.' }])
    }
    return ok(appendDecision({ version: 1, char: job.char, decisions: job.decisions }, {
      step, kind: 'pick', choice, at, fromRejected: true, reason: rejectedReason.trim()
    }))
  }
  const s = job.steps.find((x) => x.id === step)
  if (s !== undefined && !s.candidates.includes(choice)) return fail([{ field: 'choice', message: '후보 중에서 고릅니다.' }])
  return decide(job, step, 'pick', { reason: null, choice, at })
}

export function requestFix(job: MakeJob, step: StepId, edits: FixEdits, reason: string, at: string): Result<DecisionsFile> {
  if (!isFixEdits(step, edits)) return fail([{ field: 'edits', message: '고칠 위치를 먼저 표시하세요.' }])
  const trimmed = reason.trim()
  return decide(job, step, 'fix', { edits, reason: trimmed || null, choice: null, at })
}
