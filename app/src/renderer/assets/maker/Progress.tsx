import { ASSET_ROLES, isAssetRole, type AssetRegistrationMetadata, type AssetRole } from '../../../shared/contracts/assets'
import { AssetRoleOptions } from '../AssetRoleSelect'
import { GameCodeHandoff } from '../GameCodeHandoff'
import { withHumanCheckReason, type HumanCheckChoices } from '../../../shared/humanCheck'
import { HumanCheck, HumanCheckRedoNote } from './HumanCheck'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { FixEdits } from '../../../shared/maker/files'
import { canRetryTouch, confirmationReason } from '../../../shared/maker/job'
import { agentQueueNotice, autoRunNotice, MAKE_NO_PROGRESS, makerAgentLiveness, runProgressed, runSinceDecision, startFailed, strongerRetryModel, type AgentId, type AutoRun, type QueuePosition, type StrongerRetry } from '../../../shared/agents'
import { CHARACTER_BASIS_NEXT_STEP, poseAsepriteUnexportedMessage, registrationChoiceNotice, ROOM_FIRST_PUBLISH_NOTICE, ROOM_UPDATE_NOTICE, roomMaterialNotice, type MakerRegistrationBackup, type RegistrationChoiceImages } from '../../../shared/contracts/maker'
import type { Problem } from '../../../shared/maker/result'
import { towardsPart, type JointCheck } from './progress/partReview'
import { canRecheckDesign, currentStage, failedStageUserTask, failureRedoStep, finishReviewNote, finishing as finishingStage, makerStages, mapPlacementPending, STAGE_STATES, STAGE_TIERS, stageTask, stageUserAction, type StageId } from '../../../shared/maker/stages'
import { latestStepCompletion, makerRunOutcome, makerStepFailure } from '../../../shared/makerRunOutcome'
import { stoppedTask } from '../../../shared/todo'
import { ASSET_KINDS, singlePixelArt } from '../../../shared/maker/kinds'
import { PROP_LIGHT_FIX_LABEL, stepById, type StepId } from '../../../shared/maker/steps'
import type { MakerActionResult, MakerView, MaterialRecoveryChoice, TouchPatchRect } from '../../../shared/types'
import { errorText } from '../../input'
import { AsepriteButton } from '../AsepriteButton'
import { Button, MoreMenu, ReviewLayout, ScreenHeader, useNarrow, useScreenHelp, type MoreItem, type ScreenHelp, type ScreenStatus } from '../../ui'
import { automaticChecks, checkSummary, isImage, reviewEditKey } from './helpers'
import { DecisionDestination, useDestination } from '../../ui/AgentDestination'
import { RunPanel } from './RunPanel'
import { useAgentRun } from '../../ui/useAgentRun'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { useStartRun } from '../../ui/AgentHandoff'
import { decisionKeyIgnored } from '../../ui/decisionKeys'
import { CharacterScaleReview } from './CharacterScaleReview'
import { FinalOutput, OUTPUT_BACKDROPS } from './FinalOutput'
import { MapOutput, type AppliedTerrainClassification } from './MapOutput'
import type { TerrainReviewSettings } from '../../../shared/maker/map'
import { ROOM_DOODLE_READ_PROBLEM, RoomDoodleToggles, useRequestedRoomDoodle } from './RoomDoodleOverlay'
import { isMapFix, readMapOutput, type MapFix } from '../../../shared/maker/map'
import type { MakerViewOf } from '../../../shared/types'
import { PART_CONTROLS_HELP, PartReviewControls, usePartReview } from './PartReview'
import { WallRoomReview } from './WallOutput'
import { TouchCompare, type TouchMarks, type TouchView } from './TouchReview'
import { PixelComparison, PixelComparisonLoading, PixelWarnings } from './PixelComparison'
import { alignDesign, isComparisonDesign, useComparisonImages, warningRegions, type Rect } from './comparisonImages'
import { supportsDesignMarkup } from '../../../shared/markup'
import { DesignMarkup } from './progress/DesignMarkup'
import { CandidateReview, MaterialCandidateReview, RejectedDesigns } from './progress/CandidateReview'
import { jointWarnings } from './jointWarnings'
import { JointsReview, JointsWarnings } from './progress/JointsReview'
import { MakerImage, type Backdrop, type ImageDoodle, type ImageOverlay } from './progress/MakerImage'
import { partsReviewParts } from './progress/PartsReview'
import { RoomDoodleRetry } from './progress/RoomDoodleRetry'
import { RedoRequest } from './progress/RedoRequest'
import { CheckList, StepDetails } from './progress/StepDetails'
import { usePartEdit, type PartDraft } from './progress/usePartEdit'
import { ResultViews, StagePills } from './progress/StagePills'
import { RegistrationBackups } from './progress/RegistrationBackups'
import { RegistrationFileChoiceForm, RegistrationFinder } from './progress/RegistrationControls'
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

/** 관절, 프롭 or 부위 edits of one step not sent yet, kept while another stage tab is open; they come back on the same attempt. */
interface StepDraft {
  stepId: string
  attempt: number
  edits: FixEdits | PartDraft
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
  /** A pick, a confirm the asset goes on from, 다시 요청 or 수정 요청 was saved (G-103, W29): 할 일 stays on this asset. */
  onRequested?: () => void
  /** 이 에셋 전체 보기 in the review screen's 화면 머리 (할 일). */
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
  aseprite: ReactNode
  /** 에셋 관리: 뼈대 고치기, 이름 변경, 삭제, 파일 위치 열기 … */
  more: MoreItem[]
  /** Above the side panel's notes (a notice on arrival), and below them (자세히 정하기). */
  sideTop: ReactNode
  sideEnd: ReactNode
  /** Modal dialogs (이름 변경, 삭제), outside the side panel. */
  overlay: ReactNode
}

const COPY_NOTE = '완성 파일을 게임의 에셋 폴더로 복사합니다. 여기 있는 제작 원본과 기록은 그대로 남습니다.'

function RegistrationPictures({ gameId, char, path, approval }: { gameId: string; char: string; path: string; approval: string }) {
  const [images, setImages] = useState<RegistrationChoiceImages | null>()
  useEffect(() => {
    let active = true
    void window.wb.makerRegistrationImages(gameId, char, path, approval).then(
      result => { if (active) setImages(result) },
      () => { if (active) setImages(null) }
    )
    return () => { active = false }
  }, [gameId, char, path, approval])
  if (!images) return <p className="caption">{images === null ? '비교 그림을 읽을 수 없습니다.' : '비교 그림을 읽고 있습니다.'}</p>
  return <>
    <div className="mk-registration-pictures">
      <figure><img src={images.game} alt="현재 게임 그림" /><figcaption>현재 게임 그림</figcaption></figure>
      <figure><img src={images.maker} alt="새 제작 그림" /><figcaption>새 제작 그림</figcaption></figure>
    </div>
    <p className="caption">{images.changedPixels === undefined ? '비교 그림을 읽을 수 없습니다.'
      : images.changedPixels === null ? '두 그림의 크기가 달라 바뀐 픽셀 수를 셀 수 없습니다.'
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
    <span role="status">{task} 다른 에셋을 작업해도 됩니다. {view?.settings.notify
      ? '끝나면 할 일에 올라오고 알림이 뜹니다.' : '끝나면 할 일에 올라옵니다.'}</span>
    {view?.settings.notify === false && <Button disabled={saving} onClick={() => void enable()}>알림 켜기</Button>}
    {problem && <span role="alert">{problem}</span>}
    {progress !== undefined && <span className="caption" style={{ flexBasis: '100%' }}>{progress}</span>}
  </div>
}

export function Progress({ gameId, view, onChanged, onRequests, registered: alreadyRegistered, onRegistered, onRegistrationReceipt, layout, onDecided, onRequested, onOpenAsset, onNewAssetName, onOpenMaterial, onPlacementPaint, frame, run: runOptions = {} }: ProgressProps) {
  const { autoContinue = false, queued = null, onOpenSettings, blocked = null } = runOptions
  const { job, registration } = view
  const room = job.kind === 'map'
  const basis = view.characterRegistration?.basis
  const motions = view.characterRegistration?.motions
  const partsNotice = motions?.length ? `기존 동작 ${motions.join(', ')}은 그대로 둡니다. 새 부위는 앞으로 만드는 동작에 쓰입니다.` : null
  const basisBlocked = registration?.nextAction === 'restore-character-basis'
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
  const keepChoiceLabel = onlyPictureChoices ? '게임 그림 그대로 두기(새 그림은 넣지 않음)'
    : onlyEditorChoices ? '게임 편집본 그대로 두기' : '선택한 게임 파일 그대로 두기(새 버전은 넣지 않음)'
  const pictureApproval = fileChoices?.token ?? registration?.approval ?? registration?.keepApproval
  const registrationLabel = registered ? (room ? '방 편집기에서 열기' : job.kind === 'material' ? '등록한 재질 보기' : '게임에 넣은 에셋 보기') : registration?.state === 'migrate' ? '등록 기록 이전'
    : registration?.state === 'repair' ? '누락 파일 복구'
      : registration?.state === 'update'
        ? registration.replacesReferencedPose ? '선택 자세를 새 그림으로 교체하고 다시 넣기'
          : registration.replacesPreserved ? '게임 파일 보관하고 새 파일로 바꾸기'
            : registration.approval ? '인수하고 게임에 다시 넣기' : '게임에 다시 넣기'
        : job.kind === 'material' ? '등록하기' : '게임에 넣기'
  /** 에셋 한 장 (AssetRunning.dc.html): the same decision screen under numbered stages and one 지금 상태 box with the run. */
  const page = layout === 'page'
  // 할 일 shows one asset after another: its confirm button and candidates name the asset (Wave 27 D2).
  const inTodo = layout === 'decision'
  const assetName = view.displayName ?? view.char
  const candidatesTitle = room ? <p className="caption">방 콘셉트 후보</p> : inTodo ? <p className="caption">{assetName} 디자인 후보</p> : null
  const registrationFailed = job.kind === 'material' ? '확정했지만 등록하지 못했습니다' : '확정했지만 게임에 넣지 못했습니다'
  const manualAgent = useState<AgentId | null>(null)
  const destination = useDestination()
  const [notice, setNotice] = useState<string | AutoRun>()
  const assetKey = JSON.stringify([gameId, view.char])
  const [scaleChoice, setScaleChoice] = useState<{ key: string; value: number }>()
  const gameScale = scaleChoice?.key === assetKey ? scaleChoice.value : undefined
  const roleDialog = useRef<HTMLDialogElement>(null)
  const [pendingRole, setPendingRole] = useState<{ key: string; run: (metadata: AssetRegistrationMetadata) => void }>()
  const roleChoice = useRef<{ key: string; value: AssetRole }>(undefined)
  const withRegistrationMetadata = (run: (metadata?: AssetRegistrationMetadata) => void): void => {
    // A changed 기준 그림 (basis) is confirmed without going in the game: the registered asset keeps its role.
    if (alreadyRegistered || basis || (registration && !['new', 'reinstall', 'blocked'].includes(registration.state)) ||
        !['character', 'prop', 'item'].includes(job.kind)) {
      run()
      return
    }
    const registrationScale = job.kind === 'character' ? gameScale ?? 1 : undefined
    const chosen = roleChoice.current
    if (chosen?.key === assetKey) {
      run({ role: chosen.value, gameScale: registrationScale })
      return
    }
    setPendingRole({ key: assetKey, run: ({ role }) => run({ role, gameScale: registrationScale }) })
    roleDialog.current?.showModal()
  }
  const [designRecheck, setDesignRecheck] = useState<{ key: string; pending: boolean; promoted: boolean; message: string }>()
  const [editorReflection, setEditorReflection] = useState<{ key: string; error?: string } | null>(null)
  const [markupDialog, setMarkupDialog] = useState<{ assetKey: string; file: string; comparing: boolean; touch?: boolean } | null>(null)
  const [motionNotice, setMotionNotice] = useState<{ assetKey: string; message: string }>()
  const rejectedPickDialog = useRef<HTMLDialogElement>(null)
  const [pendingRejectedPick, setPendingRejectedPick] = useState<{
    assetKey: string; attempt: number; file: string; name: string; reason: string; userReason: string
  } | null>(null)
  const doodlePickDialog = useRef<HTMLDialogElement>(null)
  const pendingDoodlePick = useRef<{ assetKey: string; file: string } | null>(null)
  const copyDialog = useRef<HTMLDialogElement>(null)
  const [copyName, setCopyName] = useState('')
  const [copyMovesRole, setCopyMovesRole] = useState(true)
  const [copyProblem, setCopyProblem] = useState('')
  const [copyBusy, setCopyBusy] = useState(false)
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
  const [backdrop, setBackdrop] = useState<Backdrop>('dark')
  const [touchView, setTouchView] = useState<TouchView>('original')
  const [patchTarget, setPatchTarget] = useState<(TouchMarks & { key: string }) | null>(null)
  const [selectedConversion, setSelectedConversion] = useState<string | null>(null)
  const [warningTarget, setWarningTarget] = useState<{ key: string; id: string; regions: Rect[] } | null>(null)
  const surfaceCandidates = job.kind === 'wall' || job.kind === 'material' || job.kind === 'map'
  const defaultCandidateView = 'original'
  const candidateViewMemory = useSessionSlot<{ view: 'silhouette' | 'original' | null }>(
    surfaceCandidates ? 'maker-candidate-view-surfaces' : 'maker-candidate-view-objects-v2', () => ({ view: null })
  )
  const [candidateView, setCandidateView] = useState(candidateViewMemory.view ?? defaultCandidateView)
  const [reason, setReason] = useState('')
  const [checksByAttempt, setChecksByAttempt] = useState<Record<string, HumanCheckChoices>>({})
  const [confirmReason, setConfirmReason] = useState('')
  const [jointWarningHover, setJointWarningHover] = useState<{ key: string; id: string } | null>(null)
  const [jointWarningPick, setJointWarningPick] = useState<{ key: string; id: string } | null>(null)
  const [jointView, setJointView] = useState<'joints' | 'base'>('joints')
  const [pictureView, setPictureView] = useState<string | null>(null)
  const [jointCheck, setJointCheck] = useState<JointCheck | null>(null)
  const [designBackground, setDesignBackground] = useState<boolean>()
  const [terrainSettings, setTerrainSettings] = useState<TerrainReviewSettings>()
  const [terrainRevision, setTerrainRevision] = useState<string | null>(null)
  const [terrainClassification, setTerrainClassification] = useState<AppliedTerrainClassification>()
  const [stepFix, setFix] = useState<FixEdits | null>(null)
  const stepDrafts = useRef(new Map<string, StepDraft>())
  /** The step just given its kept edits back by a stage tab: the new review key below must not clear them. */
  const restoring = useRef<{ stepId: string; attempt: number } | null>(null)
  /** A re-cut's notice (고른 칸 N칸, 함께 정리한 칸 M칸) and the attempt the re-cut made: only that attempt keeps it. */
  const partNotice = useRef<{ char: string; stepId: string | undefined; attempt: number; notice: string } | null>(null)
  /** Joint edits brought back by a stage tab, with the review they belong to: the 관절 canvas opens with them only there. */
  const [canvasStart, setCanvasStart] = useState<{ version: string; edits: FixEdits } | null>(null)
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
  const failedMasks = step.id === '05-tileset' && step.canFix
    ? step.checks.find(({ id, ok }) => id === 'masks' && !ok) : undefined
  const failedTiles = [...new Set(failedMasks?.issues?.flatMap(({ tile }) => tile === undefined ? [] : [tile]))]
  const suggestedTileFix = failedTiles.length ? { tiles: failedTiles } : null
  // An empty tile edit means the user cleared the suggested marks for this result.
  const fix = editingPlacement ? placementFix
    : stepFix && 'tiles' in stepFix && !stepFix.tiles.length ? null : stepFix ?? suggestedTileFix
  const rebaseNotice = step.canFix && rebasedCells?.length
    ? `다른 곳에서 단계가 바뀌어 보내지 않은 칸 ${rebasedCells.length}개를 새 배치 위에 다시 올렸습니다.`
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
  const retryTouch = canRetryTouch(redoStep)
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
  const queueNotice = queued !== null ? agentQueueNotice(queued) : '에이전트 실행 차례를 기다리고 있습니다.'
  const queueLine = <div className="mk-queue" role="status" data-queue-space={agentQueueNotice({ game: 1, total: 1 })}>
    <p>{checkingWaiting ? waitingProblem ?? '실행 상태를 읽고 있습니다.' : preparing ? '에이전트 실행을 준비하고 있습니다.'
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
  const recheckKey = JSON.stringify([assetKey, design?.attempt])
  const recheck = designRecheck?.key === recheckKey ? designRecheck : null
  const rechecking = recheck?.pending === true || (recheck?.promoted === true && design?.state === 'failed')
  const canRecheckFailedDesign = canRecheckDesign(active.step, job.kind, view.designFiles)
  const failedRecheckableDesign = active.state === 'failed' && canRecheckFailedDesign
  const showRecheck = failedRecheckableDesign && !view.stale && !frozen
  const recheckAvailable = showRecheck && !agentBusy
  const canRecheck = recheckAvailable && !rechecking
  const recheckDesign = async (): Promise<void> => {
    if (!canRecheck || !design) return
    select('design')
    setDesignRecheck({ key: recheckKey, pending: true, promoted: false, message: '현재 후보를 다시 검사하는 중입니다.' })
    onRequested?.()
    let promoted = false
    let message: string
    try {
      const result = await window.wb.makerRecheckDesign(gameId, view.char, design.attempt)
      promoted = result.ok && result.promoted
      message = result.ok ? result.notice : result.problems[0]?.message ?? '현재 후보를 다시 검사하지 못했습니다.'
      await onChanged()
    } catch (error) {
      message = errorText(error)
    }
    setDesignRecheck(current => current?.key === recheckKey ? { key: recheckKey, pending: false, promoted, message } : current)
  }
  // A failed 02 lets the candidates be picked again (job.ts failedAfter): on 디자인, and on the failed 픽셀 그림 beside its
  // reason; after that pick they stay with 고름 until the agent takes it up.
  const repick = design !== undefined && design.state === 'done' && design.candidates.length > 0 && (design.canPick || design.waiting?.kind === 'pick')
  const pickStep = step.id === '01-design' && (['needs_review', 'failed'].includes(step.state) || repick) ? step
    : stage.id === 'pixel' && stage.state === 'failed' && repick ? design : null
  const picking = pickStep !== null && pickStep.candidates.length > 0
  const materialReview = job.kind === 'material' && view.designFiles?.length && step.id === '01-design' && (step.state === 'failed' || step.state === 'needs_review')
    ? view.designFiles : null
  const recheckMessage = !agentBusy && step.waiting === null ? recheck?.message ?? (canRecheckFailedDesign && !view.stale && !view.fileProblem && !job.broken
    ? '검사 기준이 바뀌었으면 새로 그리지 않고 지금 후보로 다시 검사할 수 있습니다' : undefined) : undefined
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
    if (!pickStep?.canPick || frozen || rechecking || !pickStep.candidates.includes(file)) return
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
  // 다시 on 04 or a step before it moves the whole 04-touch folder (base.aseprite with the user's own edits) to _attempt-<n>.
  const touch = job.steps.find((s) => s.id === '04-touch')
  const dropsTouch = !retryTouch && touch !== undefined && touch.state !== 'pending' && job.steps.indexOf(redoStep) <= job.steps.indexOf(touch)
  const version = job.updatedAt
  const partsStep = job.steps.find((s) => s.id === '06-parts')
  /** 관절로 돌아가기 (2026-11-18): the 관절 pill opens the confirmed joints for a fix while the parts wait for review. */
  const jointsStep = job.steps.find((s) => s.id === '05-joints')
  const jointsReopened = jointsStep !== undefined && jointsStep.state === 'done' && jointsStep.canFix
  const partsFolder = '06-parts'
  const partsVersion = JSON.stringify([partsStep?.attempt, partsStep?.endedAt, partsStep?.state, partsStep?.outputs, partsStep?.checks])
  const reviewVersion = reviewEditKey(step)
  // Only while the brought-back edits are still the ones in hand and the review is theirs (a new attempt opens empty).
  const jointStart = canvasStart?.version === reviewVersion && canvasStart.edits === stepFix ? stepFix : null
  const jointWarningKey = JSON.stringify([assetKey, reviewVersion])
  const jointWarningRows = useMemo(() => stage.id === 'joints' && view.skeleton ? jointWarnings(step.checks, view.skeleton) : [],
    [stage.id, step.checks, view.skeleton])
  const failedParts = partsStep?.state === 'failed'
  const reviewableParts = failedParts || partsStep?.state === 'needs_review'
  const directionsStep = job.steps.find((s) => s.id === '07-directions')
  const directionsPending = directionsStep === undefined || directionsStep.state === 'pending'
  const { data: partReview, preview: partPreview, loading: partsLoading, reload: reloadParts } = usePartReview(gameId, view.char, partsVersion, partsFolder, view.skeleton?.canvas ?? [1, 1],
    ['parts', 'complete'].includes(stage.id) && partsStep !== undefined && (reviewableParts || partsStep.outputs.length > 0) && partsStep.state !== 'pending', reviewableParts, failedParts)
  // Failures the user can resolve here are still their turn.
  const failureOptions = { canPickRejected: Object.keys(view.rejectedPickReasons ?? {}).length > 0, canRecheckFailedDesign, partEdit: view.partEdit ?? null }
  const userFix = failedStageUserTask(active, failureOptions)
  const task = view.fileProblem || job.broken ? '제작 기록을 읽을 수 없습니다' : view.stale ? job.hint
    : failedRecheckableDesign && agentBusy ? (waiting ? '차례를 기다리는 중입니다. 앞 작업이 끝나면 시작합니다' : '실행이 끝날 때까지 기다리세요')
    : stageTask(active, agent, autoContinue, waiting, startFailed(blocking), failureOptions)
  const canPickAfterVisualFailure = active.step?.id === '01-design' && !rejectedPickDisabled
    && failureOptions.canPickRejected && task === userFix
  const pickHint = '후보의 「이대로 쓰기」를 눌러 직접 고를 수도 있습니다.'
  // A material shows the recheck's words above its candidates; a tileset has only this line for them.
  const failureHint = stage.id !== active.id ? undefined : recheckAvailable
    ? [(!materialReview && recheck?.message) || '검사 기준이 바뀌었으면 「현재 후보 다시 검사」로 지금 후보를 다시 검사할 수 있습니다.',
      canPickAfterVisualFailure && pickHint].filter(Boolean).join(' ')
    : canPickAfterVisualFailure ? pickHint : undefined
  const parts = usePartEdit({ gameId, char: view.char, partReview, onParts: stage.id === 'parts' && reviewableParts && directionsPending && !frozen && !view.stale,
    setNotice: (notice: string, recutFrom?: number) => {
      // A re-cut is the next attempt (decisions.py). If the reset for it already ran, there is nothing left to keep.
      const made = recutFrom === undefined ? undefined : recutFrom + 1
      const now = heldNow.current
      partNotice.current = made === undefined || now?.attempt === made ? null : { char: view.char, stepId: now?.id, attempt: made, notice }
      setNotice(notice)
    },
    onChanged: () => { reloadParts(); return onChanged() },
    showParts: (keepLayers) => setPictureView((was) => was === 'plain' || (keepLayers && was === 'layers') ? was : 'map') })
  const resultSteps = stageSteps.slice(0, stageSteps.indexOf(step) + 1)
  const mainImage = resultSteps.flatMap((s) => s.outputs.filter((o) => isImage(o.file)).slice(0, 1)).at(-1)
  const conversion = stageSteps.find((s) => s.id === '02-pixel')
  const showingConversion = conversion !== undefined && (step.id === conversion.id
    || (step.state === 'pending' && mainImage !== undefined && conversion.outputs.includes(mainImage)))
  const conversionOutput = conversion?.outputs.find((output) => output.file === '02-pixel/pixel.png')
  const conversionKey = JSON.stringify([assetKey, reviewEditKey(conversion)])
  const canViewConversion = stage.id === 'pixel' && singlePixelArt(job.kind) && !showingConversion
    && conversion?.state === 'done' && conversionOutput !== undefined
  const earlierConversion = canViewConversion && selectedConversion === conversionKey
  /** A failed 04 keeps its own picture when it is selected. */
  const touchReview = !earlierConversion && stage.id === 'pixel' && step.id === '04-touch' && step.state !== 'failed' ? view.touchReview : null
  const touchFile = touchReview?.base
  /** 관절 단계에는 Aseprite 단추를 두지 않습니다. 그림은 02 픽셀 그림에서 고칩니다(W40-3). */
  const jointsReview = step.id === '05-joints' && step.state === 'needs_review'
  const reviewAseprite = step.state !== 'needs_review' ? null
    : step.id === '06-parts' ? { motion: '06-parts', note: '여기서 고친 것은 부위에 들어가지 않습니다. 「부위 고치기」를 쓰세요.' } : null
  const directionReview = step.id === '07-directions' && step.state === 'needs_review'
  const poseReview = step.id === '06-poses' && step.state === 'needs_review'
  const outputReview = directionReview || poseReview
  const editorUnexported = view.asepriteUnexported?.step === step.id
  const editorReflectionKey = JSON.stringify([assetKey, step.id, step.attempt])
  const reflection = editorReflection?.key === editorReflectionKey ? editorReflection : null
  const reflectEditor = async (): Promise<void> => {
    setBusy(true)
    setEditorReflection(null)
    try {
      const result = outputReview
        ? await window.wb.makerReflectAseprite(gameId, view.char, step.id, step.attempt)
        : await window.wb.makerReflectTouchAseprite(gameId, view.char, step.attempt)
      if (!result.ok) {
        setEditorReflection({ key: editorReflectionKey, error: result.problems.map(problem => problem.message).join(' ') })
        return
      }
      await onChanged()
      setEditorReflection({ key: editorReflectionKey })
    } catch (error) {
      setEditorReflection({ key: editorReflectionKey, error: errorText(error) })
    } finally {
      setBusy(false)
    }
  }
  const reflectionBusy = frozen || Boolean(waiting) || run?.state === 'running'
  const reflectionChecks = reflection ? automaticChecks(step.checks) : null
  const reflectionSummary = reflectionChecks
    ? `다시 검사했습니다 · 안 맞음 ${reflectionChecks.failures.length} · 주의 ${reflectionChecks.warnings.length}`
    : '\u00a0'
  const canMarkTouch = touchFile && step.canRedo && ['done', 'needs_review'].includes(step.state)
    && !frozen && !waiting && run?.state !== 'running'
  const canCompareTouch = touchFile && job.decisions.some(dec => dec.step === '04-touch'
    && dec.kind === 'redo' && dec.markup?.attempt === step.attempt - 1)
  const openTouchMarkup = (file: string, comparing: boolean) => setMarkupDialog({ assetKey, file, comparing, touch: true })
  const comparisonStep = showingConversion || earlierConversion ? conversion : step.id === '04-touch' ? step : undefined
  const pixelReview = (!working || earlierConversion) && stage.id === 'pixel' && singlePixelArt(job.kind)
    && comparisonStep !== undefined && ['needs_review', 'done'].includes(comparisonStep.state)
  const designFile = touchReview ? touchReview.design : view.pixelDesign
  const designSource = isComparisonDesign(designFile) ? designFile : null
  const displayImage = earlierConversion ? conversionOutput : mainImage
  const failedConcept = failedTerrain ? design?.outputs.find((output) => output.file.endsWith('.png')) : undefined
  const baseFile = pixelReview ? touchReview?.base ?? null : null
  const pixelFile = pixelReview
    ? comparisonStep.id === '02-pixel' ? conversionOutput?.file ?? displayImage?.file ?? null
      : touchReview?.pixel ?? null
    : null
  const comparisonVersion = reviewEditKey(comparisonStep)
  const comparisonKey = JSON.stringify([gameId, view.char, comparisonVersion])
  const comparison = useComparisonImages(gameId, view.char, comparisonVersion, designSource, pixelFile, baseFile)
  const comparisonLoading = (pixelFile !== null || baseFile !== null) && comparison === null
  const alignedDesign = comparison?.design && comparison.pixel ? alignDesign(comparison.design, comparison.pixel) : null
  const touchMarks = touchFile && patchTarget?.key === comparisonKey ? patchTarget : null
  const touchedRegions = touchMarks && touchReview
    ? touchReview.patches.reasons.flatMap(({ reason, regions }) => touchMarks.reason === null || touchMarks.reason === reason ? regions : [])
    : null
  const selectedWarning = !touchMarks && warningTarget?.key === comparisonKey ? warningTarget : null
  const comparisonPicture = touchReview ? comparison?.base : comparison?.pixel
  const comparisonView = comparisonLoading ? <PixelComparisonLoading backdrop={backdrop} />
    : comparisonPicture && comparison
    ? <PixelComparison key={comparisonKey} pixel={comparison.pixel} picture={comparisonPicture} touched={!!touchReview}
      design={alignedDesign} designSource={comparison.design} backdrop={backdrop} view={touchView} onView={setTouchView}
      selection={selectedWarning} patches={touchedRegions} />
    : null
  const warnings = pixelReview ? comparisonStep.checks.filter((check) => check.severity === 'warning')
    .map((check) => ({ check, regions: warningRegions(check, comparisonView ? comparison?.base ?? null : null) })) : []

  const advancing = job.started && job.steps.some((s) => s.state === 'running' || s.state === 'pending')
  const unsentJoints = fix !== null && 'joints' in fix
  const hasUnsentEdits = unsentJoints || (fix !== null && fix !== suggestedTileFix && !('cells' in fix) && terrainView === null)
  const placementEditCount = editingPlacement && isMapFix(fix) ? fix.terrain.length + fix.props.length : 0
  const placementConfirmNote = gateStep?.id === '05-map' && stage.id === active.id && !view.stale && hasUnsentEdits && placementEditCount > 0
  const lightFix = job.kind === 'prop' && fix !== null && ('light' in fix || 'glow' in fix)
  const changedPropFields = lightFix ? [
    'anchor' in fix && '바닥 기준점', 'collision' in fix && '부딪히는 영역',
    'light' in fix && '빛 자리', 'glow' in fix && '빛 설정'
  ].filter(Boolean) : []
  const unsentMessage = lightFix
    ? `바꾼 ${changedPropFields.join(', ')}${'glow' in fix ? '을' : '를'} 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.`
    : stepById(step.id, job.kind).unsentMessage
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
  const canConfirmNow = gateStep !== null && view.asepriteUnexported?.step !== gateStep.id && !earlierConversion && (terrainView ? terrainRevision !== null : stage.id === active.id) && !view.stale && !frozen && !hasUnsentEdits && materialBlockers.length === 0 && (!lastGate || !view.mapRegistrationProblem) && (requiredReason === null || confirmReason.trim() !== '')
  const confirmTerrain = (): void => {
    if (!gateStep || !canConfirmNow || !terrainRevision) return
    const reclassification = terrainClassification?.revision === terrainRevision ? terrainClassification.selection : undefined
    const draft = { revision: terrainRevision, designBackground, settings: terrainSettings, cells: isMapFix(fix) ? fix.terrain : [], reclassification }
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
    const save = (metadata?: AssetRegistrationMetadata) => { void act(() => window.wb.makerConfirm(gameId, view.char, gateStep.id, confirmReason, undefined, metadata)) }
    if (lastGate) withRegistrationMetadata(save)
    else save()
  }
  // The stages move on as soon as a pick or confirm is saved; this screen's notice and edits stay until the agent records it.
  const held = job.steps.find((s) => s.waiting !== null) ?? active.step
  /** The attempt whose notice the effect below has already reset: a reply before that reset is kept for it. */
  const heldNow = useRef(held)

  useEffect(() => {
    setRedoTarget(null)
    setReason('')
    setConfirmReason('')
    // A message about the last decision (e.g. 게임에 넣지 못했습니다) belongs to that step, not the next one.
    setProblems([])
    const kept = partNotice.current
    partNotice.current = null
    setNotice(kept && kept.char === view.char && kept.stepId === held?.id && held?.attempt === kept.attempt ? kept.notice : undefined)
    heldNow.current = held
    setJointView('joints')
    setPictureView(null)
    parts.reset()
    setCandidateView(candidateViewMemory.view ?? defaultCandidateView)
    setJointCheck(null)
    if (job.kind !== 'map') setFix(null)
  }, [view.char, held?.id, held?.attempt, defaultCandidateView, candidateViewMemory])

  useEffect(() => {
    const kept = restoring.current
    restoring.current = null
    if (job.kind === 'map' || (kept?.stepId === step.id && kept.attempt === step.attempt)) return
    setFix(null)
  }, [reviewVersion, job.kind])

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
        setPaintNotice(`다른 곳에서 단계가 바뀌어 보내지 않은 칸 ${count}개를 버렸습니다.`)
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

  const unsentKey = (stepId: string): string => JSON.stringify([gameId, view.char, stepId])
  /** Another stage tab: 관절, 프롭 and 부위 edits not sent yet wait for this step (맵 keeps its own drafts). */
  const keepUnsent = (): void => {
    if (job.kind === 'map') return
    const edits = parts.unsent() ?? stepFix
    if (edits) stepDrafts.current.set(unsentKey(step.id), { stepId: step.id, attempt: step.attempt, edits })
    else stepDrafts.current.delete(unsentKey(step.id))
  }
  const restoreUnsent = (id: StageId): void => {
    setCanvasStart(null)
    const next = stages.find((s) => s.id === id)?.step
    if (!next) return
    const draft = stepDrafts.current.get(unsentKey(next.id))
    stepDrafts.current.delete(unsentKey(next.id))
    // A new attempt (a redo here or a change from elsewhere) drops what was drawn on the old result.
    if (!draft || draft.attempt !== next.attempt || !next.canFix) return
    restoring.current = { stepId: next.id, attempt: next.attempt }
    if ('basis' in draft.edits) { parts.resume(draft.edits); return }
    setFix(draft.edits)
    setCanvasStart({ version: reviewEditKey(next), edits: draft.edits })
  }

  const select = (id: StageId): void => {
    if (id === stage.id) return
    keepUnsent()
    setSelected(id)
    setSelectedConversion(null)
    setRedoTarget(null)
    setReason('')
    setJointView('joints')
    setPictureView(null)
    parts.stop()
    setFix(null)
    setPaintNotice('')
    restoreUnsent(id)
  }

  /** 부위 (06) moves cells with 부위 고치기 on its picture; its 다시 요청 is a reason only. */
  const fixInRequest = step.canFix && step.id !== '06-parts'
  // The cursor goes in 고칠 점 also where a fix goes with it (관절): the reason is still typed there (U1 review).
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
    // 할 일 holds this asset from the start: main saves the decision and readies the agent before it answers, and the list
    // can change meanwhile (W30-3 review). Only a registration moves on, once it has answered.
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
        if (result.register.nextAction === 'migrate-registration') {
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
    if (rechecking || (target === '01-design' && unsavedRoomDoodle)) return
    void act(() => window.wb.makerRedo(gameId, view.char, target, why, undefined, retry), () => {
      if (target === '05-map') setPlacementDraft(null)
      setSelected(stages.find((s) => s.steps.includes(target))?.id ?? null)
    }, true)
  }
  const startPlacementRecovery = (): void => {
    void act(() => window.wb.makerRedo(gameId, view.char, '05-map', '손상된 배치 파일 복구'),
      () => setSelected('finish'), true)
  }
  const rebuildPlacement = (): void => {
    if (!placementRecovery) return
    void act(() => window.wb.makerRedo(gameId, view.char, placementRecovery.step, '배치를 버리고 다시 만들기', true),
      () => { setPlacementDraft(null); setSelected(recoveryStage?.id ?? null) }, true)
  }
  const registerWithApproval = (approval?: string): void => withRegistrationMetadata(metadata => { void act(async () => {
    setReceipt(undefined)
    const result = await window.wb.makerRegister(gameId, view.char, approval, metadata)
    if (!result.ok) {
      onChanged()
      return { ok: false, problems: [{ field: 'register', message: result.message }] }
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
  }) })
  const copyCharacter = async (): Promise<void> => {
    setCopyBusy(true)
    setCopyProblem('')
    try {
      const result = await window.wb.makerCopyCharacter(gameId, view.char, copyName.trim(), !!basis?.role && copyMovesRole)
      if (!result.ok) {
        setCopyProblem(result.problems.map(problem => problem.message).join(' '))
        return
      }
      copyDialog.current?.close()
      onChanged()
      onOpenMaterial?.(copyName.trim())
    } catch (error) {
      setCopyProblem(errorText(error))
    } finally {
      setCopyBusy(false)
    }
  }
  const basisActions = basis && <>
    <div className="mk-basis-actions">
      <Button disabled={frozen || !basis.canRestore} onClick={() => void act(
        () => window.wb.makerRestoreCharacterBasis(gameId, view.char), () => {
          setSelected(null)
          if (!page) onOpenMaterial?.(view.char)
        }
      )}>등록할 때 그림으로 되돌리기</Button>
      {onOpenMaterial && <Button disabled={frozen} onClick={() => {
        setCopyName('')
        setCopyMovesRole(true)
        setCopyProblem('')
        copyDialog.current?.showModal()
      }}>새 이름으로 복사</Button>}
    </div>
    {!basis.canRestore && <p className="caption">{basis.restoreProblem}</p>}
    {basis.copiedTo && <p className="caption">이 그림은 복사본 {basis.copiedTo}에 있습니다. 게임에는 등록할 때 그림과 동작이 그대로 있고, 이 제작은 할 일에 나오지 않습니다.</p>}
  </>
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
  const finish = (): void => withRegistrationMetadata(metadata => { void act(() => window.wb.makerFinish(gameId, view.char, metadata)) })
  const enterAction = canConfirmNow && !lastGate && !recovery ? confirm : null
  const wallPixelFailure = job.kind === 'wall' && active.step?.id === '02-pixel' && active.step.state === 'failed' ? active.step : null
  const wallOutline = wallPixelFailure?.outputs.find((output) => output.file === '02-pixel/wall-outline.png')
  const canTouchOutline = wallPixelFailure?.checks.some((check) => check.id === 'wallTouch' && check.ok)
    && !view.stale && !frozen && !waiting && run?.state !== 'running' && !design?.waiting

  // 할 일 keys: 1–9 pick that candidate, Enter confirms, R opens 다시 요청 (or sends it once a reason is written).
  // Registered once per mount; the handler reads this render's state through the ref.
  const decisionKey = useRef<(e: KeyboardEvent) => void>(() => undefined)
  decisionKey.current = (e) => {
    if (decisionKeyIgnored(e) || frozen || rechecking) return
    const n = Number(e.key)
    const choice = Number.isInteger(n) && n >= 1 ? (materialReview ?? pickStep?.candidates)?.[n - 1] : undefined
    if (choice && pickStep?.canPick && pickStep.candidates.includes(choice)) {
      e.preventDefault()
      pick(choice)
      return
    }
    if (e.key === 'Enter' && enterAction) { e.preventDefault(); enterAction(); return }
    if (e.code !== 'KeyR' || !canRedo) return
    e.preventDefault()
    if (retryTouch || reason.trim() !== '' || oddChecks.length > 0) redo()
    else focusReason()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => decisionKey.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 할 일: a main picture (640) takes the height the window gives it (todo.css), not the asset screen's 640×340 box.
  // `failed`: mark alpha problems on it (a candidate offered again after a failed 02 is not the failed picture).
  const showPoses = stage.id === 'poses' || stage.id === 'complete' && view.spec.kind === 'item' && Boolean(view.spec.item.madeFor)
  const showDirections = stage.id === 'directions' || stage.id === 'complete' && job.steps.at(-1)?.id === '07-directions'
  const showFinal = !working && !picking && (stage.id === 'parts' || stage.id === 'finish' || stage.id === 'poses' || stage.id === 'directions' || (stage.id === 'complete' && stage.state === 'done'))
  const quarterMap = view.spec.kind === 'map' && view.spec.map.view === 'quarter'
  const designDoodleView = !working && (picking ? pickStep.id === '01-design' : step.id === '01-design' &&
    (displayImage !== undefined || quarterMap && rejected.length > 0))
  const requestedDoodle = useRequestedRoomDoodle(gameId, view.char, version,
    view.spec.kind === 'map' && Boolean(designDoodleView || terrainView || showFinal))
  const doodleSnapshot = requestedDoodle?.ok ? requestedDoodle.value : null
  const roomDoodle = doodleSnapshot?.doodle
  const [doodleOnDesign, setDoodleOnDesign] = useState(false)
  const designDoodle = designDoodleView && doodleSnapshot?.design ? { doodle: doodleSnapshot.design, shown: doodleOnDesign } : undefined
  const image = (file: string, caption: string, box: number, actual = false, boxHeight?: number, failed = step.state === 'failed', overlay?: ImageDoodle, patches?: readonly TouchPatchRect[] | null, stageOverlay?: ImageOverlay) => {
    const preview = overlay?.doodle.view === 'quarter' ? view.previews[file] : null
    return <MakerImage
      key={file}
      gameId={gameId}
      char={view.char}
      file={file}
      version={file.startsWith(`${partsFolder}/`) ? partsVersion : version}
      box={box >= 640 ? 4096 : box}
      boxHeight={box >= 640 ? 4096 : boxHeight ?? 340}
      caption={caption}
      backdrop={backdrop}
      actual={actual}
      roomDoodle={overlay}
      patches={patches}
      stageOverlay={stageOverlay}
      boundaryReview={quarterMap && designDoodleView && file.startsWith('01-design/')}
      mapBoundary={preview?.ok && preview.fits ? preview.mapBoundary : undefined}
      diagnose={failed ? job.kind === 'material' || job.kind === 'map' && step.id === '02-pixel' ? 'opaque' : 'binary' : undefined}
    />
  }

  const stageNotes = { jointsReopened: stage.id === 'joints' && jointsReopened, unsent: hasUnsentEdits && !placementConfirmNote ? { id: `${reasonId}-unsent`, message: unsentMessage } : null,
    picking: picking && job.kind !== 'wall' && job.kind !== 'material' ? candidateView : null, touch: touchReview }
  const editFinishedPropLight = job.kind === 'prop' && active.id === 'complete' && (stage.id === 'finish' || complete)
    && step.canRedo && !frozen && !view.stale
  const partsProps = { view, step, image, data: partPreview, loading: partsLoading, picture: { selected: pictureView, onSelect: (next: string) => { parts.dismissPreview(); setPictureView(next) } }, backdrop,
    parts: { active: parts.litPart, suspect: parts.editing === null ? parts.hoverSuspect : null, crumb: parts.hoverCrumb ?? parts.pickedCrumb, previewCells: parts.preview?.changes.map((change) => change.cell), onHover: parts.setHovered, onPin: parts.pin, edit: parts.editing, editable: stage.id === 'parts' && reviewableParts } }
  // The review screen places 부위's pieces itself: views in the 보기 줄, the picture on the stage, 같음/다름 in the 읽는 줄.
  const partsView = showFinal && !showDirections && job.kind === 'character' ? partsReviewParts(partsProps) : null
  const partsListed = !working && (stage.id === 'parts' || stage.id === 'complete') && partPreview !== null
  const partsFixRow = stage.id === 'parts' && reviewableParts
  const partRetry = parts.retry && partsStep && (partsStep.attempt === parts.retry.attempt
    || (partsStep.attempt === parts.retry.attempt + 1 && partsStep.state === 'pending')) ? parts.retry.message : null
  const partMoveNote = partsLoading ? '' : partRetry ?? partReview?.moveProblem
    ?? (partReview?.basis ? '' : '부위 지도를 읽지 못해 칸을 옮길 수 없습니다. 부위 단계를 다시 요청하세요.')
  const canChangeParts = partsFixRow && directionsPending && step.canFix && !frozen && !view.stale
  const fixable = canChangeParts && !partsLoading && partMoveNote === ''
  const helpItems = [
    ...stageHelp(stageNotes, touchReview ? { kind: job.kind, canMark: Boolean(canMarkTouch) } : undefined),
    ...(showFinal && job.kind === 'map' ? ['배치 보기는 타일과 프롭으로 그린 초안입니다. 칸 색상표는 지형마다 다른 색을 씁니다.', '그림과 Godot용 배치 초안을 받습니다. Godot에서 직접 배치하세요.'] : []),
    ...(showFinal && job.kind === 'prop' ? ['빨간 점은 프롭을 놓을 바닥 기준점이고 초록 상자는 부딪히는 영역입니다. 마무리 단계에서 점을 끌거나 방향키로 옮길 수 있습니다.'] : []),
    ...(partsView?.note ? [partsView.note] : []),
    ...(partsListed ? [PART_CONTROLS_HELP.list, ...(fixable ? [PART_CONTROLS_HELP.fix] : []), PART_CONTROLS_HELP.suspects] : []),
    ...(active.id === 'complete' && !registered ? [COPY_NOTE] : [])
  ]
  const helpKey = helpItems.join('\n')
  const help = useMemo<ScreenHelp>(() => ({ items: helpItems, topic: 'make' }), [helpKey])
  useScreenHelp(help)
  const narrow = useNarrow()

  const kindName = ASSET_KINDS.find((k) => k.id === job.kind)?.label
  const canvas = view.skeleton?.canvas
  const meta = frame?.meta ?? [kindName, canvas ? `${canvas[0]}×${canvas[1]}` : null, partsListed ? `부위 ${partPreview.rig.parts.length}개` : null].filter(Boolean).join(' · ')
  // Picking for the first time says so; picking again after a failed 픽셀 그림 keeps 멈춤 and its reason first (U1 review).
  const offered = picking && pickStep.canPick && pickStep.waiting === null
  const choiceKeys = materialReview?.flatMap((file, i) => pickStep?.candidates.includes(file) ? [i + 1] : []).join(', ')
  const choosing = offered && stage.id === active.id && !repick
  const outcome = needsRun && !waiting && !finishing && !needsPlacementRecovery && !terrainView && !offered && !canTouchOutline
    && (active.state === 'before_run' || active.state === 'agent_turn') && !blocking?.blockedReason && !startFailed(blocking)
    ? lastOutcome : null
  const interrupted = outcome?.state === 'failed' || outcome?.state === 'stopped' ? outcome.reason : null
  const word = terrainView && !view.stale && !job.broken && !view.fileProblem ? (terrainConfirmed ? '확정됨' : '확인 대기') : choosing ? '다음' : view.fileProblem || job.broken || view.stale ? '멈춤' : active.id === 'complete' ? (registered ? (job.kind === 'material' ? '등록함' : '게임에 들어감') : '내 차례')
    : active.state === 'running' || (failedRecheckableDesign && agentRunning) ? '에이전트 작업 중' : waiting ? '대기' : finishing || startFailed(blocking) && needsRun ? '멈춤' : userFix !== null ? '내 차례' : STAGE_STATES[active.state]
  // What comes after the agent's turn (Make-Progress.dc.html: 다음에 내가 할 일), on the same line as the state.
  const next = ['running', 'before_run', 'agent_turn', 'stale'].includes(active.state) && !finishing
    ? `다음에 내가 할 일: ${stageUserAction(upcoming.id, job.kind, stages[stages.indexOf(upcoming) + 1]?.id === 'complete' && !view.characterRegistration?.motions.length)}` : null
  const currentTask = interrupted ? stoppedTask(interrupted, task)
    : active.state === 'running' && !view.stale && working?.redo ? `${working.redo.label} 다시 요청함` : task
  const confirmLabel = terrainView ? '칸 색상표 확정' : lastGate
    ? (basis ? (job.kind === 'material' ? '확정(등록하지 못함)' : '확정(게임에는 넣지 못함)') : job.kind === 'material' ? '확정하고 등록' : '확정하고 게임에 넣기')
    : autoContinue ? '확정하고 이어서 실행' : '확정'
  const backdropViews = OUTPUT_BACKDROPS[job.kind] ? { value: backdrop, set: setBackdrop } : null
  const summaryStep = earlierConversion && conversion ? conversion : step
  const summary = checkSummary(summaryStep.checks, job.kind, !showingFailure && ['needs_review', 'done'].includes(summaryStep.state))
  const pixelWarnings = warnings.length > 0 ? <PixelWarnings flags={warnings} kind={job.kind} loading={comparisonLoading} selected={selectedWarning?.id}
    onSelect={(id, regions) => {
      setPatchTarget(null)
      setWarningTarget(selectedWarning?.id === id ? null : { key: comparisonKey, id, regions })
    }} /> : null
  const touchDetails = { marks: touchMarks, onMarks: (marks: TouchMarks | null) => setPatchTarget(marks ? { ...marks, key: comparisonKey } : null),
    details: summary || pixelWarnings ? <>{summary && <p className="caption">{summary}</p>}{pixelWarnings}</> : null }
  const showRegistration = !terrainView && active.id === 'complete' && !view.stale && !frozen && !registrationBlocked && !needsChoice && !fileChoices
  const showMigrationNotice = showRegistration && registration?.state === 'migrate'
  const status = room && registered && (stage.id === 'complete' || step.id === '05-map' && step.state === 'done')
    ? { word: '배치 초안을 게임에 넣었습니다', wrap: true }
    : basisBlocked && active.id === 'complete'
    ? { word: registrationFailed, live: true, wrap: true }
    : materialChanges.length ? { word: roomMaterialNotice(materialChanges), live: true, wrap: true }
    : fileChoices ? { word: '게임 파일을 경로마다 확인하세요.', live: true, wrap: true }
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
    : blocked ?? { word: interrupted ? '멈춤' : word, rest: terrainView ? '고른 디자인과 지형 칸을 비교하세요' : choosing ? `후보 하나 고르기 (${choiceKeys || `1–${pickStep.candidates.length}`})` : offered && repick && !canTouchOutline ? `${task} · 후보 다시 고르기 (1–${pickStep.candidates.length})` : canTouchOutline ? '표시된 조각의 윤곽을 손질할 수 있습니다' : next ? `${currentTask} · ${next}${working?.redo && registered ? ' · 게임에는 지난 그림' : ''}` : task }
  const redoPanel = canRedo ? <RedoRequest id={reasonId} kind={job.kind} weapon={view.spec.kind === 'item' && view.spec.item.held} steps={{ redo: redoStep, shown: step }} withFix={!complete && !failedTerrain && fixInRequest && !retryTouch} hasFix={fix !== null} fixLabel={lightFix ? PROP_LIGHT_FIX_LABEL : undefined}
      label={failedTerrain ? redoStep.id === '01-design' ? '방 콘셉트 다시 요청' : '칸 색상표 다시 요청' : undefined}
      from={complete ? { stages: redoStages, registered, select: (s) => setRedoTarget(job.steps.find((entry) => s.steps.includes(entry.id))?.id ?? null) } : undefined}
      onMarkTouch={canMarkTouch && redoStep.id === '04-touch' ? () => openTouchMarkup(touchFile, false) : undefined}
      beforeReason={editRoomDoodle && view.spec.kind === 'map'
        ? <RoomDoodleRetry key={doodleKey} gameId={gameId} char={view.char} spec={view.spec} disabled={frozen}
          onDirty={onRoomDoodleDirty} onSaved={onChanged} />
        : redoStep.id === '01-design' && view.roomDoodle?.usable && view.job.started
          ? <p className="caption">디자인 후보가 확정된 뒤에는 다시 요청에도 보낸 낙서 판을 씁니다.</p> : undefined}
      requestBlocked={unsavedRoomDoodle} hasReason={oddChecks.length > 0 || failedTerrain}
      stronger={!failedTerrain && strongerStep && retryAgent && retryModel && !agentBusy && decision === null
        ? { label: retryModel.label, step: strongerStep, onRetry: () => redo(strongerStep.id, undefined, { agent: retryAgent, model: retryModel.value, attempt: strongerStep.attempt }) }
        : undefined}
      afterReason={humanCheck && !humanCheck.problem && <HumanCheckRedoNote count={oddChecks.length} />}
      dropsTouch={dropsTouch} reason={{ value: reason, set: setReason, input: reasonInput, panel: requestPanel }} frozen={frozen || rechecking} actions={{
        onFix: () => { if (fix !== null) void act(() => window.wb.makerFix(gameId, view.char, step.id, fix, withHumanCheckReason(reason, oddChecks)),
          editingPlacement ? () => setPlacementDraft(null) : undefined, true) },
        onRedo: () => redo(redoStep.id, failedTerrain && !reason.trim() ? stage.reason ?? '칸 색상표 검사 문제를 고쳐 주세요.' : withHumanCheckReason(reason, oddChecks)) }} /> : null
  const candidateReview = picking ? <CandidateReview key={JSON.stringify([assetKey, pickStep.attempt])} view={view} pickStep={pickStep} candidateView={candidateView}
    repick={{ on: repick, lastChoice }} frozen={frozen || rechecking} image={image} roomDoodle={designDoodle}
    onPick={pick} onCompareMarkup={compareDesign} rejected={rejected} rejectedPick={rejectedPick ?? undefined}
    onStage={step.id === '01-design'} stageMarkup={showDesignMarkup && design?.canRedo ? {
      gameId, confirmsLaterSteps: confirmsDesignRedo ?? false, disabled: frozen || rechecking,
      onSent: result => { void act(() => Promise.resolve(result), () => setSelected('design'), true) }
    } : undefined} /> : null
  return <ReviewLayout
    className={room ? "mk-room-review" : undefined}
    rootLabel={page ? '에셋 한 장' : undefined} label={page ? '결과' : '결정'} overlay={<>{frame?.overlay}
      {markupDialog?.assetKey === assetKey && <DesignMarkup key={JSON.stringify(markupDialog)} gameId={gameId} char={view.char}
        file={markupDialog.file} comparing={markupDialog.comparing} touch={markupDialog.touch} confirmsLaterSteps={!markupDialog.touch && confirmsDesignRedo}
        onClose={() => setMarkupDialog(null)}
        onSent={result => {
          setMarkupDialog(null)
          void act(() => Promise.resolve(result), () => setSelected(stages.find(stage => stage.steps.includes(markupDialog.touch ? '04-touch' : '01-design'))?.id ?? null), true)
        }} />}
      <dialog ref={rejectedPickDialog} className="mk-manage-dialog" aria-labelledby={reasonId + '-rejected-pick-title'}
        aria-describedby={reasonId + '-rejected-pick-note'} onClose={() => setPendingRejectedPick(null)} onKeyDown={event => event.stopPropagation()}>
        {pendingRejectedPick?.assetKey === assetKey && <>
          <h2 id={reasonId + '-rejected-pick-title'}>{pendingRejectedPick.name} 선택 확인</h2>
          {/* Only a character cut into parts (06) has a later step the exclusion can make harder (W29: said to every character). */}
          <p id={reasonId + '-rejected-pick-note'}>{pendingRejectedPick.reason}{partsStep ? ' 부위를 나눌 때 손질이 필요할 수 있습니다.' : ''}</p>
          <label className="mk-rejected-pick-reason">
            이 그림을 고르는 이유
            <input className="input" value={pendingRejectedPick.userReason}
              onChange={event => setPendingRejectedPick({ ...pendingRejectedPick, userReason: event.target.value })} />
          </label>
          <div className="mk-basis-actions">
            <Button autoFocus onClick={() => rejectedPickDialog.current?.close()}>취소</Button>
            <Button disabled={!canConfirmRejectedPick}
              onClick={confirmRejectedPick}>이대로 쓰기</Button>
          </div>
        </>}
      </dialog>
      <dialog ref={doodlePickDialog} className="mk-manage-dialog" aria-labelledby={reasonId + '-doodle-pick-title'}
        aria-describedby={reasonId + '-doodle-pick-note'} onKeyDown={event => event.stopPropagation()}>
        <h2 id={reasonId + '-doodle-pick-title'}>저장하지 않은 낙서가 있습니다</h2>
        <p id={reasonId + '-doodle-pick-note'}>이 후보로 진행하면 저장하지 않은 수정이 사라집니다.</p>
        <div className="mk-basis-actions">
          <Button autoFocus onClick={() => doodlePickDialog.current?.close()}>편집 계속</Button>
          <Button onClick={() => {
            const pending = pendingDoodlePick.current
            doodlePickDialog.current?.close()
            if (pending?.assetKey === assetKey) savePick(pending.file)
          }}>버리고 진행</Button>
        </div>
      </dialog>
      <dialog ref={copyDialog} className="mk-manage-dialog" aria-labelledby={reasonId + '-copy-title'}
        onCancel={event => { if (copyBusy) event.preventDefault() }} onKeyDown={event => event.stopPropagation()}>
        <form onSubmit={event => { event.preventDefault(); void copyCharacter() }}>
          <h2 id={reasonId + '-copy-title'}>새 이름으로 복사</h2>
          <label className="mk-field">새 영문 이름
            <input className="input" autoFocus required value={copyName} disabled={copyBusy} onChange={event => setCopyName(event.target.value)} />
          </label>
          {view.displayName && view.displayName !== view.char && <p className="caption">보이는 이름 「{view.displayName}」도 함께 복사합니다.</p>}
          {basis?.role && <label className="mk-field">
            <span><input type="checkbox" checked={copyMovesRole} disabled={copyBusy} onChange={event => setCopyMovesRole(event.target.checked)} />
              {' '}역할({ASSET_ROLES[basis.role]})도 새 에셋으로 옮기기</span>
            <span className="caption">새 에셋을 이 역할로 게임에 넣을 때 옮기고, {assetName}의 역할은 비웁니다. 방에 놓인 캐릭터는 방 편집에서 바꿉니다.</span>
          </label>}
          {copyProblem && <p role="alert">{copyProblem}</p>}
          <div className="mk-basis-actions">
            <Button type="button" disabled={copyBusy} onClick={() => copyDialog.current?.close()}>취소</Button>
            <Button type="submit" disabled={copyBusy}>복사하고 제작 화면 열기</Button>
          </div>
        </form>
      </dialog>
    </>}
    head={<><dialog ref={roleDialog} className="mk-manage-dialog" aria-label="에셋 역할 고르기" onClose={() => setPendingRole(undefined)}>
      {pendingRole?.key === assetKey && <form onSubmit={event => {
        event.preventDefault()
        const role = new FormData(event.currentTarget).get('role')
        if (!isAssetRole(role)) return
        roleChoice.current = { key: assetKey, value: role }
        roleDialog.current?.close()
        pendingRole.run({ role })
      }}>
        <label>이 에셋은 게임에서 무엇인가요?
          <select className="input" name="role" required defaultValue={view.copiedFrom?.role ?? (job.kind === 'prop' || job.kind === 'item' ? job.kind : '')}>
            <option value="" disabled>역할 고르기</option>
            <AssetRoleOptions />
          </select>
        </label>
        {view.copiedFrom?.role && <p className="caption">
          이 역할로 넣으면 복사한 원래 에셋 {view.copiedFrom.title}의 역할({ASSET_ROLES[view.copiedFrom.role]})이 이 에셋으로 옮겨집니다.
        </p>}
        <div className="mk-manage-footer">
          <Button type="button" onClick={() => roleDialog.current?.close()}>취소</Button>
          <Button type="submit" variant="primary">게임에 넣기</Button>
        </div>
      </form>}
    </dialog><ScreenHeader back={frame?.back} title={view.displayName ?? view.char} meta={meta} status={status}
      actions={<>{frame?.actions}{!reviewAseprite && stage.id !== 'joints' && !touchFile && step.id !== '07-directions' && frame?.aseprite}{onOpenAsset && !openRoomForMaterials && !firstRoomPublish && <Button onClick={onOpenAsset}>이 에셋 전체 보기</Button>}</>} more={frame?.more} moreLabel="에셋 관리"
      primary={<>
        {view.stale && <Button variant="primary" onClick={onRequests}>요청 다시 저장</Button>}
        {!roomConceptDone && !terrainView && active.state === 'review' && stage.id !== active.id && !view.stale && (
          <Button variant="primary" disabled={frozen} onClick={() => select(active.id)}>결과 확인</Button>
        )}
        {roomConceptDone && !view.stale && <Button variant="primary" disabled={frozen} onClick={() => select('pixel')}>칸 색상표 확인하기</Button>}
        {terrainConfirmed && !view.stale && <Button variant="primary" onClick={() => select('finish')}>배치 초안 보기</Button>}
        {failedTerrain && <Button variant="primary" disabled aria-describedby={reasonId + '-terrain-failure'}>칸 색상표 확정</Button>}
        {gateStep && (terrainView || stage.id === active.id) && !view.stale && (
          <div className={lastGate && (basis || gateStep.id === '06-parts' && partsNotice) ? 'mk-basis-confirm' : placementConfirmNote ? 'mk-room-placement-confirm' : undefined}>
            {lastGate && basis && <div>
              <p className="caption">{basis.reason}</p>
              {basisActions}
            </div>}
            {lastGate && gateStep.id === '06-parts' && partsNotice && <p id={`${reasonId}-parts`} className="caption">{partsNotice}</p>}
            {placementConfirmNote && <p id={`${reasonId}-unsent`} className="caption">반영 안 한 수정이 있습니다. 이 배치로 다시 요청하거나 수정을 되돌리세요.</p>}
            <Button variant="primary" keycapAfter={lastGate ? undefined : 'Enter'} disabled={!canConfirmNow}
              aria-describedby={[materialBlockers.length > 0 && `${reasonId}-materials`, hasUnsentEdits && `${reasonId}-unsent`,
                requiredReason && `${reasonId}-confirm`, lastGate && gateStep.id === '06-parts' && partsNotice && `${reasonId}-parts`, lastGate && publishHint && compatibilityId].filter(Boolean).join(' ') || undefined}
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
            onClick={finish}>{job.kind === 'material' ? '등록' : '게임에 넣기'}</Button>{materialHint}{publishHint}</>
        )}
        {canTouchOutline && wallPixelFailure && <Button variant="primary" onClick={() => void act(
          () => window.wb.makerTouchWallOutline(gameId, view.char, wallPixelFailure.attempt), () => setSelected(null))}>이대로 쓰기</Button>}
        {showRecheck && <Button variant="primary" disabled={!canRecheck} aria-describedby={materialReview ? reasonId + '-recheck' : undefined}
          onClick={() => void recheckDesign()}>현재 후보 다시 검사</Button>}
        {!failedTerrain && !terrainView && active.state === 'failed' && !view.stale && !frozen && stage.id !== failureRedoStage.id &&
          <Button disabled={rechecking} onClick={() => { select(failureRedoStage.id); setRedoTarget(failedTarget); focusReason() }}>{towardsPart(failureRedoStage.label)} 이동</Button>}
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
      {partsView?.views && <div role="group" aria-label="그림 보기" className="mk-part-views">{partsView.views}</div>}
      <ResultViews candidates={!working && (picking || materialReview) ? { view: candidateView, set: (next) => {
        candidateViewMemory.view = next
        setCandidateView(next)
        if (next === 'silhouette') setDoodleOnDesign(false)
      } } : null}
        backdrop={narrow ? null : backdropViews} />
    </>}
    stage={<section aria-labelledby="mk-result-title" className="mk-result review-result" data-kind={job.kind} data-review={['joints', 'parts', 'finish', 'poses', 'directions', 'complete'].includes(stage.id)}>
      <h2 id="mk-result-title" className="sr-only">{stage.label}</h2>
      {reserveAgyDesignNote && <p className="caption mk-lines-2 mk-agy-design-note" role="status" title={agyDesignWarning}>{agyDesignWarning}</p>}
      {materialReview && <div className="mk-material-recheck">
        <div aria-hidden="true" />
        <p id={reasonId + '-recheck'} className="caption mk-lines-2" role="status" title={recheckMessage}>{recheckMessage}</p>
      </div>}
      {stage.id === active.id && stage.state === 'running' && <WorkingStageNote progress={view.workingStage?.progress} task={step.id === '04-touch'
        ? '에이전트가 픽셀 그림을 손질하는 중입니다.' : `에이전트가 ‘${stage.label}’ 단계에서 작업 중입니다.`} />}
      {stage.id === 'finish' && stage.state === 'review' && (view.spec.kind === 'item' || view.spec.kind === 'prop') &&
        <p className="caption mk-finish-note">{finishReviewNote(view.spec.kind, view.spec.kind === 'item' && view.spec.item.held)}</p>}
      <div className="mk-picture" data-working={working && !earlierConversion ? true : undefined}>
        {working && !earlierConversion ? (working.picture && image(working.picture.file, working.picture.caption, 640)) : <>
        {wallOutline && stage.id === active.id && <details className="mk-wall-outline" open>
          <summary>윤곽이 다른 칸</summary>
          {wallPixelFailure?.checks.filter((check) => check.id === 'wallWidth' || check.id === 'wallOutline').map((check) =>
            <p className="caption" key={check.id}>{check.detail}</p>)}
          {image(wallOutline.file, '분홍색 칸을 손질하세요', 420, false, 260, false)}
        </details>}
        {(materialReview || picking && !failedConcept) && candidatesTitle}
        {failedConcept && <figure className="mk-room-failure-picture">
          {image(failedConcept.file, '칸 색상표의 원본 방 콘셉트', 640, false, undefined, false)}
          <figcaption>{redoStep.id === '01-design' ? '이 그림으로 칸 색상표를 만들 수 없습니다.' : '이 그림을 변환하는 중 작업이 멈췄습니다.'}</figcaption>
        </figure>}
        {materialReview && pickStep ? (
          <MaterialCandidateReview key={JSON.stringify([assetKey, pickStep.attempt])} view={view} pickStep={pickStep}
            candidateView={candidateView} files={materialReview} frozen={frozen || rechecking} image={image} onPick={pick} canRecheck={recheckAvailable} rejectedPick={rejectedPick ?? undefined} />
        ) : failedConcept && candidateReview ? <details className="mk-room-redo">
          <summary>다른 콘셉트 후보 보기</summary>{candidateReview}
        </details> : candidateReview}
        {stage.id === 'complete' && stage.state === 'waiting' && <div className="mk-empty">앞 단계를 마치면 완성한 그림이 나타납니다</div>}
        {stage.id === 'joints' && step.outputs.length > 0 && <JointsReview gameId={gameId} view={view} version={reviewVersion} waitingId={step.waiting?.id ?? ''}
          jointView={jointView} onJointView={setJointView} editable={!frozen && step.canFix} backdrop={backdrop} edits={jointStart} onChange={setFix}
          warnings={jointWarningRows} warningHover={jointWarningHover?.key === jointWarningKey ? jointWarningHover.id : null}
          warningPick={jointWarningPick?.key === jointWarningKey ? jointWarningPick : null} />}
        {stage.id === 'joints' && step.outputs.length === 0 && <div className="mk-empty">아직 결과가 없습니다</div>}
        {showFinal && <FinalOutput showPoses={showPoses} showDirections={showDirections} directionReview={directionReview} controls={outputControls} gameId={gameId} view={view} version={reviewVersion} editable={(stage.id === 'finish' || stage.id === 'poses') && step.canFix && !frozen} backdrop={backdrop} edits={fix} roomDoodle={roomDoodle}
          onEdits={editingPlacement ? editPlacement : setFix}
          onFinishedPropLight={editFinishedPropLight ? (glow) => {
            void act(() => window.wb.makerFix(gameId, view.char, '05-prop', { glow }, ''), () => setSelected('finish'), true)
          } : undefined}>
          {partsView && <>{partsView.editBar}{partsView.picture}</>}</FinalOutput>}
        {!working && !picking && job.kind === 'character' && (lastGate && stage.id === active.id || stage.id === 'complete' && stage.state === 'done') &&
          <CharacterScaleReview key={assetKey} gameId={gameId} name={view.char} title={assetName} version={reviewVersion}
            value={gameScale} onScale={value => setScaleChoice({ key: assetKey, value })} registered={alreadyRegistered} />}
        {!picking && comparisonView}
        {!picking && touchReview && !comparisonView && <TouchCompare review={touchReview} image={image} view={touchView} onView={working ? undefined : setTouchView} patches={touchedRegions ?? undefined}
          room={touchReview.room && <WallRoomReview gameId={gameId} char={view.char} file={touchReview.room} version={version} />} />}
        {terrainView && <MapOutput controls={outputControls} gameId={gameId} view={terrainView} version={version}
          editable={canConfirmNow} backdrop={backdrop} edits={fix} onEdits={setFix} onTerrainRevision={setTerrainRevision} designBackground={designBackground} onDesignBackground={setDesignBackground} onTerrainSettings={setTerrainSettings}
          terrainClassification={terrainClassification} onTerrainClassification={setTerrainClassification} roomDoodle={roomDoodle} />}
        {!failedConcept && !terrainView && !picking && !materialReview && !touchReview && !comparisonView && stage.id !== 'joints' && stage.id !== 'parts' && stage.id !== 'finish' && stage.id !== 'poses' && stage.id !== 'directions' && stage.id !== 'complete' && (
          (rejected.length > 0 || hasDesignSheet) && (job.kind === 'character' || !displayImage)
            ? <>{candidatesTitle}<RejectedDesigns key={JSON.stringify([assetKey, step.attempt])}
              view={view} attempt={step.attempt} files={rejected} image={image} roomDoodle={designDoodle} rejectedPick={rejectedPick ?? undefined} /></>
            : displayImage ? <>
            {image(displayImage.file, stage.label, 640, false, undefined, earlierConversion ? false : undefined, designDoodle)}
            {editDesign && <Button onClick={() => editDesign(displayImage.file)}>고칠 곳 표시</Button>}
            {compareDesign && <Button onClick={() => compareDesign(displayImage.file)}>결과 위에 표시</Button>}
          </> : <div className="mk-empty">아직 결과가 없습니다</div>
        )}
        </>}
      </div>
    </section>}
    read={<>
      {view.characterRegistration?.recoveryNotice && <p role="status">{view.characterRegistration.recoveryNotice}</p>}
      {requestedDoodle?.ok === false && <span className="secondary" role="status">{ROOM_DOODLE_READ_PROBLEM}</span>}
      {working && <span className="secondary">아직 결과가 없습니다</span>}
      {partsView?.readPart}
      {partsView?.same}
      {!working && !touchReview && summary && <span className="secondary read-shrink" title={summary}>{summary}</span>}
      <span className="read-gap" />
      {narrow && backdropViews && <ResultViews candidates={null} backdrop={backdropViews} />}
    </>}
    notice={paintNotice || rebaseNotice || recoveredCells > 0 || restoredProps.length > 0 || problems.length > 0 ? <div className="mk-problems">
      {paintNotice && <p role="status">{paintNotice}</p>}
      {rebaseNotice && <p role="status">{rebaseNotice}</p>}
      {recoveredCells > 0 && <p role="status">처리하지 못한 요청에서 칠한 칸 {recoveredCells}개를 초안에 다시 올렸습니다.</p>}
      {restoredProps.length > 0 && <p role="status">처리하지 못한 요청에서 소품 이동 {restoredProps.length}개를 초안에 다시 올렸습니다.</p>}
      {problems.map((p) => <p key={p.field + p.message}>{p.message}</p>)}
    </div> : undefined}
    side={<div className="mk-side review-side">
      {failedTerrain && <p id={reasonId + '-terrain-failure'} className="mk-room-failure-note">
        {redoStep.id === '01-design' ? '방 콘셉트를 다시 요청한 뒤 확인하세요.' : '칸 색상표를 다시 요청한 뒤 확인하세요.'}
      </p>}
      {placementEditCount > 0 && <p className="mk-room-edits" role="status">반영 안 한 수정 {placementEditCount}개</p>}
      {unmatchedProps > 0 && <p className="mk-room-failure-note">이전 요청의 소품 이동 {unmatchedProps}개를 남겼습니다. 새 배치에서 같은 소품을 찾을 수 없어 직접 다시 옮겨야 합니다.</p>}
      {room && ['design', 'pixel', 'finish'].includes(stage.id) && step.checks.length > 0 &&
        <section className="review-section mk-room-checks" aria-label="자동 검사">
          <h3>자동 검사</h3>
          <CheckList step={step} kind={job.kind} />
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
        <p>파일을 고친 뒤 해당 단계에서 다시 요청할 수 있습니다.</p>
        <Button disabled={frozen || !recoveryStage?.step?.canRedo} onClick={rebuildPlacement}>배치를 버리고 다시 만들기</Button>
      </section>}
      {requiredReason && stage.id === active.id && !earlierConversion && <div className="mk-field">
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
          <Button disabled={busy} onClick={onNewAssetName ?? onOpenAsset}>{onNewAssetName ? '새 에셋' : '이 에셋 전체 보기'}</Button>}
        {registration.guidance && <p className="caption">{registration.guidance}</p>}
        {basisBlocked && <><p className="caption">{CHARACTER_BASIS_NEXT_STEP}.</p>{basisActions}</>}
        {registration.state === 'migrate' && !!registration.characterMotions?.length &&
          <p className="caption">게임에 있는 동작 {registration.characterMotions.join(', ')}와 효과는 그대로 둡니다.</p>}
        {registration.nextAction === 'review-room-passage' && onOpenAsset && <Button onClick={onOpenAsset}>방 편집에서 통행 확인</Button>}
        {conflict && <div>
          <p>{conflict.cancelRegistration
            ? '편집본을 보관 폴더에 남기고 이번 등록을 취소합니다. 그 뒤 다시 등록할 수 있습니다.'
            : conflict.original ? '게임에서 쓸 파일을 고르세요. 두 파일은 모두 보관됩니다.'
              : '게임에서 편집한 파일을 유지하면 복구를 마칩니다.'}</p>
          {conflict.current !== conflict.target && <p>게임 경로가 비어 있습니다. <code>{conflict.target}</code></p>}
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
              <p className="caption">게임 폴더의 편집본이 새 제작 편집본과 다릅니다. 게임 편집본을 고쳤거나, 이전 등록의 편집본을 확인할 수 없는 경우입니다.</p>
              {/* 제작 편집본은 겹쳐 뜨는 「더 보기」 메뉴에 두어 펼쳐도 아래 선택지가 밀리지 않습니다(W40-3). */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 4 }}>
                <AsepriteButton gameId={gameId} name={view.char} source="registered" motion={file.path.slice(0, -9)} label="게임 편집본을 Aseprite로 열기" />
                <MakerEditorMenu gameId={gameId} name={view.char} />
              </div>
            </>}
            {pictureApproval && file.path.endsWith('.png') && (choicePaths?.includes(file.path) ||
              (view.spec.kind === 'wall' && fileChoices?.files.some(choice => choice.path === file.path && choice.keep))) &&
              <RegistrationPictures key={JSON.stringify([gameId, view.char, file.path, pictureApproval])}
                gameId={gameId} char={view.char} path={file.path} approval={pictureApproval} />}
          </li>)}</ul>}
        {fileChoices && <RegistrationFileChoiceForm key={fileChoices.token} review={fileChoices}
          disabled={busy || frozen || !!view.stale} onApprove={registerWithApproval} />}
        {needsChoice && <div role="group" aria-label="게임 파일 처리 선택">
          {onlyEditorChoices && <>
            <p className="caption">유지하면 새 PNG가 게임에 들어가도 기존 편집본은 남습니다. 그 편집본에서 다시 내보내면 새 PNG를 덮어쓸 수 있습니다.</p>
            <p className="caption">교체하면 게임 편집본을 등록 보관 폴더에 저장하고 새 제작 편집본을 넣습니다. 보관 위치는 등록 뒤에 열 수 있습니다.</p>
          </>}
          {!onlyEditorChoices && registration.keepApproval && otherRegistrationPaths.length > 0 &&
            <p className="caption">그대로 두기를 골라도 {otherRegistrationPaths.join(', ')} 파일은 등록합니다.</p>}
          {registration.keepProblem && <p className="caption">유지할 수 없습니다. {registration.keepProblem}</p>}
          {registration.replaceProblem && <p className="caption">교체할 수 없습니다. {registration.replaceProblem}</p>}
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
          <Button onClick={() => void navigator.clipboard.writeText(view.runCommands.prompt ?? '').then(() => setNotice('작업 지시를 복사했습니다. 에이전트에게 붙여 넣으세요.'), () => setNotice('클립보드에 복사하지 못했습니다. ‘직접 실행하기’의 상세 보기에서 직접 복사하세요.'))}>작업 지시 복사</Button>
        </div>}
        {waitingInSide ? queueLine : <RunPanel hidePromptCopy={Boolean(page && !autoContinue && needsRun && run?.state !== 'running' && view.runCommands.prompt)} selection={manualAgent} showDestination={!showDecisionDestination} gameId={gameId} char={view.char} commands={view.runCommands} compact progressed={progressed} makerStep={active.step} onOpenSettings={onOpenSettings} startInHead={runInHead} startBlocked={active.state === 'failed' || redoWithoutProgress} />}
      </section>}
      {touchFile && <>
        <p role="status" className="caption">{reflection?.error ?? (view.touchAsepriteUnexported
          ? 'Aseprite에서 저장한 내용이 그림에 반영되지 않았습니다.'
          : reflectionSummary)}</p>
        <details className="mk-more">
          <summary>더 보기</summary>
          <AsepriteButton gameId={gameId} name={view.char} source="maker" motion="04-touch" />
          {step.state === 'needs_review' &&
            <Button disabled={!view.touchAsepriteUnexported || reflectionBusy}
              onClick={() => void reflectEditor()}>Aseprite에서 고친 것 반영</Button>}
        </details>
      </>}
      {/* 관절·부위 review: the button and what it changes stay together in the panel, so the one-line header keeps its shape (W29). */}
      {jointsReview && <p className="caption">그림을 고치려면 02 픽셀 그림 단계에서 고치세요.</p>}
      {reviewAseprite && <AsepriteButton key={reviewAseprite.motion} gameId={gameId} name={view.char} source="maker" {...reviewAseprite} />}
      {outputReview && <>
        <p role="status" className="caption">{reflection?.error ?? (editorUnexported
          ? (poseReview ? poseAsepriteUnexportedMessage : 'Aseprite에서 저장한 방향 그림이 반영되지 않았습니다.')
          : reflectionSummary)}</p>
        <Button disabled={!editorUnexported || reflectionBusy || view.stale} onClick={() => void reflectEditor()}>
          Aseprite에서 고친 것 반영
        </Button>
      </>}
      {canViewConversion && <Button pressed={earlierConversion} onClick={() => setSelectedConversion(earlierConversion ? null : conversionKey)}>변환 결과 보기</Button>}
      {!touchReview && pixelWarnings}
      {!working && jointWarningRows.length > 0 && <JointsWarnings warnings={jointWarningRows}
        onHover={(id) => setJointWarningHover(id ? { id, key: jointWarningKey } : null)}
        onPick={(id) => { setJointView('joints'); setJointWarningPick({ id, key: jointWarningKey }) }} />}
      {canMarkTouch && (!canRedo || redoStep.id !== '04-touch') && <Button onClick={() => openTouchMarkup(touchFile, false)}>고칠 곳 표시 · 손질 유지</Button>}
      {canCompareTouch && <Button onClick={() => openTouchMarkup(touchFile, true)}>보낸 표시와 비교</Button>}
      <StageNotes gameId={gameId} view={view} stage={stage} step={step} image={image} partsShown={partsListed} notes={stageNotes} touchControls={touchDetails} failureHint={failureHint}
        humanCheck={humanCheck && <HumanCheck review={humanCheck} choices={checkChoices}
        onChoose={(id, choice) => setChecksByAttempt(previous => ({
          ...previous, [checkKey]: { ...previous[checkKey], [id]: choice }
        }))}
        locationSelected={selectedWarning?.id}
        candidates={design?.candidates}
        onBox={touchFile && comparisonView ? (id, location) => {
          if (!location.box) return
          const [x, y, width, height] = location.box
          setPatchTarget(null)
          setWarningTarget(selectedWarning?.id === id ? null : { key: comparisonKey, id, regions: [{ x, y, width, height }] })
        } : undefined} />}
        saved={{ finishing, running: run?.state === 'running', queued: waiting, startFailed: startFailed(blocking) }} />
      {partsListed && <PartReviewControls changes={view.characterRegistration?.partChanges} data={partPreview} pinned={parts.pinned} onHover={parts.setHovered} onPin={parts.pin}
        moveNote={partsFixRow ? partMoveNote : null} actionNote={partsLoading ? '' : parts.actionNote} actionBusy={parts.editBusy}
        preview={parts.preview} onConfirmMoves={parts.confirmMoves}
        onPrepare={canChangeParts ? parts.prepare : null} onEraseHidden={fixable ? parts.eraseHidden : null} onFixPart={fixable ? parts.fixPart : null} onSuggest={fixable ? parts.suggest : null} onSuspect={parts.setHoverSuspect}
        pickedCrumb={parts.pickedCrumb} onHoverCrumb={parts.setHoverCrumb} onPickCrumb={(crumb) => parts.pickCrumb(crumb, fixable)} edit={parts.editing} />}
      {!partsListed && !working && (partsFixRow || (stage.id === 'parts' && partRetry !== null)) &&
        <p className="caption mk-part-move-note" role="status">{partMoveNote}</p>}
      <details className="review-fold" open={detailsStage === stage.id} onToggle={(e) => setDetailsStage(e.currentTarget.open ? stage.id : null)}>
        <summary>{stage.label} 자세히</summary>
        {detailsStage === stage.id && <StepDetails gameId={gameId} view={view} label={stage.label} steps={stage.id === 'complete' ? [step] : stageSteps} image={image}
          parts={{ data: partReview, folder: partsFolder, joint: jointCheck, onJoint: setJointCheck }} canRedo={stage.id !== 'complete' && !showingFailure} frozen={frozen || rechecking}
          onRedoFrom={(id) => { setDetailsStage(null); setRedoTarget(id); setReason(''); focusReason() }} />}
      </details>
      {frame?.sideEnd}
    </div>}
    foot={redoPanel && (roomConceptDone || room && (complete || editingPlacement && step.state === 'done')
      ? <details key={stage.id} className="mk-room-redo"><summary>다시 요청</summary>{redoPanel}</details> : redoPanel)}
  />
}

function MakerEditorMenu({ gameId, name }: { gameId: string; name: string }) {
  const [error, setError] = useState<string | null>(null)
  const open = async (): Promise<void> => {
    setError(null)
    try {
      const result = await window.wb.openAssetInAseprite(gameId, name, 'maker')
      if (!result.ok) setError(result.message)
    } catch (e) {
      setError(errorText(e))
    }
  }
  return <>
    <MoreMenu items={[{ label: '제작 편집본을 Aseprite로 열기', onSelect: () => void open() }]} />
    {error && <p className="caption" role="alert">{error}</p>}
  </>
}
