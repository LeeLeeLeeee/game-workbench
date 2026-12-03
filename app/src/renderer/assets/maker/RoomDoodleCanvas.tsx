import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { mapCellKey, mapLine } from '../../../shared/maker/map'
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

export function RoomDoodleCanvas({ draft, terrains, missing, clipped = 0, disabled, onChange, onStroke, canUndo, onUndo }: {
  draft: RoomDoodleDraft
  terrains: readonly RoomDoodleTerrain[]
  missing: number
  clipped?: number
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
  const [width, height] = draft.size
  const maxFitScale = Math.min(12, 400 / height)
  const scale = expanded ? Math.max(8, 1.5 * maxFitScale) : maxFitScale
  const paints = [...terrains.map(({ id, name, color }) => ({ key: id, name, color })), ...ROOM_DOODLE_STRUCTURES]
  const paint = paints.find(({ key }) => key === selected) ?? paints[0]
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
    const colors = new Map([...terrains.map(({ id, color }) => [id, color] as const),
      ...ROOM_DOODLE_STRUCTURES.map(({ key, color }) => [key, color] as const)])
    ctx.fillStyle = '#f1ede0'
    ctx.fillRect(0, 0, width, height)
    for (const { x, y, key } of preview ?? draft.cells) {
      ctx.fillStyle = colors.get(key) ?? '#787d8c'
      ctx.fillRect(x, y, 1, 1)
    }
  }, [draft.cells, height, preview, terrains, width])

  useEffect(() => {
    stroke.current = null
    setPreview(null)
  }, [width, height])

  const pointAt = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect()
    return [
      Math.max(0, Math.min(width - 1, Math.floor((event.clientX - bounds.left) * width / bounds.width))),
      Math.max(0, Math.min(height - 1, Math.floor((event.clientY - bounds.top) * height / bounds.height)))
    ]
  }
  const endStroke = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (!stroke.current) return
    const cells = paintStroke(stroke.current, pointAt(event), draft.cells)
    stroke.current = null
    setPreview(null)
    const before = new Map(draft.cells.map((cell) => [mapCellKey(cell), cell.key]))
    if (cells.length === before.size && cells.every((cell) => before.get(mapCellKey(cell)) === cell.key)) return
    onStroke({ ...draft, cells })
  }
  return <fieldset className="room-doodle" disabled={disabled}>
    <div className="room-doodle-controls" role="group" aria-label="낙서 도구">
      {TOOLS.map(({ id, label }) => <Button key={id} pressed={tool === id} onClick={() => setTool(id)}>{label}</Button>)}
      <Button disabled={!canUndo || preview !== null} onClick={onUndo}>한 획 되돌리기</Button>
      <Button pressed={!expanded} onClick={() => setExpanded(false)}>맞춤</Button>
      <Button pressed={expanded} onClick={() => setExpanded(true)}>확대</Button>
    </div>
    <div className="room-doodle-controls" role="group" aria-label="낙서 재질과 구조">
      {paints.map(({ key, color, name }) => {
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
    </div>
    <label className="room-doodle-meaning" key={paint.key}>{shortName(paint.name)} 색 뜻 (선택)
      <input className="input" ref={(input) => { if (input && document.activeElement !== input) input.value = draft.meanings[paint.key] ?? '' }}
        maxLength={ROOM_DOODLE_MEANING_LIMIT} defaultValue={draft.meanings[paint.key] ?? ''}
        onBlur={(event) => { event.currentTarget.value = normalizeRoomDoodleMeaning(event.currentTarget.value) }} onChange={(event) => {
          const meaning = normalizeRoomDoodleMeaning(event.currentTarget.value)
          if (meaning === (draft.meanings[paint.key] ?? '')) return
          onChange({ ...draft, meanings: { ...draft.meanings, [paint.key]: meaning } })
        }} />
    </label>
    <div className="room-doodle-viewport">
      <div className="room-doodle-surface" style={{ width: scale * width, maxWidth: expanded ? undefined : `min(100%, ${50 * width / height}vh)` }}>
        <canvas ref={canvas} width={width} height={height} aria-label="방 배치 낙서 캔버스" onPointerDown={(event) => {
            if (disabled || event.button !== 0 || stroke.current) return
            const start = pointAt(event)
            stroke.current = { start, last: start, tool, paint: paint.key, cells: new Map(draft.cells.map((cell) => [mapCellKey(cell), cell])) }
            event.currentTarget.setPointerCapture(event.pointerId)
            setPreview(paintStroke(stroke.current, start, draft.cells))
          }} onPointerMove={(event) => {
            if (stroke.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
              setPreview(paintStroke(stroke.current, pointAt(event), draft.cells))
            }
          }} onPointerUp={endStroke} onLostPointerCapture={() => { stroke.current = null; setPreview(null) }} />
        {showGrid && <div className="room-doodle-grid" aria-hidden="true"
          style={{ backgroundSize: `${100 / width}% ${100 / height}%` }} />}
      </div>
    </div>
    <p className="caption">구조는 그림과 프롭 자리의 참고입니다. 실제 벽, 문, 통행은 배치 초안과 방 편집에서 정합니다.</p>
    {missing > 0 && <p className="caption" role="status">지금 재질 목록에 없는 칸 {missing}개는 회색으로 표시하고 요청에서 뺍니다.</p>}
    {clipped > 0 && <p className="caption" role="status">이 크기로 저장하면 범위 밖의 칸 {clipped}개가 잘립니다.</p>}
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
