import { withHumanCheckReason, type HumanCheckChoices } from '../../shared/humanCheck'
import { HumanCheck, HumanCheckRedoNote } from './maker/HumanCheck'
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { autoRunNotice, type AgentId, type AutoRun } from '../../shared/agents'
import { ANIMATION_PRESETS, BODY_MOVEMENT, DIRECTION_LABELS, MOVEMENT_LABELS, directionPicture, fixedDirectionReference, fittingStyle, isBasePicture, isDirectionId, motionDurations, type AnimationLiveFrames, type AnimationMarkupRef, type AnimationRequest, type AnimationRetryOptions, type AnimationReviewReference, type AnimationView, type MotionPreset, type MotionStyle, type Movement } from '../../shared/animation'
import type { MarkupMark } from '../../shared/markup'
import type { PoseEditorDraft } from '../../shared/animationPose'
import type { DirectionId } from '../../shared/contracts/assets'
import type { CharacterView, SpriteSheet } from '../../shared/types'
import { blurOnEscape, errorText } from '../input'
import { Button, Icon, ReviewLayout, ScreenHeader, useHelp, useScreenHelp, type ScreenHelp, type ScreenStatus } from '../ui'
import { AgentHandoff, useStartRun } from '../ui/AgentHandoff'
import { useAgentRunKnown, useMinutesSince } from '../ui/useAgentRun'
import { decisionKeyIgnored } from '../ui/decisionKeys'
import { dataUrlToBlob, FrameCanvas, fitScale, useSheetBitmap } from './sprite'
import { heldFrame, useWeaponSheet } from './equipment/weaponPreview'
import { AnimationMarkupDialog, AnimationStageMarkup, type AnimationMarkupPlacement } from './AnimationMarkupDialog'
import { AnimationPoseEditor } from './AnimationPoseEditor'
import { directionRequest } from './directionRequest'
import { AnimationOverlay, AnimationOverlayReadout, AnimationPathPicker, pathFits, type PendingAnimationPath } from './AnimationPath'
import './animation.css'
import './animation-review.css'

function freeName(character: CharacterView, name: string): string {
  if (!character.motions.some((m) => m.name === name)) return name
  let n = 2
  while (character.motions.some((m) => m.name === `${name}_${n}`)) n++
  return `${name}_${n}`
}

/**
 * A character's animation requests, fresh as files change and as app-launched agents start or end (2026-11-18: the
 * character screen shows the ones under way too, not only 애니메이션 만들기). `asset` null lists nothing.
 */
export function useAnimationJobs(gameId: string, asset: string | null): { jobs: AnimationView[]; error: string; reload: () => Promise<void> } {
  const key = `${gameId}/${asset ?? ''}`
  const [listed, setListed] = useState<{ key: string; jobs: AnimationView[]; error: string }>({ key: '', jobs: [], error: '' })
  const reload = useCallback(async () => {
    if (asset === null) return
    try { setListed({ key, jobs: await window.wb.animationList(gameId, asset), error: '' }) }
    catch (e) { setListed((was) => ({ ...was, key, error: errorText(e) })) }
  }, [gameId, asset, key])
  useEffect(() => {
    void reload()
    return window.wb.onChanged((e) => {
      if (e.gameId === gameId && ['maker', 'assets', 'settings'].includes(e.scope)) void reload()
    })
  }, [gameId, reload])
  // An app-launched agent starting or ending changes the job's message before any file does.
  useEffect(() => {
    const states = new Map<string, string>()
    return window.wb.onAgentRun((run) => {
      if (run.target.kind !== 'animation' || run.target.gameId !== gameId || run.target.asset !== asset || states.get(run.key) === run.state) return
      states.set(run.key, run.state)
      void reload()
    })
  }, [gameId, asset, reload])
  // Another character's list is never shown for this one while its own loads.
  return listed.key === key ? { jobs: listed.jobs, error: listed.error, reload } : { jobs: [], error: '', reload }
}

/** The request being written (Asset-AnimNew.dc.html): its form lives in the side panel, its 제작 요청 만들기 in the 화면 머리. */
export interface AnimationRequestState {
  gameId: string
  asset: string
  weaponPart: boolean
  swapWeapon?: true
  poseDraft: PoseEditorDraft | null
  setPoseDraft: (draft: PoseEditorDraft | null) => void
  poseProblem: string | null
  path: PendingAnimationPath | null
  setPath: (path: PendingAnimationPath | null) => void
  pathTimes: number[]
  pathProblem: boolean
  /** The request as it will be sent: the 기준 is the draft picked in the form, or else the stage's motion and frame. */
  request: AnimationRequest
  directions?: DirectionId[]
  canRequestOtherDirections: boolean
  directionNote: string
  directionTiming?: number[]
  fixedReference: boolean
  hasPartRig: boolean
  canUseRig: boolean
  openDirection: (motion: string, direction: DirectionId) => void
  patch: (change: Partial<Omit<AnimationRequest, 'sourceMotion' | 'sourceFrame' | 'sourceJob'>>) => void
  /** A draft still in review as the 기준 (its first frame), or null to go back to what the stage shows now. */
  chooseDraft: (id: string | null) => void
  pickDraftFrame: (frame: number) => void
  /** Back to a new request (made, or closed with Esc): what was written is dropped. */
  reset: () => void
  /** The 동작 이름 typed by the person (marks it as theirs: opening the form again keeps it). */
  setName: (name: string) => void
  /** On opening: a name the person did not type follows the motions there are now (V1 re-review P2-3). */
  refreshName: () => void
  preset: MotionPreset
  choosePreset: (preset: MotionPreset) => void
  custom: boolean
  chooseCustom: () => void
  /** The picked style's id ('agent' = the agent picks; null = not picked yet). */
  styleId: string | null
  setStyleId: (id: string) => void
  picked: MotionStyle | null
  /** The movement its part rig says (두 발, 네 발); null for a bat or a slime, whose style the user picks. */
  movement: Movement | null
  /** Requests still in review with a sheet: the only 기준 picked here instead of on the stage (design-notes-r2). */
  drafts: AnimationView[]
  draftSource: AnimationView | null
  source: { sheet: SpriteSheet } | undefined
  sourceName: string
  busy: boolean
  error: string
  canCreate: boolean
  /** What makes 제작 요청 만들기 turn on, for the 상태 한 줄; null when it is on. */
  next: string | null
  create: () => void
}

type RequestFields = Omit<AnimationRequest, 'sourceMotion' | 'sourceFrame' | 'sourceJob'>

/**
 * 애니메이션 만들기 (design-notes-r2 4번): the motion and frame picked on the stage are the 기준 (`sourceMotion`,
 * `sourceFrame`); a draft still in review can be picked in the form instead, and going back to the stage takes what the
 * stage shows then (V1 review P2-2). `stagePick` counts what the person picks on the stage while the form is open (a frame,
 * a step, a motion): only that takes the 기준 back from a draft, never looking at other rows or the stage playing (V1
 * re-review P2-1). The asset screen holds this while it is open, so looking at other rows keeps what was written (V1
 * review P2-3). `onCreated` gets the new request and what the app's auto run said.
 */
export function useAnimationRequest({ gameId, character, initialRequestMotion, sourceMotion, sourceFrame, stagePick, jobs, onReload, onCreated }: {
  gameId: string; character: CharacterView; initialRequestMotion?: string; sourceMotion: string; sourceFrame: number; stagePick: number
  jobs: AnimationView[]; onReload: () => Promise<void>; onCreated: (id: string, autoRun: AutoRun | undefined) => void
}): AnimationRequestState {
  const first = ANIMATION_PRESETS[0]
  const movement = character.body ? BODY_MOVEMENT[character.body] : null
  const blank = (): RequestFields => ({ motion: freeName(character, first.id), frameCount: first.frames, durationMs: first.ms, loop: first.loop,
    direction: '기준 그림과 같은 방향', purpose: first.purpose, brief: '', route: 'sheet' })
  const initialPreset = ANIMATION_PRESETS.find((p) => p.id === initialRequestMotion)
  const initialCustom = Boolean(initialRequestMotion && !initialPreset)
  const [fields, setFields] = useState<RequestFields>(() => initialRequestMotion
    ? { ...blank(), motion: initialRequestMotion, purpose: initialPreset?.purpose ?? '',
      frameCount: (initialPreset ?? first).frames, durationMs: (initialPreset ?? first).ms, loop: (initialPreset ?? first).loop }
    : blank())
  /** The person typed the name: it is theirs, not the preset's default. */
  const [named, setNamed] = useState(Boolean(initialRequestMotion))
  const [savedPose, setSavedPose] = useState<{ draft: PoseEditorDraft; source: string } | null>(null)
  const [path, setPath] = useState<PendingAnimationPath | null>(null)
  const poseDraft = savedPose?.draft ?? null
  const [draft, setDraft] = useState<{ job: string; frame: number } | null>(null)
  const [preset, setPreset] = useState<MotionPreset>(initialPreset ?? first)
  const [custom, setCustom] = useState(initialCustom)
  const [styleId, setStyleId] = useState<string | null>(() => initialCustom ? 'agent' : fittingStyle(initialPreset ?? first, movement)?.id ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = fields.motion.trim()
  const layout = character.directions
  const base = character.motions.find(m => m.name === name && !m.of && m.sheet.frameCount >= 2 && m.sheet.frameCount <= 16)
  const directions = layout?.drawn.filter(dir => (base ? dir !== layout.base : dir === layout.base) &&
    (dir === layout.base || !!fixedDirectionReference(character.motions, layout, dir)) && !character.motions.some(m => m.of === name && m.dir === dir))
  const direction = directions?.find(dir => dir === fields.direction) ?? directions?.[0]
  const remainingDirections = layout?.drawn.filter(dir => dir !== direction && !(base && dir === layout.base) &&
    !character.motions.some(m => m.of === name && m.dir === dir)) ?? []
  const canRequestOtherDirections = !!layout && direction === layout.base && remainingDirections.length > 0
  const otherDirections = canRequestOtherDirections ? fields.otherDirections ?? true : undefined
  const directionNote = otherDirections ? '기준 방향을 게임에 넣으면 나머지 방향의 제작 요청을 저장합니다.' :
    direction ? `이 요청은 ${DIRECTION_LABELS[direction]} 방향만 만듭니다.` +
    (remainingDirections.length ? ` 게임에 넣은 뒤 목록에서 ${remainingDirections.map(dir => DIRECTION_LABELS[dir]).join(', ')} 방향을 요청하세요.` : '') : ''
  const reference = direction && layout ? fixedDirectionReference(character.motions, layout, direction) : undefined
  const directionTiming = base && direction ? motionDurations(base) : undefined
  const drafts = reference ? [] : jobs.filter((j) => j.sheet !== null && j.state === 'review' && !j.stale)
  const draftSource = draft ? drafts.find((j) => j.spec.id === draft.job) ?? null : null
  const requestFields = { ...fields, otherDirections, motion: name, direction: direction ?? fields.direction }
  const request: AnimationRequest = reference
    ? { ...requestFields, sourceMotion: reference.name, sourceFrame: 0,
      ...(directionTiming && base ? { frameCount: directionTiming.length, durationMs: directionTiming[0], loop: base.loop ?? fields.loop } : {}) }
    : draft
    ? { ...requestFields, sourceMotion: draftSource?.spec.motion ?? sourceMotion, sourceFrame: draft.frame, sourceJob: draft.job }
    : { ...requestFields, sourceMotion, sourceFrame }
  const registeredSource = reference ?? character.motions.find((m) => m.name === sourceMotion)
  const source = !reference && draft
    ? (draftSource?.sheet ? { sheet: draftSource.sheet } : undefined)
    : registeredSource
  const sourceDirection = directionPicture(registeredSource ?? { name: request.sourceMotion })
  const sourceName = draftSource ? `아직 안 넣은 ${draftSource.spec.motion}`
    : sourceDirection ? `기준 그림 · ${DIRECTION_LABELS[sourceDirection]}`
    : isBasePicture(request.sourceMotion) ? '기준 그림' : request.sourceMotion
  const picked = preset.styles.find((st) => st.id === styleId) ?? null
  const patch = (change: Partial<RequestFields>): void => setFields((r) => ({ ...r, ...change }))
  // The stage stays beside the form: a motion or frame picked there takes the 기준 back from a draft picked in the form.
  // The rest of the request being written is kept.
  useEffect(() => { setDraft(null) }, [stagePick])
  // A 기준 frame the picture does not have (a stale pick) never turns 만들기 on.
  const inRange = source !== undefined && request.sourceFrame >= 0 && request.sourceFrame < source.sheet.frameCount
  // A name the asset already has is refused by the app (animation.ts): 만들기 stays off and says why.
  const targetName = directionTiming ? `${name}-${direction}` : name
  const taken = character.motions.some(m => m.name.toLowerCase() === targetName.toLowerCase())
  const missingDirection = !!layout && !direction
  const nameTooLong = targetName.length > 48 || (!!otherDirections && remainingDirections.some(dir => `${name}-${dir}`.length > 48))
  const needsPurpose = !fields.purpose?.trim() && (custom || !fields.brief.trim())
  const poseSource = JSON.stringify([request.sourceJob, request.sourceMotion, request.sourceFrame])
  const setPoseDraft = (draft: PoseEditorDraft | null) => setSavedPose(draft ? { draft, source: poseSource } : null)
  const outOfRange = Object.keys(poseDraft?.poses ?? {}).filter((frame) => Number(frame) > request.frameCount)
  const poseProblem = poseDraft && Object.keys(poseDraft.poses).length && savedPose?.source !== poseSource
    ? '기준 프레임이 바뀌었습니다. 다시 고정하려면 기존 고정을 먼저 풀어 주세요.'
    : outOfRange.length ? '프레임 범위 밖 고정 컷 · ' + outOfRange.join(', ') + '번. 컷 수를 다시 늘리거나 고정을 풀어 주세요.' : null
  const pathTimes = directionTiming ?? Array.from({ length: Math.min(16, Math.max(0, request.frameCount)) }, () => request.durationMs)
  const pathProblem = !!path && !pathFits(path, pathTimes)
  const next = busy ? '제작 요청을 저장하는 중' : poseProblem ? '고정 컷 확인하기' : pathProblem ? '경로와 컷 시간 다시 맞추기'
    : styleId === null ? (!custom && preset.id === 'attack' ? '공격 방식 고르기' : '동작 방식 고르기')
    : !inRange ? '기준 프레임 고르기' : !name ? '동작 이름 쓰기' : missingDirection ? '요청할 방향의 기준 그림과 등록 동작 확인하기'
    : nameTooLong ? '방향을 붙인 동작 이름을 48자 이내로 쓰기' : !/^[a-z][a-z0-9_-]*$/.test(name) ? '동작 이름을 영어 소문자로 시작하고 소문자·숫자·밑줄·하이픈으로 쓰기'
    : taken ? `다른 동작 이름 쓰기 (${targetName}는 이미 있음)` : needsPurpose ? '동작 목적 쓰기'
    : !Number.isInteger(request.frameCount) || request.frameCount < 2 || request.frameCount > 16 ? '프레임 수를 2–16 사이의 정수로 쓰기'
    : !Number.isInteger(request.durationMs) || request.durationMs < 20 || request.durationMs > 60000 ? '한 프레임 시간을 20–60000ms 사이의 정수로 쓰기'
    : null
  const canCreate = next === null
  const create = (): void => {
    if (!canCreate) return
    setBusy(true); setError('')
    void (async () => {
      try {
        const result = await window.wb.animationCreate(gameId, character.name,
          { ...request, style: picked ? { title: picked.title, flow: [...picked.flow] } : null, styleHint: picked ? '' : request.styleHint ?? '',
            attachments: { userPoses: poseDraft && Object.keys(poseDraft.poses).length ? poseDraft : undefined, path: path?.edit } })
        if (!result.ok) throw new Error(result.message)
        await onReload()
        onCreated(result.id, result.autoRun)
      } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
    })()
  }
  return { gameId, asset: character.name, weaponPart: character.weaponPart, swapWeapon: character.swapWeapon, poseDraft, setPoseDraft, poseProblem, path, setPath, pathTimes, pathProblem, request, patch, preset, custom, styleId, setStyleId, picked, movement, drafts, draftSource, source, sourceName, busy, error, canCreate, create,
    directions, canRequestOtherDirections, directionNote, directionTiming, fixedReference: !!reference, hasPartRig: !!character.hasPartRig, canUseRig: !!character.hasPartRig && !reference,
    openDirection: (motion, direction) => {
      const { form } = directionRequest(character, jobs, motion, direction)
      setFields({ ...blank(), motion, direction, purpose: form.purpose, styleHint: form.styleHint, hand: form.hand })
      setNamed(true)
      setPreset(form.preset)
      setCustom(form.custom)
      setStyleId(form.styleId)
      setSavedPose(null)
      setPath(null)
      setDraft(null)
      setError('')
    },
    next,
    setName: (name) => { setNamed(true); patch({ motion: name }) },
    refreshName: () => { if (!named && !custom) patch({ motion: freeName(character, preset.id) }) },
    chooseDraft: (id) => setDraft(id ? { job: id, frame: 0 } : null),
    pickDraftFrame: (frame) => setDraft((was) => was ? { ...was, frame } : was),
    reset: () => {
      setFields(blank())
      setSavedPose(null)
      setPath(null)
      setNamed(false)
      setDraft(null)
      setPreset(first)
      setCustom(false)
      setStyleId(fittingStyle(first, movement)?.id ?? null)
      setError('')
    },
    choosePreset: (p) => {
      patch({ motion: freeName(character, p.id), frameCount: p.frames, durationMs: p.ms, loop: p.loop, purpose: p.purpose })
      setNamed(false)
      setPreset(p)
      setCustom(false)
      setStyleId(fittingStyle(p, movement)?.id ?? null)
    },
    chooseCustom: () => {
      patch({ motion: '', purpose: '', frameCount: preset.frames, durationMs: preset.ms, loop: preset.loop })
      setCustom(true)
      setStyleId('agent')
    } }
}

/** The sentences the request form used to show, for "?". */
export const REQUEST_HELP = [
  '기준 프레임은 무대에서 고른 동작과 프레임입니다. 원래 그림은 바뀌지 않고, 새 동작은 기준 그림의 크기와 색을 따릅니다.',
  '몸 종류를 알 수 없는 캐릭터(박쥐, 슬라임 등)는 동작 방식을 자동으로 고르지 않습니다. 방식을 하나 고르거나 에이전트에게 맡기세요.',
  '게임에서 쓰는 이름은 영문 소문자, 숫자, _, - 로 씁니다. 기존 동작과 같은 이름은 쓸 수 없습니다.'
]

/** The request form in the side panel (Asset-AnimNew.dc.html). */
export function AnimationRequestForm({ form, onClose }: { form: AnimationRequestState; onClose: () => void }) {
  const { request, patch, preset, custom, styleId, picked, movement, drafts, draftSource, source, sourceName } = form
  const nameId = useId()
  const [editingPose, setEditingPose] = useState(false)
  const bitmap = useSheetBitmap(source?.sheet.image ?? null)
  const canEditPose = form.canUseRig && source && !form.poseProblem && Number.isInteger(request.frameCount) && request.frameCount >= 2 && request.frameCount <= 16
  const lockedCuts = Object.keys(form.poseDraft?.poses ?? {}).length
  const canChooseStyle = !custom || !!form.directionTiming
  // Esc anywhere in the form closes it, as it closed the window it replaced; what was typed goes with it.
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>): void => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
    e.stopPropagation()
    onClose()
  }
  return <section className="as-request" aria-label="새 동작 요청" onKeyDown={onKeyDown}>
    <div className="as-request-head">
      <h2 className="as-request-title">새 동작 요청</h2>
      <Button variant="icon" aria-label="새 동작 요청 닫기" title="닫기" icon={<Icon name="close" />} onClick={onClose} />
    </div>
    <div className="as-field">
      <div className="as-field-head"><span>기준 프레임</span><span className="caption">{form.fixedReference ? '방향별 기준 그림' : draftSource ? '아직 안 넣은 동작' : '무대에서 고른 것'}</span></div>
      <div className="as-source">
        {source && <FrameCanvas bitmap={bitmap} sheet={source.sheet} frame={request.sourceFrame} scale={fitScale(source.sheet, 64)} label="기준 프레임" />}
        <div><b>{sourceName} · {request.sourceFrame + 1}번 프레임</b><p className="caption">{source?.sheet.frameWidth}×{source?.sheet.frameHeight} · 기준 그림의 색 유지</p></div>
      </div>
      {/* Only a request still in review is picked here: a registered motion's frame is picked on the stage. */}
      {drafts.length > 0 && <label className="as-draft-pick">아직 게임에 넣지 않은 동작에서 고르기
        <select className="input" value={request.sourceJob ?? ''} onChange={(e) => form.chooseDraft(e.target.value || null)}>
          <option value="">무대에서 고른 것</option>
          {drafts.map((j) => <option key={j.spec.id} value={j.spec.id}>{j.spec.motion}{j.facts.verdict === 'draft' ? ' (초안)' : ''}</option>)}
        </select>
      </label>}
      {draftSource?.sheet && <>
        <SourceFrames sheet={draftSource.sheet} label={draftSource.spec.motion} picked={request.sourceFrame} onPick={form.pickDraftFrame} />
        <p className="caption">아직 게임에 넣지 않은 그림을 기준으로 골랐습니다. 그 그림의 흠도 새 동작에 따라올 수 있습니다.</p>
      </>}
    </div>
    <div className="as-field">
      <span className="as-field-head">동작</span>
      <div className="as-chips" role="group" aria-label="동작 예시">
        {ANIMATION_PRESETS.map((p) => <Button key={p.id} variant="segment" pressed={!custom && preset.id === p.id} onClick={() => form.choosePreset(p)}>{p.label}</Button>)}
        <Button variant="segment" pressed={custom} onClick={form.chooseCustom}>직접 적기</Button>
      </div>
    </div>
    <div className="as-field">
      <div className="as-field-head"><span>{!custom && preset.id === 'attack' ? '공격 방식' : '동작 방식'}</span><span className="caption">{canChooseStyle && (picked ? picked.title : styleId === 'agent' ? '에이전트에게 맡김' : '고르지 않음')}</span></div>
      <div className="as-style-detail">
        {picked ? <p className="caption">{MOVEMENT_LABELS[picked.movement]}{picked.movement === movement ? ' · 이 캐릭터에 맞음' : ''} · {picked.flow.join(' → ')}</p>
          : styleId === 'agent' ? <textarea className="input" aria-label="에이전트에게 줄 설명 (선택)" rows={2} maxLength={300} value={request.styleHint ?? ''}
            placeholder="에이전트에게 줄 설명(선택). 예: 날개로 날아다니고 다리는 거의 안 씀"
            onChange={(e) => patch({ styleHint: e.target.value })} />
          : <p className="caption">설명에서 동작 방식을 고르지 못했습니다. 아래에서 고르세요</p>}
      </div>
      <div className="as-style-choices" role={canChooseStyle ? 'radiogroup' : undefined} aria-label={canChooseStyle ? '동작 방식' : undefined}>
        {canChooseStyle ? <>
          {!custom && preset.styles.map((st) => <button key={st.id} type="button" role="radio" aria-checked={styleId === st.id} className="animation-style"
            title={`${MOVEMENT_LABELS[st.movement]} · ${st.flow.join(' → ')}`} onClick={() => form.setStyleId(st.id)}>
            {st.title}{st.movement === movement && <span className="animation-style-fit">맞음</span>}
          </button>)}
          <button type="button" role="radio" aria-checked={styleId === 'agent'} className="animation-style" onClick={() => form.setStyleId('agent')}>에이전트에게 맡기기</button>
        </> : <span className="caption">에이전트에게 맡기기</span>}
      </div>
    </div>
    <div className="as-field">
      <div className="as-field-head"><label htmlFor={nameId}>게임에서 쓰는 이름</label><span className="caption">{!custom && `${preset.label} · ${preset.id}`}</span></div>
      <input id={nameId} className="input" value={request.motion} maxLength={48} onChange={(e) => form.setName(e.target.value)} placeholder="idle" />
    </div>
    <div className="as-request-timing">
      {form.directionTiming ? <div className="as-field"><span>기준 동작의 컷 수와 시간</span>
        <p className="caption as-timing-readout">{request.frameCount}컷 · {form.directionTiming.join(', ')}ms · {request.loop ? '반복' : '반복 안 함'}</p>
      </div> : custom ? <div className="as-field"><span>프레임 수 · 시간 · 반복</span>
        <p className="caption as-timing-readout">{request.frameCount}컷 · {request.durationMs}ms · {request.loop ? '반복' : '반복 안 함'} ({preset.label}에서 시작)</p>
      </div> : <>
        <label>프레임 수<input className="input" type="number" min={2} max={16} value={request.frameCount} onChange={(e) => patch({ frameCount: Number(e.target.value) })} /></label>
        <label>한 프레임 시간<span className="as-unit"><input className="input" type="number" min={20} max={60000} step={10} value={request.durationMs} aria-label="한 프레임 기본 시간(ms)" onChange={(e) => patch({ durationMs: Number(e.target.value) })} />ms</span></label>
        <label className="animation-check"><input type="checkbox" checked={request.loop} onChange={(e) => patch({ loop: e.target.checked })} />반복 재생</label>
      </>}
    </div>
    {form.swapWeapon && <label className="animation-check"><input type="checkbox" checked={request.hand === false}
      onChange={(e) => patch({ hand: !e.target.checked })} />이 동작은 무기를 들지 않음</label>}
    <label className="as-field">동작 목적<textarea className="input" rows={2} maxLength={300} value={request.purpose ?? ''} onChange={(e) => patch({ purpose: e.target.value })} /></label>
    {form.hasPartRig && <div className="as-field">
      <Button disabled={!canEditPose} onClick={() => setEditingPose(true)}>핵심 자세 잡기</Button>
      <p className="caption">부위를 움직여 중요한 컷의 자세를 먼저 정합니다</p>
      {lockedCuts > 0 && <div className="as-fixed-pose">
        {form.poseProblem ? <>
          <p role="status" className="caption">{form.poseProblem}</p>
          <Button variant="text" onClick={() => form.setPoseDraft(null)}>고정 모두 풀기</Button>
        </> : <p className="caption">고정한 자세 {lockedCuts}컷 · 편집 창에서 미리 볼 수 있습니다.</p>}
      </div>}
    </div>}
    {editingPose && canEditPose && <AnimationPoseEditor gameId={form.gameId} asset={form.asset}
      canvas={[source.sheet.frameWidth, source.sheet.frameHeight]}
      frames={Array.from({ length: request.frameCount }, (_, i) => i + 1)} durationMs={request.durationMs}
      pendingPath={form.path ? { selection: form.path, durations: form.pathTimes, sheet: source.sheet,
        sourceFrame: request.sourceFrame, direction: request.direction } : undefined}
      draft={form.poseDraft} onDraft={form.setPoseDraft} onClose={() => setEditingPose(false)} />}
    {form.pathTimes.length >= 2 && <AnimationPathPicker gameId={form.gameId} asset={form.asset} weaponPart={form.weaponPart} durations={form.pathTimes} value={form.path} onChange={form.setPath} />}
    {form.path && <p role="status" className="caption as-path-warning">{form.pathProblem ? '컷 수나 시간이 바뀌었습니다. 경로를 다시 맞춰 주세요.' : ''}</p>}
    <div className="as-field"><label className="as-field">바라보는 방향{form.directions
      ? <select className="input" value={form.directions.length ? request.direction : ''} disabled={!form.directions.length} onChange={(e) => patch({ direction: e.target.value })}>
        {!form.directions.length && <option value="">요청할 방향 없음</option>}
        {form.directions.map(direction => <option key={direction} value={direction}>{DIRECTION_LABELS[direction]}</option>)}
      </select>
      : <input className="input" value={request.direction} onChange={(e) => patch({ direction: e.target.value })} />}</label>
      {form.canRequestOtherDirections && <label><input type="checkbox" checked={request.otherDirections === true}
        onChange={(e) => patch({ otherDirections: e.target.checked })} /> 그려 둔 방향마다 동작 만들기</label>}
      {form.directions && <p className="caption as-direction-note">{form.directionNote}</p>}
    </div>
    <label className="as-field">추가로 바라는 점 (선택)<textarea className="input" rows={2} value={request.brief} placeholder="예: 공격 끝에 숨을 고르듯 어깨가 들썩이게" onChange={(e) => patch({ brief: e.target.value })} /></label>
  </section>
}

/** A draft's frames as small pictures to pick the 기준 from. */
function SourceFrames({ sheet, label, picked, onPick }: { sheet: SpriteSheet; label: string; picked: number | null; onPick: (frame: number) => void }) {
  const bitmap = useSheetBitmap(sheet.image)
  return <div className="animation-source-frames" role="group" aria-label={label}>
    {Array.from({ length: sheet.frameCount }, (_, i) => <button key={i} type="button" aria-pressed={picked === i} aria-label={`${label} ${i + 1}번 프레임`} onClick={() => onPick(i)}>
      <FrameCanvas bitmap={bitmap} sheet={sheet} frame={i} scale={fitScale(sheet, 40)} />
    </button>)}
  </div>
}

/**
 * A registered motion's request (옆 패널 "제작 요청 기록", design-notes-r2): what was asked, what the agent checked, and
 * 요청 삭제, which asks once more before the folder goes to the trash. The motion in the game stays.
 */
export function RequestRecord({ gameId, asset, job, onDeleted }: { gameId: string; asset: string; job: AnimationView; onDeleted: () => void }) {
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const remove = async (): Promise<void> => {
    setBusy(true); setError('')
    try {
      const r = await window.wb.animationDelete(gameId, asset, job.spec.id)
      if (!r.ok) throw new Error(r.message)
      onDeleted()
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return <details className="review-fold as-fold">
    <summary><span>제작 요청 기록</span><span className="caption">{job.spec.motion} · {job.spec.frameCount}프레임</span></summary>
    <div className="as-fold-body">
      {(job.spec.style || job.facts.styleLine) && <p className="caption">동작 방식 · {job.spec.style ? `${job.spec.style.title}: ${job.spec.style.flow.join(' → ')}` : `${job.facts.styleLine} (에이전트가 정함)`}</p>}
      {!job.spec.style && job.spec.styleHint?.trim() && <p className="caption">에이전트에게 준 설명 · {job.spec.styleHint.trim()}</p>}
      {job.spec.brief && <p className="caption">요청 · {job.spec.brief}</p>}
      {job.review && <details className="review-fold animation-review-notes"><summary>에이전트가 확인한 점 · 남은 한계</summary><p className="caption">{job.review}</p></details>}
      {error && <p role="alert" className="animation-error">{error}</p>}
      <div className="animation-delete">
        {deleting ? <>
          <span className="caption">이 요청과 만든 그림을 휴지통으로 옮길까요? 게임에 넣은 동작은 그대로 남습니다.</span>
          <Button disabled={busy} onClick={() => void remove()}>휴지통으로 옮기기</Button>
          <Button variant="text" disabled={busy} onClick={() => setDeleting(false)}>취소</Button>
        </> : <Button variant="text" disabled={busy} onClick={() => setDeleting(true)}>요청 삭제</Button>}
      </div>
    </div>
  </details>
}

/** While a review's run reads as running, how often it is read again (a run from before a restart sends no end). */
const RECHECK_MS = 5_000

/**
 * One animation request's review (Todo-Anim.dc.html): 할 일's decision screen, and on a registered asset the 새 동작 확인
 * screen (Asset-MotionReview), whose 목록 칸 is the asset's motions. Enter (게임에 넣기) and R (다시 요청) decide.
 */
export function AnimationJobView({ gameId, asset, job, onChanged, onPublished, onRetried, onRetryStarted, onDeleted, decision }: {
  gameId: string; asset: string; job: AnimationView; onChanged: () => void
  onPublished: (motion: string, directionMessage?: string) => void; onRetried?: (id: string, autoRun: AutoRun | undefined) => void
  onRetryStarted?: () => (id: string | null, frames?: number[]) => void
  /** 요청 삭제 after moving to the archive or opening the asset’s 새 동작 확인. */
  onDeleted?: () => void
  /**
   * The screen's title, list state and load error; `back` (the asset screen's 에셋) and `autoRun` (what creating the
   * request said about the agent run) on the asset screen.
   */
  decision: { title: string; status: ScreenStatus; error: string | null; back?: { label: string; onClick: () => void }; autoRun?: AutoRun
    /** The whole screen's name: the asset screen's (게임에 넣은 에셋) when the review opens there; none inside 할 일. */
    rootLabel?: string }
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<string | AutoRun>()
  const [checking, setChecking] = useState('')
  const [checkedNote, setCheckedNote] = useState<{ key: string; text: string }>()
  const [recheckError, setRecheckError] = useState('')
  const edited = job.state === 'edited'
  const hasReview = edited || job.state === 'review'
  const [manualReason, setManualReason] = useState('')
  const checkKey = JSON.stringify([gameId, asset, job.spec.id, job.attempt])
  const [checks, setChecks] = useState<{ key: string; choices: HumanCheckChoices }>()
  const checkChoices = checks?.key === checkKey ? checks.choices : {}
  const humanCheck = job.facts.humanCheck
  const oddChecks = humanCheck?.items.filter(item => checkChoices[item.id] === 'odd') ?? []
  const [selection, setSelection] = useState<Record<number, boolean>>({})
  const [timeInput, setTimeInput] = useState<Record<number, string | undefined>>({})
  const [timingAttached, setTimingAttached] = useState(false)
  const [editingPose, setEditingPose] = useState<number | null>(null)
  const [poseEdit, setPoseEdit] = useState<PoseEditorDraft | null>(null)
  const [pathEdit, setPathEdit] = useState<PendingAnimationPath | null>(null)
  const poseChanged = !!poseEdit && JSON.stringify(poseEdit.poses) !== JSON.stringify(job.poseDraft?.poses ?? {})
  const hasAttachment = poseChanged || !!pathEdit
  const path = job.path
  const attachmentTimes = Array.from({ length: job.spec.frameCount }, (_, i) =>
    job.durations[i] ?? (path?.intervals[i + 1 - path.startFrame]) ?? job.poseDurations?.[i] ?? job.spec.durationMs)

  const previewTimes = useMemo(() => job.durations.map((duration, i) => {
    const value = Number(timeInput[i])
    return Number.isInteger(value) && value >= 20 && value <= 60_000 ? value : duration
  }), [timeInput, job.durations])
  const timeChanges = previewTimes.flatMap((time, i) => time === job.durations[i] ? [] : [{ frame: i + 1, time }])
  const [markup, setMarkup] = useState<{ key: string; refs: AnimationMarkupRef[] }>({ key: '', refs: [] })
  const [markupRefresh, refreshMarkup] = useState(0)
  const [markupDrafts, setMarkupDrafts] = useState<{ key: string; byFrame: Partial<Record<number, MarkupMark[]>> }>()
  const [markupDialog, setMarkupDialog] = useState<{ frame: number; key: string } | null>(null)
  const publishWhy = useId()
  const reviewedSheet = job.state === 'review' && !job.stale ? job.reviewedSheetSha256 : undefined
  const markupKey = JSON.stringify([gameId, asset, job.spec.id, reviewedSheet])
  const marked = markup.key === markupKey ? markup.refs : []
  const drafts = markupDrafts?.key === markupKey ? markupDrafts.byFrame : {}
  const unsavedFrames = Object.keys(drafts)
  const changeMarkupDraft = (frame: number, marks: MarkupMark[] | undefined) => {
    setMarkupDrafts(previous => {
      const byFrame = { ...(previous?.key === markupKey ? previous.byFrame : {}) }
      if (marks === undefined) delete byFrame[frame]
      else byFrame[frame] = marks
      return { key: markupKey, byFrame }
    })
  }
  const markedFrames = marked.map(ref => ref.frame)
  const selected = Array.from({ length: job.spec.frameCount }, (_, i) => i + 1)
    .filter(frame => selection[frame] ?? markedFrames.includes(frame))
  const missingMarks = markedFrames.filter(frame => !selected.includes(frame))
  const fixedPoses = (poseEdit ?? job.poseDraft)?.poses ?? {}
  const markedFixedFrames = markedFrames.filter(frame => Object.hasOwn(fixedPoses, frame))
  useEffect(() => {
    if (!reviewedSheet) return
    let current = true
    void window.wb.animationMarkupList(gameId, asset, job.spec.id, reviewedSheet)
      .then(refs => { if (current) setMarkup({ key: markupKey, refs }) }, error => { if (current) setError(errorText(error)) })
    return () => { current = false }
  }, [gameId, asset, job.spec.id, reviewedSheet, markupKey, markupRefresh])
  const closeComparison = () => setMarkupDialog(null)
  const saveMarkupRef = (ref: AnimationMarkupRef, hasMarks: boolean) => {
    setMarkup(previous => {
      if (previous.key !== markupKey) return previous
      const refs = previous.refs.filter(item => item.frame !== ref.frame)
      return { key: markupKey, refs: hasMarks ? [...refs, ref].sort((a, b) => a.frame - b.frame) : refs }
    })
    if (hasMarks) setSelection(previous => {
      if (previous[ref.frame] !== false) return previous
      const next = { ...previous }
      delete next[ref.frame]
      return next
    })
    refreshMarkup(n => n + 1)
  }
  const correctionFrames = selected.length ? selected : job.state === 'failed' && job.poseConflict ? job.spec.targetFrames : undefined
  const targetFrames = correctionFrames && correctionFrames.length < job.spec.frameCount ? correctionFrames : undefined
  const scopedTimeChanges = timeChanges.filter(({ frame }) => !targetFrames || targetFrames.includes(frame))
  const timingNote = timingAttached && scopedTimeChanges.length > 0
    ? `프레임 시간 조정: ${scopedTimeChanges.map(({ frame, time }) => `${frame}번 ${time}ms`).join(', ')}` : ''
  const timesForScope = (scope?: number[]): number[] =>
    attachmentTimes.map((ms, i) => timingAttached && (!scope || scope.includes(i + 1)) ? previewTimes[i] ?? ms : ms)
  const pathConflicts = (times: number[]): boolean => pathEdit ? !pathFits(pathEdit, times)
    : !!path?.intervals.some((ms, i) => times[path.startFrame - 1 + i] !== ms)
  const wantedPathTimes = timesForScope(targetFrames)
  const pathTimesConflict = pathConflicts(wantedPathTimes)
  const markedPathTimesConflict = marked.length > 0 && pathConflicts(timesForScope(selected))
  const writtenReason = timingNote ? [manualReason.trimEnd(), timingNote].filter(Boolean).join('\n') : manualReason
  const reason = withHumanCheckReason(writtenReason, oddChecks, 4000)
  const selectFrame = (frame: number, checked: boolean): void => {
    setSelection(previous => ({ ...previous, [frame]: checked }))
  }
  const shared = targetFrames && [...new Set(targetFrames.flatMap((frame) => job.sharedShapes?.[frame - 1] ?? []))]
    .filter((frame) => !targetFrames.includes(frame)).sort((a, b) => a - b)
  const [confirmed, setConfirmed] = useState(false)
  /** The delete asks once more in the same row before the folder goes to the trash. */
  const [deleting, setDeleting] = useState(false)
  const reasonInput = useRef<HTMLTextAreaElement>(null)
  const redoDetails = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    setConfirmed(false); setManualReason(''); setNotice(undefined); setDeleting(false)
    setSelection({}); setTimeInput({}); setTimingAttached(false)
    setPoseEdit(null); setEditingPose(null); setPathEdit(null)
  }, [job.spec.id, job.sheet?.image])
  useEffect(() => {
    setConfirmed(false)
    setRecheckError('')
    if (edited) setCheckedNote(undefined)
  }, [job.spec.id, edited])
  const perform = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(true); setError(''); setNotice(undefined)
    try { await action(); onChanged() }
    catch (e) { setError(errorText(e)) }
    finally { setBusy(false) }
  }
  const recheck = async (): Promise<void> => {
    if (busy) return
    setBusy(true); setChecking('고친 그림을 검사하고 있습니다…'); setError(''); setRecheckError('')
    try {
      const result = await window.wb.animationRecheck(gameId, asset, job.spec.id)
      if (!result.ok) setRecheckError(result.message)
    } catch (e) { setRecheckError(errorText(e)) }
    finally {
      onChanged()
      setChecking(''); setBusy(false)
    }
  }
  /** 25-2: put one redrawn cut back to the preserved draft (checked at once), or undo that with the files from before. */
  const changeCut = async (change: CutChange): Promise<void> => {
    if (busy) return
    const undo = 'undo' in change
    const frame = undo ? job.restoredCut : change.frame
    setBusy(true); setError(''); setRecheckError(''); setCheckedNote(undefined)
    setChecking(undo ? `${frame}번 되돌리기를 취소하고 있습니다…` : `${frame}번을 수정 전 그림으로 되돌리고 검사하고 있습니다…`)
    try {
      const result = await window.wb.animationRestoreCut(gameId, asset, job.spec.id, change)
      if (!result.ok) setRecheckError(result.message)
      else setCheckedNote({ key: checkKey, text: `${undo ? `${frame}번 되돌리기를 취소했습니다.` : `${frame}번을 수정 전 그림으로 되돌렸습니다.`} Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.` })
    } catch (e) { setRecheckError(errorText(e)) }
    finally {
      onChanged()
      setChecking(''); setBusy(false)
    }
  }
  const revert = (): void => void perform(async () => {
    const result = await window.wb.animationRevert(gameId, asset, job.spec.id)
    if (!result.ok) throw new Error(result.message)
    // One line for the last finished action: a later cut restore or undo writes over this one.
    setCheckedNote({ key: checkKey, text: '고치기 전 그림으로 되돌렸습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.' })
  })
  const publish = (): void => void perform(async () => {
    const r = await window.wb.animationPublish(gameId, asset, job.spec.id)
    if (!r.ok) throw new Error(r.message)
    if (r.trashed) setNotice(`같은 동작(${job.spec.motion})의 다른 요청 ${r.trashed}개를 휴지통으로 옮겼습니다.`)
    onPublished(job.spec.motion, r.directionMessage)
  })
  const retry = (correction = reason, scope = targetFrames, marks?: AnimationMarkupRef[]): void => void perform(async () => {
    const finish = onRetryStarted?.()
    let replacement: string | null = null
    try {
      const path = pathEdit?.edit
      const times = path ? Object.fromEntries(timeChanges.filter(({ frame }) => (!scope || scope.includes(frame)) && timingAttached && frame >= path.startFrame && frame < path.endFrame)
        .map(({ frame, time }) => [frame, time])) : undefined
      const options: AnimationRetryOptions = { targetFrames: scope ?? (hasAttachment && selected.length === job.spec.frameCount ? selected : undefined),
        attachments: { markup: marks, userPoses: poseChanged ? poseEdit ?? undefined : undefined, path: path ? { ...path, times } : undefined } }
      const r = await window.wb.animationRetry(gameId, asset, job.spec.id, correction, options)
      if (!r.ok) throw new Error(r.message)
      replacement = r.id
      setNotice(r.autoRun)
      onRetried?.(r.id, r.autoRun)
    } finally {
      const frames = scope ?? (!correction.trim() ? job.spec.targetFrames : undefined)
      finish?.(replacement, frames && frames.length < job.spec.frameCount ? frames : undefined)
    }
  })
  // 할 일: 실행 is the screen's 주 버튼 when it is the next thing to do; the side panel keeps the agent to run with.
  const agentPick = useState<AgentId | null>(null)
  const target = useMemo(() => ({ kind: 'animation' as const, gameId, asset, id: job.spec.id }), [gameId, asset, job.spec.id])
  const startRun = useStartRun(target, agentPick)
  // The result is up for review while the agent still writes its last notes (G-071): 게임에 넣기 waits for it to end,
  // and the 상태 한 줄 says so with how long and what it is doing. It also waits for the first read of the run.
  const { run, known } = useAgentRunKnown(target, RECHECK_MS)
  const running = job.running || run?.state === 'running'
  const queued = job.queued !== undefined
  const canRedo = !running && !queued && job.state !== 'published' && !job.superseded
  const finishing = hasReview && run?.state === 'running'
  const minutes = useMinutesSince(finishing ? run.startedAt : null, finishing)
  const canRecheck = edited && !job.stale && !job.running && !finishing && known
  const cutReady = job.state === 'review' && !job.stale && !job.superseded && !running && !queued && !finishing && known
  const canMark = reviewedSheet !== undefined && !job.superseded && !busy && !running && !queued && known
  const canPublish = job.state === 'review' && job.canPublish && confirmed && !busy && !finishing && known
  const conflict = job.state === 'failed' && !job.running && !job.stale ? job.scopeFailure : undefined
  const poseConflict = !job.stale && !job.running ? job.poseConflict : undefined
  const poseFrames = targetFrames ?? Array.from({ length: job.spec.frameCount }, (_, i) => i + 1)
  const openPose = (frame: number) => {
    if (job.state === 'failed' && targetFrames && !targetFrames.includes(frame))
      setSelection(Object.fromEntries([...targetFrames, frame].map(value => [value, true])))
    setEditingPose(frame)
  }
  const retryTool = job.state === 'failed' && job.toolFailure && !job.running
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (markupDialog?.key === markupKey || decisionKeyIgnored(e)) return
      if (e.target instanceof Element && e.target.closest('.animation-stage .markup-stage-drawing, .animation-stage .stage-toolbar, .animation-mark-slot')) return
      if (e.key === 'Enter' && canPublish) { e.preventDefault(); publish() }
      // R retries a tool failure or a written correction. Otherwise it focuses 고칠 점.
      if (e.code !== 'KeyR' || edited || !canRedo) return
      e.preventDefault()
      if ((retryTool || reason.trim() !== '' || hasAttachment) && !busy && !pathTimesConflict && editingPose === null) {
        retry()
        return
      }
      if (redoDetails.current) redoDetails.current.open = true
      reasonInput.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // 할 일 keeps the run to one line; only a result to review means refused commands were merely skipped.
  const runInHead = !queued && !job.scopeFailure && !job.poseConflict && !running && !job.stale && !hasReview && job.state !== 'failed' && job.state !== 'published'
  const handoff = edited || ((job.scopeFailure || job.poseConflict) && !job.running) ? null : <AgentHandoff selection={agentPick} startInHead={runInHead || running} startBlocked={job.state === 'failed'} queued={job.queued} commands={job.commands} target={target} compact
    progressed={hasReview || job.state === 'published'} returnTo="에이전트가 그림을 저장하면 이 화면에서 재생해 보며 확인하세요." />
  const draft = job.facts.verdict === 'draft' && job.state === 'review'
  const help = useMemo<ScreenHelp>(() => ({ topic: 'motion', items: [
    ...(draft ? ['초안 · 에이전트가 끝까지 손질하지 못했습니다. 남은 문제를 보고 다시 요청하거나, 쓸 만하면 그대로 게임에 넣으세요.'] : []),
    ...(job.state === 'review' ? ['재생·정지하며 확인함: 얼굴·장비, 발 미끄러짐, 동작 타이밍과 끝 연결을 재생·정지하며 확인했다는 표시입니다. 표시해야 게임에 넣을 수 있습니다.',
      `자동 검사 통과: ${job.checks.join(' · ')}. 그림의 완성도를 보장하는 검사는 아닙니다.`] : []),
    ...(job.state !== 'published' ? ['다시 요청은 이전 결과를 보존하고 새 요청을 만듭니다.'] : [])
  ] }), [draft, job.state, job.checks.join('·')])
  useScreenHelp(help)
  const next = job.state === 'review' ? (confirmed ? '다음: 게임에 넣기' : '다음: 재생해 보고 확인함에 표시') : null
  const openCount = job.facts.open.filter(text => !isCheckMeasurement(text)).length
  const status: ScreenStatus = finishing ? { word: '에이전트 마무리 중',
      rest: [minutes < 1 ? '1분 미만' : `${minutes}분째`, run.activity, '끝나면 게임에 넣을 수 있음'].filter(Boolean).join(' · ') }
    : job.superseded ? { word: '이전 요청', rest: '최신 요청에서 이어서 진행' }
    : job.stale ? { word: '멈춤', rest: '옛 그림 기준' }
    : edited ? { word: '손으로 고친 뒤 아직 검사하지 않음' }
    : draft ? { word: '초안', rest: [openCount && `남은 문제 ${openCount}개`, next].filter(Boolean).join(' · ') }
    : job.state === 'review' ? { word: decision.status.word, rest: next } : conflict || poseConflict ? { word: '멈춤' } : decision.status
  const direction = isDirectionId(job.spec.direction) ? `${DIRECTION_LABELS[job.spec.direction]} · ` : ''
  const meta = `새 동작 · ${direction}${job.spec.frameCount}프레임 · ${job.spec.frameWidth}×${job.spec.frameHeight} · ${job.spec.loop ? '반복' : '마지막 자세 유지'}${job.attempt > 1 ? ` · ${job.attempt}번째 요청` : ''}`
  const openable = job.state !== 'published' && !job.stale
  const problem = error || decision.error
  const shownNotice = typeof notice === 'string' ? notice : autoRunNotice(notice ?? decision.autoRun, run?.state === 'running')
  const redoFields = <div className="review-redo">
    {conflict && <div>
      <p className="caption">{conflict.affectedFrames.join(', ')}번 컷에도 변경이 생깁니다.</p>
      <Button disabled={busy} onClick={() => retry('', conflict.suggestedTargetFrames)}>
        {conflict.suggestedTargetFrames.join(', ')}번으로 넓혀 다시 요청
      </Button>
    </div>}
    {poseConflict && <div>
      <p>{poseConflict.reason}</p>
      {poseConflict.frames.map((frame) => <Button key={frame} disabled={busy} onClick={() => openPose(frame)}>{frame}번 고정 자세 편집</Button>)}
      {targetFrames && <p className="caption">다시 요청할 범위 · {targetFrames.join(', ')}번</p>}
    </div>}
    <label htmlFor={`retry-${job.spec.id}`} className="side-panel-title">{retryTool ? '고칠 점 (선택)' : '고칠 점'}</label>
    <textarea id={`retry-${job.spec.id}`} ref={reasonInput} className="input" rows={3} value={manualReason} onChange={(e) => setManualReason(e.target.value)} placeholder="예: 3~4프레임에서 검을 잡은 손이 바뀝니다." />
    {humanCheck && !humanCheck.problem && <HumanCheckRedoNote count={oddChecks.length} />}
    {job.state === 'review' && <>
      {job.sharedShapes && <p className="caption animation-shared">{shared && shared.length > 0 && `${shared.join(', ')}번 컷에서도 같은 부위 모양을 씁니다.`}</p>}
      <div className={scopedTimeChanges.length ? '' : 'animation-slot-hidden'}>
        <Button variant="text" onClick={() => setTimingAttached((attached) => !attached)}>
          {timingAttached ? '첨부한 시간 빼기' : '바꾼 시간을 고칠 점에 넣기'}
        </Button>
      </div>
      <p className="caption animation-timing-note" role="status" aria-label="첨부한 프레임 시간">{timingNote}</p>
      {marked.length > 0 && <div>
        <p className="caption">저장한 표시 {markedFrames.join(', ')}번 · 표시대로 다시 요청할 범위 {selected.length ? `${selected.join(', ')}번` : '없음'}</p>
        {markedFixedFrames.length > 0 && <p className="caption" role="status">
          {markedFixedFrames.join(', ')}번 컷에 표시와 고정 자세가 함께 있습니다. 표시 바깥은 고정 자세와 같아야 합니다.
        </p>}
      </div>}
    </>}
    {!job.running && !job.stale && job.state === 'review' && <>
      {job.spec.rig && (!targetFrames || job.initialPoses) && <Button disabled={busy} onClick={() => openPose(poseFrames[0])}>핵심 자세 편집</Button>}
      {job.spec.rig && targetFrames && !job.initialPoses && <p className="caption">이 컷을 만든 부위 계획이 없습니다. 전체 동작을 고를 때 자세를 편집할 수 있습니다.</p>}
      <AnimationPathPicker key={job.spec.id} gameId={gameId} asset={asset} durations={wantedPathTimes} value={pathEdit} prior={job.path} onChange={setPathEdit} />
    </>}
    {editingPose !== null && <AnimationPoseEditor gameId={gameId} asset={asset} canvas={[job.spec.frameWidth, job.spec.frameHeight]}
      frames={poseFrames} initialFrame={editingPose} durationMs={job.spec.durationMs} durations={wantedPathTimes}
      path={path} pendingPath={pathEdit && job.sheet ? { selection: pathEdit, durations: wantedPathTimes, sheet: job.sheet,
        sourceFrame: pathEdit.edit.startFrame - 1, direction: job.spec.direction } : undefined}
      draft={poseEdit ?? job.poseDraft ?? null} initialPoses={job.initialPoses} onDraft={setPoseEdit} onClose={() => setEditingPose(null)} />}
    {poseChanged && <p className="caption" role="status">고정 자세 변경을 다시 요청에 담습니다.</p>}
  </div>
  const needsReason = !retryTool && !reason.trim() && !hasAttachment
  const retryFrames = targetFrames ?? (!reason.trim() && hasAttachment && !selected.length ? job.spec.targetFrames : undefined)
  const retryLabel = retryTool && !reason.trim() ? '현재 작업으로 재시도'
    : retryFrames ? retryFrames.length <= 3 ? `${retryFrames.join(', ')}번만 다시 요청` : `고른 ${retryFrames.length}개만 다시 요청`
    : job.state === 'review' ? `전체 ${job.spec.frameCount}개 다시 요청` : '다시 요청'
  const markedScope = selected.length === job.spec.frameCount ? '전체'
    : selected.length === marked.length && !missingMarks.length ? '표시한 컷만' : `고른 ${selected.length}컷`
  const publishBlock = finishing ? '에이전트가 마무리하는 중입니다.'
    : !known ? '실행 상태를 읽는 중입니다.'
      : busy ? '요청을 처리하는 중입니다.'
        : !job.canPublish ? '검토할 그림을 확인해 주세요.'
          : !confirmed ? '재생하고 확인함에 표시하세요.' : ''
  const pathBlock = '컷 시간이 바뀌었습니다. 경로 대응을 다시 확인해 주세요.'
  const markBlock = missingMarks.length ? `${missingMarks.join(', ')}번 표시도 수정 대상에 넣으세요.`
    : markedPathTimesConflict ? '경로에 맞춘 시간을 바꿀 컷도 수정 대상에 넣으세요.' : ''
  const waiting = busy ? '요청을 처리하고 있습니다.' : ''
  const retryBlock = edited ? '고친 그림을 다시 검사하세요.' : pathTimesConflict ? pathBlock : waiting
    || (needsReason ? markBlock || '고칠 점을 적으면 누를 수 있습니다.' : '')
  const markedRetryBlock = unsavedFrames.length
    ? `${unsavedFrames.join(', ')}번 컷의 표시 변경을 저장하거나 버리세요.`
    : !canMark ? waiting || '확인할 그림과 실행 상태를 읽는 중입니다.' : markBlock
  const redoActions = <>
    <div className="animation-retry-action">
      <p className="caption" role="status">{retryBlock}</p>
      <Button keycapAfter="R" disabled={!!retryBlock} onClick={() => retry()}>{retryLabel}</Button>
    </div>
    {reviewedSheet && <div className={`animation-retry-action${marked.length || unsavedFrames.length ? '' : ' animation-slot-hidden'}`}>
      <p className="caption" role="status">{markedRetryBlock}</p>
      <Button disabled={!!markedRetryBlock || !marked.length} onClick={() => {
        const times = timeChanges.filter(({ frame }) => selected.includes(frame))
        const note = timingAttached && times.length
          ? `프레임 시간 조정: ${times.map(({ frame, time }) => `${frame}번 ${time}ms`).join(', ')}` : ''
        const markedReason = [manualReason.trimEnd(), note].filter(Boolean).join('\n')
        retry(withHumanCheckReason(markedReason, oddChecks, 4000), selected, marked)
      }}>표시대로 다시 요청 · {markedScope}</Button>
    </div>}
  </>
  return <><AnimationReview gameId={gameId} job={job} handoff={handoff} rootLabel={decision.rootLabel}
    emptyStage={running && !job.stale ? <AnimationWorkingStage key={JSON.stringify([gameId, asset, job.spec.id])} gameId={gameId} asset={asset} job={job} />
      : conflict ? <ScopeBaseline gameId={gameId} asset={asset} id={job.spec.id} frames={conflict.affectedFrames} />
      : job.state === 'failed' && job.liveStamp && <AnimationWorkingStage key={JSON.stringify([gameId, asset, job.spec.id, 'failed'])} gameId={gameId} asset={asset} job={job} />}
    humanCheck={humanCheck && <AnimationHumanCheck review={humanCheck} choices={checkChoices}
      onChoose={(id, choice) => setChecks({ key: checkKey, choices: { ...checkChoices, [id]: choice } })} />}
    reference={<ClipReference gameId={gameId} asset={asset} id={job.spec.id} sheet={job.sheet?.image} />}
    frames={{
      selected: job.state === 'review' && !job.superseded ? selected : undefined, markedFrames, selectFrame, timeInput,
      changeTime: (i, value) => setTimeInput((was) => ({ ...was, [i]: value })),
      previewTimes, timeChanged: timeChanges.length > 0,
      resetTimes: () => setTimeInput({}),
      marking: reviewedSheet && !job.superseded ? { asset, key: markupKey, sheet: reviewedSheet,
        disabled: !canMark, drafts, changeDraft: changeMarkupDraft, onSaving: setBusy, onSaved: saveMarkupRef } : undefined,
      compareMarkup: reviewedSheet ? frame => setMarkupDialog({ frame, key: markupKey }) : undefined,
      cutSlot: job.spec.targetFrames ? { canRestore: cutReady, undo: cutReady ? job.restoredCut : undefined, disabled: busy,
        title: checking || undefined, change: (change) => void changeCut(change) } : undefined,
    }}
    head={<ScreenHeader back={decision.back} title={decision.title} meta={meta} status={status}
      more={onDeleted ? [{ label: '요청 삭제', onSelect: () => setDeleting(true), disabled: busy || running || queued }] : undefined}
      actions={<>
        {openable && <Button disabled={busy} onClick={() => void perform(async () => { const r = await window.wb.animationOpen(gameId, asset, job.spec.id); if (!r.ok) throw new Error(r.message) })}>Aseprite로 열기</Button>}
        {hasReview && !job.stale && <label className="animation-check review-confirm"><input type="checkbox" checked={!edited && confirmed} disabled={edited} onChange={(e) => setConfirmed(e.target.checked)} />재생·정지하며 확인함</label>}
        {canRecheck && job.revertable && <Button disabled={busy} onClick={revert}>고치기 전으로</Button>}
      </>}
      primary={job.state === 'published' ? <Button variant="primary" onClick={() => onPublished(job.spec.motion)}>게임에 넣은 동작 보기</Button>
        : canRecheck ? <Button variant="primary" disabled={busy} onClick={() => void recheck()}>고친 그림 다시 검사</Button>
        : job.state === 'review' && !job.stale ? <div className="animation-publish-action">
          <Button variant="primary" keycapAfter="Enter" disabled={!canPublish} aria-describedby={publishBlock ? publishWhy : undefined}
            title={publishBlock || (timeChanges.length > 0 ? '저장된 원래 시간으로 게임에 넣습니다.' : undefined)} onClick={publish}>{draft ? '이대로 쓰기' : '게임에 넣기'}</Button>
          <span className="caption" id={publishWhy} title={publishBlock}>{publishBlock}</span>
        </div>
        : runInHead ? <Button variant="primary" disabled={busy || startRun.agent === null} onClick={() => void perform(async () => { const why = await startRun.start(); if (why !== null) throw new Error(why) })}>실행</Button> : null} />}
    notice={problem || deleting ? <>
      {problem && <p className="animation-error">{problem}</p>}
      {/* 요청 삭제 asks once more here, at the side panel's top, before the folder goes to the trash (2차 질문 4). */}
      {deleting && onDeleted && <div className="animation-delete">
        <span>이 요청과 만든 그림을 휴지통으로 옮길까요?</span>
        <Button disabled={busy} onClick={() => void perform(async () => {
          const r = await window.wb.animationDelete(gameId, asset, job.spec.id)
          if (!r.ok) throw new Error(r.message)
          onDeleted()
        })}>휴지통으로 옮기기</Button>
        <Button variant="text" disabled={busy} onClick={() => setDeleting(false)}>취소</Button>
      </div>}
    </> : undefined}
    notes={<>
      {shownNotice && <p role="status" className="caption">{shownNotice}</p>}
      {hasReview && <p role="status" aria-label="고친 그림 검사" className={`caption animation-timing-note${recheckError ? ' animation-error' : ''}`}>
        {checking || recheckError ||
          (edited ? job.scopeFailure ? `수정 범위 밖의 ${job.scopeFailure.affectedFrames.join(', ')}번 컷을 되돌리고 다시 검사하세요.`
            : '지난 검사에서 확인한 그림과 시간을 보여 주고 있습니다.'
            : checkedNote?.key === checkKey ? checkedNote.text : '')}
      </p>}
      {hasReview && job.spec.targetFrames && <p className="caption">{revisionSummary(job, job.spec.targetFrames)}</p>}
      {edited && job.scopeFailure && <ScopeBaseline gameId={gameId} asset={asset} id={job.spec.id} frames={job.scopeFailure.affectedFrames} />}
      {job.stale && job.sheet && <p className="animation-error">{job.message}</p>}
    </>}
    redo={canRedo ? <section aria-label="다시 요청">
      {job.state === 'review' && <div className="animation-scope">
        <p className="caption">수정 대상 · {targetFrames ? `${targetFrames.length}개 (${targetFrames.join(', ')}번)` : `전체 ${job.spec.frameCount}개`}</p>
        <span className={selected.length ? '' : 'animation-slot-hidden'}><Button variant="text" onClick={() => setSelection(Object.fromEntries(markedFrames.map(frame => [frame, false])))}>선택 해제</Button></span>
      </div>}
      {/* Open from the start: the off 다시 요청 says 고칠 점을 적으면, and an off button takes no click to open it (W29). */}
      {hasReview ? <details key={job.spec.id} ref={redoDetails} className="review-fold" inert={edited} open>
        <summary>고칠 점 적기</summary>
        {redoFields}
      </details> : redoFields}
    </section> : undefined}
    foot={canRedo ? redoActions : undefined} />
    {markupDialog?.key === markupKey && reviewedSheet && <AnimationMarkupDialog key={markupKey} gameId={gameId} asset={asset}
      id={job.spec.id} sheet={reviewedSheet} frame={markupDialog.frame} onClose={closeComparison} />}
  </>
}

function AnimationWorkingStage({ gameId, asset, job }: { gameId: string; asset: string; job: AnimationView }) {
  const { reference, liveStamp, spec: { id, frameCount, targetFrames } } = job
  const [loaded, setLoaded] = useState<(Omit<AnimationLiveFrames, 'sheet'> & { sheet: SpriteSheet; bitmap: ImageBitmap }) | null>(null)
  useEffect(() => {
    if (liveStamp === undefined) return
    let active = true
    void window.wb.animationLiveFrames(gameId, asset, id).then(async ({ sheet, inherited, changed }) => {
      if (!active || !sheet) return
      const bitmap = await createImageBitmap(dataUrlToBlob(sheet.image), { colorSpaceConversion: 'none' })
      if (active) setLoaded({ sheet, bitmap, inherited, changed })
      else bitmap.close()
    }).catch(() => {
      // Keep the last renderable sheet during a failed export or decode.
    })
    return () => { active = false }
  }, [gameId, asset, id, liveStamp])
  const referenceBitmap = useSheetBitmap(reference.image)

  const stripLayout = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const layout = stripLayout.current
    if (!layout) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSpace({ width, height })
    })
    observer.observe(layout)
    return () => observer.disconnect()
  }, [])

  const { frameWidth, frameHeight } = reference
  const maxDimension = Math.max(frameWidth, frameHeight)
  let layout = { columns: frameCount, scale: -1, cellWidth: 0 }
  for (let rows = 1; rows <= Math.min(3, frameCount); rows++) {
    const columns = Math.ceil(frameCount / rows)
    // Leave room for the reference, the gaps, and each row's caption.
    const width = Math.max(0, Math.floor((space.width - 12 - (columns - 1) * 6) / (columns + 1)))
    const height = Math.max(0, (space.height - (rows - 1) * 6) / rows - 19)
    const scale = fitScale(reference, Math.min(width / frameWidth, height / frameHeight) * maxDimension)
    if (scale <= layout.scale) continue
    layout = { columns, scale, cellWidth: Math.max(Math.round(frameWidth * scale), Math.min(58, width)) }
  }
  const { columns, scale, cellWidth } = layout
  const status = job.state === 'failed' ? job.message : !loaded ? '아직 만든 프레임이 없습니다'
    : loaded.inherited ? '이어받은 작업본 · 아직 바뀐 컷 없음'
    : loaded.changed === undefined ? `지금까지 만든 프레임 ${frameCount}컷`
    : loaded.changed.length ? frameChangeSummary(frameCount, loaded.changed)
    : '아직 그림이 바뀐 컷 없음'

  return <div className="animation-stage animation-working-stage">
    <div className="animation-working-layout" ref={stripLayout}>
      <div className="animation-working-cell" style={{ width: cellWidth }}>
        <FrameCanvas bitmap={referenceBitmap} sheet={reference} frame={0} scale={scale} label="요청 당시 기준 그림" />
        <span className="caption">기준 그림</span>
      </div>
      <div className="animation-working-strip" role="group" aria-label={job.state === 'failed' ? '검사에 떨어진 작업본' : '작업 중 프레임'}
        style={{ gridTemplateColumns: `repeat(${columns}, ${cellWidth}px)` }}>
        {Array.from({ length: frameCount }, (_, i) => {
          const frame = i + 1
          const target = targetFrames?.includes(frame)
          const changed = loaded?.changed?.includes(frame)
          const label = `${frame}${changed ? ' · 바뀜' : target ? ' · 수정 대상' : loaded ? '' : ' · 아직'}`
          const title = changed ? `${frame}번${target ? ' · 수정 대상' : ''} · 바뀜` : label
          return <div className="animation-working-cell" key={i}>
            <FrameCanvas bitmap={loaded?.bitmap ?? null} sheet={loaded?.sheet ?? reference} frame={i} scale={scale} />
            <span className="caption" title={title}>{label}</span>
          </div>
        })}
      </div>
    </div>
    <p className="caption" role="status" title={status}>{status}</p>
    <p className="caption" role="status">에이전트가 동작을 만드는 중입니다. 다른 에셋을 작업해도 됩니다.</p>
  </div>
}

function revisionSummary({ spec, facts }: AnimationView, selected: number[]): string {
  const revision = facts.revision
  if (!revision) return `${selected.join(', ')}번 수정 요청 · 나머지 ${spec.frameCount - selected.length}컷은 그대로`
  return frameChangeSummary(spec.frameCount, revision.redrawn, revision.retimed)
}

function frameChangeSummary(frameCount: number, redrawn: number[], retimed: number[] = []): string {
  const changed = new Set([...redrawn, ...retimed]).size
  if (!changed) return `전체 ${frameCount}컷 그대로`
  return [
    redrawn.length ? `${redrawn.join(', ')}번을 새로 그림` : '',
    retimed.length ? `${retimed.join(', ')}번 시간을 바꿈` : '',
    `나머지 ${frameCount - changed}컷은 그대로`
  ].filter(Boolean).join(' · ')
}

function ScopeBaseline({ gameId, asset, id, frames }: { gameId: string; asset: string; id: string; frames: number[] }) {
  const [sheet, setSheet] = useState<SpriteSheet | null | undefined>(undefined)
  useEffect(() => {
    let current = true
    setSheet(undefined)
    const show = (result: SpriteSheet | null) => { if (current) setSheet(result) }
    void window.wb.animationScopeBaseline(gameId, asset, id).then(show, () => show(null))
    return () => { current = false }
  }, [gameId, asset, id])
  const bitmap = useSheetBitmap(sheet?.image ?? null)
  return <section className="animation-scope-baseline" aria-label="수정 전 보존 사본">
    <h2 className="side-panel-title">수정 전 보존 사본</h2>
    {sheet === null ? <p className="caption">보존 사본의 그림을 읽을 수 없습니다.</p> : !sheet || !bitmap
      ? <p className="caption" role="status">보존 사본을 읽는 중…</p>
      : <div className="animation-conflict-frames">{frames.map((frame) => <figure key={frame}>
        <FrameCanvas sheet={sheet} bitmap={bitmap} scale={fitScale(sheet, 144)} frame={frame - 1} label={`수정 전 ${frame}번 컷`} />
        <figcaption>{frame}번 컷</figcaption>
      </figure>)}</div>}
  </section>
}

/**
 * 할 일 › 애니메이션 확인 (Todo-Anim.dc.html): the clip on the stage with its frames, play and position in the 읽는 줄, and
 * what is left (남은 문제, the picked frame's 기준 그림과 다른 점, checks, the agent's notes) in the side panel.
 */
function AnimationReview({ gameId, job, head, notes, notice, redo, foot, handoff, rootLabel, reference, frames, emptyStage, humanCheck }: {
  gameId: string; job: AnimationView; head: ReactNode; notes: ReactNode; notice?: ReactNode; redo?: ReactNode; foot: ReactNode; handoff: ReactNode
  rootLabel?: string; reference: ReactNode; frames: FrameControls; emptyStage?: ReactNode; humanCheck?: ReactNode
}) {
  const { open, warnings } = job.facts
  const openProblems = open.filter(text => !isCheckMeasurement(text))
  const reviewWarnings = warnings.filter(w => !isCheckMeasurement(w.text))
  const measuredWarnings = warnings.filter(w => isCheckMeasurement(w.text))
  const measurements = [...new Set([
    ...open.filter(isCheckMeasurement),
    ...measuredWarnings.map(({ frame, text }) => {
      if (frame === 0) return `전체: ${text}`
      return frame > 0 && !text.startsWith(`${frame}번`) ? `${frame}번 컷: ${text}` : text
    }),
  ])]
  const side = <div className="review-side animation-side">
    {job.sheet && reference}
    {notes}
    {job.sheet && <PickedWarnings warnings={reviewWarnings} frameCount={job.spec.frameCount} />}
    {openProblems.length > 0 && <section aria-label="남은 문제" className="review-section">
      <h2 className="side-panel-title">남은 문제 <span>{openProblems.length}개</span></h2>
      <ul>{openProblems.map((text) => <ReviewWarning key={text} text={text} />)}</ul>
    </section>}
    {measurements.length > 0 && <AnimationCheckDetails measurements={measurements} frames={framesWithWarnings(measuredWarnings, job.spec.frameCount)} />}
    {(job.spec.style || job.facts.styleLine) && <p className="caption">동작 방식: {job.spec.style ? `${job.spec.style.title}: ${job.spec.style.flow.join(' → ')}` : `${job.facts.styleLine} (에이전트가 정함)`}</p>}
    {!job.spec.style && job.spec.styleHint?.trim() && <p className="caption">에이전트에게 준 설명: {job.spec.styleHint.trim()}</p>}
    {(job.state === 'review' || job.state === 'edited') && <p className="review-row"><span>{job.state === 'edited' ? '지난 자동 검사' : '자동 검사'}</span><b>통과</b></p>}
    {handoff && job.state !== 'published' && !job.stale && (job.sheet ? <details className="review-fold"><summary>에이전트에게 준 지시</summary>{handoff}</details> : handoff)}
    {job.review && <details className="review-fold animation-review-notes"><summary>에이전트가 확인한 점 · 남은 한계</summary><p>{job.review}</p></details>}
    {humanCheck}
    {redo}
  </div>
  if (!job.sheet) {
    return <ReviewLayout rootLabel={rootLabel} head={head} stage={emptyStage || <div className="mk-empty"><p className={job.stale ? 'animation-error' : 'secondary'}>{job.message}</p></div>} read={null} side={side} notice={notice} foot={foot} />
  }
  return <AnimationClipReview key={job.spec.id} gameId={gameId} job={job} sheet={job.sheet} head={head} side={side} notice={notice} foot={foot} rootLabel={rootLabel} frames={frames} />
}

function isCheckMeasurement(text: string): boolean {
  // Fold complete measurement lines, including their stock suffixes, so custom repair notes stay visible.
  const line = text.trim().replace(/^\d+번(?: 컷)?[:.]\s*/, '')
  return /^(?:2×2 외곽선 덩어리|둘레 8칸과 색이 다른 칸) \d+개 \((?:기준|등록 원본) \d+개\)(?:: 손질 대상)?$/.test(line)
    || /^키 \d+칸 \(기준 \d+칸\)$/.test(line)
    || /^폭 \d+칸 \(기준 \d+칸\)(?:: 체형이 바뀌었는지 보세요)?$/.test(line)
    || /^칠한 칸 \d+ \(기준 \d+\)(?:: 몸집이 바뀌었는지 보세요)?$/.test(line)
    || /^가장 낮은 칸 \d+행 \(기준 바닥 \d+행\)(?:: 의도한 공중·웅크림이 아니면 고치세요)?$/.test(line)
    || /^외곽선 기준 (?:두께|닫힘|위치|모서리|가는 부위)\([^)]+\) \d+곳 — 칸\(x,y\): \(\d+,\d+\)(?:, \(\d+,\d+\))*(?: …)?$/.test(line)
    || /^.+ #[0-9a-f]{6} \d+칸 \((?:기준|등록 원본) \d+칸\)$/i.test(line)
}

function AnimationCheckDetails({ measurements, frames }: { measurements: string[]; frames: number[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const { frame: picked, pick } = useContext(PickedFrame)
  return <div className="review-section">
    <Button variant="text" aria-label="자동 검사 수치 자세히" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>검사 자세히</Button>
    <dialog ref={dialog} role="dialog" className="mk-manage-dialog" aria-labelledby={title}>
      <h2 id={title}>자동 검사 수치</h2>
      {pick && frames.length > 0 && <div className="animation-warning-frames" role="group" aria-label="검사 수치가 있는 프레임">
        {frames.map(frame => <Button key={frame} pressed={frame === picked + 1} onClick={() => {
          pick(frame - 1)
          dialog.current?.close()
        }}>{frame}번</Button>)}
      </div>}
      <ul>{measurements.map(text => <ReviewWarning key={text} text={text} />)}</ul>
      <form method="dialog"><Button type="submit">닫기</Button></form>
    </dialog>
  </div>
}

function ReviewWarning({ text }: { text: string }) {
  const separator = ' — '
  const coordinates = text.indexOf(`${separator}칸(x,y): `)
  if (coordinates === -1) return <li>{text}</li>
  return <li><span>{text.slice(0, coordinates)}</span>
    <details><summary>좌표 보기</summary><p className="caption">{text.slice(coordinates + separator.length)}</p></details>
  </li>
}

function framesWithWarnings(warnings: AnimationView['facts']['warnings'], frameCount: number): number[] {
  return [...new Set(warnings.map(w => w.frame))]
    .filter(frame => Number.isInteger(frame) && frame > 0 && frame <= frameCount).sort((a, b) => a - b)
}

/** The picked frame's notes against the reference, plus those about the whole clip; they stay while it plays. */
function PickedWarnings({ warnings, frameCount }: { warnings: AnimationView['facts']['warnings']; frameCount: number }) {
  const { frame: picked, pick } = useContext(PickedFrame)
  if (warnings.length === 0) return null
  const shown = warnings.filter(w => w.frame === 0 || w.frame === picked + 1)
  const warningFrames = framesWithWarnings(warnings, frameCount)
  return <section aria-label="기준 그림과 다른 점" className="review-section">
    <h2 className="side-panel-title">기준 그림과 다른 점 <span>고른 프레임 · {picked + 1}번</span></h2>
    {pick && warningFrames.length > 0 && <div className="animation-warning-frames" role="group" aria-label="지적 있는 프레임">
      {warningFrames.map(frame => <Button key={frame} pressed={frame === picked + 1} onClick={() => pick(frame - 1)}>{frame}번</Button>)}
    </div>}
    {shown.length > 0 ? <ul>{shown.map((w) => <ReviewWarning key={`${w.frame}-${w.text}`} text={w.frame === 0 ? `전체: ${w.text}` : w.text} />)}</ul> : <p className="caption">없음</p>}
  </section>
}

const PickedFrame = createContext<{ frame: number; pick?: (frame: number) => void }>({ frame: 0 })

function AnimationHumanCheck(props: Pick<Parameters<typeof HumanCheck>[0], 'review' | 'choices' | 'onChoose'>) {
  const { pick } = useContext(PickedFrame)
  return <HumanCheck {...props} onFrame={pick ? frame => pick(frame - 1) : undefined} />
}

function ReferencePicture({ image, label, caption }: { image: string; label: string; caption: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  return <figure>
    <button type="button" aria-label={`${label} 크게 보기`} onClick={() => dialog.current?.showModal()}>
      <img src={image} alt={label} />
    </button>
    <figcaption>{caption}</figcaption>
    <dialog ref={dialog} role="dialog" className="mk-manage-dialog animation-reference-dialog" aria-labelledby={title}>
      <h2 id={title}>{label}</h2>
      <img src={image} alt={label} onLoad={({ currentTarget: img }) => {
        const fit = Math.min((window.innerWidth - 100) / img.naturalWidth, (window.innerHeight - 180) / img.naturalHeight)
        const scale = fit >= 1 ? Math.min(8, Math.floor(fit)) : fit
        img.style.width = `${img.naturalWidth * scale}px`
        img.style.height = `${img.naturalHeight * scale}px`
      }} />
      <form method="dialog"><Button type="submit">닫기</Button></form>
    </dialog>
  </figure>
}

function ClipReference({ gameId, asset, id, sheet }: { gameId: string; asset: string; id: string; sheet?: string }) {
  const picked = useContext(PickedFrame).frame + 1
  const [open, setOpen] = useState(true)
  const [loaded, setLoaded] = useState<{ gameId: string; asset: string; id: string; frame: number; sheet?: string; picture: AnimationReviewReference } | null>(null)
  useEffect(() => {
    if (!open) return
    let active = true
    const show = (picture: AnimationReviewReference): void => {
      if (active) setLoaded({ gameId, asset, id, frame: picked, sheet, picture })
    }
    void window.wb.animationReviewReference(gameId, asset, id, picked).then(show, () => show({ base: { kind: 'missing' }, cut: null }))
    return () => { active = false }
  }, [gameId, asset, id, picked, open, sheet])
  const picture = loaded?.gameId === gameId && loaded.asset === asset && loaded.id === id && loaded.frame === picked && loaded.sheet === sheet ? loaded.picture : null
  const cutLabel = picture?.cut?.kind === 'rig' ? '계획 자세 참고' : '생성 원본 컷'
  return <details className="review-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>참고 그림 · {picked}번</summary>
    <div className="animation-reference-card">
      {picture === null ? <p className="caption" role="status">참고 그림 읽는 중</p> : <>
        {picture.cut ? <ReferencePicture image={picture.cut.image} label={`${picked}번 ${cutLabel}`} caption={cutLabel} />
          : <p className="caption">참고 컷 없음</p>}
        {picture.base.kind === 'different' && <ReferencePicture image={picture.base.image} label="등록 기준 그림" caption="등록 기준 그림" />}
        {picture.base.kind === 'missing' && <p className="caption">등록 기준 그림 없음</p>}
      </>}
    </div>
  </details>
}

interface FrameControls {
  selected?: number[]
  markedFrames: number[]
  selectFrame: (frame: number, checked: boolean) => void
  timeInput: Record<number, string | undefined>
  changeTime: (index: number, value: string | undefined) => void
  previewTimes: number[]
  timeChanged: boolean
  resetTimes: () => void
  marking?: {
    asset: string; key: string; sheet: string; disabled: boolean
    drafts: Partial<Record<number, MarkupMark[]>>
    changeDraft: (frame: number, marks: MarkupMark[] | undefined) => void
    onSaving: (saving: boolean) => void
    onSaved: (ref: AnimationMarkupRef, hasMarks: boolean) => void
  }
  compareMarkup?: (frame: number) => void
  /** Partial requests only: the 읽는 줄's place for 「n번 수정 전으로」 and 「되돌리기 취소」. */
  cutSlot?: CutSlotControls
}

type CutChange = { frame: number } | { undo: true }
interface CutSlotControls { canRestore: boolean; undo?: number; disabled: boolean; title?: string; change: (change: CutChange) => void }

/** One fixed place, as wide as its widest label, so neither label nor a two-digit cut moves the checkboxes after it. */
function CutSlot({ slot, frame, count }: { slot: CutSlotControls; frame?: number; count: number }) {
  const restore = frame !== undefined && slot.canRestore ? frame : undefined
  const label = restore !== undefined ? `${restore}번 수정 전으로` : slot.undo !== undefined ? '되돌리기 취소' : undefined
  return <span className={`animation-cut-slot${label ? '' : ' animation-slot-hidden'}`}>
    {[`${count}번 수정 전으로`, '되돌리기 취소'].map(text => <Button key={text} className="animation-cut-sizer" aria-hidden>{text}</Button>)}
    <Button disabled={!label || slot.disabled} title={slot.title}
      onClick={() => slot.change(restore !== undefined ? { frame: restore } : { undo: true })}>{label ?? '되돌리기 취소'}</Button>
  </span>
}

function AnimationClipReview({ gameId, job, sheet, head, side, notice, foot, rootLabel, frames }: {
  gameId: string; job: AnimationView; sheet: SpriteSheet; head: ReactNode; side: ReactNode; notice?: ReactNode; foot: ReactNode
  rootLabel?: string; frames: FrameControls
}) {
  const clip = useClip(job, sheet, frames.previewTimes)
  const [showPose, setShowPose] = useState(false)
  const [showPath, setShowPath] = useState(false)
  const [markMode, setMarkMode] = useState<string | null>(null)
  const [markSide, setMarkSide] = useState<HTMLDivElement | null>(null)
  const help = useHelp()
  const marking = frames.marking?.key === markMode ? frames.marking : undefined
  const frame = clip.frame + 1
  const editMarkup = marking && markSide ? (placement: AnimationMarkupPlacement) =>
    <AnimationStageMarkup key={`${marking.key}/${frame}`} gameId={gameId} id={job.spec.id}
      asset={marking.asset} sheet={marking.sheet} frame={frame} placement={placement} side={markSide}
      draft={marking.drafts[frame]} disabled={marking.disabled}
      onDraft={marks => marking.changeDraft(frame, marks)}
      onSaving={marking.onSaving} onSaved={marking.onSaved} /> : undefined
  const comparing = !clip.playing && !!job.spec.targetFrames && !!job.reviewedSheetSha256 && !!job.facts.revision?.redrawn.includes(clip.frame + 1)
  const before = useRevisionBefore(gameId, job, comparing)
  const paused = comparing ? { disabled: true, title: COMPARE_PAUSED } : { disabled: false, title: undefined }
  return <PickedFrame.Provider value={{ frame: clip.picked, pick: clip.pick }}><ReviewLayout rootLabel={rootLabel} head={head}
    stage={<ClipStage gameId={gameId} clip={clip} showPose={showPose} showPath={showPath} before={comparing ? before : undefined}
      marking={!!marking} editMarkup={editMarkup} />}
    read={<>
      <ClipPlay clip={clip} disabled={!!marking} />
      <b className="animation-read-frame">{frame} / {sheet.frameCount}</b>
      <span className="secondary animation-read-time">{frames.previewTimes[clip.frame]}ms</span>
      {frames.marking && <Button className="animation-mark-toggle" pressed={!!marking} disabled={frames.marking.disabled}
        onClick={() => {
          if (!marking) help?.close()
          clip.pick(clip.frame)
          setMarkMode(marking ? null : frames.marking?.key ?? null)
        }}>고칠 곳 표시</Button>}
      {frames.compareMarkup && job.spec.attachments?.markup?.length ? <span
        className={job.spec.attachments.markup.some(ref => ref.frame === frame && ref.sha256) ? '' : 'animation-slot-hidden'}>
        <Button onClick={() => { clip.pick(clip.frame); frames.compareMarkup?.(frame) }}>결과 위에 표시</Button>
      </span> : null}
      <ClipOnion clip={clip} comparing={comparing} />
      {frames.cutSlot && <CutSlot slot={frames.cutSlot} frame={comparing ? frame : undefined} count={sheet.frameCount} />}
      {job.poseDraft && <label className="animation-check" title={paused.title}><input type="checkbox" checked={showPose && !comparing} {...paused} onChange={(event) => setShowPose(event.target.checked)} />고정 자세 관절선</label>}
      {job.path && <label className="animation-check" title={paused.title}><input type="checkbox" checked={showPath && !comparing} {...paused} onChange={(event) => setShowPath(event.target.checked)} />경로와 칼끝 겹쳐 보기</label>}
      <span className="read-gap" />
      {job.facts.metrics && <span className="caption read-shrink" title={`작업 기록 · ${job.facts.metrics}`}>작업 기록 · {job.facts.metrics}</span>}
    </>}
    under={<>
      <ClipFrames clip={clip} frames={frames} />
      <AnimationOverlayReadout job={job} frame={clip.frame + 1} pathShown={showPath} />
    </>} side={<>
      {frames.marking && <section aria-label="프레임 표시" className="animation-mark-slot">
        <div ref={setMarkSide} />
        {!marking && <p className="caption">고칠 곳 표시는 무대에서 그립니다.</p>}
      </section>}
      {side}
    </>} notice={notice} foot={foot} /></PickedFrame.Provider>
}

/** A made clip playing: the frame on screen, play/pause, onion skin, and the frame last picked by hand (its notes stay put while it plays). */
interface Clip {
  job: AnimationView; sheet: SpriteSheet
  bitmap: ReturnType<typeof useSheetBitmap>; reference: ReturnType<typeof useSheetBitmap>
  frame: number; playing: boolean; onion: boolean; picked: number
  toggle: () => void; pick: (frame: number) => void; setOnion: (on: boolean) => void
}

function useClip(job: AnimationView, sheet: SpriteSheet, previewTimes: number[]): Clip {
  const bitmap = useSheetBitmap(sheet.image)
  const reference = useSheetBitmap(job.reference.image)
  const [frame, setFrame] = useState(0)
  const [picked, setPicked] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [onion, setOnion] = useState(false)
  const frameMs = previewTimes[frame] ?? job.spec.durationMs
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (frame === sheet.frameCount-1 && !job.spec.loop) { setPlaying(false); return }
      setFrame((f) => (f+1) % sheet.frameCount)
    }, frameMs)
    return () => window.clearTimeout(timer)
  }, [frame, playing, sheet.frameCount, frameMs, job.spec.loop])
  return { job, sheet, bitmap, reference, frame, playing, onion, picked, setOnion,
    toggle: () => { if (!playing && frame === sheet.frameCount-1) setFrame(0); setPlaying(!playing) },
    pick: (i) => { setPlaying(false); setFrame(i); setPicked(i) } }
}

/** The gap between the stage's pictures and a caption's height under one (animation.css). */
const STAGE_GAP = 28
const CAPTION = 24

/**
 * The largest scale at which 기준 그림 and the made motion fit side by side (with 실제 크기) in the stage's own box
 * (G-064: a 72×64 character filled a sixth of it at a fixed 200px). Whole numbers keep pixels square.
 */
export function stageScale([width, height]: readonly [number, number], sheet: SpriteSheet, reference: SpriteSheet, pad = 0): number {
  const actual = sheet.frameWidth <= 200 && sheet.frameHeight <= 200 ? sheet.frameWidth + 2 * pad + STAGE_GAP : 0
  const across = (width - STAGE_GAP - actual) / (sheet.frameWidth + 2 * pad + reference.frameWidth)
  const down = (height - CAPTION) / Math.max(sheet.frameHeight + 2 * pad, reference.frameHeight)
  const fit = Math.min(across, down, 12)
  return fit >= 1 ? Math.floor(fit) : Math.max(0.01, fit)
}

const COMPARE_PAUSED = '수정 전과 비교하는 동안은 쓰지 않습니다'

/** The preserved draft before a partial request, read once per checked sheet the first time a redrawn cut is compared (W24-2). */
type RevisionBefore = { sheet: SpriteSheet | null; failed: boolean }

function useRevisionBefore(gameId: string, job: AnimationView, wanted: boolean): RevisionBefore {
  const sheetSha = job.reviewedSheetSha256
  const key = JSON.stringify([gameId, job.spec.asset, job.spec.id, sheetSha ?? null])
  const [read, setRead] = useState<RevisionBefore & { key: string } | null>(null)
  const latest = useRef(key)
  latest.current = key
  const asked = useRef('')
  useEffect(() => {
    if (!wanted || !sheetSha || asked.current === key) return
    asked.current = key
    setRead({ key, sheet: null, failed: false })
    // A reply for a request or checked sheet the screen has left is dropped. After a failure the next comparison asks again.
    const show = (value: RevisionBefore) => { if (latest.current === key) setRead({ key, ...value }) }
    void window.wb.animationRevisionBaseline(gameId, job.spec.asset, job.spec.id, sheetSha)
      .then((sheet) => show({ sheet, failed: false }), () => {
        if (asked.current === key) asked.current = ''
        show({ sheet: null, failed: true })
      })
  }, [wanted, key, gameId, job.spec.asset, job.spec.id, sheetSha])
  return read?.key === key ? read : { sheet: null, failed: false }
}

/** 수정 전 in 기준 그림's place: the preserved draft's same cut, blank at the same size while it is read or could not be. */
function BeforePicture({ before, sheet, frame, scale }: { before: RevisionBefore; sheet: SpriteSheet; frame: number; scale: number }) {
  const bitmap = useSheetBitmap(before.sheet?.image ?? null)
  const caption = `수정 전 · ${frame + 1}번`
  return <div className="animation-reference animation-compare">
    <FrameCanvas bitmap={before.sheet ? bitmap : null} sheet={before.sheet ?? sheet} frame={frame} scale={scale} label={`수정 전 ${frame + 1}번`} />
    <span className="caption" title={caption}>{caption}</span>
  </div>
}

/** Reading or failing, in one line across the stage's top: a caption as narrow as a 1× picture would hide it. */
function BeforeStatus({ before, frame }: { before: RevisionBefore; frame: number }) {
  if (before.sheet) return null
  const text = before.failed ? `수정 전 ${frame + 1}번 그림을 읽지 못했습니다 · 재생과 검토는 그대로 됩니다` : `수정 전 ${frame + 1}번 그림을 읽는 중`
  return <p className="animation-compare-status" role="status" title={text}>{text}</p>
}

/**
 * 기준 그림, the made motion (with the onion skin) and 실제 크기, side by side at one scale. While a redrawn cut is
 * compared, 수정 전 takes 기준 그림's place and both show sheet pixels only; the scale and pad stay as they were.
 */
function ClipStage({ gameId, clip, showPose, showPath, before, marking, editMarkup }: {
  gameId: string; clip: Clip; showPose: boolean; showPath: boolean; before?: RevisionBefore
  marking: boolean; editMarkup?: (placement: AnimationMarkupPlacement) => ReactNode
}) {
  const { job, sheet, bitmap, reference, frame, onion } = clip
  const item = job.heldWeapon?.item
  const hands = job.heldWeapon?.hand.frames
  const { bitmap: weapon } = useWeaponSheet(gameId, item)
  const pad = item?.size ?? 0
  const held = heldFrame(item, weapon, hands?.[frame])
  const previous = (frame + sheet.frameCount - 1) % sheet.frameCount
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [space, setSpace] = useState<[number, number] | null>(null)
  useEffect(() => {
    if (stage === null) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setSpace([width, height])
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])
  const scale = space ? stageScale(space, sheet, job.reference, pad)
    : fitScale({ ...sheet, frameWidth: sheet.frameWidth + 2 * pad, frameHeight: sheet.frameHeight + 2 * pad }, 200)
  const after = `수정 뒤 · ${frame + 1}번`
  return <div ref={setStage} className="animation-stage">
      {before && <BeforeStatus before={before} frame={frame} />}
      {before ? <BeforePicture before={before} sheet={sheet} frame={frame} scale={scale} />
        : <div className="animation-reference"><FrameCanvas bitmap={reference} sheet={job.reference} frame={0} scale={scale} label="요청 당시 기준 그림" /><span className="caption">기준 그림 · 같은 배율</span></div>}
      <div className={before ? 'animation-output animation-compare' : 'animation-output'}>
        <div className="animation-canvas-stack">
          {!before && onion && <div className="animation-onion"><FrameCanvas bitmap={bitmap} sheet={sheet} frame={previous} scale={scale} pad={pad}
            held={heldFrame(item, weapon, hands?.[previous])} /></div>}
          <FrameCanvas bitmap={bitmap} sheet={sheet} frame={frame} scale={scale} pad={pad} held={before ? undefined : held}
            label={before ? `수정 뒤 ${frame + 1}번` : '만든 동작 미리보기'} />
          {!before && (showPose || showPath) && <AnimationOverlay job={job} frame={frame + 1} showPath={showPath} showPose={showPose} pad={pad} />}
          {bitmap && !marking && <button type="button" className="animation-picture-play"
            aria-label={clip.playing ? '그림 일시정지' : '그림 재생'} onClick={clip.toggle} />}
          {stage && bitmap && editMarkup?.({ stage, bounds: { width: stage.clientWidth, height: stage.clientHeight },
            toolbarOffset: before && !before.sheet ? 16 : 0,
            box: { x: pad * scale, y: pad * scale, width: sheet.frameWidth * scale, height: sheet.frameHeight * scale } })}
        </div>
        <span className="caption" title={before ? after : undefined}>{before ? after : '만든 동작 · 같은 배율'}</span>
      </div>
      {sheet.frameWidth <= 200 && sheet.frameHeight <= 200 && <div className="animation-actual"><FrameCanvas bitmap={bitmap} sheet={sheet} frame={frame} scale={1} pad={pad} held={held} /><span className="caption">실제 크기</span></div>}
    </div>
}

function ClipPlay({ clip, disabled = false }: { clip: Clip; disabled?: boolean }) {
  return <Button className="animation-play-toggle" disabled={disabled} pressed={clip.playing} onClick={clip.toggle}>{clip.playing ? '일시정지' : '재생'}</Button>
}

function ClipOnion({ clip, comparing = false }: { clip: Clip; comparing?: boolean }) {
  const paused = comparing ? { disabled: true, title: COMPARE_PAUSED } : { disabled: false, title: undefined }
  return <label className="animation-check" title={paused.title}><input type="checkbox" checked={clip.onion && !comparing} {...paused} onChange={(e) => clip.setOnion(e.target.checked)} />이전 프레임 겹쳐 보기</label>
}

/** Viewing pauses playback. Checking a cut only changes the next request's scope. */
function ClipFrames({ clip, frames }: { clip: Clip; frames: FrameControls }) {
  const { job, sheet, bitmap } = clip
  const revision = job.spec.targetFrames ? job.facts.revision : undefined
  const id = useId()
  return <div className="animation-timeline">
    <div className={`animation-preview-times${frames.timeChanged ? '' : ' animation-slot-hidden'}`}>
      <span>미리 보기 시간(등록에 반영 안 됨)</span>
      <Button variant="text" onClick={frames.resetTimes}>원래대로</Button>
    </div>
    <div className="animation-duration-strip" role="group" aria-label="프레임별 시간 조각">
      {Array.from({ length: sheet.frameCount }, (_, i) => {
        const time = frames.previewTimes[i] ?? job.spec.durationMs
        return <div className="animation-duration-piece" key={i} style={{ width: time }}>
          <button type="button" aria-pressed={clip.picked === i} onClick={() => clip.pick(i)}
            aria-label={`${i + 1}번 프레임 · ${time}ms`} title={`${i + 1}번 · ${time}ms`}>{i + 1}</button>
          <ClipDurationHandle frame={i + 1} time={time} value={frames.timeInput[i]}
            onPick={() => clip.pick(i)} onChange={next => frames.changeTime(i, next)} />
        </div>
      })}
    </div>
    <div className="animation-thumbnails" role="group" aria-label="제작 프레임">
      {Array.from({ length: sheet.frameCount }, (_, i) => {
        const frame = i + 1
        const warnings = job.facts.warnings.filter((w) => w.frame === frame).length
        const warningId = warnings > 0 ? `${id}-${frame}` : undefined
        const markId = frames.markedFrames.includes(frame) ? `${id}-mark-${frame}` : undefined
        const change = revision?.redrawn.includes(frame) ? '바뀜' : revision?.retimed.includes(frame) ? '시간 바뀜' : ''
        const revisionId = change ? `${id}-revision-${frame}` : undefined
        return <div className="animation-frame" key={frame}>
          <button aria-pressed={clip.picked === i} aria-label={`제작 프레임 ${frame}`} aria-describedby={[warningId, markId, revisionId].filter(Boolean).join(' ') || undefined}
            onClick={() => clip.pick(i)}>
            <FrameCanvas bitmap={bitmap} sheet={sheet} frame={i} scale={fitScale(sheet, 42)} />
            <span>{frame}{clip.picked === i && ' · 고름'}{markId && <> · <span id={markId}>표시</span></>}</span>
            {revision && <span className="animation-frame-revision" id={revisionId}>{change}</span>}
            {warningId && <span className="animation-frame-warning" aria-hidden="true" title={`경고 ${warnings}개`} />}
          </button>
          {warningId && <span className="sr-only" id={warningId}>경고 {warnings}개</span>}
          {frames.selected && <label className="animation-frame-control">
            <input type="checkbox" aria-label={`${frame}번 프레임 수정`} checked={frames.selected.includes(frame)}
              onChange={(e) => frames.selectFrame(frame, e.target.checked)} />수정
          </label>}
          <label className="animation-frame-control">
            <input type="number" className="input" aria-label={`${frame}번 프레임 미리 보기 시간(ms)`}
              min={20} max={60_000} step={1} value={frames.timeInput[i] ?? job.durations[i]}
              onChange={(e) => frames.changeTime(i, e.target.value)} onKeyDown={blurOnEscape}
              onBlur={(e) => { if (!e.currentTarget.value || !e.currentTarget.validity.valid) frames.changeTime(i, String(job.durations[i])) }} />ms
          </label>
        </div>
      })}
    </div>
  </div>
}

function ClipDurationHandle({ frame, time, value, onPick, onChange }: {
  frame: number; time: number; value: string | undefined; onPick: () => void; onChange: (value: string | undefined) => void
}) {
  const drag = useRef<{ id: number; x: number; time: number; value: string | undefined } | null>(null)
  const resize = (ms: number) => onChange(String(Math.max(20, Math.min(60_000, ms))))
  function cancel(id: number) {
    if (drag.current?.id !== id) return
    const original = drag.current.value
    drag.current = null
    onChange(original)
  }

  return <span className="animation-duration-handle" role="slider" tabIndex={0}
    aria-label={`${frame}번 프레임 시간 조절`} aria-valuemin={20} aria-valuemax={60_000} aria-valuenow={time} aria-valuetext={`${time}ms`}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return
      event.currentTarget.focus({ preventScroll: true })
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, x: event.clientX, time, value }
      onPick()
    }}
    onPointerMove={event => {
      const start = drag.current
      if (start?.id !== event.pointerId) return
      const offset = Math.round((event.clientX - start.x) / 5) * 5
      if (offset) resize(start.time + offset)
      else onChange(start.value)
    }}
    onPointerUp={event => { if (drag.current?.id === event.pointerId) drag.current = null }}
    onPointerCancel={event => cancel(event.pointerId)}
    onLostPointerCapture={event => cancel(event.pointerId)}
    onKeyDown={event => {
      if (event.key === 'Enter' || event.code === 'KeyR') event.stopPropagation()
      const active = drag.current
      if (active && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancel(active.id)
        if (event.currentTarget.hasPointerCapture(active.id)) event.currentTarget.releasePointerCapture(active.id)
        return
      }
      const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0
      if (active || !step) return
      event.preventDefault()
      event.stopPropagation()
      onPick()
      resize(time + step)
    }} />
}
