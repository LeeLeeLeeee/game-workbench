import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FixEdits } from '../../../shared/maker/files'
import { confirmationReason } from '../../../shared/maker/job'
import { AUTO_RUN_LIMIT, autoRunNotice, runProgressed, runSinceDecision, startFailed } from '../../../shared/agents'
import type { Problem } from '../../../shared/maker/result'
import type { JointCheck } from './progress/partReview'
import { agentLiveness, type AgentId } from '../../../shared/agents'
import { currentStage, failureRedoStep, finishing as finishingStage, makerStages, STAGE_STATES, STAGE_TIERS, stageLabel, stageTask, stageUserAction, type StageId } from '../../../shared/maker/stages'
import { ASSET_KINDS } from '../../../shared/maker/kinds'
import { stepById, type StepId } from '../../../shared/maker/steps'
import type { MakerActionResult, MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon, ReviewLayout, ScreenHeader, useNarrow, useScreenHelp, type ScreenHelp } from '../../ui'
import { checkSummary, isImage, reviewEditKey } from './helpers'
import { DecisionDestination } from '../../ui/AgentDestination'
import { RunPanel } from './RunPanel'
import { useAgentRun } from '../../ui/useAgentRun'
import { decisionKeyIgnored } from '../../ui/decisionKeys'
import { FinalOutput, OUTPUT_BACKDROPS } from './FinalOutput'
import { PART_CONTROLS_HELP, PartReviewControls, usePartReview } from './PartReview'
import { TouchCompare, type TouchView } from './TouchReview'
import { CandidateReview } from './progress/CandidateReview'
import { JointsReview } from './progress/JointsReview'
import { MakerImage, type Backdrop } from './progress/MakerImage'
import { PartsReview, partsReviewParts } from './progress/PartsReview'
import { RedoRequest } from './progress/RedoRequest'
import { StepDetails } from './progress/StepDetails'
import { usePartEdit } from './progress/usePartEdit'
import { ResultViews, StagePills } from './progress/StagePills'
import { StageNotes, stageHelp } from './progress/StageNotes'

interface ProgressProps {
  gameId: string
  view: MakerView
  onChanged: () => void | Promise<void>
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
  /** 이 에셋 전체 보기 in the review screen's 화면 머리 (할 일). */
  onOpenAsset?: () => void
  /** How the agent run goes: 확정하면 자동으로 이어서 실행 (the next action is the app's 실행, not a copied command); 대기 (the
   *  automatic run waits for a free agent at this place, 0 = next; 실행 is replaced by 대기 취소); 설정, offered beside a
   *  failed start's reason. */
  run?: { autoContinue?: boolean; queued?: number | null; onOpenSettings?: () => void }
}

/** 제작: user stages, one next action, large results first and the file protocol behind 자세히. */
const COPY_NOTE = '완성 파일을 게임의 에셋 폴더로 복사합니다. 여기 있는 제작 원본과 기록은 그대로 남습니다.'

export function Progress({ gameId, view, onChanged, onRequests, registered, onRegistered, layout, onDecided, onOpenAsset, run: runOptions = {} }: ProgressProps) {
  const { autoContinue = false, queued = null, onOpenSettings } = runOptions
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
  const [jointCheck, setJointCheck] = useState<JointCheck | null>(null)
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
  const parts = usePartEdit({ gameId, char: view.char, partReview, onParts: stage.id === 'parts', setNotice, onChanged,
    showParts: () => setPictureView((was) => was === 'plain' ? was : 'map') })
  const resultSteps = stageSteps.slice(0, stageSteps.indexOf(step) + 1)
  const mainImage = resultSteps.flatMap((s) => s.outputs.filter((o) => isImage(o.file)).slice(0, 1)).at(-1)
  const advancing = job.started && job.steps.some((s) => s.state === 'running' || s.state === 'pending')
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
    parts.reset()
    setCandidateView('silhouette')
    setJointCheck(null)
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
    parts.stop()
    setFix(null)
  }

  /** 부위 (06) moves cells with 부위 고치기 on its picture; its 다시 요청 is a reason only. */
  const fixInRequest = step.canFix && step.id !== '06-parts'
  // The cursor goes in 고칠 점 also where a fix goes with it (관절): the reason is still typed there (U1 review).
  const focusReason = (): void => {
    setRequestOpen(true)
    setFocusTarget({ field: 'reason' })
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
    if ((requestOpen || !page) && reason.trim() !== '') void act(() => window.wb.makerRedo(gameId, view.char, redoStep.id, reason))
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

  const stageNotes = { jointsReopened: stage.id === 'joints' && jointsReopened, unsent: unsentJoints ? { id: `${reasonId}-unsent`, message: unsentMessage } : null,
    picking: picking ? candidateView : null, touch: touchReview }
  const showFinal = !picking && (stage.id === 'parts' || stage.id === 'finish' || (stage.id === 'complete' && stage.state === 'done'))
  const partsProps = { view, step, image, data: partReview, picture: { selected: pictureView, onSelect: setPictureView }, backdrop,
    parts: { active: parts.litPart, suspect: parts.editing === null ? parts.hoverSuspect : null, onHover: parts.setHovered, onPin: parts.pin, edit: parts.editing } }
  // The review screen places 부위's pieces itself: views in the 보기 줄, the picture on the stage, 같음/다름 in the 읽는 줄.
  const partsView = !page && showFinal && job.kind === 'character' ? partsReviewParts(partsProps) : null
  const partsListed = (stage.id === 'parts' || stage.id === 'complete') && partReview !== null
  const fixable = stage.id === 'parts' && step.canFix && !frozen
  const helpItems = page ? [] : [
    ...stageHelp(stageNotes),
    ...(partsView?.note ? [partsView.note] : []),
    ...(partsListed ? [PART_CONTROLS_HELP.list, ...(fixable ? [PART_CONTROLS_HELP.fix] : []), PART_CONTROLS_HELP.suspects] : []),
    ...(active.id === 'complete' && !registered ? [COPY_NOTE] : [])
  ]
  const helpKey = helpItems.join('\n')
  const help = useMemo<ScreenHelp>(() => ({ items: helpItems, topic: 'make' }), [helpKey])
  useScreenHelp(help)
  const narrow = useNarrow()

  if (!page) {
    const kindName = ASSET_KINDS.find((k) => k.id === job.kind)?.label
    const canvas = view.skeleton?.canvas
    const meta = [kindName, canvas ? `${canvas[0]}×${canvas[1]}` : null, partsListed ? `부위 ${partReview.rig.parts.length}개` : null].filter(Boolean).join(' · ')
    // Picking for the first time says so; picking again after a failed 픽셀 그림 keeps 멈춤 and its reason first (U1 review).
    const offered = picking && pickStep.canPick && pickStep.waiting === null
    const choosing = offered && stage.id === active.id && !repick
    const word = choosing ? '다음' : view.fileProblem || job.broken || view.stale ? '멈춤' : active.id === 'complete' ? (registered ? '게임에 들어감' : '내 차례')
      : active.state === 'running' ? '에이전트 작업 중' : STAGE_STATES[active.state]
    const confirmLabel = lastGate ? '확정하고 게임에 넣기' : `${active.label} 확정`
    const backdropViews = OUTPUT_BACKDROPS[job.kind] ? { value: backdrop, set: setBackdrop } : null
    const summary = checkSummary(step.checks, job.kind)
    return <ReviewLayout
      head={<ScreenHeader title={view.displayName ?? view.char} meta={meta} status={{ word, rest: choosing ? `후보 하나 고르기 (1–${pickStep.candidates.length})` : offered && repick ? `${task} · 후보 다시 고르기 (1–${pickStep.candidates.length})` : task }}
        actions={onOpenAsset && <Button onClick={onOpenAsset}>이 에셋 전체 보기</Button>}
        primary={<>
          {view.stale && <Button variant="primary" onClick={onRequests}>요청 다시 저장</Button>}
          {active.state === 'review' && stage.id !== active.id && !view.stale && (
            <Button variant="primary" disabled={frozen} onClick={() => select(active.id)}>결과 확인</Button>
          )}
          {gateStep && stage.id === active.id && !view.stale && (
            <Button variant="primary" keycapAfter="Enter" aria-label={`${confirmLabel} (Enter)`} disabled={frozen || unsentJoints || (requiredReason !== null && confirmReason.trim() === '')}
              aria-describedby={unsentJoints ? `${reasonId}-unsent` : requiredReason ? `${reasonId}-confirm` : undefined} onClick={confirm}>{confirmLabel}</Button>
          )}
          {finishing && !view.stale && !frozen && (
            <Button variant="primary" onClick={() => void act(() => window.wb.makerFinish(gameId, view.char))}>게임에 넣기</Button>
          )}
          {active.state === 'failed' && !view.stale && !frozen && (
            <Button variant="primary" onClick={() => { select(stages.find((s) => failedTarget !== null && s.steps.includes(failedTarget))?.id ?? active.id); setRedoTarget(failedTarget); focusReason() }}>{failedTarget === null ? active.label : stageLabel(failedTarget, job.kind)} 다시 요청</Button>
          )}
          {active.id === 'complete' && !view.stale && !frozen && (
            <Button variant="primary" onClick={() => void act(async () => {
              if (!registered) {
                const result = await window.wb.makerRegister(gameId, view.char)
                if (!result.ok) return { ok: false, problems: [{ field: 'register', message: result.message }] }
              }
              await onRegistered(view.char)
              return { ok: true }
            })}>{registered ? '게임에 넣은 에셋 보기' : '게임에 넣기'}</Button>
          )}
        </>} />}
      view={<>
        <StagePills layout="tabs" stages={stages} active={active} shown={stage} registered={registered} waiting={waiting} onSelect={select} />
        <span className="view-gap" />
        {partsView?.views && <div role="group" aria-label="그림 보기" className="mk-part-views">{partsView.views}</div>}
        <ResultViews candidates={picking ? { view: candidateView, set: setCandidateView } : null} touch={!picking && touchReview ? { view: touchView, set: setTouchView } : null}
          backdrop={narrow ? null : backdropViews} />
      </>}
      stage={<section aria-labelledby="mk-result-title" className="mk-result review-result" data-kind={job.kind} data-review={['joints', 'parts', 'finish', 'complete'].includes(stage.id)}>
        <h2 id="mk-result-title" className="sr-only">{stage.label}</h2>
        <div className="mk-picture">
          {picking && (
            <CandidateReview view={view} pickStep={pickStep} candidateView={candidateView} repick={{ on: repick, lastChoice }} frozen={frozen} image={image} onPick={pick} />
          )}
          {stage.id === 'complete' && stage.state === 'waiting' && <div className="mk-empty">앞 단계를 마치면 완성한 그림이 나타납니다</div>}
          {stage.id === 'joints' && step.outputs.length > 0 && <JointsReview gameId={gameId} view={view} version={reviewVersion} waitingId={step.waiting?.id ?? ''}
            jointView={jointView} onJointView={setJointView} editable={!frozen && step.canFix} backdrop={backdrop} onChange={setFix} />}
          {stage.id === 'joints' && step.outputs.length === 0 && <div className="mk-empty">아직 결과가 없습니다</div>}
          {showFinal && <FinalOutput gameId={gameId} view={view} version={reviewVersion} editable={stage.id === 'finish' && step.canFix && !frozen} backdrop={backdrop} edits={fix}
            onEdits={(edits) => { setFix(edits); if (edits !== null) setRequestOpen(true) }}>
            {partsView && <>{partsView.editBar}{partsView.picture}</>}</FinalOutput>}
          {!picking && touchReview && <TouchCompare review={touchReview} image={image} view={touchView} />}
          {!picking && !touchReview && stage.id !== 'joints' && stage.id !== 'parts' && stage.id !== 'finish' && stage.id !== 'complete' && (
            mainImage ? image(mainImage.file, stage.label, 640) : <div className="mk-empty">아직 결과가 없습니다</div>
          )}
        </div>
      </section>}
      read={<>
        {partsView?.same}
        {summary && <span className="secondary read-shrink" title={summary}>{summary}</span>}
        <span className="read-gap" />
        {narrow && backdropViews && <ResultViews candidates={null} touch={null} backdrop={backdropViews} />}
      </>}
      side={<div className="mk-side review-side">
        {problems.length > 0 && <div role="alert" className="mk-problems">{problems.map((p) => <p key={p.field + p.message}>{p.message}</p>)}</div>}
        {requiredReason && stage.id === active.id && <div className="mk-field">
          <label htmlFor={`${reasonId}-confirm`}>그대로 확정할 이유</label>
          <p className="caption">{requiredReason.caption}</p>
          <input id={`${reasonId}-confirm`} className="input" value={confirmReason} onChange={(e) => setConfirmReason(e.target.value)} />
        </div>}
        {notice && <p role="status" className="caption mk-notice">{notice}</p>}
        {showDecisionDestination && <DecisionDestination manual={manualAgent[0]} />}
        {showRun && <div className="mk-handoff">{waiting ? queueLine : <RunPanel selection={manualAgent} showDestination={!showDecisionDestination} gameId={gameId} char={view.char} commands={view.runCommands} compact progressed={progressed} onOpenSettings={onOpenSettings} />}</div>}
        <StageNotes gameId={gameId} view={view} stage={stage} step={step} image={image} partsShown={partsListed} notes={stageNotes} quiet
          saved={{ finishing, running: run?.state === 'running', queued: waiting, startFailed: startFailed(blocking), autoContinue }} />
        {partsListed && <PartReviewControls data={partReview} pinned={parts.pinned} onHover={parts.setHovered} onPin={parts.pin} quiet
          onFixPart={fixable ? parts.fixPart : null} onSuggest={fixable ? parts.suggest : null} onSuspect={parts.setHoverSuspect} edit={parts.editing} />}
        {/* 자세히 folds here (Todo-Parts.dc.html), no longer a floating panel over the picture. */}
        <details className="review-fold" open={detailsStage === stage.id} onToggle={(e) => setDetailsStage(e.currentTarget.open ? stage.id : null)}>
          <summary>{stage.label} 자세히</summary>
          {detailsStage === stage.id && <StepDetails inline gameId={gameId} view={view} label={stage.label} steps={stage.id === 'complete' ? [step] : stageSteps} image={image}
            parts={{ data: partReview, folder: partsFolder, joint: jointCheck, onJoint: setJointCheck }} canRedo={stage.id !== 'complete'} frozen={frozen}
            onRedoFrom={(id) => { setRedoTarget(id); setReason(''); focusReason() }} onClose={() => setDetailsStage(null)} />}
        </details>
      </div>}
      foot={redoStep.canRedo && stage.id !== 'complete' ? <RedoRequest foot id={reasonId} kind={job.kind} steps={{ redo: redoStep, shown: step }} withFix={fixInRequest} hasFix={fix !== null}
        dropsTouch={dropsTouch} reason={{ value: reason, set: setReason, input: reasonInput, panel: requestPanel }} frozen={frozen} actions={{ onClose: () => setRequestOpen(false),
          onFix: () => { if (fix !== null) void act(() => window.wb.makerFix(gameId, view.char, step.id, fix, reason)) },
          onRedo: () => void act(() => window.wb.makerRedo(gameId, view.char, redoStep.id, reason)) }} /> : undefined}
    />
  }

  return (
    <>
      {/* A stage pill opens that stage's result (an earlier one can be asked again from there); 결과 확인 comes back. */}
      {page && <StagePills layout="page" stages={stages} active={active} shown={stage} registered={registered} waiting={waiting} onSelect={select} />}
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
            <ResultViews candidates={picking ? { view: candidateView, set: setCandidateView } : null} touch={!picking && touchReview ? { view: touchView, set: setTouchView } : null}
              backdrop={OUTPUT_BACKDROPS[job.kind] ? { value: backdrop, set: setBackdrop } : null} />
          </div>
          <div className="mk-result-body" data-editing={requestOpen}>
          <div className="mk-picture">
          {picking && (
            <CandidateReview view={view} pickStep={pickStep} candidateView={candidateView} repick={{ on: repick, lastChoice }} frozen={frozen} image={image} onPick={pick} />
          )}
          {stage.id === 'complete' && stage.state === 'waiting' && <div className="mk-empty">앞 단계를 마치면 완성한 그림이 나타납니다</div>}
          {stage.id === 'joints' && step.outputs.length > 0 && <JointsReview gameId={gameId} view={view} version={reviewVersion} waitingId={step.waiting?.id ?? ''}
            jointView={jointView} onJointView={setJointView} editable={!frozen && step.canFix} backdrop={backdrop} onChange={setFix} />}
          {stage.id === 'joints' && step.outputs.length === 0 && <div className="mk-empty">아직 결과가 없습니다</div>}
          {!picking && (stage.id === 'parts' || stage.id === 'finish' || (stage.id === 'complete' && stage.state === 'done')) && <FinalOutput gameId={gameId} view={view} version={reviewVersion} editable={stage.id === 'finish' && step.canFix && !frozen} backdrop={backdrop} edits={fix}
            onEdits={(edits) => { setFix(edits); if (edits !== null) setRequestOpen(true) }}>
            <PartsReview view={view} step={step} image={image} data={partReview} picture={{ selected: pictureView, onSelect: setPictureView }} backdrop={backdrop}
              parts={{ active: parts.litPart, suspect: parts.editing === null ? parts.hoverSuspect : null, onHover: parts.setHovered, onPin: parts.pin, edit: parts.editing }} /></FinalOutput>}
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
          <StageNotes gameId={gameId} view={view} stage={stage} step={step} image={image} partsShown={partReview !== null && (stage.id === 'parts' || stage.id === 'complete')}
            notes={{ jointsReopened: stage.id === 'joints' && jointsReopened, unsent: unsentJoints ? { id: `${reasonId}-unsent`, message: unsentMessage } : null,
              picking: picking ? candidateView : null, touch: touchReview }}
            saved={{ finishing, running: run?.state === 'running', queued: waiting, startFailed: startFailed(blocking), autoContinue }} />

          {/* 자세히 (2026-11-17): the stage's steps in a wide floating panel (pictures side by side, checks in columns),
              not a fold that stacked them down the narrow column. It opens for the stage on screen only. 다시 요청 shares its row. */}
          <div className="mk-stage-actions">
            {redoStep.canRedo && stage.id !== 'complete' && !requestOpen && <Button disabled={frozen} onClick={focusReason}>다시 요청</Button>}
            <Button aria-expanded={detailsStage === stage.id} onClick={() => setDetailsStage(detailsStage === stage.id ? null : stage.id)}>자세히</Button>
            {detailsStage === stage.id && <StepDetails gameId={gameId} view={view} label={stage.label} steps={stage.id === 'complete' ? [step] : stageSteps} image={image}
              parts={{ data: partReview, folder: partsFolder, joint: jointCheck, onJoint: setJointCheck }} canRedo={stage.id !== 'complete'} frozen={frozen}
              onRedoFrom={(id) => { setDetailsStage(null); setRedoTarget(id); setReason(''); focusReason() }} onClose={() => setDetailsStage(null)} />}
          </div>
          {redoStep.canRedo && stage.id !== 'complete' && requestOpen && <RedoRequest id={reasonId} kind={job.kind} steps={{ redo: redoStep, shown: step }} withFix={fixInRequest} hasFix={fix !== null}
            dropsTouch={dropsTouch} reason={{ value: reason, set: setReason, input: reasonInput, panel: requestPanel }} frozen={frozen} actions={{ onClose: () => setRequestOpen(false),
              onFix: () => { if (fix !== null) void act(() => window.wb.makerFix(gameId, view.char, step.id, fix, reason)) },
              onRedo: () => void act(() => window.wb.makerRedo(gameId, view.char, redoStep.id, reason)) }} />}
          {(stage.id === 'parts' || stage.id === 'complete') && partReview && <PartReviewControls data={partReview} pinned={parts.pinned} onHover={parts.setHovered} onPin={parts.pin}
            onFixPart={stage.id === 'parts' && step.canFix && !frozen ? parts.fixPart : null} onSuggest={stage.id === 'parts' && step.canFix && !frozen ? parts.suggest : null}
            onSuspect={parts.setHoverSuspect} edit={parts.editing} />}
          </div>
          </div>
        </section>
      </div>
    </>
  )
}
