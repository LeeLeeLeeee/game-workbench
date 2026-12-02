import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { SKETCH_MAX_SIDE, sketchPath } from '../../../shared/maker/files'
import { Button } from '../../ui'

const SIZE = SKETCH_MAX_SIDE
const STROKE_HISTORY = 20

interface Point { x: number; y: number }

export function SketchCanvas({ gameId, char, sha256, disabled, onChange }: {
  gameId: string
  char: string
  sha256?: string
  disabled: boolean
  onChange: (image: string | null) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stroke = useRef<{ id: number; last: Point } | null>(null)
  const history = useRef<ImageData[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const [hasInk, setHasInk] = useState(false)
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen')
  const [color, setColor] = useState('#26324b')
  const [load, setLoad] = useState<'waiting' | 'ready' | 'failed'>(sha256 ? 'waiting' : 'ready')

  useEffect(() => {
    if (!sha256) return
    let active = true
    void (async () => {
      try {
        const src = await window.wb.makerImage(gameId, char, sketchPath(sha256))
        if (!src) throw new Error()
        const image = new Image()
        image.src = src
        await image.decode()
        if (!active) return
        canvas.current?.getContext('2d', { willReadFrequently: true })?.drawImage(image, 0, 0)
        setHasInk(true)
        setLoad('ready')
      } catch {
        if (active) setLoad('failed')
      }
    })()
    return () => { active = false }
  }, [char, gameId, sha256])

  const editable = !disabled && load !== 'waiting'
  const context = () => canvas.current?.getContext('2d', { willReadFrequently: true })
  const remember = (ctx: CanvasRenderingContext2D) => {
    history.current.push(ctx.getImageData(0, 0, SIZE, SIZE))
    if (history.current.length > STROKE_HISTORY) history.current.shift()
    setCanUndo(true)
  }
  const publish = (ctx: CanvasRenderingContext2D) => {
    const pixels = ctx.getImageData(0, 0, SIZE, SIZE).data
    const ink = pixels.some((channel, index) => index % 4 === 3 && channel !== 0)
    setHasInk(ink)
    onChange(ink ? ctx.canvas.toDataURL('image/png') : null)
  }
  const point = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - rect.left) * SIZE / rect.width, y: (event.clientY - rect.top) * SIZE / rect.height }
  }
  const paint = (ctx: CanvasRenderingContext2D, from: Point, to: Point) => {
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over'
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = tool === 'eraser' ? 24 : 6
    ctx.lineCap = 'round'
    ctx.beginPath()
    if (from.x === to.x && from.y === to.y) {
      ctx.arc(to.x, to.y, ctx.lineWidth / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.moveTo(from.x, from.y)
      ctx.lineTo(to.x, to.y)
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
  }
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    const ctx = context()
    if (!editable || stroke.current || !ctx || event.button !== 0) return
    const at = point(event)
    event.currentTarget.setPointerCapture(event.pointerId)
    remember(ctx)
    stroke.current = { id: event.pointerId, last: at }
    paint(ctx, at, at)
  }
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = stroke.current
    const ctx = context()
    if (active?.id !== event.pointerId || !ctx) return
    const at = point(event)
    paint(ctx, active.last, at)
    active.last = at
  }
  const finish = (event: PointerEvent<HTMLCanvasElement>) => {
    if (stroke.current?.id !== event.pointerId) return
    if (event.type === 'pointerup') move(event)
    stroke.current = null
    const ctx = context()
    if (ctx) publish(ctx)
  }
  const undo = () => {
    const ctx = context()
    if (stroke.current || !ctx) return
    const previous = history.current.pop()
    if (!previous) return
    ctx.putImageData(previous, 0, 0)
    setCanUndo(history.current.length > 0)
    publish(ctx)
  }
  const clear = () => {
    const ctx = context()
    if (stroke.current || !ctx) return
    if (hasInk) remember(ctx)
    ctx.clearRect(0, 0, SIZE, SIZE)
    setHasInk(false)
    onChange(null)
  }

  return <>
    <div className="na-sketch-tools">
      <Button disabled={!editable} aria-pressed={tool === 'pen'} onClick={() => setTool('pen')}>펜</Button>
      <Button disabled={!editable} aria-pressed={tool === 'eraser'} onClick={() => setTool('eraser')}>지우개</Button>
      <label>선 색 <input type="color" value={color} disabled={!editable} onChange={(e) => { setColor(e.target.value); setTool('pen') }} /></label>
      <Button disabled={!editable || !canUndo} onClick={undo}>획 되돌리기</Button>
      <Button disabled={!editable || (!hasInk && load !== 'failed')} onClick={clear}>비우기</Button>
    </div>
    <canvas ref={canvas} className="na-sketch-canvas" aria-label="스케치 캔버스" width={SIZE} height={SIZE}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} />
    {load === 'waiting' && <p role="status" className="caption">저장한 그림을 불러오는 중입니다.</p>}
    {load === 'failed' && <p role="status" className="caption">저장한 그림을 열 수 없습니다. 새로 그리거나 비우기를 눌러 주세요.</p>}
  </>
}
