import { isRoomBoundaryProblem, ROOM_BOUNDARY_NOT_FOUND } from '../../../shared/maker/files'
import { PlayAddonUpdate } from '../../gym/PlayAddonUpdate'
import { GameCodeHandoff } from '../GameCodeHandoff'
import { withHumanCheckReason, type HumanCheckChoices } from '../../../shared/humanCheck'
import { HumanCheck, HumanCheckRedoNote } from './HumanCheck'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { FixEdits } from '../../../shared/maker/files'
import { confirmationReason, designReadyForRejectedPick } from '../../../shared/maker/job'
import { agentQueueNotice, autoRunNotice, MAKE_NO_PROGRESS, makerAgentLiveness, runProgressed, runSinceDecision, startFailed, strongerRetryModel, type AgentId, type AutoRun, type QueuePosition, type StrongerRetry } from '../../../shared/agents'
import { registrationChoiceNotice, ROOM_FIRST_PUBLISH_NOTICE, ROOM_UPDATE_NOTICE, roomMaterialNotice, type MakerRegistrationBackup, type RegistrationChoiceImages } from '../../../shared/contracts/maker'
import type { Problem } from '../../../shared/maker/result'
import { towards } from '../../../shared/particle'
import { currentStage, failedStageUserTask, failureRedoStep, finishing as finishingStage, makerStages, mapPlacementPending, STAGE_STATES, STAGE_TIERS, stageTask, stageUserAction, type StageId } from '../../../shared/maker/stages'
import { latestStepCompletion, makerRunOutcome, makerStepFailure } from '../../../shared/makerRunOutcome'
import { stoppedTask } from '../../../shared/todo'
import { stepById, type StepId } from '../../../shared/maker/steps'
import type { MakerActionResult, MakerView, MaterialRecoveryChoice, TouchPatchRect } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, ReviewLayout, ScreenHeader, useNarrow, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../../ui'
import { checkSummary, isImage, reviewEditKey } from './helpers'
import { DecisionDestination, useDestination } from '../../ui/AgentDestination'
import { RunPanel } from './RunPanel'
import { useAgentRun } from '../../ui/useAgentRun'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { useStartRun } from '../../ui/AgentHandoff'
import { decisionKeyIgnored } from '../../ui/decisionKeys'
import { MapOutput, type AppliedTerrainClassification } from './MapOutput'
import type { TerrainReviewSettings } from '../../../shared/maker/map'
import { ROOM_DOODLE_READ_PROBLEM, RoomDoodleToggles, useRequestedRoomDoodle } from './RoomDoodleOverlay'
import { isMapFix, readMapOutput, type MapFix } from '../../../shared/maker/map'
import type { MakerViewOf } from '../../../shared/types'
import { supportsDesignMarkup } from '../../../shared/markup'
import { DesignMarkup } from './progress/DesignMarkup'
import { CandidateReview, RejectedDesigns } from './progress/CandidateReview'
import { MakerImage, type ImageDoodle, type ImageOverlay } from './progress/MakerImage'
import { RoomDoodleRetry } from './progress/RoomDoodleRetry'
import { RedoRequest } from './progress/RedoRequest'
import { CheckList, StepDetails } from './progress/StepDetails'
import { ResultViews, StagePills } from './progress/StagePills'
import { RegistrationBackups } from './progress/RegistrationBackups'
import { RegistrationFileChoiceForm, RegistrationFinder } from './progress/RegistrationControls'
import { RoomPropIdeas } from './progress/RoomPropIdeas'
import { StageNotes, stageHelp } from './progress/StageNotes'
import { useAgentSettings, useAgentSettingsHub } from '../../wb/AgentSettingsContext'
import { useSessionSlot } from '../../wb/SessionMemoryContext'

interface PlacementDraft {
  gameId: string
  char: string
  attempt: number
  edits: MapFix | null
  recoveryDecision?: string
}

interface ProgressProps {
  gameId: string
  view: MakerView
  onChanged: () => void | Promise<void>
  onRequests: () => void
  registered: boolean
  onRegistered: (name: string, completion?: 'migration') => Promise<void>
  onRegistrationReceipt?: (backups: MakerRegistrationBackup[], notice?: string) => void
  /**
   * The decision screen (2026-11-14): one line of what to decide with the stage pills (할 일, `decision`) or 에셋 한 장's
   * numbered stages and 지금 상태 (`page`); the picture takes the room, and the keys 1–9 (후보), Enter (확정) and R
   * (다시 요청) decide.
   */
  layout: 'decision' | 'page'
  /** The asset was put in the game; 할 일 moves to the next item. */
  onDecided?: () => void
  /** A pick, a confirm the asset goes on from, 다시 요청 or 수정 요청 was saved (G-103): 할 일 stays on this asset. */
  onRequested?: () => void
  /** 방 전체 보기 in the review screen's 화면 머리 (할 일). */
  onOpenAsset?: () => void
  onNewAssetName?: () => void
  onOpenMaterial?: (name: string) => void
  onPlacementPaint?: () => void
  /** 에셋 한 장 (Make-*.dc.html): what its 화면 머리 and side panel add around the same review screen. */
  frame?: AssetFrame
  /** How the agent run goes: 확정하면 자동으로 이어서 실행 (the next action is the app's 실행, not a copied command); 대기 (the
   *  automatic run waits for a free agent and shows both queue positions; 실행 is replaced by 대기 취소);
   *  설정, offered beside a failed start's reason. */
  run?: { autoContinue?: boolean; queued?: QueuePosition | null; onOpenSettings?: () => void
    /** 할 일's 막힘 (U2-3): the agent stopped for a missing tool or a refused command; its words replace the stage's own. */
    blocked?: ScreenStatus | null }
}

/** 제작: user stages, one next action, large results first and the file protocol behind 자세히. */
export interface AssetFrame {
  back: { label: string; onClick: () => void }
  /** 종류 · what the kind fixed (screenOf(kind).summary). */
  meta: string
  /** Buttons beside 에셋 관리. */
  actions: ReactNode
  /** 에셋 관리: 뼈대 고치기, 이름 변경, 삭제, 파일 위치 열기 … */
  more: MoreItem[]
  /** Above the side panel's notes (a notice on arrival), and below them (자세히 정하기). */
  sideTop: ReactNode
  sideEnd: ReactNode
  /** Modal dialogs (이름 변경, 삭제), outside the side panel. */
  overlay: ReactNode
}

function RegistrationPictures({ gameId, char, path, approval }: { gameId: string; char: string; path: string; approval: string }) {
  const [images, setImages] = useState<RegistrationChoiceImages | null>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    void window.wb.makerRegistrationImages(gameId, char, path, approval).then(
      result => { if (active) setImages(result) },
      () => { if (active) setImages(null) }
    )
    return () => { active = false }
  }, [gameId, char, path, approval, retry])
  if (!images) return <div>
    <span role="status" className="caption">{images === null ? '비교 그림 읽기 실패' : '비교 그림 읽는 중'}</span>{' '}
    <Button disabled={images !== null} onClick={() => { setImages(undefined); setRetry((attempt) => attempt + 1) }}>다시 시도</Button>
  </div>
  return <>
    <div className="mk-registration-pictures">
      <figure><img src={images.game} alt="현재 게임 그림" /><figcaption>현재 게임 그림</figcaption></figure>
      <figure><img src={images.maker} alt="새 제작 그림" /><figcaption>새 제작 그림</figcaption></figure>
    </div>
    <p className="caption">{images.changedPixels === undefined ? '비교 그림 읽기 실패'
      : images.changedPixels === null ? '그림 크기가 다름 · 픽셀 수 비교 불가'
        : `바뀐 픽셀 ${images.changedPixels.toLocaleString('ko-KR')}개`}</p>
  </>
}

function WorkingStageNote({ task, progress }: { task: string; progress?: string }) {
  const view = useAgentSettings()
  const settingsHub = useAgentSettingsHub()
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const enable = async (): Promise<void> => {
    if (!view) return
    setSaving(true)
    setProblem('')
    try {
      settingsHub.saved(await window.wb.saveAgentSettings({ ...view.settings, notify: true }))
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setSaving(false)
    }
  }
  return <div className="mk-working-note">
    <span role="status">{task}{view?.settings.notify && ' · 완료 알림 켜짐'}</span>
    {view?.settings.notify === false && <Button disabled={saving} onClick={() => void enable()}>알림 켜기</Button>}
    {problem && <span role="alert">{problem}</span>}
    {progress !== undefined && <span className="caption" style={{ flexBasis: '100%' }}>{progress}</span>}
  </div>
}

export function Progress({ gameId, view, onChanged, onRequests, registered: alreadyRegistered, onRegistered, onRegistrationReceipt, layout, onDecided, onRequested, onOpenAsset, onNewAssetName, onOpenMaterial, onPlacementPaint, frame, run: runOptions = {} }: ProgressProps) {
  const { autoContinue = false, queued = null, onOpenSettings, blocked = null } = runOptions
  const { job, registration } = view
  const room = job.kind === 'map'
  const registered = registration ? registration.state === 'current' : alreadyRegistered
  const recovery = registration?.state === 'recovery-needed' ? registration : null
  const conflict = recovery?.conflict
  const journal = recovery?.journal
  const registrationBlocked = registration?.state === 'blocked'
  const firstRoomPublish = registration?.nextAction === 'publish-room-in-editor'
  const fileChoices = registration?.fileChoices
  const choicePaths = registration?.choicePaths
  const needsChoice = !!choicePaths?.length
  const otherRegistrationPaths = registration && needsChoice
    ? registration.files.filter(({ path, detail }) => !choicePaths.includes(path) &&
      detail !== '그대로' && detail !== '제작본과 같은 게임 파일 보존').map(({ path }) => path)
    : []
  const onlyEditorChoices = choicePaths?.every(path => path.endsWith('.aseprite'))
  const onlyPictureChoices = choicePaths?.every(path => path.endsWith('.png'))
  const replaceChoiceLabel = onlyPictureChoices ? '옛 그림 보관하고 새 그림으로 바꾸기'
    : onlyEditorChoices ? '옛 편집본 보관하고 새 편집본으로 바꾸기' : '게임 파일 보관하고 새 파일로 바꾸기'
  const keepChoiceLabel = onlyPictureChoices ? '게임 그림 유지'
    : onlyEditorChoices ? '게임 편집본 유지' : '선택한 게임 파일 유지'
  const pictureApproval = fileChoices?.token ?? registration?.approval ?? registration?.keepApproval
  const registrationLabel = registered ? (room ? '방 편집기에서 열기' : job.kind === 'material' ? '등록한 재질 보기' : '게임에 넣은 에셋 보기') : registration?.state === 'migrate' ? '등록 기록 이전'
    : registration?.state === 'repair' ? '누락 파일 복구'
      : registration?.state === 'update'
        ? registration.replacesReferencedPose ? '선택 자세를 새 그림으로 교체하고 다시 넣기'
          : registration.replacesPreserved ? '게임 파일 보관하고 새 파일로 바꾸기'
            : registration.approval ? '인수하고 게임에 다시 넣기' : '게임에 다시 넣기'
        : '게임에 넣기'
  /** 에셋 한 장: the same decision screen under numbered stages and one 지금 상태 box with the run. */
  const page = layout === 'page'
  // 할 일 shows one asset after another: its confirm button and candidates name the asset (Wave 27 D2).
  const inTodo = layout === 'decision'
  const assetName = view.displayName ?? view.char
  const candidatesTitle = room ? <p className="caption">방 콘셉트 후보</p> : inTodo ? <p className="caption">{assetName} 디자인 후보</p> : null
  const registrationFailed = job.kind === 'material' ? '확정했지만 등록하지 못했습니다' : '확정했지만 게임에 넣지 못했습니다'
  const manualAgent = useState<AgentId | null>(null)
  const destination = useDestination()
  const [notice, setNotice] = useState<string | AutoRun>()
  const [promptCopy, setPromptCopy] = useState<'복사됨' | '복사 실패'>()
  const assetKey = JSON.stringify([gameId, view.char])
  const [markupDialog, setMarkupDialog] = useState<{ assetKey: string; file: string; comparing: boolean } | null>(null)
  const [motionNotice, setMotionNotice] = useState<{ assetKey: string; message: string }>()
  const rejectedPickDialog = useRef<HTMLDialogElement>(null)
  const [pendingRejectedPick, setPendingRejectedPick] = useState<{
    assetKey: string; attempt: number; file: string; name: string; reason: string; userReason: string
  } | null>(null)
  const doodlePickDialog = useRef<HTMLDialogElement>(null)
  const pendingDoodlePick = useRef<{ assetKey: string; file: string } | null>(null)
  const [addonRetry, setAddonRetry] = useState<{ assetKey: string; message: string; run: () => void }>()
  const [migrationPrompt, setMigrationPrompt] = useState<{ assetKey: string; message: string }>()
  const [migratedAsset, setMigratedAsset] = useState<string>()
  const [receipt, setReceipt] = useState<{ assetKey: string; backups: MakerRegistrationBackup[] }>()
  const recentBackups = receipt?.assetKey === assetKey ? receipt.backups : []
  const showReplacementReceipt = recentBackups.length > 0 && registered
  const [selected, setSelected] = useState<StageId | null>(null)
  const [redoTarget, setRedoTarget] = useState<StepId | null>(null)
  const [detailsStage, setDetailsStage] = useState<StageId | null>(null)
  const [now, setNow] = useState(() => new Date().toISOString())
  const [outputControls, setOutputControls] = useState<HTMLDivElement | null>(null)
  const [mapHandoffGuidance, setMapHandoffGuidance] = useState<HTMLDivElement | null>(null)
  const defaultCandidateView = 'original'
  const candidateViewMemory = useSessionSlot<{ view: 'silhouette' | 'original' | null }>(
    'maker-candidate-view-surfaces', () => ({ view: null })
  )
  const [candidateView, setCandidateView] = useState(candidateViewMemory.view ?? defaultCandidateView)
  const [reason, setReason] = useState('')
  /** The room placement draft's 「… 함께 보내기」 (decision 4): the button and R both follow it. */
  const [sendRoomEdits, setSendRoomEdits] = useState(true)
  const [checksByAttempt, setChecksByAttempt] = useState<Record<string, HumanCheckChoices>>({})
  const [confirmReason, setConfirmReason] = useState('')
  const [designBackground, setDesignBackground] = useState<boolean>()
  const [terrainSettings, setTerrainSettings] = useState<TerrainReviewSettings>()
  const [sideChoice, setSideChoice] = useState<'first' | 'reverse'>()
  const [terrainRevision, setTerrainRevision] = useState<string | null>(null)
  const [terrainClassification, setTerrainClassification] = useState<AppliedTerrainClassification>()
  const [stepFix, setFix] = useState<FixEdits | null>(null)
  const drafts = useSessionSlot('map-placement-drafts', () => new Map<string, PlacementDraft>())
  const draftKey = JSON.stringify([gameId, view.char])
  const [placementDraft, setLocalDraft] = useState(() => drafts.get(draftKey) ?? null)
  const setPlacementDraft = useCallback((draft: PlacementDraft | null) => {
    if (draft) drafts.set(draftKey, draft)
    else drafts.delete(draftKey)
    setLocalDraft(draft)
  }, [drafts, draftKey])
  const hasPaintedDraft = placementDraft?.gameId === gameId && placementDraft.char === view.char && !!placementDraft.edits?.terrain.length
  useEffect(() => {
    if (hasPaintedDraft) onPlacementPaint?.()
  }, [hasPaintedDraft, onPlacementPaint])
  const [paintNotice, setPaintNotice] = useState('')
  const paintStep = useRef<{ char: string; id: string; attempt: number } | null>(null)
  const [problems, setProblems] = useState<Problem[]>([])
  /** A new object each time 다시 요청 asks for the cursor (the effect below moves it once). */
  const [focusTarget, setFocusTarget] = useState<{ field: 'reason' | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const reasonId = useId()
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const reasonInput = useRef<HTMLTextAreaElement>(null)
  const [doodleDirtyKey, setDoodleDirtyKey] = useState<string | null>(null)
  const requestPanel = useRef<HTMLElement>(null)
  const target = useMemo(() => ({ kind: 'make' as const, gameId, char: view.char }), [gameId, view.char])
  const run = useAgentRun(target)
  const shownNotice = typeof notice === 'string' ? notice : autoRunNotice(notice, run?.state === 'running')
  const startRun = useStartRun(target, manualAgent)
  const agent = makerAgentLiveness(run, job)
  const stages = makerStages(job, now, agent)
  const active = currentStage(stages)
  const mapPlacementStep = job.steps.find((s) => s.id === '05-map')
  const placementRecovery = mapPlacementStep?.placementRecovery
  const needsPlacementRecovery = registration?.nextAction === 'recover-room-placement'
  const recoveryStage = placementRecovery ? stages.find((s) => s.step?.id === placementRecovery.step) : undefined
  // A pick or confirm moves the stages on at once; the screen keeps what was just decided (저장한 결정) until the agent records it.
  const stage = stages.find((s) => s.id === selected) ?? stages.find((s) => s.step?.waiting)
    ?? recoveryStage ?? stages.find((s) => s.step?.terrainRecovery && ['needs_review', 'done'].includes(s.step.state)) ?? active
  const stageSteps = job.steps.filter((s) => stage.steps.includes(s.id))
  const step = stage.step ?? job.steps[job.steps.length - 1]
  const humanCheck = view.humanCheck?.[step.id]
  const checkKey = JSON.stringify([assetKey, step.id, step.attempt])
  const checkChoices = checksByAttempt[checkKey] ?? {}
  const oddChecks = humanCheck?.items.filter(item => checkChoices[item.id] === 'odd') ?? []
  const editingPlacement = step.id === '05-map'
  const localPlacement = editingPlacement && placementDraft?.gameId === gameId && placementDraft.char === view.char ? placementDraft : null
  const rebasedCells = localPlacement?.edits && localPlacement.attempt !== step.attempt ? localPlacement.edits.terrain : null
  const localFix = rebasedCells === null ? localPlacement?.edits ?? null
    : rebasedCells.length > 0 ? { terrain: rebasedCells, props: [] } : null
  const recovered = editingPlacement && step.canFix && !placementRecovery ? step.placementDraft : undefined
  const unrestored = recovered?.decision !== localPlacement?.recoveryDecision ? recovered : undefined
  const mapSettings = view.spec.kind === 'map' ? view.spec.map : null
  const { data: rebuilt } = useWorkbenchQuery(async (wb) => {
    if (!unrestored?.props?.length || !mapSettings) return null
    const map = readMapOutput(await wb.makerJson(gameId, view.char, 'map.json'), mapSettings)
    return map && { assetKey, decision: unrestored.decision, attempt: step.attempt, props: map.props }
  }, [assetKey, gameId, view.char, mapSettings, unrestored, step.attempt], { gameId, scopes: ['maker'] })
  const matchesRebuild = rebuilt && rebuilt.assetKey === assetKey && rebuilt.decision === unrestored?.decision && rebuilt.attempt === step.attempt
  const restoredProps = matchesRebuild
    ? (unrestored?.props ?? []).flatMap(({ source, x, y }) => {
      if (!source || (source.x === x && source.y === y)) return []
      const same = rebuilt.props.flatMap((prop, index) =>
        prop.name === source.name && prop.x === source.x && prop.y === source.y ? [index] : [])
      return same.length === 1 ? [{ index: same[0], x, y }] : []
    }) : []
  const restored = unrestored ? {
    terrain: [...new Map([...unrestored.cells, ...(localFix?.terrain ?? [])].map((cell) => [`${cell.x},${cell.y}`, cell])).values()],
    props: [...new Map([...restoredProps, ...(localFix?.props ?? [])].map((prop) => [prop.index, prop])).values()],
  } : null
  const placementFix = isMapFix(restored) ? restored : localFix
  const recoveredCells = unrestored?.cells.length ?? 0
  const unmatchedProps = matchesRebuild
    ? (unrestored?.props?.length ?? 0) - restoredProps.length : 0
  const fix = editingPlacement ? placementFix : stepFix
  const rebaseNotice = step.canFix && rebasedCells?.length
    ? `미반영 칸 ${rebasedCells.length}개를 새 배치로 옮겼습니다.`
    : ''
  const editPlacement = useMemo(() => (edits: FixEdits | null): void => {
    const mapFix = isMapFix(edits) ? edits : null
    setPlacementDraft(mapFix || recovered ? { gameId, char: view.char, attempt: step.attempt, edits: mapFix, recoveryDecision: recovered?.decision } : null)
    if (mapFix?.terrain.length) onPlacementPaint?.()
  }, [gameId, view.char, step.attempt, recovered, setPlacementDraft, onPlacementPaint])
  const working = stage.id === active.id && ['running', 'stale'].includes(stage.state) && view.workingStage?.step === step.id ? view.workingStage : null
  const failedTarget = failureRedoStep(active.step, job.kind)
  const complete = stage.id === 'complete' && active.id === 'complete' && stage.state === 'done'
  const redoStages = stages.filter((s) => s.steps.length > 0)
  const lastStage = redoStages.at(-1)
  const defaultRedo = complete && lastStage ? job.steps.find((s) => lastStage.steps.includes(s.id)) : undefined
  // A past stage picked from the pills is the one asked again (R and 다시 요청); the failed stage's target is only its own.
  const failedTerrain = room && step.id === '02-pixel' && step.state === 'failed' && stage.id === active.id
  const roomConceptDone = room && stage.id === 'design' && step.id === '01-design' && (step.state === 'done' || step.waiting?.kind === 'pick')
  const redoStep = (!failedTerrain ? job.steps.find((s) => s.id === redoTarget) : undefined) ?? defaultRedo ?? (stage.id === active.id ? job.steps.find((s) => s.id === failedTarget) : undefined) ?? step
  const showingFailure = stage.id === active.id && active.state === 'failed'
  const failureRedoStage = stages.find((entry) => failedTarget !== null && entry.steps.includes(failedTarget)) ?? active
  const canRedo = redoStep.canRedo && (stage.id !== 'complete' || complete)
  const doodleKey = `${gameId}/${view.char}`
  const onRoomDoodleDirty = useCallback((dirty: boolean) => {
    setDoodleDirtyKey((current) => dirty ? doodleKey : current === doodleKey ? null : current)
  }, [doodleKey])
  const editRoomDoodle = canRedo && redoStep.id === '01-design' && view.spec.kind === 'map' && view.roomDoodleEditable === true
  const unsavedRoomDoodle = editRoomDoodle && doodleDirtyKey === doodleKey
  const frozen = view.fileProblem !== null || job.broken !== null || busy || recovery !== null
  /**
   * The last confirm was recorded but the asset is not in the game yet (the app stopped, or prepare could not record it):
   * 게임에 넣기 again; the run stays offered for a confirm only an agent can record.
   */
  const finishing = finishingStage(active)
  const needsRun = !view.stale && !frozen && ['before_run', 'agent_turn', 'stale'].includes(active.state)
  // Refused commands blocked the work unless the job moved on after the run, or a decision was saved since (as 할 일 counts them).
  const decision = job.steps.find((s) => s.waiting !== null)?.waiting
    ?? (mapPlacementPending(job) ? job.decisions.at(-1) : undefined) ?? null
  const blocking = runSinceDecision(run, decision)
  const stepFailure = makerStepFailure(blocking, active.step)
  const lastOutcome = stepFailure === null ? makerRunOutcome(blocking, latestStepCompletion(job.steps)) : null
  const noProgress = lastOutcome?.reason === MAKE_NO_PROGRESS
  const progressed = blocking === null || (runProgressed(blocking, job.updatedAt) && STAGE_TIERS[active.state] !== 'stopped')
  // After a pick or a confirm the agent moves on: my next turn is the stage after this one.
  const upcoming = active.step?.waiting && ['pick', 'confirm'].includes(active.step.waiting.kind) ? stages[stages.indexOf(active) + 1] ?? active : active
  // The list drops the queue position before the process starts, so wait for main before offering 실행.
  const { data: pendingRun, error: waitingProblem } = useWorkbenchQuery(async wb => ({ target, state: await wb.agentWaiting(target) }),
    [target], { gameId, scopes: ['maker'] })
  const waitingKnown = pendingRun?.target === target
  const waitingState = waitingKnown ? pendingRun.state : null
  const preparing = waitingState === 'starting'
  const agentRunning = run?.state === 'running'
  const waiting = (queued !== null || waitingState !== null) && !agentRunning
  const agentBusy = agentRunning || waiting
  const strongerStep = !failedTerrain && showingFailure && step.canRedo && (step.failureCount ?? 0) >= 2 ? step : null
  const repeatedFailure = strongerStep !== null
  const { data: retryModels } = useWorkbenchQuery(async wb => repeatedFailure ? wb.agentModels() : null, [repeatedFailure], { scopes: ['settings'] })
  const retryAgent = manualAgent[0] ?? destination?.settings.defaultAgent
  const retryModel = repeatedFailure && retryModels && destination && retryAgent
    ? strongerRetryModel(destination.settings, retryAgent, retryModels) : undefined
  const checkingWaiting = !waitingKnown && !agentBusy
  const queueNotice = queued !== null ? agentQueueNotice(queued) : '대기 중'
  const queueLine = <div className="mk-queue" role="status" data-queue-space={agentQueueNotice({ game: 1, total: 1 })}>
    <p>{checkingWaiting ? waitingProblem ?? '실행 상태 읽는 중' : preparing ? '실행 준비 중'
      : queueNotice}</p>
    {checkingWaiting ? <span className="btn btn-ghost mk-run-placeholder" aria-hidden="true">대기 취소</span>
      : <Button disabled={busy} onClick={() => void window.wb.agentRunStop(target).catch((e: unknown) => setProblems([{ field: 'ipc', message: errorText(e) }]))}>{preparing ? '멈추기' : '대기 취소'}</Button>}
  </div>
  // 할 일 shows only the work in progress or the run to start, not a finished run's box; 에셋 한 장 keeps the last run.
  const showRun = page ? !view.stale && (needsRun || run !== null) : needsRun || (!view.stale && run !== null && run.state === 'running')
  // 실행 is the next thing to do: the screen's 주 버튼 in its 화면 머리; the side panel keeps the agent to run with (2026-11-25).
  const terrainView = view.spec.kind === 'map' && step.id === '02-pixel' && ['needs_review', 'done'].includes(step.state)
    && (stage.id !== active.id || stage.state === 'review')
    ? view as MakerViewOf<'map'> : null
  const terrainConfirmed = terrainView !== null && stage.state === 'done'
  const gateStep = terrainView ? (!terrainConfirmed && step.canConfirm ? step : null) : active.step?.canConfirm ? active.step : null
  const redoWithoutProgress = noProgress && active.state !== 'failed' && canRedo && active.step?.id === redoStep.id
  const runInHead = showRun && needsRun && !redoWithoutProgress && !finishing && run?.state !== 'running' && !terrainConfirmed && (!terrainView || !gateStep)
  const waitingInSide = waiting || checkingWaiting
  const requiredReason = confirmationReason(gateStep, job.kind)
  const design = job.steps.find((s) => s.id === '01-design')
  // A failed 02 lets the candidates be picked again (job.ts failedAfter): on 디자인, and on the failed 픽셀 그림 beside its
  // reason; after that pick they stay with 고름 until the agent takes it up.
  const repick = design !== undefined && design.state === 'done' && design.candidates.length > 0 && (design.canPick || design.waiting?.kind === 'pick')
  const pickStep = step.id === '01-design' && (['needs_review', 'failed'].includes(step.state) || repick) ? step
    : stage.id === 'pixel' && stage.state === 'failed' && repick ? design : null
  const picking = pickStep !== null && pickStep.candidates.length > 0
  const confirmsDesignRedo = design?.state === 'done' && job.steps.slice(job.steps.indexOf(design) + 1).some(later => later.state !== 'pending')
  const showDesignMarkup = step.id === '01-design' && supportsDesignMarkup(job.kind) && !view.fileProblem
  const editDesign = showDesignMarkup && design?.canRedo && !frozen
    ? (file: string) => setMarkupDialog({ assetKey, file, comparing: false }) : undefined
  const compareDesign = showDesignMarkup && design &&
    job.decisions.some(dec => dec.step === '01-design' && dec.kind === 'redo' && dec.markup?.attempt === design.attempt - 1)
    ? (file: string) => setMarkupDialog({ assetKey, file, comparing: true }) : undefined
  /** 디자인's tries a check kept off the list, with why (G-069): beside the candidates, or alone when none was listed (P2-1). */
  const rejected = step.id === '01-design' && ['failed', 'needs_review'].includes(step.state) ? view.rejected ?? [] : []
  const hasDesignSheet = pickStep?.id === '01-design' && Boolean(view.designSheet || view.agyDesignSheet)
  const reserveAgyDesignNote = step.id === '01-design' && view.designSources !== undefined
  const agyDesignWarning = reserveAgyDesignNote ? step.checks.find(check => check.id === 'agyDesign')?.detail : undefined
  const rejectedPickDisabled = frozen || view.stale || waiting || run?.state === 'running'
  const rejectedPick = pickStep && {
    step: pickStep,
    disabled: rejectedPickDisabled,
    onPick: (file: string, name: string, reason: string) => {
      setPendingRejectedPick({ assetKey, attempt: pickStep.attempt, file, name, reason, userReason: '' })
      rejectedPickDialog.current?.showModal()
    }
  }
  const canConfirmRejectedPick = pendingRejectedPick !== null && pendingRejectedPick.assetKey === assetKey &&
    pendingRejectedPick.attempt === pickStep?.attempt && !rejectedPickDisabled && Boolean(pendingRejectedPick.userReason.trim()) &&
    view.rejectedPickReasons?.[pendingRejectedPick.file] === pendingRejectedPick.reason
  const confirmRejectedPick = (): void => {
    if (!pendingRejectedPick || !canConfirmRejectedPick) return
    const { file } = pendingRejectedPick
    rejectedPickDialog.current?.close()
    setSelected(null)
    void act(() => window.wb.makerPick(gameId, view.char, '01-design', file, true))
  }
  /** The last pick (the design 02 failed on), marked among the candidates offered again. */
  const lastChoice = job.decisions.filter((d) => d.step === '01-design' && d.kind === 'pick').at(-1)?.choice ?? null
  // The screen follows the pick to 디자인 (it holds the saved pick), also when it was made from the failed 픽셀 그림.
  const savePick = (file: string): void => {
    if (!pickStep?.canPick || frozen || !pickStep.candidates.includes(file)) return
    setSelected(null)
    void act(() => window.wb.makerPick(gameId, view.char, pickStep.id, file))
  }
  const pick = (file: string): void => {
    if (doodleDirtyKey === doodleKey) {
      pendingDoodlePick.current = { assetKey, file }
      doodlePickDialog.current?.showModal()
      return
    }
    savePick(file)
  }
  const version = job.updatedAt
  const reviewVersion = reviewEditKey(step)
  // Failures the user can resolve here are still their turn.
  const failureOptions = { canPickRejected: Object.keys(view.rejectedPickReasons ?? {}).length > 0, partEdit: view.partEdit ?? null }
  const userFix = failedStageUserTask(active, failureOptions)
  const task = view.fileProblem || job.broken ? '제작 기록 읽기 실패' : view.stale ? job.hint
    : stageTask(active, agent, autoContinue, waiting, startFailed(blocking), failureOptions)
  const canPickAfterVisualFailure = active.step?.id === '01-design' && !rejectedPickDisabled
    && failureOptions.canPickRejected && task === userFix
  const pickHint = '다시 요청 또는 후보 선택'
  const failureHint = stage.id === active.id && canPickAfterVisualFailure ? pickHint : undefined
  const resultSteps = stageSteps.slice(0, stageSteps.indexOf(step) + 1)
  const mainImage = resultSteps.flatMap((s) => s.outputs.filter((o) => isImage(o.file)).slice(0, 1)).at(-1)
  const displayImage = mainImage
  const failedConcept = failedTerrain ? design?.outputs.find(output => output.file.endsWith('.png')) : undefined
  const advancing = job.started && job.steps.some((s) => s.state === 'running' || s.state === 'pending')
  const hasUnsentEdits = fix !== null && !('cells' in fix) && terrainView === null
  const unsentMessage = stepById(step.id, job.kind).unsentMessage
  const placementEditCount = editingPlacement && isMapFix(fix) ? fix.terrain.length + fix.props.length : 0
  const placementConfirmNote = gateStep?.id === '05-map' && stage.id === active.id && !view.stale && hasUnsentEdits && placementEditCount > 0
  /** The last gate also puts the asset in the game (확정하고 게임에 넣기). */
  const lastGate = gateStep !== null && job.steps[job.steps.length - 1]?.id === gateStep.id
  const materialBlockers = lastGate || active.id === 'complete' || finishing ? view.mapMaterialBlockers ?? [] : []
  const compatibilityId = `${reasonId}-map-compatibility`
  const mapConfirmHint = lastGate && gateStep.id === '05-map' && stage.id === active.id && !view.stale
    && (view.mapRegistrationProblem || view.mapCompatibilityWarning)
  const publishHint = (view.mapRegistrationProblem || view.mapCompatibilityWarning) && <div>
    <div id={compatibilityId}>
      {view.mapRegistrationProblem && <p className="caption">{view.mapRegistrationProblem}</p>}
      {view.mapCompatibilityProblem && !view.mapRegistrationProblem?.includes(view.mapCompatibilityProblem) && <p className="caption">{view.mapCompatibilityProblem}</p>}
      {view.mapCompatibilityWarning && <GameCodeHandoff key={assetKey} gameId={gameId} room={view.char} />}
    </div>
  </div>
  const materialChanges = view.changedRoomMaterials ?? []
  const openRoomForMaterials = active.id === 'complete' && materialChanges.length > 0 && !recovery ? onOpenAsset : undefined
  const materialHint = materialBlockers.length > 0 && <div id={`${reasonId}-materials`}>{materialBlockers.map(({ name, message, pending }) =>
    <p className="caption" key={name}>{message}{pending && onOpenMaterial && <Button variant="text" onClick={() => onOpenMaterial(name)}>{name} 확정 화면 열기</Button>}</p>)}</div>
  const showDecisionDestination = stage.id === active.id && !terrainView && !view.stale && !lastGate && (gateStep !== null || (picking && pickStep.canPick) || rejected.some(file => view.rejectedPickReasons?.[file]))
  const canConfirmNow = gateStep !== null && view.asepriteUnexported?.step !== gateStep.id && (terrainView ? terrainRevision !== null : stage.id === active.id) && !view.stale && !frozen && !hasUnsentEdits && materialBlockers.length === 0 && (!lastGate || !view.mapRegistrationProblem) && (requiredReason === null || confirmReason.trim() !== '')
  const confirmTerrain = (): void => {
    if (!gateStep || !canConfirmNow || !terrainRevision) return
    const reclassification = terrainClassification?.revision === terrainRevision ? terrainClassification.selection : undefined
    const draft = { revision: terrainRevision, sideChoice, designBackground, settings: terrainSettings, cells: isMapFix(fix) ? fix.terrain : [], reclassification }
    void act(() => window.wb.makerConfirm(gameId, view.char, gateStep.id, confirmReason, draft), () => {
      setTerrainClassification(undefined)
      setSelected(null)
    })
  }
  const confirm = (): void => {
    if (!gateStep || !canConfirmNow) return
    if (terrainView) {
      confirmTerrain()
      return
    }
    void act(() => window.wb.makerConfirm(gameId, view.char, gateStep.id, confirmReason))
  }
  // The stages move on as soon as a pick or confirm is saved; this screen's notice and edits stay until the agent records it.
  const held = job.steps.find((s) => s.waiting !== null) ?? active.step
  useEffect(() => {
    setRedoTarget(null)
    setReason('')
    setConfirmReason('')
    // A message about the last decision (e.g. 게임에 넣지 못했습니다) belongs to that step, not the next one.
    setProblems([])
    setNotice(undefined)
    setPromptCopy(undefined)
    setCandidateView(candidateViewMemory.view ?? defaultCandidateView)
  }, [view.char, held?.id, held?.attempt, defaultCandidateView, candidateViewMemory])

  useEffect(() => {
    if (job.kind !== 'map' || busy) return
    const previous = paintStep.current
    paintStep.current = { char: view.char, id: step.id, attempt: step.attempt }
    if (!previous) return
    if (previous.char !== view.char) {
      setFix(null)
      setTerrainClassification(undefined)
      setPaintNotice('')
      return
    }
    const latestAttempt = job.steps.find((entry) => entry.id === previous.id)?.attempt
    if (latestAttempt !== previous.attempt || previous.id !== step.id) {
      const count = isMapFix(stepFix) ? stepFix.terrain.length : 0
      if (latestAttempt !== previous.attempt && count > 0) {
        setPaintNotice(`단계 변경으로 미반영 칸 ${count}개가 사라졌습니다.`)
      }
      setFix(null)
      setTerrainClassification(undefined)
    }
  }, [view.char, job.kind, job.steps, step.id, step.attempt, stepFix, busy])

  // Stale detection also advances while the agent has stopped writing files.
  useEffect(() => {
    setNow(new Date().toISOString())
    if (!advancing) return
    const timer = window.setInterval(() => setNow(new Date().toISOString()), 60_000)
    return () => window.clearInterval(timer)
  }, [advancing, job.updatedAt])

  const select = (id: StageId): void => {
    if (id === stage.id) return
    setSelected(id)
    setRedoTarget(null)
    setReason('')
    setFix(null)
    setPaintNotice('')
  }

  const fixInRequest = step.canFix
  // The cursor goes in 고칠 점 also where a fix goes with it (관절): the reason is still typed there.
  const focusReason = (): void => {
    setFocusTarget({ field: 'reason' })
  }

  // 다시 요청 opens with the cursor in its field right after it renders, not on a later frame: a late frame (busy or
  // covered window) pulled the cursor back after the user had left the field, so the next R was typed into it.
  useEffect(() => {
    if (focusTarget === null) return
    const fold = requestPanel.current?.closest<HTMLDetailsElement>('.mk-room-redo')
    if (fold) fold.open = true
    requestPanel.current?.scrollIntoView({ block: 'nearest' })
    if (focusTarget.field === 'reason') reasonInput.current?.focus({ preventScroll: true })
  }, [focusTarget])

  const showRegistrationReceipt = (backups: MakerRegistrationBackup[] = [], message?: string, migrated = false): boolean => {
    if (!backups.length && !message && (!onRegistrationReceipt || migrated)) return false
    if (backups.length) setReceipt({ assetKey, backups })
    if (message) setMotionNotice({ assetKey, message })
    onRegistrationReceipt?.(backups, message)
    return true
  }

  const act = async (call: () => Promise<MakerActionResult & { keepSelection?: boolean }>, onSaved?: () => void, request = false): Promise<void> => {
    setBusy(true)
    setMigrationPrompt(undefined)
    setAddonRetry(undefined)
    // 할 일 holds this asset from the start: main saves the decision and readies the agent before it answers, and the list
    // can change meanwhile. Only a registration moves on, once it has answered.
    onRequested?.()
    try {
      const result = await call()
      setProblems(result.ok ? [] : result.problems)
      if (!result.ok) return
      setReason('')
      setRedoTarget(null)
      setFix(null)
      onSaved?.()
      if (result.notice) setPaintNotice(result.notice)
      setNotice(result.autoRun)
      const receiptShown = result.register?.ok && showRegistrationReceipt(result.register.backups, result.register.notice)
      if (result.register && !result.register.ok) {
        if (result.register.addonOutdated) {
          setAddonRetry({ assetKey, message: result.register.message, run: finish })
        } else if (result.register.nextAction === 'migrate-registration') {
          setMigrationPrompt({ assetKey, message: `확정했습니다. ${result.register.message}` })
        } else if (result.register.nextAction !== 'restore-character-basis') {
          setProblems([{ field: 'register', message: `${registrationFailed}. ${result.register.message} 이유를 해결한 뒤 ${job.kind === 'material' ? '다시 등록할 수 있습니다.' : '다시 넣을 수 있습니다.'}` }])
        }
      }
      onChanged()
      if (result.register?.ok && !receiptShown) await onRegistered(view.char)
      // A failed 게임에 넣기 stays on screen with its reason (and the manual button once the job is complete). A pick or
      // a confirm stays too: it jumped to another asset's review (W29 밤 도둑). An item opened meanwhile keeps the screen.
      if (mounted.current && !request && !result.keepSelection && result.register?.ok && !receiptShown) onDecided?.()
    } catch (e) {
      setProblems([{ field: 'ipc', message: errorText(e) }])
    } finally {
      setBusy(false)
    }
  }

  // A redo that went through keeps the stage it asked for selected (1차 behavior; from 완성 the stage chosen in 어디부터 다시).
  const redo = (target = redoStep.id, why = withHumanCheckReason(reason, oddChecks), retry?: StrongerRetry): void => {
    if (target === '01-design' && unsavedRoomDoodle) return
    void act(() => window.wb.makerRedo(gameId, view.char, target, why, undefined, retry), () => {
      if (target === '05-map') setPlacementDraft(null)
      setSelected(stages.find((s) => s.steps.includes(target))?.id ?? null)
    }, true)
  }
  const startPlacementRecovery = (): void => {
    void act(() => window.wb.makerRedo(gameId, view.char, '05-map', '손상된 배치 파일 복구'),
      () => setSelected('finish'), true)
  }
  const openPlacementFile = (): void => {
    void window.wb.makerOpenPlacementFile(gameId, view.char).then((result) => {
      if (!result.ok) setProblems([{ field: 'placement', message: result.message }])
    }, (error: unknown) => setProblems([{ field: 'placement', message: errorText(error) }]))
  }
  const rebuildPlacement = (): void => {
    if (!placementRecovery) return
    void act(() => window.wb.makerRedo(gameId, view.char, placementRecovery.step, '배치를 버리고 다시 만들기', true),
      () => { setPlacementDraft(null); setSelected(recoveryStage?.id ?? null) }, true)
  }
  const registerWithApproval = (approval?: string): void => { void act(async () => {
    setReceipt(undefined)
    const result = await window.wb.makerRegister(gameId, view.char, approval)
    if (!result.ok) {
      if (result.addonOutdated) setAddonRetry({ assetKey, message: result.message, run: () => registerWithApproval(approval) })
      onChanged()
      return { ok: false, problems: result.addonOutdated ? [] : [{ field: 'register', message: result.message }] }
    }
    const migration = registration?.state === 'migrate'
    if (migration || registration?.state === 'repair') {
      const updated = await window.wb.makerGet(gameId, view.char)
      if (updated?.registration?.state !== 'current') {
        if (migration) setMigratedAsset(assetKey)
        return { ok: true, keepSelection: true }
      }
    }
    setMigratedAsset(undefined)
    if (!showRegistrationReceipt(result.backups, result.notice, migration)) await onRegistered(view.char, migration ? 'migration' : undefined)
    return { ok: true }
  }) }
  const register = () => registerWithApproval(registration?.approval ?? registration?.revision)
  const openRegistered = (): void => { void act(async () => {
    await onRegistered(view.char)
    return { ok: true }
  }) }
  const recoverRegistration = async (choice?: MaterialRecoveryChoice): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.wb.makerRestoreRegistration(gameId, view.char, choice)
      setProblems(result.ok ? [] : [{ field: 'register', message: result.message }])
      onChanged()
      if (result.ok) {
        const updated = await window.wb.makerGet(gameId, view.char)
        if (updated?.registration?.state === 'current') {
          if (!showRegistrationReceipt(updated.registration.backups, page ? undefined : result.message)) {
            await onRegistered(view.char)
            onDecided?.()
          }
        } else {
          setNotice(result.message ?? '중단된 작업을 확인했습니다. 등록 미리보기에서 다음 작업을 확인하세요.')
          onRequested?.()
        }
      }
    } catch (error) {
      setProblems([{ field: 'ipc', message: errorText(error) }])
    } finally {
      setBusy(false)
    }
  }
  const finish = (): void => { void act(() => window.wb.makerFinish(gameId, view.char)) }
  const enterAction = canConfirmNow && !lastGate && !recovery ? confirm : null
  // 할 일 keys: 1–9 pick that candidate, Enter confirms, R opens 다시 요청 (or sends it once a reason is written).
  // Registered once per mount; the handler reads this render's state through the ref.
  const decisionKey = useRef<(e: KeyboardEvent) => void>(() => undefined)
  decisionKey.current = (e) => {
    if (decisionKeyIgnored(e) || frozen) return
    const n = Number(e.key)
    const choice = Number.isInteger(n) && n >= 1 ? pickStep?.candidates[n - 1] : undefined
    if (choice && pickStep?.canPick && pickStep.candidates.includes(choice)) {
      e.preventDefault()
      pick(choice)
      return
    }
    if (e.key === 'Enter' && enterAction) { e.preventDefault(); enterAction(); return }
    if (e.code !== 'KeyR' || !canRedo) return
    e.preventDefault()
    // R is the room's one 다시 요청: with 함께 보내기 on it sends the edits, as the button does.
    if (roomRedoWithEdits) { if (!unsavedRoomDoodle) sendFix(); return }
    if (reason.trim() !== '' || oddChecks.length > 0) redo()
    else focusReason()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => decisionKey.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 할 일: a main picture (640) takes the height the window gives it (todo.css), not the asset screen's 640×340 box.
  // `failed`: mark alpha problems on it (a candidate offered again after a failed 02 is not the failed picture).
  const showFinal = !working && !picking && (stage.id === 'finish' || (stage.id === 'complete' && stage.state === 'done'))
  const quarterMap = view.spec.kind === 'map' && view.spec.map.view === 'quarter'
  const designDoodleView = !working && (picking ? pickStep.id === '01-design' : step.id === '01-design' &&
    (displayImage !== undefined || quarterMap && rejected.length > 0))
  const requestedDoodle = useRequestedRoomDoodle(gameId, view.char, version,
    view.spec.kind === 'map' && Boolean(designDoodleView || terrainView || showFinal))
  const doodleSnapshot = requestedDoodle?.ok ? requestedDoodle.value : null
  const roomDoodle = doodleSnapshot?.doodle
  const [doodleOnDesign, setDoodleOnDesign] = useState(false)
  const designDoodle = designDoodleView && doodleSnapshot?.design ? { doodle: doodleSnapshot.design, shown: doodleOnDesign } : undefined
  const failedBoundary = failedTerrain && (isRoomBoundaryProblem(step.message) || step.checks.some(check => isRoomBoundaryProblem(check.detail)))
  const image = (file: string, caption: string, box: number, actual = false, boxHeight?: number, failed = step.state === 'failed', overlay?: ImageDoodle, patches?: readonly TouchPatchRect[] | null, stageOverlay?: ImageOverlay) => {
    const preview = quarterMap ? view.previews[file] : null
    const retryBoundary = failedBoundary && file === failedConcept?.file
    const checks = view.rejectedChecks?.[file] ?? []
    const previewBoundaryFailed = preview?.problems.some(isRoomBoundaryProblem) ||
      checks.some(check => isRoomBoundaryProblem(check.detail))
    const restoreCandidate = rejected.includes(file) && designReadyForRejectedPick(job) &&
      !checks.some(check => check.severity !== 'warning' && !isRoomBoundaryProblem(check.detail))
    const adjustBoundary = quarterMap && !rejectedPickDisabled && (retryBoundary ||
      (designDoodleView && (pickStep?.candidates.includes(file) || restoreCandidate) && previewBoundaryFailed))
    return <MakerImage
      key={file}
      gameId={gameId}
      char={view.char}
      file={file}
      version={version}
      box={box >= 640 ? 4096 : box}
      boxHeight={box >= 640 ? 4096 : boxHeight ?? 340}
      caption={caption}
      backdrop="dark"
      actual={actual}
      roomDoodle={overlay}
      patches={patches}
      stageOverlay={stageOverlay}
      boundaryReview={quarterMap && designDoodleView && file.startsWith('01-design/') && !previewBoundaryFailed}
      onSetBoundary={adjustBoundary ? async (sha256, box) => {
        const result = await window.wb.makerRoomBoundary(gameId, view.char, file, sha256, box, retryBoundary)
        if (!result.ok) return result.problems.map(({ message }) => message).join(' · ')
        if (retryBoundary) onRequested?.()
        await onChanged()
        return null
      } : undefined}
      mapBoundary={preview?.ok && preview.fits ? preview.mapBoundary : undefined}
      diagnose={failed ? step.id === '02-pixel' ? 'opaque' : 'binary' : undefined}
    />
  }

  const stageNotes = { jointsReopened: false, unsent: hasUnsentEdits && !placementConfirmNote ? { id: `${reasonId}-unsent`, message: unsentMessage } : null,
    picking: picking ? candidateView : null, touch: null }
  const helpItems = [
    ...stageHelp(stageNotes),
    ...(showFinal && room ? ['배치 초안을 확정하면 방 편집기에서 캐릭터, 출입구, 소품을 놓습니다.'] : [])
  ]
  const helpKey = helpItems.join('\n')
  const help = useMemo<ScreenHelp>(() => ({ items: helpItems, topic: 'make' }), [helpKey])
  useScreenHelp(help)
  const narrow = useNarrow()

  const meta = frame?.meta ?? '방'
  // Picking for the first time says so; picking again after a failed 픽셀 그림 keeps 멈춤 and its reason first.
  const offered = picking && pickStep.canPick && pickStep.waiting === null
  const choosing = offered && stage.id === active.id && !repick
  const outcome = needsRun && !waiting && !finishing && !needsPlacementRecovery && !terrainView && !offered
    && (active.state === 'before_run' || active.state === 'agent_turn') && !blocking?.blockedReason && !startFailed(blocking)
    ? lastOutcome : null
  const interrupted = outcome?.state === 'failed' || outcome?.state === 'stopped' ? outcome.reason : null
  const word = terrainView && !view.stale && !job.broken && !view.fileProblem ? (terrainConfirmed ? '확정됨' : '확인 대기') : choosing ? '다음' : view.fileProblem || job.broken || view.stale ? '멈춤' : active.id === 'complete' ? (registered ? (job.kind === 'material' ? '등록함' : '게임에 들어감') : '내 차례')
    : active.state === 'running' ? '에이전트 작업 중' : waiting ? '대기' : finishing || startFailed(blocking) && needsRun ? '멈춤' : userFix !== null ? '내 차례' : STAGE_STATES[active.state]
  // What comes after the agent's turn (Make-Progress.dc.html: 다음에 내가 할 일), on the same line as the state.
  const next = ['running', 'before_run', 'agent_turn', 'stale'].includes(active.state) && !finishing
    ? `다음에 내가 할 일: ${stageUserAction(upcoming.id, job.kind, stages[stages.indexOf(upcoming) + 1]?.id === 'complete')}` : null
  const currentTask = interrupted ? stoppedTask(interrupted, task)
    : active.state === 'running' && !view.stale && working?.redo ? `${working.redo.label} 다시 요청함` : task
  const confirmLabel = terrainView ? '칸 색상표 확정' : lastGate
    ? '확정하고 게임에 넣기'
    : autoContinue ? '확정하고 이어서 실행' : '확정'
  const summary = checkSummary(step.checks, job.kind, !showingFailure && ['needs_review', 'done'].includes(step.state))
  const showRegistration = !terrainView && active.id === 'complete' && !view.stale && !frozen && !registrationBlocked && !needsChoice && !fileChoices
  const showMigrationNotice = showRegistration && registration?.state === 'migrate'
  const requestSaved = room && job.sent && active.state === 'before_run' && runInHead && !waiting && !interrupted && !startFailed(blocking)
  const status = room && registered && (stage.id === 'complete' || step.id === '05-map' && step.state === 'done')
    ? { word: '배치 초안 · 게임에 넣음' }
    : materialChanges.length ? { word: roomMaterialNotice(materialChanges), live: true, wrap: true }
    : fileChoices ? { word: '게임 파일 처리 선택', live: true }
    : needsChoice && !registrationBlocked && migratedAsset === assetKey
    ? { word: '등록 기록을 옮겼습니다', live: true, wrap: true,
      rest: (choicePaths.some(path => path.endsWith('.png')) ? '새 그림은' : onlyEditorChoices ? '새 편집본은' : '새 제작 파일은')
        + ' 아직 들어가지 않았습니다. ' + registrationChoiceNotice(choicePaths) }
    : needsChoice && !registrationBlocked ? { word: registrationChoiceNotice(choicePaths), live: true, wrap: true }
    : showRegistration && migratedAsset === assetKey && !registered
    ? { word: '등록 기록을 옮겼습니다', rest: '확정한 결과는 아직 게임에 없습니다', live: true, wrap: true }
    : showMigrationNotice ? {
      word: migrationPrompt?.assetKey === assetKey ? migrationPrompt.message : '등록 기록을 새 형식으로 옮깁니다. 게임에서 쓰는 파일은 그대로 둡니다.',
      live: migrationPrompt?.assetKey === assetKey, wrap: true
    }
    : job.kind === 'map' && registration?.state === 'update' ? { word: ROOM_UPDATE_NOTICE, live: true, wrap: true }
    : firstRoomPublish ? { word: ROOM_FIRST_PUBLISH_NOTICE, wrap: true }
    : active.state === 'failed' && stepFailure !== null && !agentBusy && !view.stale
    ? { word, rest: stepFailure, live: true, wrap: true }
    : redoWithoutProgress && !agentBusy && !view.stale
    ? { word: '멈춤', rest: `${MAKE_NO_PROGRESS} · 고칠 점을 적고 다시 요청하세요`, live: true, wrap: true }
    : blocked ?? (requestSaved ? { word: '요청 저장됨', live: true }
      : { word: interrupted ? '멈춤' : word, rest: terrainView ? undefined : choosing ? `후보 선택 (1–${pickStep.candidates.length})` : offered && repick ? `${task} · 후보 다시 고르기 (1–${pickStep.candidates.length})` : next ? `${currentTask} · ${next}${working?.redo && registered ? ' · 게임에는 지난 그림' : ''}` : task })
  const sendFix = (): void => {
    if (fix !== null) void act(() => window.wb.makerFix(gameId, view.char, step.id, fix, withHumanCheckReason(reason, oddChecks)),
      editingPlacement ? () => setPlacementDraft(null) : undefined, true)
  }
  const roomEditsShown = job.kind === 'map' && step.id === '05-map'
  const roomRedoWithEdits = roomEditsShown && !complete && !failedTerrain && fixInRequest && fix !== null && sendRoomEdits
  const showSentDoodleNote = redoStep.id === '01-design'
  const hasSentDoodleNote = view.roomDoodle?.usable && view.job.started && (complete || showSentDoodleNote)
  const redoPanel = canRedo ? <RedoRequest id={reasonId} kind={job.kind} weapon={false} steps={{ redo: redoStep, shown: step }} withFix={!complete && !failedTerrain && fixInRequest} hasFix={fix !== null}
      label={failedTerrain ? redoStep.id === '01-design' ? '방 콘셉트 다시 요청' : '칸 색상표 다시 요청' : undefined}
      from={complete ? { stages: redoStages, registered, select: (s) => setRedoTarget(job.steps.find((entry) => s.steps.includes(entry.id))?.id ?? null) } : undefined}
      beforeReason={editRoomDoodle && view.spec.kind === 'map'
        ? <RoomDoodleRetry key={doodleKey} gameId={gameId} char={view.char} spec={view.spec} disabled={frozen}
          onDirty={onRoomDoodleDirty} onSaved={onChanged} />
        : hasSentDoodleNote
          ? <p className="caption" style={{ visibility: showSentDoodleNote ? 'visible' : 'hidden' }}>디자인 후보가 확정된 뒤에는 다시 요청에도 보낸 낙서 판을 씁니다.</p> : undefined}
      requestBlocked={unsavedRoomDoodle} hasReason={oddChecks.length > 0 || failedTerrain}
      stronger={!failedTerrain && strongerStep && retryAgent && retryModel && !agentBusy && decision === null
        ? { label: retryModel.label, step: strongerStep, onRetry: () => redo(strongerStep.id, undefined, { agent: retryAgent, model: retryModel.value, attempt: strongerStep.attempt }) }
        : undefined}
      afterReason={humanCheck && !humanCheck.problem && <HumanCheckRedoNote count={oddChecks.length} />}
      roomEdits={roomEditsShown ? { ...(isMapFix(fix) ? { cells: fix.terrain.length, props: fix.props.length } : { cells: 0, props: 0 }), send: sendRoomEdits, setSend: setSendRoomEdits } : undefined}
      dropsTouch={false} reason={{ value: reason, set: setReason, input: reasonInput, panel: requestPanel }} frozen={frozen} actions={{
        onFix: sendFix,
        onRedo: () => redo(redoStep.id, failedTerrain && !reason.trim() ? stage.reason ?? '칸 색상표 검사 문제를 고쳐 주세요.' : withHumanCheckReason(reason, oddChecks)) }} /> : null
  const candidateReview = picking ? <CandidateReview key={JSON.stringify([assetKey, pickStep.attempt])} view={view} pickStep={pickStep} candidateView={candidateView}
    repick={{ on: repick, lastChoice }} frozen={frozen} image={image} roomDoodle={designDoodle}
    onPick={pick} onCompareMarkup={compareDesign} rejected={rejected} rejectedPick={rejectedPick ?? undefined}
    onStage={step.id === '01-design'} stageMarkup={showDesignMarkup && design?.canRedo ? {
      gameId, confirmsLaterSteps: confirmsDesignRedo ?? false, disabled: frozen,
      onSent: result => { void act(() => Promise.resolve(result), () => setSelected('design'), true) }
    } : undefined} /> : null
  return <ReviewLayout
    className={room ? "mk-room-review" : undefined}
    rootLabel={page ? '에셋 한 장' : undefined} label={page ? '결과' : '결정'} overlay={<>{frame?.overlay}
      {markupDialog?.assetKey === assetKey && <DesignMarkup key={JSON.stringify(markupDialog)} gameId={gameId} char={view.char}
        file={markupDialog.file} comparing={markupDialog.comparing} confirmsLaterSteps={confirmsDesignRedo}
        onClose={() => setMarkupDialog(null)}
        onSent={result => {
          setMarkupDialog(null)
          void act(() => Promise.resolve(result), () => setSelected('design'), true)
        }} />}
      <dialog ref={rejectedPickDialog} className="mk-manage-dialog" aria-labelledby={reasonId + '-rejected-pick-title'}
        aria-describedby={reasonId + '-rejected-pick-note'} onClose={() => setPendingRejectedPick(null)} onKeyDown={event => event.stopPropagation()}>
        {pendingRejectedPick?.assetKey === assetKey && <>
          <h2 id={reasonId + '-rejected-pick-title'}>{pendingRejectedPick.name} 선택 확인</h2>
          <p id={reasonId + '-rejected-pick-note'}>{pendingRejectedPick.reason}</p>
          <label className="mk-rejected-pick-reason">
            이 그림을 고르는 이유
            <input className="input" value={pendingRejectedPick.userReason}
              onChange={event => setPendingRejectedPick({ ...pendingRejectedPick, userReason: event.target.value })} />
          </label>
          <div className="mk-basis-actions">
            <Button autoFocus onClick={() => rejectedPickDialog.current?.close()}>취소</Button>
            <Button disabled={!canConfirmRejectedPick}
              onClick={confirmRejectedPick}>받기</Button>
          </div>
        </>}
      </dialog>
      <dialog ref={doodlePickDialog} className="mk-manage-dialog" aria-labelledby={reasonId + '-doodle-pick-title'}
        aria-describedby={reasonId + '-doodle-pick-note'} onKeyDown={event => event.stopPropagation()}>
        <h2 id={reasonId + '-doodle-pick-title'}>저장하지 않은 낙서가 있습니다</h2>
        <p id={reasonId + '-doodle-pick-note'}>이 후보를 쓰면 저장하지 않은 수정이 사라집니다.</p>
        <div className="mk-basis-actions">
          <Button autoFocus onClick={() => doodlePickDialog.current?.close()}>편집 계속</Button>
          <Button onClick={() => {
            const pending = pendingDoodlePick.current
            doodlePickDialog.current?.close()
            if (pending?.assetKey === assetKey) savePick(pending.file)
          }}>버리고 진행</Button>
        </div>
      </dialog>
    </>}
    head={<><ScreenHeader back={frame?.back} title={view.displayName ?? view.char} meta={meta} status={status}
      actions={<>{frame?.actions}{onOpenAsset && !openRoomForMaterials && !firstRoomPublish && <Button onClick={onOpenAsset}>방 전체 보기</Button>}</>} more={frame?.more} moreLabel="에셋 관리"
      primary={<>
        {view.stale && <Button variant="primary" onClick={onRequests}>요청 다시 저장</Button>}
        {!roomConceptDone && !terrainView && active.state === 'review' && stage.id !== active.id && !view.stale && (
          <Button variant="primary" disabled={frozen} onClick={() => select(active.id)}>결과 확인</Button>
        )}
        {roomConceptDone && !view.stale && <Button variant="primary" disabled={frozen} onClick={() => select('pixel')}>칸 색상표 보기</Button>}
        {terrainConfirmed && !view.stale && <Button variant="primary" onClick={() => select('finish')}>배치 초안 보기</Button>}
        {failedTerrain && <Button variant="primary" disabled aria-describedby={reasonId + '-terrain-failure'}>칸 색상표 확정</Button>}
        {gateStep && (terrainView || stage.id === active.id) && !view.stale && (
          <div className={placementConfirmNote ? 'mk-room-placement-confirm' : undefined}>
            {placementConfirmNote && <p id={`${reasonId}-unsent`} className="caption">미반영 수정 · 다시 요청 또는 되돌리기</p>}
            <Button variant="primary" keycapAfter={lastGate ? undefined : 'Enter'} disabled={!canConfirmNow}
              aria-describedby={[materialBlockers.length > 0 && `${reasonId}-materials`, hasUnsentEdits && `${reasonId}-unsent`,
                requiredReason && `${reasonId}-confirm`, lastGate && publishHint && compatibilityId].filter(Boolean).join(' ') || undefined}
              {...inTodo && { title: `${assetName} ${confirmLabel}`, 'aria-label': `${assetName} ${confirmLabel}` }}
              onClick={confirm}>{inTodo ? <><span className="mk-confirm-name">{assetName}</span>{confirmLabel}</> : confirmLabel}</Button>
            {materialHint}{lastGate && !mapConfirmHint && publishHint}
          </div>
        )}
        {mapConfirmHint && view.mapCompatibilityWarning && <GameCodeHandoff key={assetKey} gameId={gameId} room={view.char}
          guidance={{ id: compatibilityId, host: mapHandoffGuidance }} />}
        {!terrainView && finishing && !view.stale && !frozen && (
          <><Button variant="primary" disabled={materialBlockers.length > 0 || !!view.mapRegistrationProblem}
            aria-describedby={[materialBlockers.length > 0 && `${reasonId}-materials`, publishHint && compatibilityId].filter(Boolean).join(' ') || undefined}
            onClick={finish}>게임에 넣기</Button>{materialHint}{publishHint}</>
        )}
        {!failedTerrain && !terrainView && active.state === 'failed' && !view.stale && !frozen && stage.id !== failureRedoStage.id &&
          <Button onClick={() => { select(failureRedoStage.id); setRedoTarget(failedTarget); focusReason() }}>{towards(failureRedoStage.label)} 이동</Button>}
        {!failedTerrain && runInHead && (waitingInSide ? <span className="btn btn-primary mk-run-placeholder" aria-hidden="true">실행</span>
          : <Button variant="primary" disabled={busy || startRun.agent === null} onClick={() => void startRun.start().then((why) => setProblems(why === null ? [] : [{ field: 'run', message: why }]))}>실행</Button>)}
        {firstRoomPublish && onOpenAsset && <Button variant="primary" onClick={onOpenAsset}>방 편집기에서 열기</Button>}
        {recovery ? <Button variant={conflict ? undefined : 'primary'} disabled={busy} onClick={() => void recoverRegistration()}>{conflict ? '복구 다시 확인' : '중단된 등록 복원'}</Button>
          : !terrainView && active.id === 'complete' && !view.stale && !frozen && (
            openRoomForMaterials ? <><Button variant="primary" onClick={openRoomForMaterials}>방 편집에서 다시 넣기</Button>{materialHint}</>
              : <>{showRegistration && <Button variant="primary" disabled={!registered && materialBlockers.length > 0}
                aria-describedby={[materialBlockers.length > 0 && `${reasonId}-materials`,
                  !registered && !showMigrationNotice && publishHint && compatibilityId].filter(Boolean).join(' ') || undefined}
                onClick={registered ? openRegistered : register}>{registrationLabel}</Button>}{materialHint}
                {showRegistration && !registered && !showMigrationNotice && publishHint}
                {registrationBlocked && view.mapRegistrationProblem && <>
                  <Button variant="primary" disabled aria-describedby={compatibilityId}>{registrationLabel}</Button>{publishHint}
                </>}</>
        )}
      </>} /></>}
    view={<>
      <StagePills page={page} narrow={narrow} stages={stages} active={active} shown={stage} waiting={waiting} onSelect={select} />
      <span className="view-gap" />
      <div className="mk-output-controls" ref={setOutputControls} />
      {designDoodle && <RoomDoodleToggles drawing={doodleOnDesign} onDrawing={() => {
        if (!doodleOnDesign && picking) setCandidateView('original')
        setDoodleOnDesign(!doodleOnDesign)
      }} />}
      <ResultViews candidates={!working && picking ? { view: candidateView, set: (next) => {
        candidateViewMemory.view = next
        setCandidateView(next)
        if (next === 'silhouette') setDoodleOnDesign(false)
      } } : null}
        backdrop={null} />
    </>}
    stage={<section aria-labelledby="mk-result-title" className="mk-result review-result" data-kind={job.kind} data-review={['finish', 'complete'].includes(stage.id)}>
      <h2 id="mk-result-title" className="sr-only">{stage.label}</h2>
      {reserveAgyDesignNote && <p className="caption mk-lines-2 mk-agy-design-note" role="status" title={agyDesignWarning}>{agyDesignWarning}</p>}
      {stage.id === active.id && stage.state === 'running' && <WorkingStageNote progress={view.workingStage?.progress} task={`${stage.label} · 작업 중`} />}
      <div className="mk-picture" data-working={working ? true : undefined}>
        {working ? (working.picture && image(working.picture.file, working.picture.caption, 640)) : <>
        {picking && !failedConcept && candidatesTitle}
        {failedConcept && <div className="mk-room-failure-picture">
          {image(failedConcept.file, '칸 색상표의 원본 방 콘셉트', 640, false, undefined, false)}
          <p className="caption">{failedBoundary ? ROOM_BOUNDARY_NOT_FOUND : redoStep.id === '01-design' ? '칸 색상표 만들기 실패' : '변환 멈춤'}</p>
        </div>}
        {failedConcept && candidateReview ? <details className="mk-room-redo">
          <summary>다른 콘셉트 후보 보기</summary>{candidateReview}
        </details> : candidateReview}
        {stage.id === 'complete' && stage.state === 'waiting' && <div className="mk-empty">완성 전</div>}
        {showFinal && view.spec.kind === 'map' && <MapOutput controls={outputControls} gameId={gameId}
          view={view as MakerViewOf<'map'>} version={reviewVersion} editable={stage.id === 'finish' && step.canFix && !frozen}
          backdrop="dark" edits={fix} onEdits={editingPlacement ? editPlacement : setFix} roomDoodle={roomDoodle} />}
        {terrainView && <MapOutput controls={outputControls} gameId={gameId} view={terrainView} version={version}
          editable={canConfirmNow} backdrop="dark" edits={fix} onEdits={setFix} onTerrainRevision={setTerrainRevision} onSideChoice={setSideChoice} designBackground={designBackground} onDesignBackground={setDesignBackground} onTerrainSettings={setTerrainSettings}
          terrainClassification={terrainClassification} onTerrainClassification={setTerrainClassification} roomDoodle={roomDoodle} />}
        {!failedConcept && !terrainView && !picking && stage.id !== 'finish' && stage.id !== 'complete' && (
          (rejected.length > 0 || hasDesignSheet) && !displayImage
            ? <>{candidatesTitle}<RejectedDesigns key={JSON.stringify([assetKey, step.attempt])}
              view={view} attempt={step.attempt} files={rejected} image={image} roomDoodle={designDoodle} rejectedPick={rejectedPick ?? undefined} /></>
            : displayImage ? <>
            {image(displayImage.file, stage.label, 640, false, undefined, undefined, designDoodle)}
            {editDesign && <Button onClick={() => editDesign(displayImage.file)}>고칠 곳 표시</Button>}
            {compareDesign && <Button onClick={() => compareDesign(displayImage.file)}>결과 위에 표시</Button>}
          </> : <div className="mk-empty">결과 없음</div>
        )}
        </>}
      </div>
    </section>}
    read={<>
      {requestedDoodle?.ok === false && <span className="secondary" role="status">{ROOM_DOODLE_READ_PROBLEM}</span>}
      {working && <span className="secondary">결과 없음</span>}
      {!working && summary && <span className="secondary read-shrink" title={summary}>{summary}</span>}
      <span className="read-gap" />
    </>}
    notice={paintNotice || rebaseNotice || recoveredCells > 0 || restoredProps.length > 0 || problems.length > 0 || addonRetry?.assetKey === assetKey ? <div className="mk-problems">
      {paintNotice && <p role="status">{paintNotice}</p>}
      {rebaseNotice && <p role="status">{rebaseNotice}</p>}
      {recoveredCells > 0 && <p role="status">복구한 칸 {recoveredCells}개</p>}
      {restoredProps.length > 0 && <p role="status">복구한 소품 이동 {restoredProps.length}개</p>}
      {problems.map((p) => <p key={p.field + p.message}>{p.message}</p>)}
      {addonRetry?.assetKey === assetKey && <>
        <p>{addonRetry.message}</p>
        <PlayAddonUpdate gameId={gameId} feature="shadowFreeRoom" onUpdated={addonRetry.run} />
      </>}
    </div> : undefined}
    side={<div className="mk-side review-side">
      {failedTerrain && <p id={reasonId + '-terrain-failure'} className="mk-room-failure-note">
        {failedBoundary ? ROOM_BOUNDARY_NOT_FOUND : redoStep.id === '01-design' ? '방 콘셉트 다시 요청 필요' : '칸 색상표 다시 요청 필요'}
      </p>}
      {room && ['design', 'pixel', 'finish'].includes(stage.id) && step.checks.length > 0 &&
        <section className="review-section mk-room-checks" aria-label="자동 검사">
          <h3>자동 검사</h3>
          <CheckList step={step} kind={job.kind} view={view} />
        </section>}
      {mapConfirmHint && <div id={compatibilityId}>
        {view.mapRegistrationProblem && <p className="caption">{view.mapRegistrationProblem}</p>}
        {view.mapCompatibilityProblem && !view.mapRegistrationProblem?.includes(view.mapCompatibilityProblem) && <p className="caption">{view.mapCompatibilityProblem}</p>}
        <div ref={setMapHandoffGuidance} />
      </div>}
      {needsPlacementRecovery && !placementRecovery && <section className="review-section" aria-label="배치 파일 복구">
        {onOpenAsset
          ? <Button onClick={onOpenAsset}>제작 화면에서 배치 복구</Button>
          : <Button disabled={frozen || !mapPlacementStep?.canRedo} onClick={startPlacementRecovery}>배치 파일 복구 시작</Button>}
      </section>}
      {placementRecovery && <section className="review-section" aria-label="배치 파일 복구">
        <p>{placementRecovery.message}</p>
        {placementRecovery.backup && <p>원본 보관 위치 <code>{placementRecovery.backup}</code></p>}
        <Button onClick={openPlacementFile}>배치 파일 열기</Button>
        <Button disabled={frozen || !recoveryStage?.step?.canRedo} onClick={() => redo(placementRecovery.step, '배치 파일 복구')}>배치 다시 요청</Button>
        <Button disabled={frozen || !recoveryStage?.step?.canRedo} onClick={rebuildPlacement}>배치를 버리고 다시 만들기</Button>
      </section>}
      {requiredReason && stage.id === active.id && <div className="mk-field">
        <label htmlFor={`${reasonId}-confirm`}>그대로 확정할 이유</label>
        <p className="caption">{requiredReason.caption}</p>
        <input id={`${reasonId}-confirm`} className="input" value={confirmReason} onChange={(e) => setConfirmReason(e.target.value)} />
      </div>}
      {frame?.sideTop}
      {registration && !firstRoomPublish && (active.id === 'complete' || recovery) && <section className="review-section" aria-label="등록 미리보기">
        <h3>등록 미리보기</h3>
        {registration.dir && <p className="caption">{registration.dir}</p>}
        {registration.reason && registration.reason !== view.mapRegistrationProblem && !showMigrationNotice && !conflict && !openRoomForMaterials && <p className="caption">{registration.reason}</p>}
        {registration.nextAction === 'find-registration' && <RegistrationFinder key={assetKey} gameId={gameId} char={view.char}
          previous={registration.registrationSearchPath} onChanged={onChanged} />}
        {registration.nextAction === 'new-asset-name' && (onNewAssetName || onOpenAsset) &&
          <Button disabled={busy} onClick={onNewAssetName ?? onOpenAsset}>{onNewAssetName ? '새 에셋' : '방 전체 보기'}</Button>}
        {registration.guidance && <p className="caption">{registration.guidance}</p>}
        {registration.nextAction === 'review-room-passage' && onOpenAsset && <Button onClick={onOpenAsset}>방 편집에서 통행 확인</Button>}
        {conflict && <div>
          <p>{conflict.cancelRegistration
            ? '편집본 보관 후 다시 등록할 수 있습니다.'
            : conflict.original ? '복구하면 두 파일을 모두 보관합니다.' : '게임에서 편집한 파일을 유지하면 복구를 마칩니다.'}</p>
          {conflict.current !== conflict.target && <p>게임 파일 없음 <code>{conflict.target}</code></p>}
          <p>{conflict.current === conflict.target ? '현재 파일' : '편집기가 늦게 저장한 파일'} <code>{conflict.current}</code></p>
          {conflict.original && <p>원본 보관 파일 <code>{conflict.original}</code></p>}
          {conflict.cancelRegistration
            ? <Button disabled={busy} onClick={() => void recoverRegistration({ token: conflict.token, use: 'archive' })}>편집본 보관하고 등록 취소</Button>
            : <Button disabled={busy} onClick={() => void recoverRegistration({ token: conflict.token, use: 'current' })}>
              {conflict.current === conflict.target ? '현재 파일 유지' : '편집본을 게임에 놓기'}
            </Button>}
          {conflict.original && <Button disabled={busy} onClick={() => void recoverRegistration({ token: conflict.token, use: 'original' })}>보관한 원본 복원</Button>}
        </div>}
        {journal && <Button onClick={() => void window.wb.revealInFinder(gameId, journal.replace(/\/journal$/, '/originals'))}>원본 보관 폴더 열기</Button>}
        {showReplacementReceipt && <p role="status">게임에 다시 넣었습니다.</p>}
        <RegistrationBackups gameId={gameId} backups={[
          ...recentBackups, ...(registration.backups ?? []).filter(file => !recentBackups.some(recent => recent.backup === file.backup))
        ]} replacements={recentBackups} />
        {openRoomForMaterials && <p>{materialChanges.some(({ needsCheck }) => needsCheck)
          ? '등록된 재료를 확인하고 방을 다시 넣으세요.' : '재료가 바뀌어 방을 다시 그려야 합니다.'}</p>}
        {!openRoomForMaterials && !showReplacementReceipt && registration.files.length > 0 && <ul>{registration.files.map(file =>
          <li key={file.path}>
            <code>{file.path}</code> · {choicePaths?.includes(file.path) ? '유지 또는 보관 후 교체' : file.detail}
            {choicePaths?.includes(file.path) && file.path.endsWith('.aseprite') && <>
              <p className="caption">게임 편집본이 제작 편집본과 다름</p>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 4 }}>
              </div>
            </>}
            {pictureApproval && file.path.endsWith('.png') && choicePaths?.includes(file.path) &&
              <RegistrationPictures key={JSON.stringify([gameId, view.char, file.path, pictureApproval])}
                gameId={gameId} char={view.char} path={file.path} approval={pictureApproval} />}
          </li>)}</ul>}
        {fileChoices && <RegistrationFileChoiceForm key={fileChoices.token} review={fileChoices}
          disabled={busy || frozen || !!view.stale} onApprove={registerWithApproval} />}
        {needsChoice && <div role="group" aria-label="게임 파일 처리 선택">
          {onlyEditorChoices && <>
            <p className="caption">기존 편집본에서 다시 내보내면 새 PNG를 덮어쓸 수 있습니다.</p>
          </>}
          {!onlyEditorChoices && registration.keepApproval && otherRegistrationPaths.length > 0 &&
            <p className="caption">유지를 골라도 {otherRegistrationPaths.join(', ')} 파일은 게임에 넣습니다.</p>}
          {registration.keepProblem && <p className="caption">유지 불가 · {registration.keepProblem}</p>}
          {registration.replaceProblem && <p className="caption">교체 불가 · {registration.replaceProblem}</p>}
          {publishHint}
          {registration.keepApproval && <Button aria-describedby={publishHint ? compatibilityId : undefined} disabled={frozen || view.stale} onClick={() => registerWithApproval(registration.keepApproval)}>
            {keepChoiceLabel}
          </Button>}
          {registration.approval && <Button aria-describedby={publishHint ? compatibilityId : undefined} disabled={frozen || view.stale} onClick={register}>{replaceChoiceLabel}</Button>}
        </div>}
      </section>}
      {working?.redo && <section className="review-section" aria-label="보낸 고칠 점">
        <h3>보낸 고칠 점</h3><span className="secondary">{working.redo.label}부터</span>
        {working.redo.reason && <p>{working.redo.reason}</p>}
      </section>}
      {motionNotice?.assetKey === assetKey && <p role="status">{motionNotice.message}</p>}
      {shownNotice && <p role="status" className="caption mk-notice">{shownNotice}</p>}
      {showDecisionDestination && <DecisionDestination manual={manualAgent[0]} selection={showRun && !waitingInSide && run?.state !== 'running' ? manualAgent : undefined} />}
      {showRun && <section aria-label="이어 가기" className="review-section mk-handoff">
        {/* Asked to give the agent the work by hand (자동 실행 off): its words are right here, not only under 직접 실행하기 (2026-11-22). */}
        {page && !autoContinue && needsRun && run?.state !== 'running' && view.runCommands.prompt && <div>
          <Button style={{ minHeight: 36 }} onClick={() => void navigator.clipboard.writeText(view.runCommands.prompt ?? '').then(() => setPromptCopy('복사됨'), () => setPromptCopy('복사 실패'))}>작업 지시 복사</Button>{' '}
          <span role="status" className="caption">{promptCopy}{promptCopy === '복사 실패' && ' · 직접 실행하기에서 복사'}</span>
        </div>}
        {waitingInSide ? queueLine : <RunPanel hidePromptCopy={Boolean(page && !autoContinue && needsRun && run?.state !== 'running' && view.runCommands.prompt)} selection={manualAgent} showDestination={!showDecisionDestination} gameId={gameId} char={view.char} commands={view.runCommands} compact progressed={progressed} makerStep={active.step} onOpenSettings={onOpenSettings} startInHead={runInHead} startBlocked={active.state === 'failed' || redoWithoutProgress} />}
      </section>}
      {showFinal && room && mapPlacementStep?.outputs.some(o => o.file === '05-map/prop-ideas.json') &&
        <RoomPropIdeas key={`${view.char}:${job.updatedAt}`} gameId={gameId} room={view.char} label={assetName} />}
      <StageNotes gameId={gameId} view={view} stage={stage} step={step} image={image} partsShown={false} notes={stageNotes} failureHint={failureHint}
        humanCheck={humanCheck && <HumanCheck review={humanCheck} choices={checkChoices}
        onChoose={(id, choice) => setChecksByAttempt(previous => ({
          ...previous, [checkKey]: { ...previous[checkKey], [id]: choice }
        }))}
        candidates={design?.candidates} />}
        saved={{ finishing, running: run?.state === 'running', queued: waiting, startFailed: startFailed(blocking) }} />
      <details className="review-fold" open={detailsStage === stage.id} onToggle={(e) => setDetailsStage(e.currentTarget.open ? stage.id : null)}>
        <summary>{stage.label} 자세히</summary>
        {detailsStage === stage.id && <StepDetails gameId={gameId} view={view} label={stage.label} steps={stage.id === 'complete' ? [step] : stageSteps} image={image}
          canRedo={stage.id !== 'complete' && !showingFailure} frozen={frozen}
          checksShown={room && ['design', 'pixel', 'finish'].includes(stage.id) && step.checks.length > 0 ? step.id : null}
          onRedoFrom={(id) => { setDetailsStage(null); setRedoTarget(id); setReason(''); focusReason() }} />}
      </details>
      {frame?.sideEnd}
      {placementEditCount > 0 && <p className="mk-room-edits" role="status">반영 안 한 수정 {placementEditCount}개</p>}
      {unmatchedProps > 0 && <p className="mk-room-failure-note">새 배치에서 찾지 못한 소품 {unmatchedProps}개 · 다시 배치 필요</p>}
    </div>}
    foot={redoPanel && (roomConceptDone || room && (complete || editingPlacement && step.state === 'done')
      ? <details key={stage.id} className="mk-room-redo"><summary>다시 요청</summary>{redoPanel}</details> : redoPanel)}
  />
}
