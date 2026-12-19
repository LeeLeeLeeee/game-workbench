import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { mapCanvas, mapCellAt, mapCellKey, mapCellPosition, mapLine, mapTileHeight } from '../../../shared/maker/map'
import {
  normalizeRoomDoodleMeaning, ROOM_DOODLE_MEANING_LIMIT, ROOM_DOODLE_STRUCTURES,
  type RoomDoodleCell, type RoomDoodleDraft, type RoomDoodleTerrain
} from '../../../shared/maker/roomDoodle'
import type { Point } from '../../../shared/maker/projection'
import { Button } from '../../ui'
import './RoomDoodleCanvas.css'

const TOOLS = [
  { id: 'brush', label: '1칸 붓' },
  { id: 'erase', label: '지우개' },
  { id: 'rectangle', label: '네모 채우기' }
] as const

type Tool = typeof TOOLS[number]['id']
const EMPTY_COLOR = '#f1ede0'
const MISSING_COLOR = '#787d8c'
const EXPANDED_PREVIEW_TILE_WIDTH = 12

interface Stroke {
  start: Point
  last: Point
  tool: Tool
  paint: string
  cells: Map<string, RoomDoodleCell>
}

function paintStroke(stroke: Stroke, end: Point, previous: RoomDoodleCell[]): RoomDoodleCell[] {
  const { start, last, tool, paint } = stroke
  const cells = tool === 'rectangle' ? new Map(previous.map((cell) => [mapCellKey(cell), cell])) : stroke.cells
  const at = (x: number, y: number): void => {
    const cell = { x, y, key: paint }
    if (tool === 'erase') cells.delete(mapCellKey(cell))
    else cells.set(mapCellKey(cell), cell)
  }
  if (tool === 'rectangle') {
    for (let y = Math.min(start[1], end[1]); y <= Math.max(start[1], end[1]); y++) {
      for (let x = Math.min(start[0], end[0]); x <= Math.max(start[0], end[0]); x++) at(x, y)
    }
  } else {
    for (const [x, y] of mapLine(last, end)) at(x, y)
  }
  stroke.last = end
  return [...cells.values()]
}

function QuarterPreview({ size, cells, colors, highlight, editorFocus, expanded, onHover }: {
  size: Point
  cells: readonly RoomDoodleCell[]
  colors: ReadonlyMap<string, string>
  highlight: Point | null
  editorFocus: Point | null
  expanded: boolean
  onHover: (cell: Point | null) => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const projection = { size, view: 'quarter', tileSize: 4 } as const
  const [width, height] = mapCanvas(projection)
  const halfTile = projection.tileSize / 2
  const halfHeight = mapTileHeight(projection) / 2
  const [focusX, focusY] = editorFocus ? mapCellPosition(projection, ...editorFocus)
    : [width / 2 - halfTile, height / 2 - halfHeight]
  useLayoutEffect(() => {
    const element = viewport.current
    if (!expanded || !element || !svg.current) return
    const scale = svg.current.getBoundingClientRect().width / width
    element.scrollTo((focusX + halfTile) * scale - element.clientWidth / 2,
      (focusY + halfHeight) * scale - element.clientHeight / 2)
  }, [expanded, focusX, focusY, halfTile, halfHeight, width, height])

  const paths = useMemo(() => {
    const byColor = new Map<string, string>()
    for (const { x, y, key } of cells) {
      const color = colors.get(key) ?? MISSING_COLOR
      byColor.set(color, (byColor.get(color) ?? '') + `M${x},${y}h1v1h-1z`)
    }
    return [...byColor]
  }, [cells, colors])

  return <div className="room-doodle-projection-viewport" ref={viewport}>
    <svg ref={svg} className="room-doodle-projection" viewBox={`0 0 ${width} ${height}`} role="img"
      style={expanded ? { minWidth: width * EXPANDED_PREVIEW_TILE_WIDTH / projection.tileSize } : undefined}
      aria-label="쿼터뷰 방 배치 낙서 미리보기" onPointerMove={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect()
        onHover(mapCellAt(projection, (event.clientX - bounds.left) * width / bounds.width,
          (event.clientY - bounds.top) * height / bounds.height))
      }} onPointerLeave={() => onHover(null)}>
      <g transform={`matrix(${halfTile} ${halfHeight} ${-halfTile} ${halfHeight} ${size[1] * halfTile} 0)`}>
        <rect width={size[0]} height={size[1]} fill={EMPTY_COLOR} />
        {paths.map(([color, path]) => <path key={color} fill={color} d={path} />)}
        {highlight && <rect className="room-doodle-projection-highlight" data-cell={highlight.join()}
          x={highlight[0]} y={highlight[1]} width="1" height="1" fill="none" vectorEffect="non-scaling-stroke" />}
      </g>
    </svg>
  </div>
}

export function RoomDoodleCanvas({ draft, terrains, missing, clipped = 0, compact = false, disabled, onChange, onStroke, canUndo, onUndo }: {
  draft: RoomDoodleDraft
  terrains: readonly RoomDoodleTerrain[]
  missing: number
  clipped?: number
  compact?: boolean
  disabled: boolean
  onChange: (draft: RoomDoodleDraft) => void
  onStroke: (draft: RoomDoodleDraft) => void
  canUndo: boolean
  onUndo: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stroke = useRef<Stroke | null>(null)
  const [preview, setPreview] = useState<RoomDoodleCell[] | null>(null)
  const [tool, setTool] = useState<Tool>('brush')
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState('')
  const [showGrid, setShowGrid] = useState(false)
  const [showProjection, setShowProjection] = useState(false)
  const [hovered, setHovered] = useState<Point | null>(null)
  const [editorFocus, setEditorFocus] = useState<Point | null>(null)
  const [width, height] = draft.size
  const quarter = draft.view === 'quarter'
  const toggleViews = quarter && compact
  const projectionOnly = toggleViews && showProjection
  const maxFitScale = quarter ? 400 / height : Math.min(12, 400 / height)
  const scale = expanded ? Math.max(8, 1.5 * maxFitScale) : maxFitScale
  const cells = preview ?? draft.cells
  const highlight = hovered && hovered[0] < width && hovered[1] < height ? hovered : null
  const hover = (cell: Point | null): void => {
    setHovered((previous) => previous?.[0] === cell?.[0] && previous?.[1] === cell?.[1] ? previous : cell)
  }
  const hoverEditor = (cell: Point | null): void => {
    hover(cell)
    if (cell) setEditorFocus((previous) => previous?.[0] === cell[0] && previous[1] === cell[1] ? previous : cell)
  }
  const colors = useMemo(() => new Map([...terrains.map(({ id, color }) => [id, color] as const),
    ...ROOM_DOODLE_STRUCTURES.map(({ key, color }) => [key, color] as const)]), [terrains])
  const paints = [...terrains.map(({ id, name, color }) => ({ key: id, name, color })), ...ROOM_DOODLE_STRUCTURES]
  const paint = paints.find(({ key }) => key === selected) ?? paints[0]
  const [showAllColors, setShowAllColors] = useState(false)
  const usedColors = new Set(draft.cells.map(({ key }) => key))
  const shownPaints = showAllColors || terrains.length <= 6 ? paints : paints.filter(({ key }) =>
    !key.startsWith('color:') || key === paints[0].key || key === paint.key || usedColors.has(key))
  const shortName = (name: string) => name.split(/[:：]/, 1)[0].trim() || name

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setShowGrid(entry.contentRect.width / width >= 10))
    observer.observe(element)
    return () => observer.disconnect()
  }, [width])

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = EMPTY_COLOR
    ctx.fillRect(0, 0, width, height)
    for (const { x, y, key } of cells) {
      ctx.fillStyle = colors.get(key) ?? MISSING_COLOR
      ctx.fillRect(x, y, 1, 1)
    }
  }, [cells, colors, height, width])

  useEffect(() => {
    stroke.current = null
    setPreview(null)
  }, [width, height])

  const pointAt = ({ clientX, clientY, currentTarget }: PointerEvent<HTMLCanvasElement>): Point | null => {
    const bounds = currentTarget.getBoundingClientRect()
    const x = Math.floor((clientX - bounds.left) * width / bounds.width)
    const y = Math.floor((clientY - bounds.top) * height / bounds.height)
    if (x < 0 || x >= width || y < 0 || y >= height) return null
    // A captured pointer can be over a clipped part of the canvas when zoomed in.
    if (currentTarget.ownerDocument.elementFromPoint(clientX, clientY) !== currentTarget) return null
    return [x, y]
  }
  const endStroke = (event: PointerEvent<HTMLCanvasElement>): void => {
    const active = stroke.current
    if (!active) return
    const cells = paintStroke(active, pointAt(event) ?? active.last, draft.cells)
    stroke.current = null
    setPreview(null)
    const before = new Map(draft.cells.map((cell) => [mapCellKey(cell), cell.key]))
    if (cells.length === before.size && cells.every((cell) => before.get(mapCellKey(cell)) === cell.key)) return
    onStroke({ ...draft, cells })
  }
  return <fieldset className={quarter ? 'room-doodle room-doodle--quarter' : 'room-doodle'} disabled={disabled}>
    {toggleViews && <div className="room-doodle-controls" role="group" aria-label="낙서 보기">
      <Button pressed={!showProjection} onClick={() => setShowProjection(false)}>칸 편집</Button>
      <Button pressed={showProjection} onClick={() => setShowProjection(true)}>쿼터뷰 미리보기</Button>
    </div>}
    <div className="room-doodle-controls" role="group" aria-label={projectionOnly ? '낙서 확대' : '낙서 도구'}>
      {!projectionOnly && <>
        {TOOLS.map(({ id, label }) => <Button key={id} pressed={tool === id} onClick={() => setTool(id)}>{label}</Button>)}
        <Button disabled={!canUndo || preview !== null} onClick={onUndo}>한 획 되돌리기</Button>
      </>}
      <Button pressed={!expanded} onClick={() => setExpanded(false)}>맞춤</Button>
      <Button pressed={expanded} onClick={() => setExpanded(true)}>확대</Button>
    </div>
    <div className="room-doodle-controls" role="group" aria-label="낙서 재질과 구조" hidden={projectionOnly}>
      {shownPaints.map(({ key, color, name }) => {
        const meaning = draft.meanings[key]
        return <Button key={key} pressed={paint.key === key}
          title={key.startsWith('color:') ? `${name} (${color})` : name}
          aria-description={meaning ? `색 뜻: ${meaning}` : undefined} onClick={() => {
            setSelected(key)
            if (tool === 'erase') setTool('brush')
          }}>
          <span className="room-doodle-swatch" style={{ backgroundColor: color }} aria-hidden="true" />
          <span className="room-doodle-paint-name">{shortName(name)}</span>
          {meaning && <span className="room-doodle-meaning-mark" aria-hidden="true">뜻</span>}
        </Button>
      })}
      {terrains.length > 6 && <Button pressed={showAllColors} onClick={() => setShowAllColors((shown) => !shown)}>
        {showAllColors ? '색 접기' : '다른 색 보기'}
      </Button>}
    </div>
    <label className="room-doodle-meaning" key={paint.key} hidden={projectionOnly}>{shortName(paint.name)} 색 뜻 (선택)
      <input className="input" ref={(input) => { if (input && document.activeElement !== input) input.value = draft.meanings[paint.key] ?? '' }}
        maxLength={ROOM_DOODLE_MEANING_LIMIT} defaultValue={draft.meanings[paint.key] ?? ''}
        onBlur={(event) => { event.currentTarget.value = normalizeRoomDoodleMeaning(event.currentTarget.value) }} onChange={(event) => {
          const meaning = normalizeRoomDoodleMeaning(event.currentTarget.value)
          if (meaning === (draft.meanings[paint.key] ?? '')) return
          onChange({ ...draft, meanings: { ...draft.meanings, [paint.key]: meaning } })
        }} />
    </label>
    {quarter && <p className="caption">{highlight ? `칸 (${highlight[0]}, ${highlight[1]})` : '칸 (x, y)'}</p>}
    <div className={quarter && !toggleViews ? 'room-doodle-boards room-doodle-boards--paired' : 'room-doodle-boards'}>
      <div hidden={projectionOnly}>
        {quarter && <p className="caption room-doodle-axis">칸 편집 · x → · y ↓</p>}
        <div className="room-doodle-viewport">
          <div className="room-doodle-surface" style={{ width: scale * width, maxWidth: expanded ? undefined : `min(100%, ${50 * width / height}vh)` }}>
            <canvas ref={canvas} width={width} height={height} aria-label="방 배치 낙서 캔버스" onPointerDown={(event) => {
                if (disabled || event.button !== 0 || stroke.current) return
                const start = pointAt(event)
                if (!start) return
                if (quarter) hoverEditor(start)
                stroke.current = { start, last: start, tool, paint: paint.key, cells: new Map(draft.cells.map((cell) => [mapCellKey(cell), cell])) }
                event.currentTarget.setPointerCapture(event.pointerId)
                setPreview(paintStroke(stroke.current, start, draft.cells))
              }} onPointerMove={(event) => {
                const active = stroke.current
                if (!quarter && !active) return
                const point = pointAt(event)
                if (quarter) hoverEditor(point)
                if (active && point && event.currentTarget.hasPointerCapture(event.pointerId)) {
                  setPreview(paintStroke(active, point, draft.cells))
                }
              }} onPointerLeave={quarter ? () => hover(null) : undefined} onPointerUp={endStroke}
              onLostPointerCapture={() => { stroke.current = null; setPreview(null) }} />
            {showGrid && <div className="room-doodle-grid" aria-hidden="true"
              style={{ backgroundSize: `${100 / width}% ${100 / height}%` }} />}
            {quarter && highlight && <div className="room-doodle-highlight" data-cell={highlight.join()} aria-hidden="true"
              style={{ left: `${100 * highlight[0] / width}%`, top: `${100 * highlight[1] / height}%`,
                width: `${100 / width}%`, height: `${100 / height}%` }} />}
          </div>
        </div>
      </div>
      {quarter && (!toggleViews || showProjection) && <div>
        <p className="caption room-doodle-axis">쿼터뷰 미리보기 · x ↘ · y ↙</p>
        <QuarterPreview size={draft.size} cells={cells} colors={colors} highlight={highlight} expanded={expanded}
          editorFocus={editorFocus && editorFocus[0] < width && editorFocus[1] < height ? editorFocus : null} onHover={hover} />
      </div>}
    </div>
    {missing > 0 && <p className="caption" role="status">재질 목록에 없는 칸 {missing}개 · 요청에서 뺌</p>}
    {clipped > 0 && <p className="caption" role="status">저장하면 범위 밖 칸 {clipped}개 잘림</p>}
  </fieldset>
}

// A size field can unmount the canvas while a number is being typed.
export function useRoomDoodleUndo() {
  const [past, setPast] = useState<RoomDoodleDraft[]>([])
  return {
    canUndo: past.length > 0,
    remember: (draft: RoomDoodleDraft) => setPast((history) => [...history.slice(-19), draft]),
    take: () => {
      const draft = past.at(-1)
      if (draft) setPast(past.slice(0, -1))
      return draft
    },
    reset: () => setPast([])
  }
}

export function useSavedRoomDoodle(gameId: string, char: string | undefined, sha256: string | undefined) {
  const key = char && sha256 ? JSON.stringify([gameId, char, sha256]) : null
  const [read, setRead] = useState<{ key: string; draft: RoomDoodleDraft | null; error: string | null }>()
  useEffect(() => {
    if (!key || !char) return
    let active = true
    void window.wb.makerReadRoomDoodle(gameId, char).then((result) => {
      if (!active) return
      setRead(result.ok ? { key, draft: result.value?.doodle ?? null, error: null }
        : { key, draft: null, error: result.problems.map(({ message }) => message).join(' ') })
    }).catch((failure: unknown) => {
      if (active) setRead({ key, draft: null, error: failure instanceof Error ? failure.message : String(failure) })
    })
    return () => { active = false }
  }, [char, gameId, key])
  const current = read?.key === key ? read : null
  return { draft: current?.draft ?? null, error: current?.error ?? null, loading: key !== null && current === null }
}
