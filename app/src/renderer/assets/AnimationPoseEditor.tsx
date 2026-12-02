import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { AnimationPathAttachment } from '../../shared/animation'
import type { AnimationPose, PoseEditorDraft, PosePoint, PosePreview, PoseSession, PoseWeapon } from '../../shared/animationPose'
import { errorText } from '../input'
import { Button, Icon } from '../ui'
import { AnimationPathMarks, usePendingPathMarks, type PendingPathPreview } from './AnimationPath'
import { add, chainLabel, movePoseToGround, poseHandles, rotate, shiftPose, solvePoseGuide, subtract, type PoseHandle } from './animationPoseGeometry'
import './animation-pose.css'

const SETUP: AnimationPose = {}
const MAX_DRAG_RENDER_MS = 100

interface EditorProps {
  gameId: string
  asset: string
  canvas: PosePoint
  frames: number[]
  durationMs: number
  durations?: number[]
  path?: AnimationPathAttachment
  pendingPath?: PendingPathPreview
  initialFrame?: number
  draft: PoseEditorDraft | null
  initialPoses?: Record<number, AnimationPose>
  onDraft: (draft: PoseEditorDraft) => void
  onClose: () => void
}

export function AnimationPoseEditor(props: EditorProps) {
  const { gameId, asset, onClose } = props
  const [width, height] = props.canvas
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [opened, setOpened] = useState<PoseSession | string | null>(null)

  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])

  useEffect(() => {
    const id = crypto.randomUUID()
    let disposed = false
    setOpened(null)
    void window.wb.animationPoseOpen(id, gameId, asset, [width, height]).then((session) => {
      if (!disposed) setOpened(session ?? '등록된 부위 리그가 없어 자세를 편집할 수 없습니다.')
    }).catch((error: unknown) => {
      if (!disposed) setOpened(errorText(error))
    })
    return () => {
      disposed = true
      void window.wb.animationPoseClose(id).catch(() => {})
    }
  }, [asset, gameId, width, height])

  return <dialog ref={dialog} className="pose-dialog" aria-labelledby={title}
    onCancel={(event) => { event.preventDefault(); onClose() }}
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}>
    <header>
      <h2 id={title}>핵심 자세 잡기</h2>
      <Button variant="icon" aria-label="자세 편집 닫기" icon={<Icon name="close" />} onClick={onClose} />
    </header>
    {typeof opened === 'object' && opened
      ? <PoseCuts key={opened.id} session={opened} {...props} />
      : <p role="status" className="caption">{opened ?? '등록된 부위를 불러오는 중입니다.'}</p>}
  </dialog>
}

interface Drag {
  pointer: number
  origin: PosePoint
  at: PosePoint
  handle: PoseHandle
  pose: AnimationPose
  planted?: Record<string, PosePoint>
}

function point(event: PointerEvent<SVGSVGElement>): PosePoint {
  const matrix = event.currentTarget.getScreenCTM()?.inverse()
  const p = matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix) : new DOMPoint()
  const { width, height } = event.currentTarget.viewBox.baseVal
  return [Math.max(0, Math.min(width, p.x)), Math.max(0, Math.min(height, p.y))]
}

function PoseCuts({ session, frames, durationMs, durations, path, pendingPath, initialFrame, draft, initialPoses, onDraft }: EditorProps & { session: PoseSession }) {
  const { rig } = session
  const [width, height] = rig.canvas
  const [frame, setFrame] = useState(initialFrame && frames.includes(initialFrame) ? initialFrame : frames[0])
  const [edits, setEdits] = useState<Record<number, AnimationPose>>({})
  const rigChanged = draft && draft.sha256 !== session.sha256 && Object.keys(draft.poses).length > 0
  const fixed = draft?.sha256 === session.sha256 ? draft.poses : {}
  const [tips, setTips] = useState(session.tips)
  const startingPose = initialPoses?.[frame] ?? SETUP
  const pose = edits[frame] ?? fixed[frame] ?? startingPose
  const locked = Boolean(fixed[frame])
  const handles = useMemo(() => poseHandles(rig), [rig])
  const [selected, setSelected] = useState(handles[0]?.id ?? '')
  const [dragging, setDragging] = useState(false)
  const drag = useRef<Drag | null>(null)
  const [shown, setShown] = useState<{ frame: number; pose: AnimationPose; tips: typeof tips; sequence: number; preview: PosePreview } | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [restart, setRestart] = useState(0)
  const sequence = useRef(0)
  const fast = useRef(false)
  const activeFrame = useRef(frame)
  const [savingTip, setSavingTip] = useState(false)
  const [tipSlot, setTipSlot] = useState(rig.weapons[0]?.slot ?? '')
  const weapon = rig.weapons.find((item) => item.slot === tipSlot)
  const pendingMarks = usePendingPathMarks(pendingPath)
  const pathMarks = pendingPath ? pendingMarks : path
  const pathName = pendingPath?.selection.path.name ?? path?.path.name

  useEffect(() => {
    activeFrame.current = frame
    const gesture = drag.current
    if (dragging && !fast.current) return
    const seq = ++sequence.current
    const started = performance.now()
    let ignored = false
    setError('')
    void window.wb.animationPoseRender(session.id, { frame, sequence: seq, pose }).then((result) => {
      if (result === null && !ignored) throw new Error('자세 편집 세션이 끝났습니다. 창을 닫고 다시 열어 주세요.')
      if (!result || result.sequence !== seq || result.frame !== activeFrame.current) return
      const elapsed = performance.now() - started
      const withinBudget = elapsed < MAX_DRAG_RENDER_MS
      if (!ignored) fast.current = withinBudget
      if (dragging ? !withinBudget || !gesture || gesture !== drag.current : ignored) return
      setShown((old) => old && old.sequence > seq ? old : { frame, pose, tips, sequence: seq, preview: result.preview })
    }).catch((error: unknown) => {
      if (!ignored) {
        fast.current = false
        setError(errorText(error))
      }
    })
    return () => { ignored = true }
  }, [session.id, frame, pose, tips, dragging, restart])

  const preview = shown?.frame === frame ? shown.preview : null
  const isCurrent = shown?.frame === frame && shown.pose === pose && shown.tips === tips &&
    shown.sequence === sequence.current && !error && !dragging
  const guide = useMemo(() => solvePoseGuide(rig, pose), [rig, pose])
  const joints = !dragging && isCurrent && preview ? preview.joints : guide.joints
  const radius = Math.max(width, height) / 44
  const positions = handles.map((handle) => {
    if (handle.kind === 'ik') return { handle, at: pose.ik?.[handle.name] ?? guide.ends[handle.name], pivot: null }
    const joint = joints[handle.name]
    const offset = handle.kind === 'rot' ? rotate([radius * 3.4, 0], joint.angle) : [0, 0] as PosePoint
    return { handle, at: add(joint.at, offset), pivot: handle.kind === 'rot' ? joint.at : null }
  })
  const misses = isCurrent && preview
    ? Object.entries(preview.ends).filter(([, end]) => end.gap > rig.reachTolerance) : []
  const ground = rig.groundY
  const groundWarning = !isCurrent || ground === null || !preview ? ''
    : preview.bottom === null ? '캔버스 안에 보이는 그림이 없습니다.'
    : preview.bottom > ground ? '그림이 바닥을 지납니다. 발이나 몸통을 위로 옮겨 주세요.'
    : pose.air && preview.bottom === ground ? '공중 자세가 바닥에 닿았습니다.'
    : !pose.air && preview.bottom < ground ? '그림이 바닥 위에 떠 있습니다. 공중 자세를 표시하거나 발을 내려 주세요.' : ''
  const groundOffset = !pose.air && isCurrent ? preview?.groundOffset ?? 0 : 0
  const clipped = isCurrent ? preview?.clipped ?? 0 : 0
  const liveTips = rig.weapons.flatMap(({ slot, bone, part, at }) => {
    const tip = tips[slot]
    const pivot = rig.bones.find((item) => item.name === bone)
    if (!tip || !pivot || (Object.hasOwn(pose.attach ?? {}, slot) && pose.attach?.[slot] !== part)) return []
    const joint = joints[bone]
    const location = add(joint.at, rotate(subtract(add(at, tip), pivot.pivot), joint.angle))
    return [{ slot, at: location }]
  })
  const visibleTips = isCurrent && preview ? Object.entries(preview.tips).map(([slot, at]) => ({ slot, at })) : liveTips
  const canMoveWrist = handles.some(({ kind, name }) => kind === 'ik' && chainLabel(name).endsWith('손목'))
  const canTurnWeapon = handles.some(({ kind, name }) => kind === 'rot' && rig.weapons.some(({ bone }) => bone === name))
  const setPose = (next: AnimationPose) => setEdits((old) => ({ ...old, [frame]: next }))

  function start(event: PointerEvent<SVGSVGElement>) {
    if (locked || checking || drag.current || event.button !== 0 || !(event.target instanceof Element)) return
    const id = event.target.closest('[data-pose-handle]')?.getAttribute('data-pose-handle')
    const item = positions.find(({ handle }) => handle.id === id)
    if (!item) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelected(item.handle.id)
    const planted = item.handle.kind === 'move' && ground !== null && !pose.air
      ? Object.fromEntries(positions.filter(({ handle }) => handle.kind === 'ik' && chainLabel(handle.name).endsWith('발목'))
        .map(({ handle, at }) => [handle.name, at]))
      : undefined
    drag.current = { pointer: event.pointerId, origin: point(event), at: item.pivot ?? item.at, handle: item.handle, pose, planted }
    setDragging(true)
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d || d.pointer !== event.pointerId) return
    setPose(shiftPose(d.pose, d.handle, d.at, d.origin, point(event), d.planted))
  }

  function finish(event?: PointerEvent<SVGSVGElement>, cancel = false) {
    const d = drag.current
    if (!d || (event && event.pointerId !== d.pointer)) return
    drag.current = null
    setDragging(false)
    if (cancel || !event) setPose(d.pose)
    else setPose(shiftPose(d.pose, d.handle, d.at, d.origin, point(event), d.planted))
    if (event?.currentTarget.hasPointerCapture(d.pointer)) event.currentTarget.releasePointerCapture(d.pointer)
  }

  function publish(poses: Record<number, AnimationPose>, nextTips = tips) {
    onDraft({ sha256: session.sha256, canvas: rig.canvas, poses, tips: nextTips })
  }

  async function lock() {
    setChecking(true)
    try {
      await window.wb.animationPoseCheck(session.id)
      publish({ ...fixed, [frame]: pose })
    } catch (error) {
      setError(errorText(error))
    } finally {
      setChecking(false)
    }
  }

  function unlock() {
    const remaining = { ...fixed }
    delete remaining[frame]
    setPose(pose)
    publish(remaining)
  }

  function saveTip(slot: string, at: PosePoint) {
    setSavingTip(true)
    return window.wb.animationPoseSaveTip(session.id, slot, at).then((next) => {
      setTips(next)
      publish(fixed, next)
    }).finally(() => setSavingTip(false))
  }

  const ordered = rig.slots.filter((slot) => pose.attach?.[slot] !== null)
    .sort((a, b) => (pose.order?.[a] ?? 0) - (pose.order?.[b] ?? 0))

  return <div className="pose-cuts" onKeyDown={(event) => {
    if (event.key === 'Escape' && drag.current) { event.preventDefault(); event.stopPropagation(); finish(undefined, true) }
  }}>
    <div className="pose-frames" role="group" aria-label="자세를 잡을 프레임">
      {frames.map((cut) => <Button key={cut} variant="segment" pressed={cut === frame} disabled={dragging || checking || savingTip}
        onClick={() => setFrame(cut)}>{cut}번{fixed[cut] ? ' · 고정' : ''}</Button>)}
    </div>
    <div className="pose-layout">
      <div>
        <div className="pose-stage">
          <svg tabIndex={-1} aria-label={`${frame}번 프레임 자세 미리보기`} viewBox={`0 0 ${width} ${height}`}
            onPointerDown={start} onPointerMove={move} onPointerUp={finish}
            onPointerCancel={(event) => finish(event, true)} onLostPointerCapture={(event) => finish(event, true)}>
            {preview && (!dragging || fast.current) && <image width={width} height={height} href={preview.image} />}
            {ground !== null && <line className="pose-ground" x1={0} y1={ground + 1} x2={width} y2={ground + 1} />}
            {pathMarks && <AnimationPathMarks path={pathMarks} frame={frame} />}
            {rig.bones.map((bone) => bone.parent && <line key={bone.name} className="pose-bone"
              x1={joints[bone.parent].at[0]} y1={joints[bone.parent].at[1]} x2={joints[bone.name].at[0]} y2={joints[bone.name].at[1]} />)}
            {Object.entries(rig.chains).map(([name, chain]) => <line key={name} className="pose-bone"
              x1={joints[chain.bones[1]].at[0]} y1={joints[chain.bones[1]].at[1]}
              x2={guide.ends[name][0]} y2={guide.ends[name][1]} />)}
            {visibleTips.map(({ slot, at: [x, y] }) =>
              <circle key={slot} className="pose-tip" cx={x + 0.5} cy={y + 0.5} r={radius * 0.8} />)}
            {misses.map(([name, { at, target }]) => target && <g key={name} className="pose-miss">
              <line x1={at[0]} y1={at[1]} x2={target[0]} y2={target[1]} />
              <circle cx={at[0]} cy={at[1]} r={radius} />
            </g>)}
            {positions.filter(({ handle }) => handle.kind !== 'rot' || handle.id === selected)
              .sort((a, b) => Number(a.handle.id === selected) - Number(b.handle.id === selected)).map(({ handle, at, pivot }) =>
              <g key={handle.id} data-pose-handle={handle.id} className={handle.id === selected ? 'selected' : ''}>
                {pivot && <line className="pose-bone" x1={pivot[0]} y1={pivot[1]} x2={at[0]} y2={at[1]} />}
                <circle className="pose-hit" cx={at[0]} cy={at[1]} r={radius * 2} />
                <circle className="pose-handle" cx={at[0]} cy={at[1]} r={radius} />
              </g>)}
          </svg>
        </div>
        <p className="caption">{durations ? durations.slice(0, frame - 1).reduce((a, b) => a + b, 0) : (frame - 1) * durationMs}ms · {locked ? '고정한 자세' : error ? '미리보기 중단' : isCurrent ? '현재 자세' : '미리보기 갱신 중'}</p>
        {pathMarks && <p className="caption">첨부 경로 · {pathName}</p>}
      </div>
      <div className="pose-tools">
        <label>움직일 부위
          <select className="input" value={selected} onChange={(event) => setSelected(event.target.value)}>
            {handles.map((handle) => <option key={handle.id} value={handle.id}>{handle.label}</option>)}
          </select>
        </label>
        {canTurnWeapon && <p className="caption">{canMoveWrist
          ? '무기 끝을 맞추려면 손목을 먼저 끈 뒤, 목록에서 무기 회전을 골라 손잡이를 돌려 주세요.'
          : '무기 끝을 맞추려면 목록에서 무기 회전을 골라 손잡이를 돌려 주세요.'}</p>}
        {weapon && <div className="pose-weapons">
          {rig.weapons.length > 1 && <label>끝점을 정할 무기
            <select className="input" value={tipSlot} disabled={savingTip} onChange={(event) => setTipSlot(event.target.value)}>
              {rig.weapons.map((item) => <option key={item.slot}>{item.slot}</option>)}
            </select>
          </label>}
          <TipPicker key={weapon.slot} weapon={weapon} at={tips[weapon.slot]} disabled={checking || dragging} onSave={saveTip} />
        </div>}
        {ground !== null && <label className="animation-check">
          <input type="checkbox" checked={pose.air ?? false} disabled={locked || checking || dragging}
            onChange={(event) => setPose({ ...pose, air: event.target.checked })} />공중 자세
        </label>}
        <label>자세 설명 (선택)
          <textarea className="input" rows={2} maxLength={300} value={pose.note ?? ''} disabled={locked || checking || dragging}
            onChange={(event) => setPose({ ...pose, note: event.target.value })} />
        </label>
        <details className="caption">
          <summary>부위 순서와 몸 돌림</summary>
          <p>뒤에서 앞으로 · {ordered.join(' → ')}</p>
          <p>몸 돌림 · {pose.turn ? '표시함' : '표시 없음'}</p>
        </details>
      </div>
    </div>
    <div className="pose-notices" aria-live="polite">
      {rigChanged && <p>등록된 부위가 바뀌었습니다. 새 부위 기준으로 자세를 다시 고정해 주세요.</p>}
      {error && <p>{error} <Button variant="text" onClick={() => setRestart((value) => value + 1)}>미리보기 다시 그리기</Button></p>}
      {clipped > 0 && <p>캔버스 밖에서 {clipped}칸이 잘렸습니다. 자세를 그림 안으로 옮겨 주세요.</p>}
      {groundWarning && <p>{groundWarning}
        {groundOffset !== 0 && <>{' '}<Button variant="text" disabled={locked || checking}
          onClick={() => setPose(movePoseToGround(rig, pose, groundOffset))}>바닥에 붙이기</Button></>}
      </p>}
      {misses.map(([name, end]) => <p key={name}>
        {chainLabel(name)} · 목표에 {end.gap.toFixed(1)}칸 못 미칩니다. 목표를 당기거나 몸통을 옮겨 주세요.
        {' '}<Button variant="text" disabled={locked || checking}
          onClick={() => setPose({ ...pose, ik: { ...pose.ik, [name]: end.at } })}>닿는 곳으로 옮기기</Button>
      </p>)}
    </div>
    <footer>
      <span className="caption">핵심 자세는 2–3컷을 권합니다.</span>
      <Button variant="text" disabled={locked || checking || dragging || pose === startingPose}
        onClick={() => setPose(startingPose)}>처음 자세로 되돌리기</Button>
      {locked ? <Button disabled={savingTip} onClick={unlock}>고정 풀기</Button>
        : <Button variant="primary" disabled={!isCurrent || checking || savingTip || clipped > 0 || !!groundWarning || misses.length > 0}
          onClick={() => void lock()}>이 자세 고정</Button>}
    </footer>
  </div>
}

function TipPicker({ weapon, at, disabled, onSave }: {
  weapon: PoseWeapon
  at?: PosePoint
  disabled: boolean
  onSave: (slot: string, at: PosePoint) => Promise<void>
}) {
  const [picking, setPicking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [width, height] = weapon.size
  function pick(event: PointerEvent<SVGSVGElement>) {
    if (disabled || saving || event.button !== 0) return
    const [x, y] = point(event)
    const tip: PosePoint = [Math.min(width - 1, Math.floor(x)), Math.min(height - 1, Math.floor(y))]
    setSaving(true)
    setError('')
    void onSave(weapon.slot, tip).then(() => setPicking(false)).catch((error: unknown) => {
      setError(errorText(error))
    }).finally(() => setSaving(false))
  }
  return <div className="pose-tip-picker">
    <Button variant="text" disabled={disabled || saving} onClick={() => { setPicking(!picking); setError('') }} aria-expanded={picking}>
      {at ? `무기 끝점 · ${at.join(', ')}` : '무기 끝점 정하기'}
    </Button>
    {picking && <>
      <p className="caption">등록된 무기 그림에서 끝에 해당하는 색 칸을 찍어 주세요.</p>
      <svg viewBox={`0 0 ${width} ${height}`} aria-label="무기 끝점을 찍을 그림" onPointerDown={pick}>
        <image width={width} height={height} href={weapon.image} />
        {at && <circle className="pose-tip" cx={at[0] + 0.5} cy={at[1] + 0.5} r={0.6} />}
      </svg>
      {error && <p role="alert">{error}</p>}
    </>}
  </div>
}
