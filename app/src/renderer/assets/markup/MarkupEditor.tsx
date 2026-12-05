import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { MarkupMark, MarkupPicture, MarkupPoint } from '../../../shared/markup'
import { MAX_MARKUP_BRUSH_SIZE, validMarkupMarks } from '../../../shared/markup'
import type { StageAction, StageBox } from '../../ui/StageOverlay'
import './markup.css'

interface MarkupEditorProps {
  picture: MarkupPicture
  marks: MarkupMark[]
  onChange: (marks: MarkupMark[]) => void
  disabled?: boolean
  limit?: number
  screenBrush?: boolean
  sendFromReview?: boolean
  stage?: { box: StageBox; render: (parts: MarkupStageParts) => ReactNode }
}

export interface MarkupStageParts {
  drawing: ReactNode
  tools: StageAction[]
  notes: ReactNode
}

type MarkGeometry = Pick<MarkupMark, 'tool' | 'points' | 'brushSize'>

const pointList = (points: MarkupPoint[], offset = 0) => points.map(({ x, y }) => `${x + offset},${y + offset}`).join(' ')

function MarkShape({ mark, number, fontSize }: { mark: MarkupMark; number?: number; fontSize?: number }) {
  if (!mark.points.length) return null
  const { x, y } = mark.points[0]
  const brushSize = mark.brushSize ?? 1
  const radius = (brushSize - 1) / 2
  return <g className="markup-shape" data-mark-tone={number === undefined ? undefined : (number - 1) % 4}>
    {mark.tool === 'lasso'
      ? <polygon points={pointList(mark.points)} vectorEffect="non-scaling-stroke" />
      : mark.points.length === 1
        ? <rect x={x - radius} y={y - radius} width={brushSize} height={brushSize} stroke="none" />
        : <polyline points={pointList(mark.points, 0.5)} style={{ strokeWidth: brushSize }} />}
    {number !== undefined && <text x={x} y={y} dy="0.9em" fontSize={fontSize}>{number}</text>}
  </g>
}

function fittedWidth(picture: MarkupPicture, zoom: number): string {
  return `min(${zoom}%, ${48 * picture.width / picture.height * zoom / 100}vh)`
}

function MarkupZoom({ zoom, onChange }: { zoom: number; onChange: (zoom: number) => void }) {
  return <label>확대 <select value={zoom} onChange={event => onChange(Number(event.target.value))}>
    <option value={100}>100%</option><option value={200}>200%</option><option value={400}>400%</option>
  </select></label>
}

function MarkupCanvas({ picture, marks, zoom = 100, label = '표시한 원본', highlight }: {
  picture: MarkupPicture; marks: MarkupMark[]; zoom?: number; label?: string; highlight?: string
}) {
  return <svg className="markup-canvas" role="img" aria-label={label}
    viewBox={`0 0 ${picture.width} ${picture.height}`} style={{ width: fittedWidth(picture, zoom) }}>
    <image href={picture.src} width={picture.width} height={picture.height} />
    {highlight && <image href={highlight} width={picture.width} height={picture.height} />}
    {marks.map((mark, i) => <MarkShape key={i} mark={mark} number={i + 1} fontSize={picture.width / 36} />)}
  </svg>
}

export function MarkupComparisonPictures({ original, result, marks, overlay, highlight, resultLabel }: {
  original: MarkupPicture; result: MarkupPicture; marks: MarkupMark[]; overlay: boolean; highlight?: string; resultLabel: string
}) {
  const [zoom, setZoom] = useState(100)
  return <>
    <div className="markup-tools"><MarkupZoom zoom={zoom} onChange={setZoom} /></div>
    <div className="markup-compare">
      <figure>
        <div className="markup-scroll" tabIndex={0} aria-label="보낸 원본 스크롤">
          <MarkupCanvas picture={original} marks={marks} zoom={zoom} label="보낸 표시가 있는 원본" />
        </div>
        <figcaption>보낸 원본</figcaption>
      </figure>
      <figure>
        <div className="markup-scroll" tabIndex={0} aria-label="새 결과 스크롤">
          <MarkupCanvas picture={result} marks={overlay ? marks : []} zoom={zoom} label={resultLabel} highlight={highlight} />
        </div>
        <figcaption>새 결과</figcaption>
      </figure>
    </div>
  </>
}

export function MarkupEditor({ picture, marks, onChange, disabled = false, limit = 16, screenBrush = false, sendFromReview = false, stage }: MarkupEditorProps) {
  const [tool, setTool] = useState<MarkupMark['tool']>('lasso')
  const [zoom, setZoom] = useState(100)
  const [active, setActive] = useState<number | null>(null)
  const [stroke, setStroke] = useState<MarkGeometry | null>(null)
  const [history, setHistory] = useState<{ index: number; previous?: MarkGeometry }[]>([])
  const drawing = useRef<(MarkGeometry & { id: number }) | null>(null)
  const replacing = active !== null && active < marks.length
  const canDraw = !disabled && (replacing || marks.length < limit)

  function position(evt: PointerEvent<SVGSVGElement>, matrix = evt.currentTarget.getScreenCTM()): MarkupPoint | null {
    if (!matrix) return null
    const local = new DOMPoint(evt.clientX, evt.clientY).matrixTransform(matrix.inverse())
    const edge = tool === 'lasso' ? 0 : 1
    return {
      x: Math.max(0, Math.min(picture.width - edge, Math.floor(local.x))),
      y: Math.max(0, Math.min(picture.height - edge, Math.floor(local.y)))
    }
  }

  function pointsAt(evt: PointerEvent<SVGSVGElement>) {
    const pending = drawing.current
    if (!pending || pending.id !== evt.pointerId) return null
    const point = position(evt)
    const last = pending.points.at(-1)
    if (point && pending.points.length < 8192 && (point.x !== last?.x || point.y !== last?.y)) pending.points.push(point)
    return { tool: pending.tool, brushSize: pending.brushSize, points: pending.points.slice() }
  }

  function begin(evt: PointerEvent<SVGSVGElement>) {
    if (!canDraw || drawing.current || evt.button !== 0) return
    const matrix = evt.currentTarget.getScreenCTM()
    const point = position(evt, matrix)
    if (!point || !matrix) return
    const scale = Math.hypot(matrix.a, matrix.b)
    const brushSize = screenBrush && tool === 'brush'
      ? Math.min(MAX_MARKUP_BRUSH_SIZE, 2 * Math.round(4 / scale) + 1)
      : undefined
    const geometry = { tool, brushSize, points: [point] }
    drawing.current = { id: evt.pointerId, ...geometry }
    evt.currentTarget.focus({ preventScroll: true })
    evt.currentTarget.setPointerCapture(evt.pointerId)
    setStroke(geometry)
  }

  function finish(evt: PointerEvent<SVGSVGElement>) {
    const geometry = pointsAt(evt)
    if (!geometry) return
    drawing.current = null
    setStroke(null)
    if (!canDraw || geometry.points.length < (geometry.tool === 'brush' ? 1 : 3)) return
    if (replacing) {
      const { tool, points, brushSize } = marks[active]
      setHistory(entries => [...entries, { index: active, previous: { tool, points, brushSize } }])
      onChange(marks.map((mark, i) => i === active ? { ...mark, ...geometry } : mark))
      setActive(null)
    } else {
      setHistory(entries => [...entries, { index: marks.length }])
      onChange([...marks, { ...geometry, text: '' }])
    }
  }

  function cancelStroke(id: number) {
    if (drawing.current?.id !== id) return false
    drawing.current = null
    setStroke(null)
    return true
  }

  function remove(index: number) {
    setHistory([])
    setActive(null)
    onChange(marks.filter((_mark, i) => i !== index))
  }

  function undo() {
    const last = history.at(-1)
    if (!last) return
    setHistory(history.slice(0, -1))
    setActive(null)
    onChange(last.previous
      ? marks.map((mark, i) => i === last.index ? { ...mark, ...last.previous } : mark)
      : marks.filter((_mark, i) => i !== last.index))
  }

  const tools: StageAction[] = [
    { label: '올가미', disabled, pressed: tool === 'lasso', onClick: () => setTool('lasso') },
    { label: screenBrush ? '붓' : '1칸 붓', disabled, pressed: tool === 'brush', onClick: () => setTool('brush') },
    { label: '마지막 표시 취소', disabled: disabled || !history.length, onClick: undo },
  ]
  const drawingLayer = <svg className={stage ? 'markup-canvas markup-editable markup-stage-drawing' : 'markup-canvas markup-editable'}
    aria-label="고칠 곳을 그릴 그림" tabIndex={-1} viewBox={`0 0 ${picture.width} ${picture.height}`}
    preserveAspectRatio={stage ? 'none' : undefined}
    style={stage ? { left: stage.box.x, top: stage.box.y, width: stage.box.width, height: stage.box.height } : { width: fittedWidth(picture, zoom) }}
    onPointerDown={begin} onPointerMove={event => { const geometry = pointsAt(event); if (geometry) setStroke(geometry) }}
    onPointerUp={finish} onPointerCancel={event => cancelStroke(event.pointerId)} onLostPointerCapture={event => cancelStroke(event.pointerId)}
    onKeyDown={event => {
      const id = drawing.current?.id
      if (event.key !== 'Escape' || id === undefined || !cancelStroke(id)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.currentTarget.hasPointerCapture(id)) event.currentTarget.releasePointerCapture(id)
    }}>
    {!stage && <image href={picture.src} width={picture.width} height={picture.height} />}
    {marks.map((mark, i) => <MarkShape key={i} mark={mark} number={i + 1} fontSize={picture.width / 36} />)}
    {stroke && <MarkShape mark={{ ...stroke, text: '' }} />}
  </svg>
  const instructions = <p className="caption">올가미로 둘러 그리거나 붓으로 칠하고, 표시마다 고칠 점을 적으면 {stage
    ? '[표시하고 다시 요청]을 누를 수 있습니다.'
    : sendFromReview ? '저장한 뒤 결과 화면에서 [표시대로 다시 요청]을 누를 수 있습니다.'
      : '[표시대로 다시 요청]을 누를 수 있습니다.'}</p>
  const notes = <>
    {replacing && <p className="caption">그림 위에 표시 {active + 1}의 영역을 그리세요.</p>}
    {!replacing && marks.length >= limit && <p className="caption">이 요청에는 표시를 {limit}개까지 보낼 수 있습니다.</p>}
    <ol className="markup-notes">
      {marks.map((mark, i) => <li key={i} data-mark-tone={i % 4}>
        <label><span>표시 {i + 1}</span> <input value={mark.text} maxLength={1000} disabled={disabled} placeholder="예: 이마 띠를 파란색으로"
          onChange={event => onChange(marks.map((entry, j) => j === i ? { ...entry, text: event.target.value } : entry))} /></label>
        <button type="button" disabled={disabled} aria-pressed={i === active}
          onClick={() => setActive(i === active ? null : i)}>{mark.points.length ? '영역 다시 그리기' : '영역 그리기'}</button>
        <button type="button" disabled={disabled} onClick={() => remove(i)}>지우기</button>
      </li>)}
    </ol>
  </>
  if (stage) return stage.render({ drawing: drawingLayer, tools, notes: <>{instructions}{notes}</> })
  return <div className="markup-editor">
    <div className="markup-tools">
      {tools.map(action => <button key={action.label} type="button" disabled={action.disabled} aria-pressed={action.pressed}
        onClick={action.onClick}>{action.label}</button>)}
      <MarkupZoom zoom={zoom} onChange={setZoom} />
    </div>
    {instructions}
    <div className="markup-scroll" tabIndex={0} aria-label="그림 스크롤">{drawingLayer}</div>
    {notes}
  </div>
}

export function canSaveMarkup(marks: MarkupMark[], picture: MarkupPicture): boolean {
  return marks.length > 0 && validMarkupMarks(marks, picture.width, picture.height)
}
