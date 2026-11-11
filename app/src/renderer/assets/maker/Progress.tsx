import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { diagnoseAlpha, type AlphaRule } from '../../../shared/maker/imageDiagnostics'
import type { DecisionKind, FixEdits } from '../../../shared/maker/files'
import { confirmationReason, type JobStep } from '../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { Problem } from '../../../shared/maker/result'
import { partNames } from '../../../shared/maker/projection'
import { readRigParts } from '../../../shared/maker/review'
import type { Point } from '../../../shared/maker/projection'
import type { JointCheck, SuspectCells } from '../../../shared/maker/partReview'
import { currentStage, failureRedoStep, makerStages, requestStepLabel, STAGE_STATES, STAGE_TIERS, stageTask, type StageId } from '../../../shared/maker/stages'
import { stepById, type StepId } from '../../../shared/maker/steps'
import type { MakerActionResult, MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Badge, Button, Icon } from '../../ui'
import { readPixels, useSheetBitmap } from '../sprite'
import { baseImage, checkLabel, checkSummary, isImage, partLabel, partReviewSection, pixelScale, reviewEditKey, splitOutputs, stageImages, userMessage, type PartReviewSection } from './helpers'
import { RunPanel } from './RunPanel'
import { ReviewCanvas } from './ReviewCanvas'
import { FinalOutput, OUTPUT_BACKDROPS } from './FinalOutput'
import { PartOrderPicture, PartPicture, PartReviewControls, usePartReview, type PartReviewData } from './PartReview'

type Backdrop = 'dark' | 'light'

/** What a step does, shown while it has no result yet. */
const STEP_NOTES: Record<StepId, string> = {
  '01-design': 'image_gen으로 디자인을 그립니다. 2장 이상이면 여기서 하나를 고릅니다.',
  '02-pixel': '격자를 찾아 픽셀로 옮기고 팔레트 색으로 맞춥니다.',
  '03-clean': '외곽선을 1px로 맞추고 잡티를 정리합니다.',
  '04-touch': '칸 단위로 손질합니다. 여기서 기준 그림을 확정합니다.',
  '05-split': '관절에서 부위를 자르고 Aseprite 파일로 저장합니다. 다시 합친 그림이 기준 그림과 같아야 합니다.',
  '05-joints': '확정한 픽셀 그림 위에 관절을 맞춥니다.',
  '06-parts': '확정한 관절을 따라 부위를 나눕니다. 다시 합친 그림이 픽셀 그림과 같아야 합니다.',
  '05-item': '아이콘과 잡는 점을 저장합니다. 밝고 어두운 바탕에서 확인합니다.',
  '05-prop': '바닥 기준점과 부딪히는 영역을 맞춥니다. 밝고 어두운 격자에서 확인합니다.',
  '05-tileset': '이어 붙인 섬과 타일 모음을 확인합니다. 붉게 표시한 경계의 타일을 골라 다시 요청합니다.',
  '05-map': '칸 색상표를 지형으로 나누고 프롭 위치를 초안으로 저장합니다. Godot에서 직접 배치하세요.',
  '05-material': '이어 붙인 재질과 변형을 확인합니다. 어긋난 이음새를 표시해 다시 요청합니다.'
}

const DECISION_NAMES: Record<DecisionKind, string> = { confirm: '확정', redo: '다시', pick: '고르기', fix: '수정 요청' }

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
        <p className="caption">반투명 {diagnostic.semi.toLocaleString()}픽셀{diagnose === 'opaque' ? ` · 빈 영역 ${diagnostic.empty.toLocaleString()}픽셀` : ' · 빈 배경은 허용'}{diagnostic.limited ? ' · 위치 표시는 첫 5,000구간' : ''}</p>
        {diagnostic.positions.length > 0 && <p className="caption">왼쪽 위 (0, 0) 기준: {diagnostic.positions.join(' · ')}</p>}
        <p className="caption">붉은 칸은 알파 문제입니다. {diagnose === 'binary' ? '허용 영역·타일 경계는 아래 단계 검사 결과를 함께 확인하세요.' : '이 그림은 전체를 불투명하게 채워야 합니다.'}</p>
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
          <span className="check-label">{checkLabel(c.id, kind)}</span>
          <Badge text={c.severity === 'warning' ? '주의' : c.ok ? '통과' : '안 맞음'} tier={c.ok && c.severity !== 'warning' ? 'done' : 'attention'} />
          <span className="check-detail">{c.detail}</span>
        </li>
      ))}
    </ul>
  )
}

interface ProgressProps {
  gameId: string
  view: MakerView
  navigation?: ReactNode
  onChanged: () => void
  onRequests: () => void
  registered: boolean
  onRegistered: (name: string) => Promise<void>
}

/** 제작: user stages, one next action, large results first and the file protocol behind 자세히. */
export function Progress({ gameId, view, navigation, onChanged, onRequests, registered, onRegistered }: ProgressProps) {
  const { job } = view
  const [selected, setSelected] = useState<StageId | null>(null)
  const [redoTarget, setRedoTarget] = useState<StepId | null>(null)
  const [detailsStage, setDetailsStage] = useState<StageId | null>(null)
  const [now, setNow] = useState(() => new Date().toISOString())
  const [backdrop, setBackdrop] = useState<Backdrop>('dark')
  const [reason, setReason] = useState('')
  const [confirmReason, setConfirmReason] = useState('')
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [requestOpen, setRequestOpen] = useState(false)
  const [jointView, setJointView] = useState<'joints' | 'base' | 'motion'>('joints')
  const [pictureView, setPictureView] = useState<string | null>(null)
  const [solo, setSolo] = useState('')
  const [jointCheck, setJointCheck] = useState<JointCheck | null>(null)
  const [seedCells, setSeedCells] = useState<Point[] | undefined>()
  const [fix, setFix] = useState<FixEdits | null>(null)
  const [parts, setParts] = useState<string[]>([])
  const [part, setPart] = useState('')
  const [candidate, setCandidate] = useState(0)
  const [problems, setProblems] = useState<Problem[]>([])
  const [busy, setBusy] = useState(false)
  const reasonId = useId()
  const reasonInput = useRef<HTMLTextAreaElement>(null)
  const requestPanel = useRef<HTMLElement>(null)
  const partInput = useRef<HTMLSelectElement>(null)
  const runPanel = useRef<HTMLDivElement>(null)
  const stages = makerStages(job, now)
  const active = currentStage(stages)
  const stage = stages.find((s) => s.id === selected) ?? active
  const stageSteps = job.steps.filter((s) => stage.steps.includes(s.id))
  const step = stage.step ?? job.steps[job.steps.length - 1]
  const failedTarget = failureRedoStep(active.step, job.kind)
  const redoStep = job.steps.find((s) => s.id === redoTarget) ?? job.steps.find((s) => s.id === failedTarget) ?? step
  const frozen = view.fileProblem !== null || job.broken !== null || busy
  const needsRun = !view.stale && !frozen && ['before_run', 'agent_turn', 'stale'].includes(active.state)
  const gateStep = active.step?.canConfirm ? active.step : null
  const requiredReason = confirmationReason(gateStep, job.kind)
  const picking = step.id === '01-design' && ['needs_review', 'failed'].includes(step.state) && step.candidates.length > 0
  // 다시 on 04 or a step before it moves the whole 04-touch folder (base.aseprite with the user's own edits) to _attempt-<n>.
  const touch = job.steps.find((s) => s.id === '04-touch')
  const dropsTouch = touch !== undefined && touch.state !== 'pending' && job.steps.indexOf(redoStep) <= job.steps.indexOf(touch)
  const version = job.updatedAt
  const partsStep = job.steps.find((s) => s.id === '06-parts' || s.id === '05-split')
  const partsFolder = partsStep?.id ?? '06-parts'
  const partsVersion = JSON.stringify([partsStep?.attempt, partsStep?.endedAt, partsStep?.state, partsStep?.outputs, partsStep?.checks])
  const reviewVersion = reviewEditKey(step)
  const partReview = usePartReview(gameId, view.char, partsVersion, partsFolder, view.skeleton?.canvas ?? [1, 1],
    ['joints', 'parts', 'complete'].includes(stage.id) && partsStep !== undefined && partsStep.outputs.length > 0 && partsStep.state !== 'pending')
  const soloPart = solo || partReview?.layers[0]?.name || ''
  const resultSteps = stageSteps.slice(0, stageSteps.indexOf(step) + 1)
  const mainImage = resultSteps.flatMap((s) => s.outputs.filter((o) => isImage(o.file)).slice(0, 1)).at(-1)
  const advancing = job.started && job.steps.some((s) => s.state === 'running' || s.state === 'pending')
  const summary = checkSummary(step.checks, job.kind)
  const review = step.checks.find((c) => c.id === 'review')
  const unsentJoints = fix !== null && !('cells' in fix)
  const unsentMessage = stepById(step.id, job.kind).unsentMessage

  useEffect(() => {
    setRedoTarget(null)
    setReason('')
    setConfirmReason('')
    setRequestOpen(false)
    setJointView('joints')
    setPictureView(null)
    setSolo('')
    setJointCheck(null)
    setSeedCells(undefined)
    setFix(null)
    setCandidate(0)
  }, [view.char, active.step?.id, active.step?.attempt])

  useEffect(() => { setFix(null); setSeedCells(undefined) }, [reviewVersion])

  useEffect(() => {
    let alive = true
    setParts([])
    if (step.id !== '06-parts') return
    window.wb.makerJson(gameId, view.char, '06-parts/rig.json').then((json) => {
      if (!alive) return
      const names = readRigParts(json) ?? []
      setParts(names)
      setPart('')
    }, () => { if (alive) setParts([]) })
    return () => { alive = false }
  }, [gameId, view.char, partsVersion, step.id])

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
    setSeedCells(undefined)
    setFix(null)
  }

  const focusReason = (): void => {
    setRequestOpen(true)
    if (step.id === '06-parts' && step.canFix) setPictureView('paint')
    requestAnimationFrame(() => {
      requestPanel.current?.scrollIntoView({ block: 'nearest' })
      if (!step.canFix) reasonInput.current?.focus({ preventScroll: true })
    })
  }

  const showJoint = (joint: JointCheck): void => { setJointCheck(joint); setPictureView('connection') }
  const suggest = (suspect: SuspectCells): void => {
    setPart(suspect.suggestedPart)
    setSeedCells(suspect.cells)
    setFix({ cells: suspect.cells, part: suspect.suggestedPart })
    setRequestOpen(true)
    setPictureView('paint')
    requestAnimationFrame(() => {
      requestPanel.current?.scrollIntoView({ block: 'nearest' })
      partInput.current?.focus({ preventScroll: true })
    })
  }

  const act = async (call: () => Promise<MakerActionResult>): Promise<void> => {
    setBusy(true)
    try {
      const result = await call()
      setProblems(result.ok ? [] : result.problems)
      if (!result.ok) return
      setReason('')
      setRedoTarget(null)
      setRequestOpen(false)
      setSeedCells(undefined)
      setFix(null)
      onChanged()
    } catch (e) {
      setProblems([{ field: 'ipc', message: errorText(e) }])
    } finally {
      setBusy(false)
    }
  }

  const image = (file: string, caption: string, box: number, actual = false, boxHeight?: number) => (
    <MakerImage
      key={file}
      gameId={gameId}
      char={view.char}
      file={file}
      version={file.startsWith(`${partsFolder}/`) ? partsVersion : version}
      box={box}
      boxHeight={boxHeight ?? 340}
      caption={caption}
      backdrop={backdrop}
      actual={actual}
      diagnose={step.state === 'failed' ? job.kind === 'material' || job.kind === 'map' && step.id === '02-pixel' ? 'opaque' : 'binary' : undefined}
    />
  )

  return (
    <>
      <div className="mk-bar">
        <p role="status">
          <span className="eyebrow mk-next-label">지금 할 일</span>
          {view.fileProblem || job.broken ? '제작 기록을 읽을 수 없습니다. 자세히를 확인하세요' : view.stale ? job.hint : stageTask(active)}
        </p>
        {view.stale && <Button variant="primary" onClick={onRequests}>요청 다시 저장</Button>}
        {needsRun && <Button variant="primary" onClick={() => { runPanel.current?.scrollIntoView({ block: 'nearest' }); runPanel.current?.focus() }}>실행 방법 보기</Button>}
        {active.state === 'review' && stage.id !== active.id && !view.stale && (
          <Button variant="primary" disabled={frozen} onClick={() => select(active.id)}>결과 확인</Button>
        )}
        {gateStep && stage.id === active.id && !view.stale && (
          <Button variant="primary" disabled={frozen || unsentJoints || (requiredReason !== null && confirmReason.trim() === '')} aria-describedby={unsentJoints ? `${reasonId}-unsent` : requiredReason ? `${reasonId}-confirm` : undefined} onClick={() => { if (!unsentJoints) void act(() => window.wb.makerConfirm(gameId, view.char, gateStep.id, confirmReason)) }}>
            <Icon name="check" />
            {active.label} 확정
          </Button>
        )}
        {active.state === 'failed' && !view.stale && !frozen && (
          <Button variant="primary" onClick={() => { select(failedTarget === '01-design' ? 'design' : failedTarget === '04-touch' ? 'pixel' : active.id); setRedoTarget(failedTarget); focusReason() }}>{failedTarget === '01-design' ? '디자인 다시 요청' : failedTarget === '04-touch' ? '픽셀 그림 다시 요청' : `${active.label} 다시 요청`}</Button>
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
            })}>{registered ? '등록 에셋 보기' : '등록 에셋으로 추가'}</Button>
            <span className="caption">{registered ? '제작 원본은 이곳에 보관됩니다.' : '완성 파일을 복사합니다. 제작 원본과 기록은 유지됩니다.'}</span>
          </div>
        )}
      </div>
      {needsRun && <div className="mk-handoff" ref={runPanel} tabIndex={-1}><RunPanel commands={view.runCommands} /></div>}
      <div className="mk-progress">
        <section aria-label="단계 목록" className="mk-list">
          {navigation}
          <div className="list-head">
            <span className="eyebrow">단계</span>
          </div>
          {stages.map((s) => (
            <button key={s.id} type="button" className="list-row mk-step-row" data-waiting={s.state === 'waiting'} aria-current={s.id === stage.id ? 'true' : undefined} onClick={() => select(s.id)}>
              <span>{s.label}</span>
              <Badge text={STAGE_STATES[s.state]} tier={STAGE_TIERS[s.state]} />
            </button>
          ))}
        </section>

        <section aria-labelledby="mk-result-title" className="mk-result" data-kind={job.kind} data-review={['joints', 'parts', 'finish', 'complete'].includes(stage.id)}>
          <div className="panel-head center">
            <h2 id="mk-result-title" className="h-card">
              {stage.label}
            </h2>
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
            <div className="mk-candidate">
              <div role="group" aria-label="후보 보기" className="light-views">
                {step.candidates.map((file, i) => <Button key={file} variant="segment" pressed={candidate === i} onClick={() => setCandidate(i)}>후보 {i + 1}</Button>)}
              </div>
              {image(step.candidates[candidate] ?? step.candidates[0], `후보 ${candidate + 1}`, 640)}
              {step.state !== 'failed' && <Button
                pressed={step.waiting?.choice === step.candidates[candidate]}
                disabled={frozen || !step.canPick}
                onClick={() => void act(() => window.wb.makerPick(gameId, view.char, step.id, step.candidates[candidate]))}
              >
                이 그림으로
              </Button>}
              {step.state === 'failed' && <p className="caption">실패한 후보입니다. 문제 위치와 검사 결과를 확인한 뒤 다시 요청하세요.</p>}
            </div>
          )}
          {stage.id === 'complete' && stage.state === 'waiting' && <div className="mk-empty">앞 단계를 마치면 완성한 그림이 나타납니다</div>}
          {stage.id === 'joints' && view.skeleton && step.outputs.length > 0 && (
            <>
              <div role="group" aria-label="관절 보기" className="light-views">
                <Button variant="segment" pressed={jointView === 'joints'} onClick={() => setJointView('joints')}>관절</Button>
                <Button variant="segment" pressed={jointView === 'base'} onClick={() => setJointView('base')}>픽셀 그림</Button>
                {partReview && partReview.layers.length > 0 && <Button variant="segment" pressed={jointView === 'motion'} onClick={() => setJointView('motion')}>전체 회전 점검</Button>}
              </div>
              <div hidden={jointView === 'motion' && partReview !== null}><ReviewCanvas key={`${view.char}-${reviewVersion}-${step.waiting?.id ?? ''}`} gameId={gameId} char={view.char} skeleton={view.skeleton} version={reviewVersion} mode="joints" showJoints={jointView === 'joints'} part="" editable={jointView === 'joints' && !frozen && step.canFix} backdrop={backdrop} onChange={setFix} /></div>
              {jointView === 'motion' && partReview && <PartPicture data={partReview} mode="motion" solo="" backdrop={backdrop} onJoint={showJoint} playing={playing} onPlaying={setPlaying} />}
            </>
          )}
          {stage.id === 'joints' && step.outputs.length === 0 && <div className="mk-empty">아직 결과가 없습니다</div>}
          {!picking && (stage.id === 'parts' || stage.id === 'finish' || (stage.id === 'complete' && stage.state === 'done')) && <FinalOutput gameId={gameId} view={view} version={reviewVersion} editable={stage.id === 'finish' && step.canFix && !frozen} backdrop={backdrop} edits={fix}
            onEdits={(edits) => { setFix(edits); if (edits !== null) setRequestOpen(true) }}>
            <SplitResult view={view} step={step} image={image} data={partReview} selected={pictureView} onSelect={setPictureView} solo={soloPart} joint={jointCheck} folder={partsFolder} backdrop={backdrop} onJoint={showJoint} playing={playing} onPlaying={setPlaying}
              editor={stage.id === 'parts' && step.canFix && requestOpen && view.skeleton ? <ReviewCanvas key={`${view.char}-${step.attempt}-${partsVersion}`} gameId={gameId} char={view.char} skeleton={view.skeleton} version={partsVersion} mode="cells" part={part} seedCells={seedCells} editable={!frozen} backdrop={backdrop} onChange={setFix} /> : null} /></FinalOutput>}
          {!picking && stage.id !== 'joints' && stage.id !== 'parts' && stage.id !== 'finish' && stage.id !== 'complete' && (
            mainImage ? image(mainImage.file, stage.label, 640) : <div className="mk-empty">아직 결과가 없습니다</div>
          )}
          </div>
          <div className="mk-side">
          {requiredReason && stage.id === active.id && <div className="mk-field">
            <label htmlFor={`${reasonId}-confirm`}>그대로 확정할 이유</label>
            <p className="caption">{requiredReason.caption}</p>
            <input id={`${reasonId}-confirm`} className="input" maxLength={200} value={confirmReason} onChange={(e) => setConfirmReason(e.target.value)} />
          </div>}
          {problems.length > 0 && <div role="alert" className="mk-problems">{problems.map((p) => <p key={p.field + p.message}>{p.message}</p>)}</div>}
          <div className="mk-review-notes">
          {unsentJoints && <p id={`${reasonId}-unsent`} role="alert" className="mk-message">{unsentMessage}</p>}
          {stage.state === 'failed' && <p role="alert" className="mk-message">실패: {userMessage(stage.reason ?? '이유가 기록되지 않았습니다.', job.steps, job.kind)}</p>}
          {partReview && (stage.id === 'parts' || stage.id === 'complete') ? <details className="mk-work-notes">
            <summary>작업 메모와 자동 검사</summary>
            {summary && <p className="caption">{summary}</p>}
            {review && <p className="mk-message">검토 의견: {userMessage(review.detail, job.steps, job.kind)}</p>}
          </details> : <>
            {summary && <p className="caption">{summary}</p>}
            {review && <p className="mk-message">검토 의견: {userMessage(review.detail, job.steps, job.kind)}</p>}
          </>}

          {step.waiting && (
            <p role="status" className="secondary">
              저장한 결정: {DECISION_NAMES[step.waiting.kind]}
              {step.waiting.reason && ` (${userMessage(step.waiting.reason, job.steps, job.kind)})`}. 에이전트에게 이어서 하라고 하세요.
            </p>
          )}
          </div>

          {redoStep.canRedo && stage.id !== 'complete' && !requestOpen && <div><Button disabled={frozen} onClick={focusReason}>다시 요청</Button></div>}
          {redoStep.canRedo && stage.id !== 'complete' && requestOpen && (
            <section ref={requestPanel} aria-label="다시 요청" className="panel mk-request">
              <div className="panel-head center"><h3 className="h-card">다시 요청</h3><Button onClick={() => { setRequestOpen(false); if (step.id === '06-parts') { setFix(null); setSeedCells(undefined); if (pictureView === 'paint') setPictureView('map') } }}>닫기</Button></div>
              <div className="mk-request-fields">
              {step.canFix && step.id === '06-parts' && <div className="mk-field">
                <label htmlFor={`${reasonId}-part`}>고칠 부위</label>
                <select ref={partInput} id={`${reasonId}-part`} className="input" value={part} onChange={(e) => { setPart(e.target.value); if (fix && 'cells' in fix) setFix({ ...fix, part: e.target.value }) }}>
                  <option value="">부위를 고르세요</option>
                  {parts.map((name) => <option key={name} value={name}>{partLabel(name)}</option>)}
                </select>
              </div>}
              <div className="mk-field">
                <label htmlFor={reasonId}>{step.canFix ? '다시 할 이유 (선택)' : '다시 할 이유'}</label>
                <textarea
                  id={reasonId}
                  ref={reasonInput}
                  className="input"
                  rows={2}
                  maxLength={200}
                  placeholder="예: 칼날을 조금 더 길게"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <span className="caption">
                  {stepById(redoStep.id, job.kind).redoNote ?? `${requestStepLabel(redoStep.id, job.kind).replace(' · ', ' 중 ')}부터 다시 합니다. 뒤 단계도 다시 합니다.`}
                  {dropsTouch && ' 직접 손질한 내용도 이전 시도로 옮겨져 새 그림에 들어가지 않습니다.'}
                </span>
              </div>
              </div>
              <div className="mk-request-actions">
                {step.canFix && <Button variant="primary" disabled={frozen || fix === null || (step.id === '06-parts' && part === '')}
                  onClick={() => { if (fix !== null) void act(() => window.wb.makerFix(gameId, view.char, step.id, fix, reason)) }}>
                  {stepById(step.id, job.kind).fixLabel ?? (part === '' ? '부위를 골라 다시 요청' : `이 칸들을 ${partLabel(part)} 부위로 다시 요청`)}
                </Button>}
                <Button
                  disabled={frozen || reason.trim() === ''}
                  disabledReason={reason.trim() === '' ? '이유를 적으면 켜집니다' : null}
                  onClick={() => void act(() => window.wb.makerRedo(gameId, view.char, redoStep.id, reason))}
                >
                  {step.canFix ? '이유만 적고 다시 요청' : '다시 요청'}
                </Button>
              </div>
            </section>
          )}
          {(stage.id === 'parts' || stage.id === 'complete') && partReview && <PartReviewControls data={partReview} section={partReviewSection(pictureView)} joint={pictureView === 'connection' ? jointCheck : null} onView={setPictureView} solo={pictureView === 'solo' ? soloPart : ''}
            onSolo={(name) => { setSolo(name); setPictureView('solo') }} onJoint={showJoint} onSuggest={stage.id === 'parts' && step.canFix && !frozen ? suggest : null} />}
          <details key={stage.id} open={detailsStage === stage.id} onToggle={(e) => setDetailsStage(e.currentTarget.open ? stage.id : null)} aria-label={`${stage.label} 자세히`} className="mk-details panel">
            <summary>자세히</summary>
            {detailsStage === stage.id && <>
            {(view.fileProblem ?? job.broken) && <p className="mk-message">{view.fileProblem ?? job.broken}</p>}
            {(stage.id === 'complete' ? [step] : stageSteps).map((s) => (
              <section key={s.id} aria-label={`${s.label} 상세`} className="mk-step-detail">
                <h3 className="h-card">{s.label}</h3>
                <p className="caption">{job.kind === 'map' && s.id === '02-pixel' ? '한 칸을 한 픽셀로 줄여 팔레트 색에 맞춥니다. 외곽선 손질은 하지 않습니다.' : STEP_NOTES[s.id]} {s.attempt > 0 && `${s.attempt}번째 시도`}</p>
                {s.message && <p className="mk-message">{s.message}</p>}
                {s.id !== '05-split' && s.id !== '06-parts' && <StepImages step={s} steps={job.steps} image={image} />}
                <CheckList step={s} kind={job.kind} />
                <section aria-label="만든 파일" className="mk-files">
                  {s.outputs.map((o) => (
                    <div key={o.file} className="mk-file">
                      <span>{o.label}</span><span className="caption mono">{o.file}</span>
                      <Button icon={<Icon name="folder" />} onClick={() => void window.wb.revealInFinder(gameId, `${view.dir}/${o.file}`)}>파일 위치 열기</Button>
                    </div>
                  ))}
                </section>
                {(s.id === '05-split' || s.id === '06-parts') && <PartLayers view={view} />}
                {s.canRedo && stage.id !== 'complete' && (
                  <Button disabled={frozen} onClick={() => { setRedoTarget(s.id); setReason(''); focusReason() }}>여기서 다시 요청</Button>
                )}
              </section>
            ))}
            </>}
          </details>
          </div>
          </div>
        </section>
      </div>
    </>
  )
}

type ImageFn = (file: string, caption: string, box: number, actual?: boolean, boxHeight?: number) => ReactNode

/** 01 (after the pick) to 04: the step before's image next to this step's, or what the step will do. */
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
  return <div className="mk-compare">{shown.map((o) => image(o.file, o.own ? `${step.label} · ${o.label}` : o.label, 320, o.own))}</div>
}

/** Separate the finished picture from part inspection and mechanical rotation checks. */
function SplitResult({ view, step, image, editor = null, data, selected, onSelect, solo, joint, folder, backdrop, onJoint, playing, onPlaying }: {
  view: MakerView; step: JobStep; image: ImageFn; editor?: ReactNode; data: PartReviewData | null
  selected: string | null; onSelect: (view: string) => void; solo: string; joint: JointCheck | null
  folder: string; backdrop: Backdrop; onJoint: (joint: JointCheck) => void
  playing: boolean; onPlaying: (playing: boolean) => void
}) {
  const painting = editor !== null
  const chosen = (selected === 'paint' && !painting ? null : selected) ?? 'result'
  const visual = data !== null && data.layers.length > 0
  const base = baseImage(view.job.steps)
  const { recompose, review } = splitOutputs(step.outputs)
  const same = step.checks.find((c) => c.id === 'recompose')
  const choices: { id: string; section: PartReviewSection; label: string; note: string; file?: string }[] = [
    ...(recompose ? [{ id: 'result', section: 'result' as const, file: recompose.file, label: '합친 그림', note: '나눈 부위를 원래 순서로 다시 합친 결과입니다.' }] : []),
    ...(base ? [{ id: 'base', section: 'result' as const, file: base.file, label: '확정한 원본', note: '부위를 나누기 전에 확정한 픽셀 그림입니다.' }] : []),
    ...(visual ? [
      { id: 'map', section: 'parts' as const, label: '부위 구분', note: '색으로 나눈 부위를 확인하세요. 오른쪽 목록에서 부위를 고르면 크게 볼 수 있습니다.' },
      { id: 'solo', section: 'parts' as const, label: '부위 하나씩', note: '오른쪽 목록에서 부위를 고르세요. 다른 부위에 가려진 부분까지 보여줍니다.' },
      { id: 'order', section: 'parts' as const, label: '겹침 순서', note: '뒤에 그리는 부위부터 앞에 그리는 부위 순서입니다.' },
      { id: 'motion', section: 'connections' as const, label: '전체 회전', note: '부위를 관절 중심으로 자동 회전합니다. 완성된 게임 애니메이션은 아닙니다.' }
    ] : []),
    ...review.filter((r) => !/motion-|misassigned/.test(r.file) && !(visual && /parts-sheet|order\.png/.test(r.file))).map((r) => ({
      id: r.file, file: r.file, section: /stand/i.test(r.file) ? 'connections' as const : 'parts' as const,
      label: /joints/i.test(r.file) ? '관절 위치' : /parts-sheet/i.test(r.file) ? '부위 하나씩' : /order\.png/i.test(r.file) ? '겹침 순서' : /stand/i.test(r.file) ? '기본 자세 변환' : userMessage(r.label, view.job.steps, view.job.kind),
      note: /stand/i.test(r.file) ? '왼쪽은 원래 그림, 오른쪽은 뼈대의 기본 자세에 맞춰 부위를 돌린 결과입니다. 틈과 겹침을 살피는 자동 변환 그림입니다.' : '부위를 나눌 때 저장한 확인 그림입니다.'
    })),
    ...(joint ? [{ id: 'connection', section: 'connections' as const, label: '선택한 연결', note: '왼쪽부터 원래 상태, 음의 각도로 회전, 양의 각도로 회전한 모습입니다. 분홍색은 회전 후 비게 된 픽셀, 빨간색은 연결된 부위에서 떨어진 픽셀입니다.' }] : []),
    ...(painting ? [{ id: 'paint', section: 'parts' as const, label: '수정할 칸 표시', note: '부위를 고른 뒤 잘못 들어간 칸을 표시해 수정 요청을 보내세요.' }] : [])
  ]
  const mode = visual && (chosen === 'map' || chosen === 'solo' || chosen === 'motion') ? chosen : null
  const connection = chosen === 'connection' && joint !== null
  const shown = choices.find((c) => c.id === chosen) ?? choices[0]
  if (shown === undefined && !visual) {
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
        <div role="group" aria-label="보기 목적" className="mk-review-sections">
          {([{ id: 'result', label: '결과 보기' }, { id: 'parts', label: '부위 살펴보기' }, { id: 'connections', label: '연결 점검' }] as const).map((s) => {
            const first = choices.find((c) => c.section === s.id)
            return first && <Button key={s.id} variant="segment" pressed={shown?.section === s.id} onClick={() => onSelect(first.id)}>{s.label}</Button>
          })}
        </div>
        <div role="group" aria-label="세부 보기" className="mk-view-tabs">
          {choices.filter((c) => c.section === shown?.section).map((c) => <Button key={c.id} variant="segment" pressed={shown?.id === c.id} onClick={() => onSelect(c.id)}>{c.label}</Button>)}
        </div>
        {shown && <p className="caption mk-view-purpose">{shown.note}</p>}
      </div>
      {chosen !== 'paint' && <section aria-label="검토 그림">
        {mode !== null && data ? <PartPicture data={data} mode={mode} solo={solo} backdrop={backdrop} onJoint={onJoint} playing={playing} onPlaying={onPlaying} />
          : connection ? image(`${folder}/review/motion-${joint.joint}.png`, `${partLabel(joint.part)} 연결 확인`, 640)
          : chosen === 'order' && data ? <PartOrderPicture data={data} />
          : shown?.file && image(shown.file, shown.label, 640)}
      </section>}
      {painting && <div hidden={chosen !== 'paint'}>{editor}</div>}
      {same && shown?.section === 'result' && (
        <p className="mk-same">
          <span>합친 그림 = 기준 그림</span>
          <Badge text={same.ok ? '같음' : '다름'} tier={same.ok ? 'done' : 'attention'} />
        </p>
      )}
    </>
  )
}

function PartLayers({ view }: { view: MakerView }) {
  const layers = view.skeleton ? partNames(view.skeleton) : []
  if (layers.length === 0) return null
  return (
    <section aria-label="부위 레이어" className="mk-layers">
      <span className="eyebrow">레이어 {layers.length}개 (뒤 → 앞)</span>
      <ol>
        {layers.map((name) => <li key={name}>{partLabel(name)} <span className="caption mono">{name}.base</span></li>)}
      </ol>
    </section>
  )
}
