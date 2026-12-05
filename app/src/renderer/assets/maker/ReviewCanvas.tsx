import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import type { BoneOp, FixEdits } from '../../../shared/maker/files'
import type { Point, SideSkeleton } from '../../../shared/maker/projection'
import {
  addedJoint, applyBoneOps, applyJointMoves, fittedPivots, handleBone, joinTarget, jointHandles, jointKeys, jointLines, pixelPoint,
  readJointFit, removableBone, stageScale, type JointFit
} from '../../../shared/maker/review'
import { partLabel } from './helpers'
import { useStageCamera } from './stageCamera'
import { Button } from '../../ui'
import { StageMark, StageTag, StageToolbar } from '../../ui/StageOverlay'
import type { JointWarning } from './jointWarnings'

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
  warnings: readonly JointWarning[]
  warningHover: string | null
  warningPick: { id: string } | null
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
export function ReviewCanvas({ gameId, char, skeleton, version, showJoints = true, editable, backdrop, initial = null, warnings, warningHover, warningPick, onChange }: Props) {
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
  const drag = useRef<{
    key: string; offset: Point; pointerId: number; svg: SVGSVGElement
    moves: Record<string, Point>; selected: string | null; cursor: Point | null; focusedElement: Element | null
  } | null>(null)
  const handledWarning = useRef<Props['warningPick']>(null)
  const opening = useRef({ version, edits: initial })
  const hintId = useId()
  const [w, h] = skeleton.canvas
  const jointsVisible = showJoints
  // The 관절 stage's height follows the picture, so its scale comes from the width (and the 340px cap) only.
  const scale = stageScale(w, h, [area[0], 340])
  const fitSize: Point = [w * scale, h * scale]
  const { view, zoom, aim, startPan, movePan, endPan, cancelPan } = useStageCamera(stage, fitSize, room, true)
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
  const named = handles.find((handle) => handle.key === (hover ?? focused ?? selected))
  const warningsAt = new Map<string, { id: string; label: string; evidence: string }[]>()
  if (jointsVisible && preview) {
    const handlesByKey = new Map(handles.map((handle) => [handle.key, handle]))
    for (const warning of warnings) for (const { keys, evidence } of warning.findings) {
      for (const key of keys) {
        const point = key.endsWith('.end') ? preview.ends[key.slice(0, -4)] ?? shape.ik[key.slice(0, -4)]?.end : pivots[key]
        const handle = handlesByKey.get(key) ?? (point && handles.find(({ point: p }) => p[0] === point[0] && p[1] === point[1]))
        if (!handle) continue
        const entries = warningsAt.get(handle.key) ?? []
        if (!entries.some((entry) => entry.id === warning.id && entry.evidence === evidence)) {
          warningsAt.set(handle.key, [...entries, { id: warning.id, label: warning.label, evidence }])
        }
      }
    }
  }
  const warned = handles.find((handle) => warningsAt.get(handle.key)?.some((entry) => entry.id === warningPick?.id))
  const warnedKey = warned?.key
  const warnedPoint = warned?.point
  const pointBox = (point: Point) => ({
    x: view.at[0] + (point[0] + 0.5) * shown - 6, y: view.at[1] + (point[1] + 0.5) * shown - 6, width: 12, height: 12
  })
  const withinStage = (box: ReturnType<typeof pointBox>) =>
    box.x + box.width > 0 && box.x < room.width && box.y + box.height > 0 && box.y < room.height
  const pickedBox = picked && pointBox(picked.point)

  useEffect(() => {
    if (warningPick === null || warningPick === handledWarning.current || !warnedKey || !warnedPoint || !room.width || !room.height) return
    handledWarning.current = warningPick
    setSelected(warnedKey)
    setCursor(warnedPoint)
    const [x, y] = warnedPoint.map((coordinate) => (coordinate + 0.5) * shown)
    const atX = view.at[0] + x
    const atY = view.at[1] + y
    if (atX < 0 || atX > room.width || atY < 0 || atY > room.height) aim({ zoom, at: [room.width / 2 - x, room.height / 2 - y] })
  }, [warningPick, warnedKey, warnedPoint, room.width, room.height, view.at, shown, aim, zoom])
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
  const cancelDrag = (e?: PointerEvent<SVGSVGElement>): boolean => {
    const before = drag.current
    if (!before || (e && before.pointerId !== e.pointerId)) return false
    drag.current = null
    const previousFocus = before.focusedElement
    if (previousFocus instanceof HTMLElement || previousFocus instanceof SVGElement) previousFocus.focus({ preventScroll: true })
    const active = before.svg.ownerDocument.activeElement
    if (active instanceof SVGElement && active !== previousFocus && before.svg.contains(active)) active.blur()
    setMoves(before.moves)
    setSelected(before.selected)
    setCursor(before.cursor)
    emit(before.moves, ops)
    if (before.svg.hasPointerCapture(before.pointerId)) before.svg.releasePointerCapture(before.pointerId)
    return true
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
  const removeJoint = (bone: string | null): void => {
    if (bone === null) return
    // A joint added here and not yet built on just goes; any other is removed in the request.
    const added = ops.findIndex((o) => o.op === 'add' && o.name === bone)
    const builtOn = ops.some((o) => o.op === 'add' && o.parent === bone)
    const nextOps: BoneOp[] = added >= 0 && !builtOn ? ops.filter((_, i) => i !== added) : [...ops, { op: 'remove', name: bone }]
    const nextMoves = Object.fromEntries(Object.entries(moves).filter(([key]) => key !== bone && key !== `${bone}.tip`))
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
  const addReason = addition === null ? '여기에 관절을 더할 수 없습니다' : undefined
  const removeReason = removable !== null ? undefined : picked?.key.endsWith('.end') ? '손목·발목은 팔다리 뼈를 골라 지우세요' : '맨 위 관절은 지울 수 없습니다'
  const joinDisabled = joinBone === null || (!splitOff && joinInto === null)
  const joinReason = joinBone === null ? '손목·발목은 팔다리 뼈를 골라 합치세요'
    : splitOff && joinSlot ? `${partLabel(joinBone)}을(를) ${partLabel(joinSlot.part ?? '')} 부위에서 떼어 냅니다`
    : joinInto === null ? '위에 합칠 부위가 없습니다' : `${partLabel(partOf(joinBone) ?? joinBone)} 부위를 ${partLabel(joinInto)} 부위에 합칩니다`
  const status = !jointsVisible ? '확정한 픽셀 그림입니다.' : !editable ? '저장된 관절 위치입니다.'
    : picked ? [removeReason, joinDisabled ? joinReason : undefined, addReason].filter(Boolean).join(' · ')
    : '관절을 고른 뒤 끌거나 방향키로 옮기세요. 휠로 확대하고 빈 곳을 끌어 움직일 수 있습니다. 빈 곳을 두 번 누르면 그림 전체가 보입니다.'
  const position = cursor && picked && jointsVisible ? `${partLabel(picked.name)} · 위치 ${cursor[0]}, ${cursor[1]}` : null
  return (
    <figure className="mk-figure mk-review-canvas">
      {editable && <div className="mk-canvas-tools">
        <Button disabled={Object.keys(moves).length === 0 && ops.length === 0} onClick={reset}>관절 처음으로</Button>
        <span className="caption mk-part-count">부위 {shape.slots.filter((slot) => slot.part !== null).length}개</span>
      </div>}
      <div ref={setStage} className="mk-img-stage" data-backdrop={backdrop} data-pan="true" style={{ height: Math.round(fitSize[1]) + room.padY }}
        tabIndex={0} aria-label={jointsVisible ? '관절 맞추기' : '픽셀 그림'}
        onPointerDown={(e) => {
          if (onJoint(e.target) || !e.isPrimary || e.button !== 0) return
          e.currentTarget.focus({ preventScroll: true })
          startPan(e)
        }} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={cancelPan} onLostPointerCapture={cancelPan}
        onKeyDown={(e) => { if (e.key === 'Escape' && (cancelDrag() || cancelPan())) e.stopPropagation() }}
        onDoubleClick={(e) => { if (!onJoint(e.target)) aim(null) }}>
        <span className="mk-zoom-badge" aria-label={`확대 ${zoomPercent}%`}>{zoomPercent}%</span>
        <svg
          width={w * shown} height={h * shown} viewBox={`0 0 ${w} ${h}`} style={{ '--mk-unzoom': 1 / zoom, position: 'absolute', left: 0, top: 0, margin: 0, transform: `translate(${view.at[0]}px, ${view.at[1]}px)` } as CSSProperties}
          role="group" aria-label={jointsVisible ? '그림 위 관절' : '픽셀 그림 보기'} aria-describedby={hintId}
          onPointerMove={(e) => {
            if (!editable || drag.current?.pointerId !== e.pointerId) return
            const box = e.currentTarget.getBoundingClientRect()
            move(drag.current.key, pixelPoint((e.clientX - box.left) * w / box.width - 0.5 - drag.current.offset[0], (e.clientY - box.top) * h / box.height - 0.5 - drag.current.offset[1], skeleton.canvas))
          }}
          onPointerUp={(e) => { if (drag.current?.pointerId === e.pointerId) drag.current = null }}
          onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
        >
          <image href={src} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
          {jointsVisible && preview && <>
            {jointLines(shape, preview, pivots).map((line) => <line key={line.name} data-bone={line.name} x1={line.from[0] + 0.5} y1={line.from[1] + 0.5} x2={line.to[0] + 0.5} y2={line.to[1] + 0.5}
              stroke="#00d8ee" strokeWidth={0.4 / zoom} pointerEvents="none" />)}
            {handles.map((handle) => {
              const p = handle.point
              return <circle key={handle.key} data-key={handle.key} cx={p[0] + 0.5} cy={p[1] + 0.5} r={1.3 / zoom} fill={selected === handle.key ? '#ffe870' : '#ff65bf'} stroke="#161622" strokeWidth={0.3 / zoom}
                role="button" aria-label={`${partLabel(handle.name)} ${handle.key.endsWith('.tip') ? '끝' : '관절'}`} aria-disabled={!editable} tabIndex={editable ? 0 : undefined}
                onFocus={() => { setSelected(handle.key); setCursor(p); setFocused(handle.key) }}
                onBlur={() => setFocused((key) => (key === handle.key ? null : key))}
                onPointerEnter={() => setHover(handle.key)} onPointerLeave={() => setHover((key) => (key === handle.key ? null : key))}
                onPointerDown={(e) => {
                  if (!editable || !e.isPrimary || e.button !== 0 || drag.current) return
                  e.preventDefault()
                  const svg = e.currentTarget.ownerSVGElement
                  if (svg === null) return
                  const box = svg.getBoundingClientRect()
                  const at: Point = [(e.clientX - box.left) * w / box.width - 0.5, (e.clientY - box.top) * h / box.height - 0.5]
                  // Handles overlap at small scales: a press takes the one nearest to it, not the one drawn on top.
                  const target = handles.reduce((best, other) => (Math.hypot(other.point[0] - at[0], other.point[1] - at[1]) < Math.hypot(best.point[0] - at[0], best.point[1] - at[1]) ? other : best), handle)
                  const circle = target === handle ? e.currentTarget : svg.querySelector<SVGCircleElement>(`[data-key="${CSS.escape(target.key)}"]`)
                  drag.current = {
                    key: target.key, offset: [at[0] - target.point[0], at[1] - target.point[1]], pointerId: e.pointerId,
                    svg, moves, selected, cursor, focusedElement: svg.ownerDocument.activeElement
                  }
                  circle?.focus({ preventScroll: true })
                  svg.setPointerCapture(e.pointerId)
                  setSelected(target.key)
                  setCursor(target.point)
                }}
                onKeyDown={(e) => {
                  if (!editable || drag.current) return
                  if (e.key === 'Delete' || e.key === 'Backspace') {
                    const bone = removableBone(shape, handle.key)
                    if (bone === null) return
                    e.preventDefault()
                    removeJoint(bone)
                    return
                  }
                  const delta = arrows[e.key]
                  if (delta === undefined) return
                  e.preventDefault()
                  move(handle.key, pixelPoint(p[0] + delta[0], p[1] + delta[1], skeleton.canvas))
                }} />
            })}
          </>}
        </svg>
        {jointsVisible && handles.filter((handle) => warningsAt.has(handle.key) || handle === named || handle === picked).map((handle) => {
          const box = pointBox(handle.point)
          if (!withinStage(box)) return null
          const warnings = warningsAt.get(handle.key) ?? []
          const highlighted = warnings.some((warning) => warning.id === warningHover)
          const showEvidence = handle === named || handle === picked
          const tagBox = handle === picked && editable
            ? { ...box, y: box.y >= 64 ? box.y - 38 : box.y + 42 }
            : box
          const part = partOf(handle.name)
          const name = partLabel(handle.name) + (handle.key.endsWith('.tip') ? ' 끝' : '')
          const warningLabels = [...new Set(warnings.map((warning) => warning.label))]
          return <div key={handle.key} className="mk-joint-overlays" data-raised={showEvidence || undefined}>
            {(showEvidence || highlighted) && <StageMark box={box} selected={handle === picked} />}
            <StageTag bounds={room} box={tagBox}>
              <span className="mk-joint-tag-text">
                {name}
                {part && part !== handle.name && ` · ${partLabel(part)} 부위`}
                {warningLabels.length > 0 && ` · ${warningLabels.join(' · ')} 주의`}
                {showEvidence && warnings.map(({ evidence }) => evidence).filter((value, i, entries) => entries.indexOf(value) === i).map((evidence) =>
                  <span className="mk-joint-evidence" key={evidence}>{evidence}</span>)}
              </span>
            </StageTag>
          </div>
        })}
        {editable && pickedBox && withinStage(pickedBox) && <StageToolbar bounds={room} box={pickedBox} label="고른 관절 편집" actions={[
          { label: '관절 추가', onClick: addJoint, primary: true, disabled: addition === null, title: addReason },
          { label: '관절 지우기', onClick: () => removeJoint(removable), disabled: removable === null, title: removeReason },
          { label: splitOff ? '부위 나누기' : '부위 합치기', onClick: joinPart, disabled: joinDisabled, title: joinReason }
        ]} />}
      </div>
      <figcaption id={hintId} className="caption mk-lines-1" title={[status, position].filter(Boolean).join(' · ')}>
        {status}{status && position && ' · '}{position && <output aria-live="polite">{position}</output>}
      </figcaption>
    </figure>
  )
}
