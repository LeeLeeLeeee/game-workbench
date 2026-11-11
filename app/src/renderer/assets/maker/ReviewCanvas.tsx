import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import type { FixEdits } from '../../../shared/maker/files'
import type { Point, SideSkeleton } from '../../../shared/maker/projection'
import { applyJointMoves, fittedPivots, jointHandles, jointLines, pixelAt, pixelPoint, readJointFit, stageScale, strokeCells, type JointFit } from '../../../shared/maker/review'
import { partLabel } from './helpers'
import { Button } from '../../ui'

interface Props {
  gameId: string
  char: string
  skeleton: SideSkeleton
  version: string | null
  mode: 'joints' | 'cells'
  showJoints?: boolean
  part: string
  seedCells?: Point[]
  editable: boolean
  backdrop: 'dark' | 'light'
  onChange: (edits: FixEdits | null) => void
}

/** Every mark is in base-picture pixels. The preview never writes the base picture or the agent's JSON. */
export function ReviewCanvas({ gameId, char, skeleton, version, mode, showJoints = true, part, seedCells, editable, backdrop, onChange }: Props) {
  const [src, setSrc] = useState<string | null>(null)
  const [fit, setFit] = useState<JointFit | null>(null)
  const [moves, setMoves] = useState<Record<string, Point>>({})
  const [cells, setCells] = useState<Point[]>([])
  const [cursor, setCursor] = useState<Point | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [erasing, setErasing] = useState(false)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [area, setArea] = useState<Point>([640, 340])
  const drag = useRef<{ key: string; offset: Point } | { last: Point; erase: boolean } | null>(null)
  const markedCells = useRef(new Map<string, Point>())
  const alpha = useRef<Uint8ClampedArray | null>(null)
  const hintId = useId()
  const [w, h] = skeleton.canvas
  const jointsVisible = mode === 'joints' && showJoints
  const scale = stageScale(w, h, area)

  useEffect(() => {
    if (stage === null) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setArea([width, height])
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])

  useEffect(() => {
    let alive = true
    setSrc(null)
    setFit(null)
    setMoves({})
    setCells([])
    setSelected(null)
    setCursor(null)
    drag.current = null
    markedCells.current.clear()
    alpha.current = null
    Promise.all([
      window.wb.makerImage(gameId, char, '04-touch/base.png'),
      mode === 'joints' ? window.wb.makerJson(gameId, char, '05-joints/fit.json') : Promise.resolve(null)
    ]).then(([url, json]) => {
      if (!alive) return
      if (mode !== 'cells') setSrc(url)
      setFit(readJointFit(json))
      if (url === null || mode !== 'cells') return
      const bitmap = new Image()
      bitmap.onload = () => {
        if (!alive) return
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (ctx === null) return
        ctx.drawImage(bitmap, 0, 0)
        alpha.current = ctx.getImageData(0, 0, w, h).data
        const initial = (seedCells ?? []).filter(([x, y]) => x >= 0 && y >= 0 && x < w && y < h && alpha.current !== null && alpha.current[(y * w + x) * 4 + 3] > 0)
        markedCells.current = new Map(initial.map((p) => [p.join(','), p]))
        setCells(initial)
        setSrc(url)
      }
      bitmap.src = url
    }, () => { if (alive) setSrc(null) })
    return () => { alive = false }
  }, [gameId, char, version, mode, w, h, seedCells])

  const preview = fit === null ? null : applyJointMoves(skeleton, fit, moves)
  const pivots = preview === null ? {} : fittedPivots(skeleton, preview)
  const handles = preview === null ? [] : jointHandles(skeleton, preview)
  const move = (name: string, p: Point): void => {
    const next = { ...moves, [name]: p }
    setSelected(name)
    setCursor(p)
    setMoves(next)
    onChange({ joints: next })
  }
  const paint = (from: Point, to: Point, erase = erasing): void => {
    const marked = markedCells.current
    for (const p of strokeCells(from, to)) {
      if (alpha.current === null || alpha.current[(p[1] * w + p[0]) * 4 + 3] === 0) continue
      if (erase) marked.delete(p.join(','))
      else marked.set(p.join(','), p)
    }
    const next = [...marked.values()]
    setCells(next)
    setCursor(to)
    onChange(next.length === 0 ? null : { cells: next, part })
  }
  const location = (e: PointerEvent<SVGSVGElement>): Point => {
    return pixelAt(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), skeleton.canvas)
  }
  const reset = (): void => {
    setMoves({})
    setCells([])
    setSelected(null)
    setCursor(null)
    markedCells.current.clear()
    onChange(null)
  }
  const arrows: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

  if (src === null || (jointsVisible && fit === null)) return <div className="mk-empty">확인할 그림을 불러올 수 없습니다. 자세히에서 제작 기록을 확인하세요.</div>
  return (
    <figure className="mk-figure mk-review-canvas">
      {editable && <div className="mk-canvas-tools">
        {mode === 'cells' && <Button variant="segment" pressed={erasing} onClick={() => setErasing(!erasing)}>지우개</Button>}
        <Button disabled={mode === 'cells' ? cells.length === 0 : Object.keys(moves).length === 0} onClick={reset}>{mode === 'cells' ? '모두 지우기' : '관절 되돌리기'}</Button>
      </div>}
      <div ref={setStage} className="mk-img-stage" data-backdrop={backdrop}>
        <svg
          width={w * scale} height={h * scale} viewBox={`0 0 ${w} ${h}`}
          role={mode === 'cells' ? 'application' : 'group'} aria-label={mode === 'cells' ? '부위 칸 칠하기' : jointsVisible ? '그림 위 관절' : '픽셀 그림 보기'}
          aria-describedby={hintId} tabIndex={mode === 'cells' && editable ? 0 : undefined}
          onPointerDown={(e) => {
            if (!editable || mode !== 'cells') return
            e.currentTarget.setPointerCapture(e.pointerId)
            const p = location(e)
            const erase = erasing || e.shiftKey
            drag.current = { last: p, erase }
            paint(p, p, erase)
          }}
          onPointerMove={(e) => {
            if (!editable || drag.current === null) return
            if ('key' in drag.current) {
              const box = e.currentTarget.getBoundingClientRect()
              move(drag.current.key, pixelPoint((e.clientX - box.left) * w / box.width - 0.5 - drag.current.offset[0], (e.clientY - box.top) * h / box.height - 0.5 - drag.current.offset[1], skeleton.canvas))
              return
            }
            const p = location(e)
            paint(drag.current.last, p, drag.current.erase)
            drag.current.last = p
          }}
          onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
          onKeyDown={(e) => {
            if (!editable || mode !== 'cells') return
            const delta = arrows[e.key]
            const p = cursor ?? [0, 0]
            if (delta !== undefined) { e.preventDefault(); setCursor(pixelPoint(p[0] + delta[0], p[1] + delta[1], skeleton.canvas)); return }
            if (e.key !== ' ' && e.key !== 'Enter') return
            e.preventDefault()
            paint(p, p, erasing || e.shiftKey)
          }}
        >
          <image href={src} width={w} height={h} style={{ imageRendering: 'pixelated' }} />
          {jointsVisible && preview && <>
            {jointLines(skeleton, preview, pivots).map((line) => <line key={line.name} data-bone={line.name} x1={line.from[0] + 0.5} y1={line.from[1] + 0.5} x2={line.to[0] + 0.5} y2={line.to[1] + 0.5} stroke="#00d8ee" strokeWidth={0.4} pointerEvents="none" />)}
            {handles.map((handle) => {
              const p = handle.point
              return <circle key={handle.key} data-key={handle.key} cx={p[0] + 0.5} cy={p[1] + 0.5} r={1.3} fill={selected === handle.key ? '#ffe870' : '#ff65bf'} stroke="#161622" strokeWidth={0.3}
                role="button" aria-label={`${partLabel(handle.name)} ${handle.key.endsWith('.tip') ? '끝' : '관절'}`} aria-disabled={!editable} tabIndex={editable ? 0 : undefined}
                onFocus={() => { setSelected(handle.key); setCursor(p) }}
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
                  const delta = arrows[e.key]
                  if (!editable || delta === undefined) return
                  e.preventDefault()
                  move(handle.key, pixelPoint(p[0] + delta[0], p[1] + delta[1], skeleton.canvas))
                }} />
            })}
          </>}
          {mode === 'cells' && <>
            {cells.map(([x, y]) => <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill="#ff65bf" fillOpacity={0.65} pointerEvents="none" />)}
            {cursor && <rect x={cursor[0]} y={cursor[1]} width={1} height={1} fill="none" stroke="#ffe870" strokeWidth={0.2} pointerEvents="none" />}
          </>}
        </svg>
      </div>
      <figcaption id={hintId} className="caption">
        {mode === 'joints' && !showJoints ? '확정한 픽셀 그림입니다.' : editable ? mode === 'joints' ? '관절을 끌거나 방향키로 옮기세요.' : '칸을 끌어서 칠하세요. 방향키와 Enter로도 칠할 수 있습니다.' : '저장된 관절 위치입니다.'}
        {cursor && (mode === 'cells' || jointsVisible) && <> <output aria-live="polite">{selected && mode === 'joints' ? `${partLabel(handles.find((handle) => handle.key === selected)?.name ?? selected)} · ` : ''}위치 {cursor[0]}, {cursor[1]}{mode === 'cells' ? ` · ${cells.length}칸` : ''}</output></>}
      </figcaption>
    </figure>
  )
}
