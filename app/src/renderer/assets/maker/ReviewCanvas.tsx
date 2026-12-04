import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { BoneOp, FixEdits } from '../../../shared/maker/files'
import type { Point, SideSkeleton } from '../../../shared/maker/projection'
import {
  addedJoint, applyBoneOps, applyJointMoves, fittedPivots, handleBone, joinTarget, jointHandles, jointKeys, jointLines, pixelPoint,
  readJointFit, removableBone, stageScale, type JointFit
} from '../../../shared/maker/review'
import { partLabel } from './helpers'
import { useStageCamera } from './stageCamera'
import { Button } from '../../ui'

interface Props {
  gameId: string
  char: string
  skeleton: SideSkeleton
  version: string | null
  showJoints?: boolean
  editable: boolean
  backdrop: 'dark' | 'light'
  /** Unsent edits to open with (back from another stage tab); used for the review `version` it opened on only. */
  initial?: FixEdits | null
  onChange: (edits: FixEdits | null) => void
}

/**
 * The 관절 view (its cell brush for 부위 went to 부위 고치기 on the parts picture, 2026-11-18). Every mark is in
 * base-picture pixels. The preview never writes the base picture or the agent's JSON. On the 관절 view
 * (2026-11-18) the wheel zooms around the pointer, dragging empty space pans the picture (at any zoom), a joint shows its
 * name under the pointer, and a picked joint can get a new joint or be removed; those go with the moves in the same 다시 요청.
 * The picture sits in a stage of fixed height and is placed by the camera alone (no scrolling), so nothing around it can
 * shift what is under the pointer.
 */
export function ReviewCanvas({ gameId, char, skeleton, version, showJoints = true, editable, backdrop, initial = null, onChange }: Props) {
  const [src, setSrc] = useState<string | null>(null)
  const [fit, setFit] = useState<JointFit | null>(null)
  const [moves, setMoves] = useState<Record<string, Point>>({})
  const [cursor, setCursor] = useState<Point | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [area, setArea] = useState<Point>([640, 340])
  const [ops, setOps] = useState<BoneOp[]>([])
  /** The stage's inner size and its vertical padding, as last measured. */
  const [room, setRoom] = useState({ width: 0, height: 0, padY: 0 })
  /** The joint under the pointer, else the focused one: the one whose name shows. */
  const [hover, setHover] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const drag = useRef<{ key: string; offset: Point } | null>(null)
  const opening = useRef({ version, edits: initial })
  const hintId = useId()
  const [w, h] = skeleton.canvas
  const jointsVisible = showJoints
  // The 관절 stage's height follows the picture, so its scale comes from the width (and the 340px cap) only.
  const scale = stageScale(w, h, [area[0], 340])
  const fitSize: Point = [w * scale, h * scale]
  const { view, zoom, aim, startPan, movePan, endPan } = useStageCamera(stage, fitSize, room, true)
  const shown = scale * zoom
  const zoomPercent = Math.round(shown * 100)
  // The joints with the ones added or removed here (the saved ones are already in `skeleton`).
  const shape = useMemo(() => {
    const after = applyBoneOps(skeleton, ops)
    return typeof after === 'string' ? skeleton : after
  }, [skeleton, ops])

  useEffect(() => {
    if (stage === null) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setArea([width, height])
      setRoom({ width: stage.clientWidth, height: stage.clientHeight, padY: stage.clientHeight - height })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])

  useEffect(() => {
    let alive = true
    setSrc(null)
    setFit(null)
    // The edits it opened with belong to that review only; a new version starts empty.
    const kept = opening.current.version === version && opening.current.edits !== null && 'joints' in opening.current.edits ? opening.current.edits : null
    setMoves(kept?.joints ?? {})
    setSelected(null)
    setCursor(null)
    setOps(kept?.bones ?? [])
    drag.current = null
    Promise.all([
      window.wb.makerImage(gameId, char, '04-touch/base.png'),
      window.wb.makerJson(gameId, char, '05-joints/fit.json')
    ]).then(([url, json]) => {
      if (!alive) return
      setSrc(url)
      setFit(readJointFit(json))
    }, () => { if (alive) setSrc(null) })
    return () => { alive = false }
  }, [gameId, char, version])

  /** Dragging empty space (not a joint) pans the picture at any zoom; a double click fits and centres it again. */
  const onJoint = (target: EventTarget): boolean => target instanceof Element && target.closest('circle') !== null

  const preview = fit === null ? null : applyJointMoves(shape, fit, moves)
  const pivots = preview === null ? {} : fittedPivots(shape, preview)
  const handles = preview === null ? [] : jointHandles(shape, preview)
  const picked = selected === null ? undefined : handles.find((handle) => handle.key === selected)
  const named = handles.find((handle) => handle.key === (hover ?? focused))
  const addition = preview === null || selected === null ? null : addedJoint(shape, preview, selected)
  const removable = selected === null ? null : removableBone(shape, selected)
  // 조각 합치기 (2026-11-18): the selected joint's part joins the part above it; a bone already in another part can be split
  // off again. Joints stay; only how the parts are cut changes.
  const joinBone = selected === null ? null : handleBone(shape, selected)
  const joinSlot = joinBone === null ? undefined : shape.slots.find((slot) => slot.bones.includes(joinBone))
  const splitOff = joinBone !== null && joinSlot !== undefined && joinSlot.bone !== joinBone
  const joinInto = joinBone === null || splitOff ? null : joinTarget(shape, joinBone)
  const partOf = (bone: string): string | null => shape.slots.find((slot) => slot.bones.includes(bone))?.part ?? null
  /** The moves still on a joint, plus where each joint the skeleton did not have sits, so the fit gets them all. */
  const emit = (nextMoves: Record<string, Point>, nextOps: BoneOp[]): void => {
    const after = applyBoneOps(skeleton, nextOps)
    const sk = typeof after === 'string' ? skeleton : after
    const keys = jointKeys(sk)
    const joints = Object.fromEntries(Object.entries(nextMoves).filter(([key]) => keys.includes(key)))
    const before = jointKeys(skeleton)
    if (fit !== null) for (const handle of jointHandles(sk, applyJointMoves(sk, fit, joints))) if (!before.includes(handle.key) && !(handle.key in joints)) joints[handle.key] = handle.point
    if (Object.keys(joints).length === 0 && nextOps.length === 0) onChange(null)
    else onChange(nextOps.length === 0 ? { joints } : { joints, bones: nextOps })
  }
  const move = (name: string, p: Point): void => {
    // A joint left where it would be without this move (a click that jiggled, or dragged back) is not a change, so it
    // cannot hold up 관절 확정.
    const others = Object.fromEntries(Object.entries(moves).filter(([key]) => key !== name))
    const before = fit === null ? undefined : jointHandles(shape, applyJointMoves(shape, fit, others)).find((handle) => handle.key === name)?.point
    const next = before !== undefined && before[0] === p[0] && before[1] === p[1] ? others : { ...moves, [name]: p }
    setSelected(name)
    setCursor(p)
    setMoves(next)
    emit(next, ops)
  }
  const addJoint = (): void => {
    if (addition === null) return
    const { op, at, tip } = addition
    const nextOps = [...ops, op]
    const nextMoves = { ...moves, [op.name]: at, [`${op.name}.tip`]: tip }
    setOps(nextOps)
    setMoves(nextMoves)
    setSelected(`${op.name}.tip`)
    setCursor(tip)
    emit(nextMoves, nextOps)
  }
  const removeJoint = (): void => {
    if (removable === null) return
    // A joint added here and not yet built on just goes; any other is removed in the request.
    const added = ops.findIndex((o) => o.op === 'add' && o.name === removable)
    const builtOn = ops.some((o) => o.op === 'add' && o.parent === removable)
    const nextOps: BoneOp[] = added >= 0 && !builtOn ? ops.filter((_, i) => i !== added) : [...ops, { op: 'remove', name: removable }]
    const nextMoves = Object.fromEntries(Object.entries(moves).filter(([key]) => key !== removable && key !== `${removable}.tip`))
    setOps(nextOps)
    setMoves(nextMoves)
    setSelected(null)
    setCursor(null)
    emit(nextMoves, nextOps)
  }
  const joinPart = (): void => {
    if (joinBone === null || (!splitOff && joinInto === null)) return
    const nextOps: BoneOp[] = [...ops, { op: 'join', name: joinBone, into: splitOff ? null : joinInto }]
    setOps(nextOps)
    emit(moves, nextOps)
  }
  const reset = (): void => {
    setMoves({})
    setOps([])
    setSelected(null)
    setCursor(null)
    onChange(null)
  }
  const arrows: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

  if (src === null || (jointsVisible && fit === null)) return <div className="mk-empty">확인할 그림을 불러올 수 없습니다. 자세히에서 제작 기록을 확인하세요.</div>
  const pickFirst = '그림에서 관절을 먼저 고르세요'
  return (
    <figure className="mk-figure mk-review-canvas">
      {editable && <div className="mk-canvas-tools">
        {jointsVisible && <>
          {/* Hints as tooltips: a caption under the buttons would move the picture while a joint is dragged. */}
          <Button disabled={addition === null} title={addition === null ? pickFirst : undefined} onClick={addJoint}>관절 추가</Button>
          <Button disabled={removable === null} title={removable === null ? (picked?.key.endsWith('.end') ? '손목·발목은 팔다리 뼈를 골라 지우세요' : selected !== null ? '맨 위 관절은 지울 수 없습니다' : pickFirst) : undefined} onClick={removeJoint}>관절 지우기</Button>
          <Button disabled={joinBone === null || (!splitOff && joinInto === null)} onClick={joinPart}
            title={joinBone === null ? (picked?.key.endsWith('.end') ? '손목·발목은 팔다리 뼈를 골라 합치세요' : pickFirst)
              : splitOff ? `${partLabel(joinBone)}을(를) ${partLabel(joinSlot?.part ?? '')}부위에서 떼어 냅니다`
              : joinInto === null ? '위에 합칠 부위가 없습니다' : `${partLabel(partOf(joinBone) ?? joinBone)} 부위를 ${partLabel(joinInto)} 부위에 합칩니다`}>
            {splitOff ? '부위 나누기' : '부위 합치기'}
          </Button>
          <span className="caption mk-part-count">부위 {shape.slots.filter((slot) => slot.part !== null).length}개</span>
        </>}
        <Button disabled={Object.keys(moves).length === 0 && ops.length === 0} onClick={reset}>관절 처음으로</Button>
      </div>}
      <div ref={setStage} className="mk-img-stage" data-backdrop={backdrop} data-pan="true" style={{ height: Math.round(fitSize[1]) + room.padY }}
        onPointerDown={(e) => { if (!onJoint(e.target)) startPan(e) }} onPointerMove={movePan} onPointerUp={() => endPan()} onPointerCancel={() => endPan()}
        onDoubleClick={(e) => { if (!onJoint(e.target)) aim(null) }}>
        <span className="mk-zoom-badge" aria-label={`확대 ${zoomPercent}%`}>{zoomPercent}%</span>
        <svg
          width={w * shown} height={h * shown} viewBox={`0 0 ${w} ${h}`} style={{ '--mk-unzoom': 1 / zoom, position: 'absolute', left: 0, top: 0, margin: 0, transform: `translate(${view.at[0]}px, ${view.at[1]}px)` } as CSSProperties}
          role="group" aria-label={jointsVisible ? '그림 위 관절' : '픽셀 그림 보기'} aria-describedby={hintId}
          onPointerMove={(e) => {
            if (!editable || drag.current === null) return
            const box = e.currentTarget.getBoundingClientRect()
            move(drag.current.key, pixelPoint((e.clientX - box.left) * w / box.width - 0.5 - drag.current.offset[0], (e.clientY - box.top) * h / box.height - 0.5 - drag.current.offset[1], skeleton.canvas))
          }}
          onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
        >
          <image href={src} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
          {jointsVisible && preview && <>
            {/* A dashed bone is cut together with the part above it (joined), a solid one is its own part. */}
            {jointLines(shape, preview, pivots).map((line) => <line key={line.name} data-bone={line.name} data-joined={partOf(line.name) !== line.name} x1={line.from[0] + 0.5} y1={line.from[1] + 0.5} x2={line.to[0] + 0.5} y2={line.to[1] + 0.5}
              stroke="#00d8ee" strokeWidth={0.4 / zoom} strokeDasharray={partOf(line.name) !== line.name ? `${1.2 / zoom} ${0.8 / zoom}` : undefined} pointerEvents="none" />)}
            {handles.map((handle) => {
              const p = handle.point
              return <circle key={handle.key} data-key={handle.key} cx={p[0] + 0.5} cy={p[1] + 0.5} r={1.3 / zoom} fill={selected === handle.key ? '#ffe870' : '#ff65bf'} stroke="#161622" strokeWidth={0.3 / zoom}
                role="button" aria-label={`${partLabel(handle.name)} ${handle.key.endsWith('.tip') ? '끝' : '관절'}`} aria-disabled={!editable} tabIndex={editable ? 0 : undefined}
                onFocus={() => { setSelected(handle.key); setCursor(p); setFocused(handle.key) }}
                onBlur={() => setFocused((key) => (key === handle.key ? null : key))}
                onPointerEnter={() => setHover(handle.key)} onPointerLeave={() => setHover((key) => (key === handle.key ? null : key))}
                onPointerDown={(e) => {
                  if (!editable) return
                  e.preventDefault()
                  const svg = e.currentTarget.ownerSVGElement
                  if (svg === null) return
                  const box = svg.getBoundingClientRect()
                  const at: Point = [(e.clientX - box.left) * w / box.width - 0.5, (e.clientY - box.top) * h / box.height - 0.5]
                  // Handles overlap at small scales: a press takes the one nearest to it, not the one drawn on top.
                  const target = handles.reduce((best, other) => (Math.hypot(other.point[0] - at[0], other.point[1] - at[1]) < Math.hypot(best.point[0] - at[0], best.point[1] - at[1]) ? other : best), handle)
                  const circle = target === handle ? e.currentTarget : svg.querySelector<SVGCircleElement>(`[data-key="${CSS.escape(target.key)}"]`)
                  circle?.focus({ preventScroll: true })
                  svg.setPointerCapture(e.pointerId)
                  drag.current = { key: target.key, offset: [at[0] - target.point[0], at[1] - target.point[1]] }
                  setSelected(target.key)
                  setCursor(target.point)
                }}
                onKeyDown={(e) => {
                  if (editable && (e.key === 'Delete' || e.key === 'Backspace') && removable !== null) { e.preventDefault(); removeJoint(); return }
                  const delta = arrows[e.key]
                  if (!editable || delta === undefined) return
                  e.preventDefault()
                  move(handle.key, pixelPoint(p[0] + delta[0], p[1] + delta[1], skeleton.canvas))
                }} />
            })}
            {named && <text className="mk-joint-name" x={named.point[0] + 0.5 + 6 / shown} y={named.point[1] + 0.5 - 6 / shown}
              fontSize={12 / shown} strokeWidth={3 / shown} pointerEvents="none" aria-hidden="true">
              {partLabel(named.name)}{named.key.endsWith('.tip') ? ' 끝' : ''}{partOf(named.name) !== null && partOf(named.name) !== named.name ? ` · ${partLabel(partOf(named.name) ?? '')} 조각` : ''}
            </text>}
          </>}
        </svg>
      </div>
      <figcaption id={hintId} className="caption">
        {!showJoints ? '확정한 픽셀 그림입니다.' : editable ? '관절을 끌거나 방향키로 옮기세요. 고른 관절에 새 관절을 붙이거나 지울 수 있습니다. 휠로 확대하고 빈 곳을 끌어 움직이며, 두 번 누르면 그림 전체가 보이게 맞춥니다.' : '저장된 관절 위치입니다.'}
        {cursor && jointsVisible && <> <output aria-live="polite">{selected ? `${partLabel(handles.find((handle) => handle.key === selected)?.name ?? selected)} · ` : ''}위치 {cursor[0]}, {cursor[1]}</output></>}
      </figcaption>
    </figure>
  )
}
