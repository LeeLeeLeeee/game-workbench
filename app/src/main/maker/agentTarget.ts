// 만들기 as an agent target: how a run of it starts and what 할 일 and 에셋 목록 say about each made asset.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { MAKE_NO_PROGRESS, makerAgentLiveness, runProgressed, runSinceDecision, startFailed, type AgentStepProgress, type AgentTarget, queuePositionLabel } from '../../shared/agents'
import { CHARACTER_BASIS_NEXT_STEP, registrationChoiceNotice, ROOM_FIRST_PUBLISH_NOTICE, ROOM_UPDATE_NOTICE, roomMaterialNotice } from '../../shared/contracts/maker'
import { attachedStepPending, canRecheckDesign, currentStage, failedStageUserTask, failureRoute, finishing, makerStages, mapPlacementPending, stageTask } from '../../shared/maker/stages'
import { kindOf, type ReadyAssetKind } from '../../shared/maker/kinds'
import { confirmCheckRefusal, type JobStep, type MakeJob } from '../../shared/maker/job'
import { latestStepCompletion, makerRunOutcome } from '../../shared/makerRunOutcome'
import { CHAR_NAME } from '../../shared/maker/spec'
import type { TodoItem } from '../../shared/todo'
import type { AgentTargetAdapter, QueuedMakeDecision } from '../agents/targetRegistry'
import { assertMakerWritable, makerMigrationReason, migrationBusyText } from '../aixel/migrationFiles'
import { installedAixel, readManagedLock } from '../aixel/library'
import { hasRoomRegistration, registrationPreview, registeredCurrent, registeredFromMake } from '../assets/transfer'
import { withRegistrationDirectoryListing } from '../assets/registrationOutput'
import { getGame } from '../config'
import { resolveInside } from '../infra/pathGuard'
import { readSettings } from '../workbench'
import { activity, item, messageOf, stopped, type QueuedOf, type RunOf } from '../todoItems'
import { makeLaunch } from './commands'
import { installedRoomMaterialChanges } from './roomMaterialRevisions'
import { makeDisplayName } from './management'
import { characterCopiedTo } from './characterRegistration'
import { failedPartEdit } from './partEdits'
import { createMakeStore, makeDir } from './store'
import { getMake, type MakeStore } from './usecases'

/** Where one made asset is: on 할 일, a draft whose request is not saved yet, or already in the game. */
export interface MakeEntry {
  char: string
  title: string
  kind: ReadyAssetKind | null
  stage: string | null
  place: 'todo' | 'draft' | 'registered'
  item: TodoItem | null
  updatedAt: string
  registeredRoom?: boolean
  /** This registered map has an editable design stage. */
  mapDesign?: true
}

function latestStepResult(steps: readonly JobStep[]): AgentStepProgress['result'] {
  const latest = steps.filter((step) => step.endedAt &&
    (step.state === 'done' || step.state === 'needs_review' || step.state === 'failed'))
    .sort((a, b) => Date.parse(b.endedAt!) - Date.parse(a.endedAt!))[0]
  if (!latest?.endedAt) return undefined
  const at = latest.endedAt
  if (steps.some((step) => step.state === 'running' && step.startedAt && Date.parse(step.startedAt) >= Date.parse(at))) return undefined
  return latest.state === 'failed' ? { at, state: 'failed', reason: latest.message } : { at, state: 'succeeded', reason: null }
}

function pendingContinuation(job: MakeJob, dir: string, lastRun: ReturnType<RunOf>): QueuedMakeDecision | null {
  const index = job.steps.findIndex((step) => step.waiting !== null)
  if (index < 0) return null
  const held = job.steps[index]
  const decision = held.waiting
  if (decision?.kind !== 'pick' && decision?.kind !== 'confirm') return null
  const next = job.steps[index + 1]
  if (!next || next.id === '05-map' || next.state !== 'pending' ||
      next.startedAt != null || next.endedAt != null || next.attempt > 1) return null
  if (job.steps.some((step) => step.terrainRecovery || step.placementRecovery)) return null
  if (decision.kind === 'confirm' && confirmCheckRefusal(job.kind, held) !== null) return null
  if (runSinceDecision(lastRun, decision) !== null) return null
  const { id, at, kind, choice } = decision
  if (kind === 'pick') {
    if (choice === null || (!decision.fromRejected && !held.candidates.includes(choice))) return null
    try { resolveInside(dir, choice, { mustBeFile: true }) } catch { return null }
  }
  return { decisionId: id, decisionAt: at, stepId: held.id, nextStepId: next.id }
}

function makeEntry(gameId: string, game: string, store: MakeStore, char: string, runOf: RunOf, now: string, auto: boolean, queued: QueuedOf, installedDirs: ReadonlySet<string>, characterDir: string | null): MakeEntry | null {
  if (characterDir !== null && installedDirs.has(resolve(game, characterDir, char).normalize('NFC'))) return null
  if (makerMigrationReason(game, `art/make/${char}`) === migrationBusyText) return null
  const lock = readManagedLock(game, char)
  if (lock && (!('registeredDir' in lock) || installedDirs.has(resolve(game, lock.registeredDir).normalize('NFC')))) return null
  const target: AgentTarget = { kind: 'make', gameId, char }
  const lastRun = runOf(target)
  let title = char
  let registeredRoom = false
  try { title = makeDisplayName(game, char) } catch { /* the folder name */ }
  const entry = (item: TodoItem, kind: ReadyAssetKind | null = null, stage: string | null = null): MakeEntry => ({ char, title, kind, stage, place: 'todo', item, updatedAt: item.updatedAt, ...(registeredRoom ? { registeredRoom } : {}) })
  try {
    // getMake reads an unreadable spec.json as "no asset"; here it is an asset that stopped. A folder that lost it but
    // keeps its request or progress is one too.
    const spec = store.readSpec(char)
    if (spec === null) {
      const folder = join(makeDir(game), char)
      if (!['status.json', 'decisions.json', 'requests'].some((file) => existsSync(join(folder, file)))) return null
      return entry(stopped(target, title, '이 에셋의 설정 파일(spec.json)이 없습니다', `art/make/${char}/spec.json을 되살리거나 에셋을 지우세요`, lastRun, ''))
    }
    registeredRoom = spec.kind === 'map' && hasRoomRegistration(game, char)
  } catch (error) {
    return entry(stopped(target, title, `설정 파일(spec.json)을 읽을 수 없습니다: ${messageOf(error)}`, `art/make/${char}/spec.json을 고치세요`, lastRun, ''))
  }
  let view
  try {
    view = getMake(store, char, now)
  } catch (error) {
    return entry(stopped(target, title, `만든 기록 파일을 읽을 수 없습니다: ${messageOf(error)}`, '에셋 화면에서 ‘자세히’를 눌러 이유를 보세요', lastRun, ''))
  }
  if (view === null) return null
  // A run that ended before the decision now waiting neither blocks (its refused commands) nor explains the wait.
  const decision = view.job.steps.find((s) => s.waiting !== null)?.waiting
    ?? (mapPlacementPending(view.job) ? view.job.decisions.at(-1) : undefined) ?? null
  const run = runSinceDecision(lastRun, decision)
  const kind = kindOf(view.spec)
  const updatedAt = view.job.updatedAt ?? ''
  const registeredEntry: MakeEntry = { char, title, kind, stage: null, place: 'registered', item: null, updatedAt }
  if (kind === 'map' && view.job.steps.some((step) => step.id === '01-design')) registeredEntry.mapDesign = true
  const registration = registrationPreview(game, char, view)
  if (registration?.state === 'recovery-needed') {
    return entry(stopped(target, title, registration.reason ?? '중단된 등록 작업이 있습니다', '등록 일지를 확인하고 복원하세요', run, updatedAt), kind)
  }
  if (registration?.nextAction === 'update-workbench' && registration.reason) {
    const reason = registration.reason
    return entry({ ...item(target, 'stopped', title, reason, run, updatedAt), short: '막힘', blockedReason: reason }, kind)
  }
  const materials = registeredRoom && view.spec.kind === 'map' ? installedRoomMaterialChanges(game, char, view.spec.map) : []
  const materialNotice = materials.length ? roomMaterialNotice(materials) : null
  const needsMaterials = materialNotice ? entry(item(target, 'review', title,
    `${materialNotice} · 방 편집에서 게임에 다시 넣으세요`, run, updatedAt), kind) : registeredEntry
  if (!view.job.sent && view.fileProblem === null) {
    return registeredRoom ? needsMaterials : { char, title, kind, stage: null, place: 'draft', item: null, updatedAt: view.spec.createdAt }
  }
  if (view.fileProblem || view.job.broken) return entry(stopped(target, title, '만든 기록 파일을 읽을 수 없습니다', '에셋 화면에서 ‘자세히’를 눌러 이유를 보세요', run, updatedAt), kind)
  if (view.stale) return entry(item(target, 'stopped', title, view.job.hint, run, updatedAt), kind)
  // Its new 기준 그림 went to a copy (새 이름으로 복사): the game keeps this one's registered picture, nothing waits here.
  if (kind === 'character' && characterCopiedTo(game, view)) return registeredEntry
  const agent = makerAgentLiveness(lastRun, view.job)
  const stage = currentStage(makerStages(view.job, now, agent))
  const completedAt = latestStepCompletion(view.job.steps)
  const completedLater = completedAt !== null && run?.endedAt != null && Date.parse(completedAt) > Date.parse(run.endedAt)
  const progressed = run === null || completedLater || runProgressed(run, completedAt)
  const active = run?.state === 'running'
  const at = (made: TodoItem): MakeEntry => {
    const warning = !active && !progressed && made.group !== 'running' ? run?.warning : undefined
    if (warning && !made.blockedReason && !made.task.includes(warning)) made = { ...made, task: `${made.task} · 주의: ${warning}` }
    if (materialNotice) made = { ...made, task: `${materialNotice} · ${made.task}` }
    return entry(made, kind, stage.id === 'complete' ? null : stage.label)
  }
  const blocker = active || run?.state === 'stopped' || progressed ? undefined : run?.blockedReason
  const blocked = (reason: string, next: string): MakeEntry => at({
    ...stopped(target, title, reason, next, run, updatedAt), short: '막힘', blockedReason: reason
  })
  if (registration?.nextAction === 'recover-room-placement' && registration.reason &&
      !view.job.steps.some((s) => s.waiting || s.state === 'running' || s.placementRecovery)) {
    return blocked(registration.reason, '제작 화면에서 배치 복구를 시작하세요')
  }
  const working = (): MakeEntry => at(item(target, 'running', title,
    `${active ? run.stage ?? stage.label : stage.label} · ${activity(run, '에이전트가 작업 중입니다')}`, run, updatedAt))
  if (stage.state === 'done') {
    // Opening an older room creates a placement draft without a finalized export.
    if (registeredRoom && view.job.steps.length === 1 && !view.job.steps[0].outputs.length) return needsMaterials
    if (registration?.nextAction === 'publish-room-in-editor') return at(item(target, 'review', title, ROOM_FIRST_PUBLISH_NOTICE, run, updatedAt))
    if (registration) {
      if (registration.state === 'current') return needsMaterials
      if (registration.nextAction === 'preview-height-room' && registration.reason) {
        const reason = registration.reason
        return at({ ...item(target, 'stopped', title, reason, run, updatedAt), short: '확인 장면까지만', blockedReason: reason })
      }
      if (registration.state === 'blocked') return blocked(registration.reason ?? '등록이 막혔습니다',
        registration.nextAction === 'restore-character-basis' ? CHARACTER_BASIS_NEXT_STEP
          : registration.nextAction === 'review-room-passage' ? '방 편집 화면을 여세요' : '등록 미리보기에서 경로를 확인하세요')
      const task = registration.state === 'migrate' ? '등록 경로와 근거를 확인하고 이전하세요'
        : registration.state === 'repair' ? '등록 파일의 누락 경로를 확인하고 복구하세요'
          : registration.state === 'reinstall' ? '등록본이 게임에서 빠졌습니다. 다시 넣으세요'
            : registration.choicePaths?.length ? registrationChoiceNotice(registration.choicePaths)
              : registration.state === 'update' ? (kind === 'map' ? ROOM_UPDATE_NOTICE : '다시 만든 결과를 게임에 반영하세요') : '완성했습니다. 게임에 넣으세요'
      return at(item(target, 'review', title, task, run, updatedAt))
    }
    const outputs = view.job.steps.at(-1)?.outputs.map((o) => o.file) ?? []
    const registered = registeredFromMake(game, char, outputs)
    // Parts made again after the asset went in the game (2026-11-21): 게임에 넣기 puts the new ones in.
    if (registered === true && !registeredCurrent(game, char, view.job.steps.at(-1)?.id ?? '')) {
      return at(item(target, 'review', title, '다시 만든 결과를 게임에 반영하세요(게임에 넣기)', run, updatedAt))
    }
    if (registered === true) return needsMaterials
    if (registered === false) return at(stopped(target, title, '같은 이름의 에셋이 이미 게임에 들어 있습니다', '기존 에셋의 이름을 바꾸거나 옮긴 뒤 게임에 넣기를 다시 누르세요', run, updatedAt))
    return at(item(target, 'review', title, '완성했습니다. 게임에 넣으세요', run, updatedAt))
  }
  const waiting = queued(target)
  if (!active && waiting !== null) {
    return at({ ...item(target, 'running', title, `${stage.label} · 대기 · ${queuePositionLabel(waiting)}`, run, updatedAt), queued: waiting, short: '대기' })
  }
  if (stage.state === 'waiting') return materialNotice ? needsMaterials : null
  const runProblem = makerRunOutcome(run, completedAt)?.reason ?? null
  if (stage.state === 'failed') {
    if (canRecheckDesign(stage.step, view.job.kind, view.designFiles)) {
      return active ? working() : at(item(target, 'review', title, '디자인 실패 · 지금 후보를 다시 검사할 수 있습니다', run, updatedAt))
    }
    // The parts screen's own reading decides whether cells can move on this attempt (W30-2 review), as makerGet does.
    const partEdit = stage.step ? failedPartEdit(join(makeDir(game), char), char, stage.step) : null
    const task = failedStageUserTask(stage, { canPickRejected: Object.keys(view.rejectedPickReasons ?? {}).length > 0, partEdit })
    if (task !== null) return active ? working() : at(item(target, 'review', title, task, run, updatedAt))
    const action = failureRoute(stage.step, view.job.kind)?.task ?? '이유를 보고 다시 요청하세요'
    const reason = stage.reason ?? '이유가 기록되지 않았습니다'
    if (stage.step?.cause === 'tool') return active ? working() : blocked(reason, action)
    return at(stopped(target, title, `${stage.label} 실패: ${reason}`, action, run, updatedAt, true))
  }
  if (stage.state === 'review') {
    const saveCheck = stage.step?.checks.find((check) => check.id === 'aseprite' && !check.ok)
    if (saveCheck && stage.step?.id === '05-tileset') {
      return active ? working() : blocked(saveCheck.detail, '편집 도구를 확인하고 마무리를 다시 요청하세요')
    }
  }
  if (blocker) {
    return blocked(blocker, '실행 기록에서 명령과 이유를 확인하세요')
  }
  if (stage.state === 'running') return working()
  const denialsAreWarnings = progressed || run?.state === 'stopped' || run?.advanced !== undefined
  if (stage.state === 'review') return at(item(target, 'review', title, stageTask(stage, agent, auto), run, updatedAt, denialsAreWarnings))
  const next = stageTask(stage, agent, auto, false, startFailed(run))
  if (runProblem === MAKE_NO_PROGRESS) return at(stopped(target, title, runProblem, next, run, updatedAt, true))
  // A recorded last confirm says itself why it waits (확정했지만 게임에 넣지 못했습니다).
  const reason = finishing(stage) ? null : runProblem ?? (stage.state === 'before_run' ? '실행 전입니다' : null)
  // Nothing went wrong (no failed or stopped run, no refused command, not a confirm left out of the game): it waits for a run.
  const denied = !denialsAreWarnings && run !== null && !active && run.denied.length > 0
  const idle = stage.state === 'before_run' || stage.state === 'agent_turn'
  if (idle && !finishing(stage) && runProblem === null && !denied) {
    const row = item(target, 'idle', title, reason ? `${reason} · ${next}` : next, run, updatedAt, denialsAreWarnings)
    return at({ ...row, enqueueable: stage.state === 'before_run' && !view.job.started && lastRun === null ||
      stage.state === 'agent_turn' && !auto && pendingContinuation(view.job, join(game, view.dir), lastRun) !== null || undefined })
  }
  return at(reason ? stopped(target, title, reason, next, run, updatedAt, denialsAreWarnings)
    : item(target, 'stopped', title, next, run, updatedAt, denialsAreWarnings))
}

export function makeEntries(gameId: string, game: string, runOf: RunOf, now: string, auto: boolean, queued: QueuedOf,
  installedDirs?: ReadonlySet<string>): MakeEntry[] {
  const { characterDir } = readSettings(game)
  return withRegistrationDirectoryListing(game, entries => {
    const installed = installedDirs ?? new Set(installedAixel(game, entries).map(({ dir }) => resolve(game, dir).normalize('NFC')))
    const store = createMakeStore(game, undefined, entries)
    return store.listChars().flatMap((char) => makeEntry(gameId, game, store, char, runOf, now, auto, queued, installed, characterDir) ?? [])
  })
}

/** The make job's view now, or null when it cannot be read (a removed game, a broken file). */
function viewOf(target: Extract<AgentTarget, { kind: 'make' }>) {
  try {
    return getMake(createMakeStore(getGame(target.gameId).path), target.char, new Date().toISOString())
  } catch {
    return null
  }
}

// Recheck a queued run without the auto preference or the entry's own place in the queue.
function manualMakeRun(target: Extract<AgentTarget, { kind: 'make' }>, game: string, lastRun: ReturnType<RunOf>): 'first' | QueuedMakeDecision | null {
  const now = new Date().toISOString()
  const view = getMake(createMakeStore(game), target.char, now)
  if (!view || !view.job.sent || view.fileProblem || view.job.broken || view.stale) return null
  const stage = currentStage(makerStages(view.job, now, makerAgentLiveness(lastRun, view.job)))
  const registration = registrationPreview(game, target.char, view)
  if (registration?.state === 'recovery-needed' ||
      (registration?.nextAction === 'update-workbench' && registration.reason)) return null
  if (stage.state === 'before_run' && !view.job.started && lastRun === null) {
    return registration?.nextAction === 'recover-room-placement' && registration.reason ? null : 'first'
  }
  if (stage.state !== 'agent_turn' || finishing(stage)) return null
  return pendingContinuation(view.job, join(game, view.dir), lastRun)
}

export const makeTarget: AgentTargetAdapter<'make'> = {
  kind: 'make',
  buildLaunch: (target, gamePath, repoDir) => {
    if (!CHAR_NAME.test(target.char)) throw new Error('에셋 이름이 올바르지 않습니다.')
    assertMakerWritable(gamePath, `art/make/${target.char}`)
    const charDir = join(makeDir(gamePath), target.char)
    if (!existsSync(join(charDir, 'requests', 'manifest.json'))) throw new Error('아직 시작하지 않았습니다. ‘만들기 시작’을 누르세요.')
    const launch = makeLaunch(repoDir, charDir, gamePath)
    const store = createMakeStore(gamePath)
    const spec = store.readSpec(target.char)
    if (!spec || (spec.kind !== undefined && spec.kind !== 'character') || !spec.agyCandidates) return launch
    const design = store.readStatus(target.char)?.steps['01-design']
    if (design && (design.state !== 'pending' || design.attempt !== 1 || design.startedAt !== null)) return launch
    const superseded = store.readDecisions(target.char).decisions.some((decision) =>
      decision.step === '01-design' && (decision.kind === 'pick' || decision.kind === 'redo') && !design?.handled.includes(decision.id))
    return superseded ? launch : { ...launch, agyDesignDir: charDir }
  },
  lastDecision: (target) => {
    try {
      const last = createMakeStore(getGame(target.gameId).path).readDecisions(target.char).decisions.at(-1)
      return last === undefined ? null : { id: last.id, at: last.at }
    } catch {
      return undefined
    }
  },
  manualMakeRun,
  progress: (target) => {
    const view = viewOf(target)
    if (view === null) return undefined
    const stage = currentStage(makerStages(view.job, new Date().toISOString(), 'alive'))
    return {
      step: stage.step?.id ?? stage.id, at: latestStepCompletion(view.job.steps), result: latestStepResult(view.job.steps),
      stage: stage.label, assetKind: kindOf(view.spec)
    }
  },
  // Attached final stages have no confirm decision to consume before their first run.
  // The app handles a map's terrain confirmation itself, so its queued continuation has no unhandled decision.
  wantsAgent: (target) => {
    const view = viewOf(target)
    return view !== null && view.job.sent && !view.job.broken && !view.stale && (!view.job.started || view.job.steps.some((s) => s.waiting !== null) || mapPlacementPending(view.job) ||
      view.job.steps.some(s => s.id === view.job.current && attachedStepPending(s)))
  },
  isStillAgentTurn: (target) => {
    const view = viewOf(target)
    return view !== null && view.job.steps.some((s) => s.waiting !== null)
  },
  collectTodoItems: (gameId, gamePath, q) => makeEntries(gameId, gamePath, q.runOf, q.now, q.auto, q.queued).flatMap((entry) => entry.item ?? [])
}
