import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { diagnoseAlpha, type AlphaRule } from '../../../shared/maker/imageDiagnostics'
import type { DecisionKind, FixEdits } from '../../../shared/maker/files'
import { confirmationReason, type JobStep } from '../../../shared/maker/job'
import { AUTO_RUN_LIMIT, autoRunNotice, runProgressed, runSinceDecision, startFailed } from '../../../shared/agents'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { Problem } from '../../../shared/maker/result'
import type { Point } from '../../../shared/maker/projection'
import { dropIslands, giveBack, pushBorder, type JointCheck, type SuspectCells } from '../../../shared/maker/partReview'
import { agentLiveness, type AgentId } from '../../../shared/agents'
import { currentStage, failureRedoStep, finishing as finishingStage, makerStages, requestStepLabel, STAGE_STATES, STAGE_TIERS, stageLabel, stageNote, stageTask, stageUserAction, type StageId } from '../../../shared/maker/stages'
import { stepById, type StepId } from '../../../shared/maker/steps'
import type { MakerActionResult, MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Badge, Button, FloatingPanel, Icon, Spinner } from '../../ui'
import { readPixels, useSheetBitmap } from '../sprite'
import { baseImage, checkLabel, checkNote, checkSummary, isImage, partLabel, pixelScale, reviewEditKey, splitOutputs, stageImages, userMessage } from './helpers'
import { DecisionDestination } from '../../ui/AgentDestination'
import { RunPanel } from './RunPanel'
import { useAgentRun } from '../../ui/useAgentRun'
import { decisionKeyIgnored } from '../../ui/decisionKeys'
import { ReviewCanvas } from './ReviewCanvas'
import { FinalOutput, OUTPUT_BACKDROPS } from './FinalOutput'
import { PartEditBar, PartLayerView, PartPicture, PartReviewControls, PartRotationNotes, usePartReview, type PartEdit, type PartReviewData } from './PartReview'
import { CandidateNote, FailureNote } from './ReviewNotes'
import { TOUCH_VIEWS, TouchCompare, TouchNotes, type TouchView } from './TouchReview'

type Backdrop = 'dark' | 'light'

/** What a step does, shown while it has no result yet. */
const STEP_NOTES: Record<StepId, string> = {
  '01-design': '그림 AI로 디자인을 그립니다. 2장 이상이면 여기서 하나를 고릅니다.',
  '02-pixel': '디자인 그림에서 칸을 찾아 픽셀 그림으로 옮기고, 팔레트 색으로 맞춥니다.',
  '03-clean': '외곽선을 1px로 맞추고 잡티를 정리합니다.',
  '04-touch': '칸 단위로 손질합니다. 여기서 확정한 픽셀 그림이 관절·부위·동작의 기준 그림이 됩니다.',
  '05-joints': '확정한 픽셀 그림 위에 관절을 맞춥니다.',
  '06-parts': '확정한 관절을 따라 부위를 나눕니다. 다시 합친 그림이 픽셀 그림과 같아야 합니다.',
  '05-item': '아이콘과 잡는 점을 저장합니다. 밝고 어두운 바탕에서 확인합니다.',
  '05-prop': '바닥 기준점과 부딪히는 영역을 맞춥니다. 밝고 어두운 격자에서 확인합니다.',
  '05-tileset': '타일을 이어 붙여 만든 섬과 타일 모음을 확인합니다. 붉게 표시한 경계의 타일을 골라 다시 요청합니다.',
  '05-map': '칸 색상표(한 칸을 한 색으로 줄인 그림)를 지형으로 나누고 프롭 위치를 초안으로 저장합니다. Godot에서 직접 배치하세요.',
  '05-material': '이어 붙인 재질과 변형을 확인합니다. 어긋난 이음새를 표시해 다시 요청합니다.'
}

const DECISION_NAMES: Record<DecisionKind, string> = { confirm: '확정', redo: '다시 요청', pick: '고르기', fix: '수정 요청' }

interface ImageProps {
  gameId: string
  char: string
  file: string
  /** Changes when status.json changes, so a redone step's file (same path) is read again. */
  version: string | null
  box: number
  /** Maximum preview height; its width by default. */
  boxHeight?: number
  caption: string
  backdrop: Backdrop
  /** Also show it at 1× (실제 크기). */
  actual?: boolean
  diagnose?: AlphaRule
}

/** A step output read over IPC, enlarged by a whole number (pixel art) or fitted when bigger than the box. */
function MakerImage({ gameId, char, file, version, box, boxHeight = box, caption, backdrop, actual = false, diagnose }: ImageProps) {
  const [src, setSrc] = useState<string | null>(null)
  const [size, setSize] = useState<[number, number] | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState<[number, number] | null>(null)
  const [showProblems, setShowProblems] = useState(true)
  const bitmap = useSheetBitmap(diagnose ? src : null)
  const diagnostic = useMemo(() => {
    if (!bitmap || !diagnose) return null
    const data = readPixels(bitmap)
    return data ? diagnoseAlpha(data, bitmap.width, bitmap.height, diagnose) : null
  }, [bitmap, diagnose])

  useEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setSpace([width, height])
    })
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let alive = true
    window.wb.makerImage(gameId, char, file).then(
      (url) => {
        if (alive) setSrc(url)
      },
      () => {
        if (alive) setSrc(null)
      }
    )
    return () => {
      alive = false
    }
  }, [gameId, char, file, version])

  const scale = size ? pixelScale(size[0], size[1], Math.min(box, space?.[0] ?? box), Math.min(boxHeight, space?.[1] ?? boxHeight)) : 1
  return (
    <figure className="mk-figure">
      <figcaption className="caption">
        {caption}
        {size && ` · ${size[0]}×${size[1]}${scale >= 1 ? ` · ${scale}배` : ''}`}
      </figcaption>
      <div
        ref={stage}
        className="mk-img-stage mk-image-fit"
        data-backdrop={backdrop}
        style={{ '--mk-preview-height': `${boxHeight}px` } as CSSProperties}
      >
        {src === null && <span className="caption">그림이 아직 없습니다</span>}
        {src !== null && (
          <img
            src={src}
            alt={caption}
            className="mk-px"
            width={size ? Math.round(size[0] * scale) : undefined}
            height={size ? Math.round(size[1] * scale) : undefined}
            // Until its size is known the image takes no room (a 1024 px design would push the layout around).
            style={size ? undefined : { position: 'absolute', visibility: 'hidden' }}
            onLoad={(e) => setSize([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])}
          />
        )}
        {size && diagnostic && showProblems && <svg aria-label="알파 문제 위치" className="mk-diagnostic-overlay" width={Math.round(size[0] * scale)} height={Math.round(size[1] * scale)} viewBox={`0 0 ${size[0]} ${size[1]}`}><path d={diagnostic.path} fill="#ff5454" fillOpacity="0.85" /></svg>}
      </div>
      {diagnostic && <div className="mk-diagnostic">
        <Button pressed={showProblems} onClick={() => setShowProblems((v) => !v)}>문제 위치 {showProblems ? '숨기기' : '보기'}</Button>
        <p className="caption">반투명 {diagnostic.semi.toLocaleString()}픽셀{diagnose === 'opaque' ? ` · 빈 영역 ${diagnostic.empty.toLocaleString()}픽셀` : ' · 빈 배경은 허용'}{diagnostic.limited ? ' · 많아서 앞의 5,000곳만 표시' : ''}</p>
        {diagnostic.positions.length > 0 && <p className="caption">왼쪽 위 (0, 0) 기준: {diagnostic.positions.join(' · ')}</p>}
        <p className="caption">붉은 칸은 반투명한 칸입니다. 완전히 칠하거나 완전히 비워야 합니다. {diagnose === 'binary' ? '허용 영역·타일 경계는 아래 단계 검사 결과를 함께 확인하세요.' : '이 그림은 빈 곳 없이 모두 칠해야 합니다.'}</p>
      </div>}
      {src !== null && actual && size && scale > 1 && (
        <div className="mk-actual" data-backdrop={backdrop}>
          <img src={src} alt="" className="mk-px" width={size[0]} height={size[1]} />
          <span className="caption">실제 크기</span>
        </div>
      )}
    </figure>
  )
}

function CheckList({ step, kind }: { step: JobStep; kind: ReadyAssetKind }) {
  if (step.checks.length === 0) return <p className="caption">이 단계는 자동 검사가 없습니다.</p>
  return (
    <ul className="mk-checks">
      {step.checks.map((c) => (
        <li key={c.id}>
          <Badge text={c.severity === 'warning' ? '주의' : c.ok ? '통과' : '안 맞음'} tier={c.ok && c.severity !== 'warning' ? 'done' : 'attention'} />
          <span className="check-label" title={checkNote(c.id)}>{checkLabel(c.id, kind)}</span>
          <span className="check-detail">{c.detail}</span>
        </li>
      ))}
    </ul>
  )
}

interface ProgressProps {
  gameId: string
  view: MakerView
  /** The earlier step screen's stage column (removed 2026-11-15): still accepted (tests/unit/codex-todo-keyboard), not shown. */
  navigation?: ReactNode
  onChanged: () => void
  onRequests: () => void
  registered: boolean
  onRegistered: (name: string) => Promise<void>
  /**
   * The decision screen (2026-11-14): one line of what to decide with the stage pills (할 일, `decision`) or 에셋 한 장's
   * numbered stages and 지금 상태 (`page`); the picture takes the room, and the keys 1–9 (후보), Enter (확정) and R
   * (다시 요청) decide.
   */
  layout: 'decision' | 'page'
  /** A decision was saved (or the asset was put in the game); 할 일 moves to the next item. */
  onDecided?: () => void
  /** 확정하면 자동으로 이어서 실행 is on: the next action is the app's 실행, not a copied command. */
  autoContinue?: boolean
  /** 대기: the automatic run waits for a free agent at this place (0 = next); 실행 is replaced by 대기 취소. */
  queued?: number | null
  /** Opens 설정 (the app's settings dialog): offered beside a failed start's reason. */
  onOpenSettings?: () => void
}

/** 제작: user stages, one next action, large results first and the file protocol behind 자세히. */
export function Progress({ gameId, view, onChanged, onRequests, registered, onRegistered, layout, onDecided, autoContinue = false, queued = null, onOpenSettings }: ProgressProps) {
  const { job } = view
  /** 에셋 한 장 (AssetRunning.dc.html): the same decision screen under numbered stages and one 지금 상태 box with the run. */
  const page = layout === 'page'
  const manualAgent = useState<AgentId | null>(null)
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<StageId | null>(null)
  const [redoTarget, setRedoTarget] = useState<StepId | null>(null)
  const [detailsStage, setDetailsStage] = useState<StageId | null>(null)
  const [now, setNow] = useState(() => new Date().toISOString())
  const [backdrop, setBackdrop] = useState<Backdrop>('dark')
  const [touchView, setTouchView] = useState<TouchView>('original')
  /** 디자인 고르기 (2026-11-18): candidates show as silhouettes first; a blob that only reads in colour is caught here. */
  const [candidateView, setCandidateView] = useState<'silhouette' | 'original'>('silhouette')
  const [reason, setReason] = useState('')
  const [confirmReason, setConfirmReason] = useState('')
  const [requestOpen, setRequestOpen] = useState(false)
  const [jointView, setJointView] = useState<'joints' | 'base'>('joints')
  const [pictureView, setPictureView] = useState<string | null>(null)
  /** 부위: the part pinned by a click, and the one under the pointer (list or picture); the hovered one is lit first. */
  const [pinned, setPinned] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  /** The suspect item under the pointer: the picture shows its cells with both parts. */
  const [hoverSuspect, setHoverSuspect] = useState<SuspectCells | null>(null)
  const [jointCheck, setJointCheck] = useState<JointCheck | null>(null)
  /** 부위 고치기 (2026-11-18): cells handed to other parts ("x,y" → part) while it is on, and each stroke's state before. */
  const [partEdit, setPartEdit] = useState<Map<string, string> | null>(null)
  const [editHistory, setEditHistory] = useState<Map<string, string>[]>([])
  const [editBusy, setEditBusy] = useState(false)
  const [editNote, setEditNote] = useState('')
  const [fix, setFix] = useState<FixEdits | null>(null)
  const [problems, setProblems] = useState<Problem[]>([])
  /** A new object each time 다시 요청 asks for the cursor (the effect below moves it once). */
  const [focusTarget, setFocusTarget] = useState<{ field: 'reason' | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const reasonId = useId()
  const reasonInput = useRef<HTMLTextAreaElement>(null)
  const requestPanel = useRef<HTMLElement>(null)
  const target = useMemo(() => ({ kind: 'make' as const, gameId, char: view.char }), [gameId, view.char])
  const run = useAgentRun(target)
  const agent = agentLiveness(run, job.updatedAt)
  const stages = makerStages(job, now, agent)
  const active = currentStage(stages)
  // A pick or confirm moves the stages on at once; the screen keeps what was just decided (저장한 결정) until the agent records it.
  const stage = stages.find((s) => s.id === selected) ?? stages.find((s) => s.step?.waiting) ?? active
  const stageSteps = job.steps.filter((s) => stage.steps.includes(s.id))
  const step = stage.step ?? job.steps[job.steps.length - 1]
  const failedTarget = failureRedoStep(active.step, job.kind)
  // A past stage picked from the pills is the one asked again (R and 다시 요청); the failed stage's target is only its own.
  const redoStep = job.steps.find((s) => s.id === redoTarget) ?? (stage.id === active.id ? job.steps.find((s) => s.id === failedTarget) : undefined) ?? step
  const frozen = view.fileProblem !== null || job.broken !== null || busy
  /**
   * The last confirm was recorded but the asset is not in the game yet (the app stopped, or prepare could not record it):
   * 게임에 넣기 again; the run stays offered for a confirm only an agent can record.
   */
  const finishing = finishingStage(active)
  const needsRun = !view.stale && !frozen && ['before_run', 'agent_turn', 'stale'].includes(active.state)
  // Refused commands blocked the work unless the job moved on after the run, or a decision was saved since (as 할 일 counts them).
  const blocking = runSinceDecision(run, job.steps.find((s) => s.waiting !== null)?.waiting ?? null)
  const progressed = blocking === null || (runProgressed(blocking, job.updatedAt) && STAGE_TIERS[active.state] !== 'stopped')
  // After a pick or a confirm the agent moves on: my next turn is the stage after this one.
  const upcoming = active.step?.waiting && ['pick', 'confirm'].includes(active.step.waiting.kind) ? stages[stages.indexOf(active) + 1] ?? active : active
  // 대기 (AUTO_RUN_LIMIT): no plain 실행 here, which would start it past the limit; the wait can be cancelled instead.
  const waiting = queued !== null && run?.state !== 'running'
  const queueLine = <div className="mk-queue" role="status">
    <p>대기 · {queued === 0 ? '다음 차례입니다' : `앞에 ${queued}건`}. 자동 실행은 동시에 {AUTO_RUN_LIMIT}개까지라 앞의 작업이 끝나면 시작합니다.</p>
    <Button disabled={busy} onClick={() => void window.wb.agentRunStop(target).catch((e: unknown) => setProblems([{ field: 'ipc', message: errorText(e) }]))}>대기 취소</Button>
  </div>
  const task = view.fileProblem || job.broken ? '제작 기록을 읽을 수 없습니다' : view.stale ? job.hint : stageTask(active, agent, autoContinue, waiting, startFailed(blocking))
  // 할 일 shows only the work in progress or the run to start, not a finished run's box.
  const showRun = !page && (needsRun || (!view.stale && run !== null && run.state === 'running'))
  const gateStep = active.step?.canConfirm ? active.step : null
  const requiredReason = confirmationReason(gateStep, job.kind)
  const design = job.steps.find((s) => s.id === '01-design')
  // A failed 02 lets the candidates be picked again (job.ts failedAfter): on 디자인, and on the failed 픽셀 그림 beside its
  // reason; after that pick they stay with 고름 until the agent takes it up.
  const repick = design !== undefined && design.state === 'done' && design.candidates.length > 0 && (design.canPick || design.waiting?.kind === 'pick')
  const pickStep = step.id === '01-design' && (['needs_review', 'failed'].includes(step.state) || repick) ? step
    : stage.id === 'pixel' && stage.state === 'failed' && repick ? design : null
  const picking = pickStep !== null && pickStep.candidates.length > 0
  /** The last pick (the design 02 failed on), marked among the candidates offered again. */
  const lastChoice = job.decisions.filter((d) => d.step === '01-design' && d.kind === 'pick').at(-1)?.choice ?? null
  // The screen follows the pick to 디자인 (it holds the saved pick), also when it was made from the failed 픽셀 그림.
  const pick = (file: string): void => {
    if (pickStep === null) return
    setSelected(null)
    void act(() => window.wb.makerPick(gameId, view.char, pickStep.id, file))
  }
  /** 픽셀 그림 확정's comparison (chosen design | 변환 | 손질) while 04 is in focus; a failed 04 keeps its own picture. */
  const touchReview = stage.id === 'pixel' && step.id === '04-touch' && step.state !== 'failed' ? view.touchReview : null
  // 다시 on 04 or a step before it moves the whole 04-touch folder (base.aseprite with the user's own edits) to _attempt-<n>.
  const touch = job.steps.find((s) => s.id === '04-touch')
  const dropsTouch = touch !== undefined && touch.state !== 'pending' && job.steps.indexOf(redoStep) <= job.steps.indexOf(touch)
  const version = job.updatedAt
  const partsStep = job.steps.find((s) => s.id === '06-parts')
  /** 관절로 돌아가기 (2026-11-18): the 관절 pill opens the confirmed joints for a fix while the parts wait for review. */
  const jointsStep = job.steps.find((s) => s.id === '05-joints')
  const jointsReopened = jointsStep !== undefined && jointsStep.state === 'done' && jointsStep.canFix
  const partsFolder = '06-parts'
  const partsVersion = JSON.stringify([partsStep?.attempt, partsStep?.endedAt, partsStep?.state, partsStep?.outputs, partsStep?.checks])
  const reviewVersion = reviewEditKey(step)
  const partReview = usePartReview(gameId, view.char, partsVersion, partsFolder, view.skeleton?.canvas ?? [1, 1],
    ['parts', 'complete'].includes(stage.id) && partsStep !== undefined && partsStep.outputs.length > 0 && partsStep.state !== 'pending')
  // 부위 고치기 keeps the part being widened lit: hovering the list or the picture does not change it, and a click only picks another.
  const litPart = partEdit !== null ? pinned : hovered ?? pinned
  const pin = (name: string | null): void => setPinned((was) => partEdit !== null ? name ?? was : name === null || was === name ? null : name)
  const resultSteps = stageSteps.slice(0, stageSteps.indexOf(step) + 1)
  const mainImage = resultSteps.flatMap((s) => s.outputs.filter((o) => isImage(o.file)).slice(0, 1)).at(-1)
  const advancing = job.started && job.steps.some((s) => s.state === 'running' || s.state === 'pending')
  const summary = checkSummary(step.checks, job.kind)
  const review = step.checks.find((c) => c.id === 'review')
  const unsentJoints = fix !== null && !('cells' in fix)
  const unsentMessage = stepById(step.id, job.kind).unsentMessage
  /** The last gate also puts the asset in the game (확정하고 게임에 넣기). */
  const lastGate = gateStep !== null && job.steps[job.steps.length - 1]?.id === gateStep.id
  const showDecisionDestination = stage.id === active.id && !view.stale && !lastGate && (gateStep !== null || (picking && pickStep.canPick))
  const canConfirmNow = gateStep !== null && stage.id === active.id && !view.stale && !frozen && !unsentJoints && (requiredReason === null || confirmReason.trim() !== '')
  const confirm = (): void => { if (gateStep && canConfirmNow) void act(() => window.wb.makerConfirm(gameId, view.char, gateStep.id, confirmReason)) }
  // The stages move on as soon as a pick or confirm is saved; this screen's notice and edits stay until the agent records it.
  const held = job.steps.find((s) => s.waiting !== null) ?? active.step

  useEffect(() => {
    setRedoTarget(null)
    setReason('')
    setConfirmReason('')
    // A message about the last decision (e.g. 게임에 넣지 못했습니다) belongs to that step, not the next one.
    setProblems([])
    setNotice('')
    setRequestOpen(false)
    setJointView('joints')
    setPictureView(null)
    setPinned(null)
    setHovered(null)
    setHoverSuspect(null)
    setCandidateView('silhouette')
    setJointCheck(null)
    setPartEdit(null)
    setEditNote('')
    setFix(null)
  }, [view.char, held?.id, held?.attempt])

  useEffect(() => { setFix(null) }, [reviewVersion])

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
    setRequestOpen(false)
    setJointView('joints')
    setPictureView(null)
    setPartEdit(null)
    setFix(null)
  }

  /** 부위 (06) moves cells with 부위 고치기 on its picture; its 다시 요청 is a reason only. */
  const fixInRequest = step.canFix && step.id !== '06-parts'
  const focusReason = (): void => {
    setRequestOpen(true)
    setFocusTarget({ field: fixInRequest ? null : 'reason' })
  }

  /** 부위 고치기 (끌어서 밀기, 2026-11-18) on, widening `name`. */
  const fixPart = (name: string): void => {
    // The commands sit above the picture of parts (부위 색 or 원래 색), not above 합친 그림 or 확정한 원본.
    setPictureView((was) => was === 'plain' ? was : 'map')
    setPartEdit((was) => was ?? new Map())
    setEditHistory([])
    setEditNote('')
    setHovered(null)
    setHoverSuspect(null)
    setPinned(name)
  }
  /** "○○ 부위로 고치기": the suspect cells go to the suggested part in 부위 고치기 (those cut off from it stay), applied by the user. */
  const suggest = (suspect: SuspectCells): void => {
    if (partReview === null) return
    const [w, h] = partReview.rig.canvas
    const before = partEdit ?? new Map<string, string>()
    const placed = new Map(before)
    for (const [x, y] of suspect.cells) {
      if (partReview.owner[y * w + x] === suspect.suggestedPart) placed.delete(`${x},${y}`)
      else placed.set(`${x},${y}`, suspect.suggestedPart)
    }
    const next = dropIslands(partReview.owner, w, h, placed)
    const kept = suspect.cells.filter(([x, y]) => (next.get(`${x},${y}`) ?? partReview.owner[y * w + x]) === suspect.suggestedPart).length
    setEditHistory((hist) => [...hist, before])
    setPictureView((was) => was === 'plain' ? was : 'map')
    setPartEdit(next)
    setEditNote(kept < suspect.cells.length ? `${suspect.cells.length - kept}칸은 ${partLabel(suspect.suggestedPart)}에 이어지지 않아 옮기지 않았습니다.` : '')
    setHovered(null)
    setHoverSuspect(null)
    setPinned(suspect.suggestedPart)
  }
  /** One drag over the picture: it pushes the widened part's border, or with Alt gives cells back (one undo step per drag). */
  const strokeParts = (cells: Point[], back: boolean, start: boolean): void => {
    if (partReview === null) return
    if (!back && pinned === null) { setEditNote('넓힐 부위를 목록에서 먼저 누르세요.'); return }
    const [w, h] = partReview.rig.canvas
    if (start) {
      setEditHistory((hist) => [...hist, partEdit ?? new Map()])
      setEditNote('')
    }
    setPartEdit((was) => {
      const before = was ?? new Map<string, string>()
      return back || pinned === null ? giveBack(partReview.owner, w, h, before, cells) : pushBorder(partReview.owner, w, h, before, pinned, cells)
    })
  }
  const partEditing: PartEdit | null = stage.id === 'parts' && partEdit !== null ? {
    cells: partEdit, target: pinned, canUndo: editHistory.length > 0, busy: editBusy, note: editNote,
    onUndo: () => { setPartEdit(editHistory.at(-1) ?? new Map()); setEditHistory((hist) => hist.slice(0, -1)) },
    onClear: () => { setEditHistory((hist) => [...hist, partEdit]); setPartEdit(new Map()) },
    onApply: () => void applyPartEdit(),
    onStop: () => { setPartEdit(null); setEditNote('') },
    onStroke: strokeParts
  } : null
  const applyPartEdit = async (): Promise<void> => {
    if (partEdit === null || partEdit.size === 0) return
    const byPart = new Map<string, Point[]>()
    for (const [key, name] of partEdit) byPart.set(name, [...(byPart.get(name) ?? []), key.split(',').map(Number) as Point])
    setEditBusy(true)
    setEditNote('부위를 다시 자르는 중입니다…')
    try {
      const result = await window.wb.makerApplyPartMoves(gameId, view.char, [...byPart].map(([name, cells]) => ({ part: name, cells })))
      if (!result.ok) { setEditNote(result.problems.map((p) => p.message).join(' ')); return }
      setPartEdit(null)
      setEditNote('')
      setNotice('옮긴 칸을 적용하고 부위를 다시 잘랐습니다.')
      await onChanged()
    } catch (e) {
      setEditNote(errorText(e))
    } finally {
      setEditBusy(false)
    }
  }

  // 다시 요청 opens with the cursor in its field right after it renders, not on a later frame: a late frame (busy or
  // covered window) pulled the cursor back after the user had left the field, so the next R was typed into it.
  useEffect(() => {
    if (focusTarget === null) return
    requestPanel.current?.scrollIntoView({ block: 'nearest' })
    if (focusTarget.field === 'reason') reasonInput.current?.focus({ preventScroll: true })
  }, [focusTarget])

  const act = async (call: () => Promise<MakerActionResult>): Promise<void> => {
    setBusy(true)
    try {
      const result = await call()
      setProblems(result.ok ? [] : result.problems)
      if (!result.ok) return
      setReason('')
      setRedoTarget(null)
      setRequestOpen(false)
      setFix(null)
      setNotice(autoRunNotice(result.autoRun) ?? '')
      if (result.register && !result.register.ok) setProblems([{ field: 'register', message: `확정했지만 게임에 넣지 못했습니다: ${result.register.message} 이유를 해결한 뒤 다시 넣을 수 있습니다.` }])
      onChanged()
      if (result.register?.ok) await onRegistered(view.char)
      // A failed 게임에 넣기 stays on screen with its reason (and the manual button once the job is complete).
      if (result.register?.ok !== false) onDecided?.()
    } catch (e) {
      setProblems([{ field: 'ipc', message: errorText(e) }])
    } finally {
      setBusy(false)
    }
  }

  // 할 일 keys: 1–9 pick that candidate, Enter confirms, R opens 다시 요청 (or sends it once a reason is written).
  // Registered once per mount; the handler reads this render's state through the ref.
  const decisionKey = useRef<(e: KeyboardEvent) => void>(() => undefined)
  decisionKey.current = (e) => {
    if (decisionKeyIgnored(e) || frozen) return
    const n = Number(e.key)
    if (picking && pickStep.canPick && Number.isInteger(n) && n >= 1 && n <= pickStep.candidates.length) {
      e.preventDefault()
      pick(pickStep.candidates[n - 1])
      return
    }
    if (e.key === 'Enter' && canConfirmNow) { e.preventDefault(); confirm(); return }
    if (e.code !== 'KeyR' || !redoStep.canRedo || stage.id === 'complete') return
    e.preventDefault()
    if (requestOpen && reason.trim() !== '') void act(() => window.wb.makerRedo(gameId, view.char, redoStep.id, reason))
    else focusReason()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => decisionKey.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 할 일: a main picture (640) takes the height the window gives it (todo.css), not the asset screen's 640×340 box.
  // `failed`: mark alpha problems on it (a candidate offered again after a failed 02 is not the failed picture).
  const image = (file: string, caption: string, box: number, actual = false, boxHeight?: number, failed = step.state === 'failed') => (
    <MakerImage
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
      diagnose={failed ? job.kind === 'material' || job.kind === 'map' && step.id === '02-pixel' ? 'opaque' : 'binary' : undefined}
    />
  )

  return (
    <>
      {/* A stage pill opens that stage's result (an earlier one can be asked again from there); 결과 확인 comes back. */}
      {page && <ol aria-label="제작 단계" className="ap-stages">
        {stages.filter((s) => s.id !== 'complete').map((s, i) => <li key={s.id} data-state={s.state === 'done' ? 'done' : s.id === active.id ? 'current' : 'later'} data-shown={s.id === stage.id}>
          <button type="button" aria-current={s.id === stage.id ? 'step' : undefined} onClick={() => select(s.id)}>
            {s.id === active.id && s.state === 'running' && <Spinner />}{i + 1} {s.label}{s.state === 'done' ? ' · 확정함' : s.id === active.id ? ` · ${s.state === 'running' ? '에이전트 작업 중' : waiting && ['before_run', 'agent_turn'].includes(s.state) ? STAGE_STATES.waiting : [STAGE_STATES[s.state], stageNote(s)].filter(Boolean).join(' · ')}` : ''}
          </button>
        </li>)}
        <li data-state={active.id === 'complete' && registered ? 'done' : active.id === 'complete' ? 'current' : 'later'} data-shown={stage.id === 'complete'}>
          <button type="button" aria-current={stage.id === 'complete' ? 'step' : undefined} onClick={() => select('complete')}>게임에 들어감</button>
        </li>
      </ol>}
      {page && <section aria-label="지금 상태" className="ap-status">
        {/* Asked to give the agent the work by hand (자동 실행 off): its words are right here, not only under 직접 실행하기 (2026-11-22). */}
        {!autoContinue && needsRun && run?.state !== 'running' && view.runCommands.prompt ? <div className="mk-register">
          <p className="ap-status-line">{task}</p>
          <Button onClick={() => void navigator.clipboard.writeText(view.runCommands.prompt ?? '').then(() => setNotice('작업 지시를 복사했습니다. 에이전트에게 붙여 넣으세요.'), () => setNotice('클립보드에 복사하지 못했습니다. 아래 ‘직접 실행하기’에서 직접 복사하세요.'))}>작업 지시 복사</Button>
        </div> : <p className="ap-status-line">{task}</p>}
        {run?.state === 'running' && <p className="caption">끝나면 ‘할 일’에 올라옵니다. 이 화면을 닫아도 계속 진행됩니다.</p>}
        {['running', 'before_run', 'agent_turn', 'stale'].includes(active.state) && !finishing && <p className="caption">다음에 내가 할 일: {stageUserAction(upcoming.id, job.kind, stages[stages.indexOf(upcoming) + 1]?.id === 'complete')}.</p>}
        {!view.stale && (needsRun || run !== null) && (waiting ? queueLine : <RunPanel selection={manualAgent} showDestination={!showDecisionDestination} gameId={gameId} char={view.char} commands={view.runCommands} compact progressed={progressed} onOpenSettings={onOpenSettings} />)}
      </section>}
      {!page && <header className="decision-head">
        <h1 className="decision-title">{view.displayName ?? view.char} · {task}</h1>
        {/* 할 일 too (2026-11-18): a stage opens that stage's result, e.g. 관절 while 부위 waits, to fix the confirmed joints. */}
        <ol aria-label="제작 단계" className="decision-stages">
          {stages.filter((s) => s.id !== 'complete').map((s) => <li key={s.id} data-state={s.state === 'done' ? 'done' : s.id === active.id ? 'current' : 'later'} data-shown={s.id === stage.id}>
            <button type="button" aria-current={s.id === stage.id ? 'step' : undefined} onClick={() => select(s.id)}>{s.label}</button>
          </li>)}
        </ol>
      </header>}
      <div className="mk-bar">
        {view.stale && <Button variant="primary" onClick={onRequests}>요청 다시 저장</Button>}
        {active.state === 'review' && stage.id !== active.id && !view.stale && (
          <Button variant="primary" disabled={frozen} onClick={() => select(active.id)}>결과 확인</Button>
        )}
        {gateStep && stage.id === active.id && !view.stale && (
          <Button variant="primary" disabled={frozen || unsentJoints || (requiredReason !== null && confirmReason.trim() === '')} aria-describedby={unsentJoints ? `${reasonId}-unsent` : requiredReason ? `${reasonId}-confirm` : undefined} onClick={confirm}>
            <Icon name="check" />
            {lastGate ? '확정하고 게임에 넣기' : `${active.label} 확정`} (Enter)
          </Button>
        )}
        {finishing && !view.stale && !frozen && (
          <Button variant="primary" onClick={() => void act(() => window.wb.makerFinish(gameId, view.char))}>게임에 넣기</Button>
        )}
        {active.state === 'failed' && !view.stale && !frozen && (
          <Button variant="primary" onClick={() => { select(stages.find((s) => failedTarget !== null && s.steps.includes(failedTarget))?.id ?? active.id); setRedoTarget(failedTarget); focusReason() }}>{failedTarget === null ? active.label : stageLabel(failedTarget, job.kind)} 다시 요청</Button>
        )}
        {active.id === 'complete' && !view.stale && !frozen && (
          <div className="mk-register">
            <Button variant="primary" onClick={() => void act(async () => {
              if (!registered) {
                const result = await window.wb.makerRegister(gameId, view.char)
                if (!result.ok) return { ok: false, problems: [{ field: 'register', message: result.message }] }
              }
              await onRegistered(view.char)
              return { ok: true }
            })}>{registered ? '게임에 넣은 에셋 보기' : '게임에 넣기'}</Button>
            <span className="caption">{registered ? '제작 원본은 이곳에 보관됩니다.' : '완성 파일을 게임의 에셋 폴더로 복사합니다. 여기 있는 제작 원본과 기록은 그대로 남습니다.'}</span>
          </div>
        )}
      </div>
      {showDecisionDestination && <DecisionDestination manual={manualAgent[0]} />}
      {notice && <p role="status" className="caption mk-notice">{notice}</p>}
      {showRun && <div className="mk-handoff">{waiting ? queueLine : <RunPanel selection={manualAgent} showDestination={!showDecisionDestination} gameId={gameId} char={view.char} commands={view.runCommands} compact progressed={progressed} onOpenSettings={onOpenSettings} />}</div>}
      <div className="mk-progress" data-layout="decision">

        <section aria-labelledby="mk-result-title" className="mk-result" data-kind={job.kind} data-review={['joints', 'parts', 'finish', 'complete'].includes(stage.id)}>
          <div className="panel-head center">
            <h2 id="mk-result-title" className="h-card">
              {stage.label}
            </h2>
            {picking && <div role="group" aria-label="후보 보기" className="light-views">
              <Button variant="segment" pressed={candidateView === 'silhouette'} onClick={() => setCandidateView('silhouette')}>실루엣</Button>
              <Button variant="segment" pressed={candidateView === 'original'} onClick={() => setCandidateView('original')}>원래 그림</Button>
            </div>}
            {!picking && touchReview && <div role="group" aria-label="픽셀 그림 보기" className="light-views">
              {TOUCH_VIEWS.map((v) => <Button key={v.id} variant="segment" pressed={touchView === v.id} onClick={() => setTouchView(v.id)}>{v.label}</Button>)}
            </div>}
            {OUTPUT_BACKDROPS[job.kind] && <div role="group" aria-label="바탕" className="light-views">
              <Button variant="segment" pressed={backdrop === 'dark'} onClick={() => setBackdrop('dark')}>
                어두운 바탕
              </Button>
              <Button variant="segment" pressed={backdrop === 'light'} onClick={() => setBackdrop('light')}>
                밝은 바탕
              </Button>
            </div>}
          </div>
          <div className="mk-result-body" data-editing={requestOpen}>
          <div className="mk-picture">
          {picking && (
            // 할 일: every candidate side by side (wrapping from the third or on a narrow window), each with its own pick.
            <div className="mk-candidates" data-layout="decision" data-count={pickStep.candidates.length} data-view={candidateView}>
              {/* Picked (the agent has not taken it up yet): no pick buttons, only 고름 on the chosen one. */}
              {pickStep.candidates.map((file, i) => <div key={file} className="mk-candidate">
                {image(file, `후보 ${i + 1}`, 640, false, undefined, pickStep.state === 'failed')}
                <CandidateNote preview={view.previews[file] ?? null} />
                {pickStep.state !== 'failed' && (pickStep.waiting?.kind === 'pick'
                  ? pickStep.waiting.choice === file && <Badge text="고름" tier="done" />
                  : <Button variant="primary" disabled={frozen || !pickStep.canPick} onClick={() => pick(file)}>
                    후보 {i + 1}로 {repick ? '다시 ' : ''}진행 ({i + 1})</Button>)}
                {repick && pickStep.waiting === null && file === lastChoice && <span className="caption">지난번에 고른 후보</span>}
              </div>)}
              {pickStep.state === 'failed' && <p className="caption">실패한 후보입니다. 문제 위치와 검사 결과를 확인한 뒤 다시 요청하세요.</p>}
              {repick && pickStep.waiting === null && <p className="caption">이 디자인을 픽셀 그림으로 옮기지 못했습니다. 다른 후보(또는 같은 후보)를 고르면 그 디자인으로 픽셀 그림부터 다시 만듭니다. 지난 시도는 보관됩니다.</p>}
            </div>
          )}
          {stage.id === 'complete' && stage.state === 'waiting' && <div className="mk-empty">앞 단계를 마치면 완성한 그림이 나타납니다</div>}
          {stage.id === 'joints' && view.skeleton && step.outputs.length > 0 && (
            <>
              <div role="group" aria-label="관절 보기" className="light-views">
                <Button variant="segment" pressed={jointView === 'joints'} onClick={() => setJointView('joints')}>관절</Button>
                <Button variant="segment" pressed={jointView === 'base'} onClick={() => setJointView('base')}>픽셀 그림</Button>
              </div>
              <div><ReviewCanvas key={`${view.char}-${reviewVersion}-${step.waiting?.id ?? ''}`} gameId={gameId} char={view.char} skeleton={view.skeleton} version={reviewVersion} showJoints={jointView === 'joints'} editable={jointView === 'joints' && !frozen && step.canFix} backdrop={backdrop} onChange={setFix} /></div>
            </>
          )}
          {stage.id === 'joints' && step.outputs.length === 0 && <div className="mk-empty">아직 결과가 없습니다</div>}
          {!picking && (stage.id === 'parts' || stage.id === 'finish' || (stage.id === 'complete' && stage.state === 'done')) && <FinalOutput gameId={gameId} view={view} version={reviewVersion} editable={stage.id === 'finish' && step.canFix && !frozen} backdrop={backdrop} edits={fix}
            onEdits={(edits) => { setFix(edits); if (edits !== null) setRequestOpen(true) }}>
            <SplitResult view={view} step={step} image={image} data={partReview} selected={pictureView} onSelect={setPictureView} active={litPart} suspect={partEditing === null ? hoverSuspect : null} onHover={setHovered} onPin={pin} backdrop={backdrop}
              edit={partEditing} /></FinalOutput>}
          {!picking && touchReview && <TouchCompare review={touchReview} image={image} view={touchView} />}
          {!picking && !touchReview && stage.id !== 'joints' && stage.id !== 'parts' && stage.id !== 'finish' && stage.id !== 'complete' && (
            mainImage ? image(mainImage.file, stage.label, 640) : <div className="mk-empty">아직 결과가 없습니다</div>
          )}
          </div>
          <div className="mk-side">
          {requiredReason && stage.id === active.id && <div className="mk-field">
            <label htmlFor={`${reasonId}-confirm`}>그대로 확정할 이유</label>
            <p className="caption">{requiredReason.caption}</p>
            <input id={`${reasonId}-confirm`} className="input" value={confirmReason} onChange={(e) => setConfirmReason(e.target.value)} />
          </div>}
          {problems.length > 0 && <div role="alert" className="mk-problems">{problems.map((p) => <p key={p.field + p.message}>{p.message}</p>)}</div>}
          <div className="mk-review-notes">
          {stage.id === 'joints' && jointsReopened && <p className="caption">부위를 확인하는 중에도 관절을 고칠 수 있습니다. 관절을 옮기거나 부위를 합친 뒤 다시 요청하면, 에이전트가 관절을 다시 확인하고 부위를 다시 자릅니다.</p>}
          {unsentJoints && <p id={`${reasonId}-unsent`} role="alert" className="mk-message">{unsentMessage}</p>}
          {stage.state === 'failed' && <p role="alert" className="mk-message">실패: {userMessage(stage.reason ?? '이유가 기록되지 않았습니다.', job.steps, job.kind)}</p>}
          {stage.state === 'failed' && stage.step && <FailureNote step={stage.step} diagnosis={view.diagnoses[stage.step.id] ?? null}
            onReveal={(file) => void window.wb.revealInFinder(gameId, `${view.dir}/${file}`)} />}
          {picking && <p className="caption">{candidateView === 'silhouette' ? '먼저 실루엣으로 보세요: 무엇인지 읽히나요? 머리·귀·다리·꼬리가 몸과 떨어져 보이나요? 그다음 원래 그림으로 색과 얼굴을 봅니다.' : '실루엣으로 다시 보려면 위의 실루엣을 누르세요.'}</p>}
          {touchReview && <TouchNotes key={`${view.char}-${step.attempt}`} review={touchReview} image={image} />}
          {partReview && (stage.id === 'parts' || stage.id === 'complete') ? <details className="mk-work-notes">
            <summary>작업 메모와 자동 검사</summary>
            {summary && <p className="caption">{summary}</p>}
            {review && <p className="mk-message">에이전트의 검토 의견: {userMessage(review.detail, job.steps, job.kind)}</p>}
          </details> : <>
            {summary && <p className="caption">{summary}</p>}
            {review && <p className="mk-message">에이전트의 검토 의견: {userMessage(review.detail, job.steps, job.kind)}</p>}
          </>}

          {step.waiting && (
            <p role="status" className="secondary">
              {!finishing && run?.state === 'running' && <Spinner />}저장한 결정: {DECISION_NAMES[step.waiting.kind]}
              {step.waiting.reason && ` (${userMessage(step.waiting.reason, job.steps, job.kind)})`}. {finishing ? '게임에 넣기를 다시 누르세요.' : run?.state === 'running' ? '에이전트가 이어서 하고 있습니다.' : waiting ? '차례가 되면 에이전트가 이어서 합니다.' : startFailed(blocking) ? '설정을 확인한 뒤 실행을 누르세요.' : autoContinue ? '실행을 눌러 이어서 하세요.' : '에이전트에게 이어서 하라고 하세요.'}
            </p>
          )}
          </div>

          {/* 자세히 (2026-11-17): the stage's steps in a wide floating panel (pictures side by side, checks in columns),
              not a fold that stacked them down the narrow column. It opens for the stage on screen only. 다시 요청 shares its row. */}
          <div className="mk-stage-actions">
            {redoStep.canRedo && stage.id !== 'complete' && !requestOpen && <Button disabled={frozen} onClick={focusReason}>다시 요청</Button>}
            <Button aria-expanded={detailsStage === stage.id} onClick={() => setDetailsStage(detailsStage === stage.id ? null : stage.id)}>자세히</Button>
            {detailsStage === stage.id && <FloatingPanel id="maker-step-details" title={`${stage.label} 자세히`} onClose={() => setDetailsStage(null)} size={{ width: 900, height: 600 }}>
              <section aria-label={`${stage.label} 자세히`} className="mk-step-details">
                {(view.fileProblem ?? job.broken) && <p className="mk-message">{view.fileProblem ?? job.broken}</p>}
                {(stage.id === 'complete' ? [step] : stageSteps).map((s) => (
                  <section key={s.id} aria-label={`${s.label} 상세`} className="mk-step-detail">
                    <div className="mk-step-head">
                      <h3 className="h-card">{s.label}</h3>
                      <span className="caption">{job.kind === 'map' && s.id === '02-pixel' ? '한 칸을 한 픽셀로 줄여 팔레트 색에 맞춥니다. 외곽선 손질은 하지 않습니다.' : STEP_NOTES[s.id]}{s.attempt > 0 && ` · ${s.attempt}번째 시도`}</span>
                    </div>
                    {s.message && <p className="mk-message">{s.message}</p>}
                    {s.id !== '06-parts' && <StepImages step={s} steps={job.steps} image={image} />}
                    <CheckList step={s} kind={job.kind} />
                    <section aria-label="만든 파일" className="mk-files">
                      {s.outputs.map((o) => (
                        <div key={o.file} className="mk-file">
                          <span>{o.label}</span><span className="caption mono">{o.file}</span>
                          <Button variant="icon" aria-label="파일 위치 열기" title="파일 위치 열기" icon={<Icon name="folder" size={14} />} onClick={() => void window.wb.revealInFinder(gameId, `${view.dir}/${o.file}`)} />
                        </div>
                      ))}
                    </section>
                    {s.id === '06-parts' && partReview && <PartRotationNotes data={partReview} stand={splitOutputs(s.outputs).review.find((r) => /stand/i.test(r.file))?.file ?? null}
                      joint={jointCheck} onJoint={setJointCheck} image={image} folder={partsFolder} />}
                    {/* The request opens in the column under the panel: the panel steps aside for it. */}
                    {s.canRedo && stage.id !== 'complete' && (
                      <div><Button disabled={frozen} onClick={() => { setDetailsStage(null); setRedoTarget(s.id); setReason(''); focusReason() }}>이 단계부터 다시 요청</Button></div>
                    )}
                  </section>
                ))}
              </section>
            </FloatingPanel>}
          </div>
          {redoStep.canRedo && stage.id !== 'complete' && requestOpen && (
            <section ref={requestPanel} aria-label="다시 요청" className="panel mk-request">
              <div className="panel-head center"><h3 className="h-card">다시 요청</h3><Button onClick={() => setRequestOpen(false)}>닫기</Button></div>
              <div className="mk-request-fields">
              <div className="mk-field">
                <label htmlFor={reasonId}>{fixInRequest ? '다시 할 이유 (선택)' : '다시 할 이유'}</label>
                <textarea
                  id={reasonId}
                  ref={reasonInput}
                  className="input"
                  rows={2}
                  placeholder="예: 칼날을 조금 더 길게"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <span className="caption">
                  {stepById(redoStep.id, job.kind).redoNote ?? `${requestStepLabel(redoStep.id, job.kind).replace(' · ', ' 중 ')}부터 다시 합니다. 뒤 단계도 다시 합니다.`}
                  {dropsTouch && ' 손질한 내용은 새 그림에 들어가지 않습니다. 이전 시도에 보관됩니다.'}
                </span>
              </div>
              </div>
              <div className="mk-request-actions">
                {fixInRequest && <Button variant="primary" disabled={frozen || fix === null}
                  onClick={() => { if (fix !== null) void act(() => window.wb.makerFix(gameId, view.char, step.id, fix, reason)) }}>
                  {stepById(step.id, job.kind).fixLabel ?? '이대로 다시 요청'}
                </Button>}
                <Button
                  disabled={frozen || reason.trim() === ''}
                  disabledReason={reason.trim() === '' ? '이유를 적으면 켜집니다' : null}
                  onClick={() => void act(() => window.wb.makerRedo(gameId, view.char, redoStep.id, reason))}
                >
                  {fixInRequest ? '이유만 적고 다시 요청' : '다시 요청'}
                </Button>
              </div>
            </section>
          )}
          {(stage.id === 'parts' || stage.id === 'complete') && partReview && <PartReviewControls data={partReview} pinned={pinned} onHover={setHovered} onPin={pin}
            onFixPart={stage.id === 'parts' && step.canFix && !frozen ? fixPart : null} onSuggest={stage.id === 'parts' && step.canFix && !frozen ? suggest : null}
            onSuspect={setHoverSuspect} edit={partEditing} />}
          </div>
          </div>
        </section>
      </div>
    </>
  )
}

type ImageFn = (file: string, caption: string, box: number, actual?: boolean, boxHeight?: number, failed?: boolean) => ReactNode

/** 01 (after the pick) to 04: the step before's image next to this step's (in one row, each fitted to its share), or what the step will do. */
function StepImages({ step, steps, image }: { step: JobStep; steps: readonly JobStep[]; image: ImageFn }) {
  const shown = stageImages(steps, step.id)
  if (shown.length === 0) {
    return (
      <div className="mk-empty">
        <p>아직 결과가 없습니다</p>
        <p className="caption">{STEP_NOTES[step.id]}</p>
      </div>
    )
  }
  return <div className="mk-compare">{shown.map((o) => image(o.file, o.own ? `${step.label} · ${o.label}` : o.label, 480, o.own, 200))}</div>
}

/**
 * 부위 (2026-11-18): one picture of the whole body, in part colours or the original ones, where a hovered or pinned part
 * is lit. Parts are for posing the same asset later, so the rotation checks moved to 자세히. 합친 그림 and 확정한 원본 are
 * offered only when they differ; old records without layers keep their saved review pictures.
 */
function SplitResult({ view, step, image, data, selected, onSelect, active, suspect, onHover, onPin, backdrop, edit }: {
  view: MakerView; step: JobStep; image: ImageFn; data: PartReviewData | null
  selected: string | null; onSelect: (view: string) => void
  active: string | null; suspect: SuspectCells | null; onHover: (name: string | null) => void; onPin: (name: string | null) => void; backdrop: Backdrop
  edit: PartEdit | null
}) {
  const visual = data !== null && data.layers.length > 0
  const base = baseImage(view.job.steps)
  const { recompose, review } = splitOutputs(step.outputs)
  const same = step.checks.find((c) => c.id === 'recompose')
  const files: { id: string; label: string; note: string; file?: string }[] = [
    ...(recompose ? [{ id: 'result', file: recompose.file, label: '합친 그림', note: '나눈 부위를 원래 순서로 다시 합친 결과입니다.' }] : []),
    ...(base ? [{ id: 'base', file: base.file, label: '기준 그림', note: '부위를 나누기 전에 확정한 픽셀 그림입니다.' }] : [])
  ]
  const choices = [
    ...(visual ? [
      { id: 'map', label: '부위 색', note: '부위마다 색을 칠했습니다. 마우스를 올리면 그 부위가 밝게 보이고 누르면 고정됩니다. 휠로 확대, 끌어서 이동, 두 번 누르면 처음 크기입니다.' },
      { id: 'plain', label: '원래 색', note: '원래 색으로 봅니다. 마우스를 올리면 그 부위가 밝게 보이고, 휠로 확대하고 끌어서 옮깁니다.' },
      { id: 'layers', label: '겹쳐 보기', note: '부위마다 체크해서 켜고 끕니다. 켠 부위만 뒤에서 앞 순서로 겹쳐 그리므로, 앞 부위를 끄면 뒤 부위가 가려진 곳에 채운 칸이 드러납니다.' },
      ...(same !== undefined && !same.ok ? files : [])
    ] : [
      ...files,
      ...review.filter((r) => !/motion-|misassigned/.test(r.file)).map((r) => ({
        id: r.file, file: r.file,
        label: /joints/i.test(r.file) ? '관절 위치' : /parts-sheet/i.test(r.file) ? '부위 하나씩' : /order\.png/i.test(r.file) ? '겹침 순서' : /stand/i.test(r.file) ? '기본 자세로 돌려 보기' : userMessage(r.label, view.job.steps, view.job.kind),
        note: /stand/i.test(r.file) ? '왼쪽은 원래 그림, 오른쪽은 뼈대의 기본 자세에 맞춰 부위를 돌린 결과입니다.' : '부위를 나눌 때 저장한 확인 그림입니다.'
      }))
    ])
  ]
  const shown: { id: string; label: string; note: string; file?: string } | undefined = choices.find((c) => c.id === selected) ?? choices[0]
  if (shown === undefined) {
    return (
      <div className="mk-empty">
        <p>아직 결과가 없습니다</p>
        <p className="caption">관절과 부위를 맞춘 그림을 기다립니다.</p>
      </div>
    )
  }
  return (
    <>
      <div role="group" aria-label="그림 보기" className="mk-part-views">
        {/* A row with one button picks nothing, so it is left out (before 06 there is only 확정한 원본). */}
        {choices.length > 1 && <div className="mk-view-tabs">
          {choices.map((c) => <Button key={c.id} variant="segment" pressed={shown.id === c.id} onClick={() => onSelect(c.id)}>{c.label}</Button>)}
        </div>}
        {/* 부위 고치기's commands sit right above the picture they act on, in place of the view's note. */}
        {edit !== null && data !== null && (shown.id === 'map' || shown.id === 'plain') ? <PartEditBar edit={edit} rig={data.rig} /> : <p className="caption mk-view-purpose">{shown.note}</p>}
      </div>
      <section aria-label="검토 그림">
        {visual && (shown.id === 'map' || shown.id === 'plain') ? <PartPicture data={data} tint={shown.id === 'map'} active={active} suspect={suspect} backdrop={backdrop} onHover={onHover} onPin={onPin} edit={edit} />
          : visual && shown.id === 'layers' ? <PartLayerView data={data} backdrop={backdrop} />
          : shown.file && image(shown.file, shown.label, 640)}
      </section>
      {same && (
        <p className="mk-same">
          <span>합친 그림 = 기준 그림</span>
          <Badge text={same.ok ? '같음' : '다름'} tier={same.ok ? 'done' : 'attention'} />
          {!same.ok && <span className="caption">{userMessage(same.detail, view.job.steps, view.job.kind)} · 부위를 다시 요청하세요.</span>}
        </p>
      )}
    </>
  )
}
