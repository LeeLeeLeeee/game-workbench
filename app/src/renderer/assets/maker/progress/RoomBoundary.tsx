import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Point } from '../../../../shared/maker/projection'
import { Button } from '../../../ui'
import { dataUrlSha256 } from '../mapBackdrop'

type Box = [number, number, number, number]

export function RoomBoundary({ gameId, char, src, size, display, save, onClose }: {
  gameId: string
  char: string
  src: string
  size: [number, number]
  display: [number, number]
  save: (sha256: string, box: Box) => Promise<string | null>
  onClose: () => void
}) {
  const width = Math.max(2, 2 * Math.floor(Math.min(size[0] / 2, size[1]) * .8))
  const [box, setBox] = useState<Box>([Math.floor((size[0] - width) / 2), Math.floor((size[1] - width / 2) / 2), width, width / 2])
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const [projection, setProjection] = useState<Point[] | null>(null)
  useEffect(() => {
    let active = true
    void window.wb.makerRoomProjection(gameId, char).then(points => {
      if (active) setProjection(points)
    }, () => {
      if (active) setProblem('방 바닥 경계를 표시할 수 없습니다.')
    })
    return () => { active = false }
  }, [gameId, char])
  const drag = useRef<{ x: number; y: number; box: Box } | null>(null)
  const [x, y, w, h] = box

  function adjust(x: number, y: number, width: number, height: number) {
    const w = Math.max(1, Math.min(size[0], Math.round(width)))
    const h = Math.max(1, Math.min(size[1], Math.round(height)))
    setBox([Math.max(0, Math.min(size[0] - w, Math.round(x))), Math.max(0, Math.min(size[1] - h, Math.round(y))), w, h])
    setProblem('')
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const from = drag.current
    const rect = event.currentTarget.getBoundingClientRect()
    adjust(from.box[0] + (event.clientX - from.x) * size[0] / rect.width,
      from.box[1] + (event.clientY - from.y) * size[1] / rect.height, from.box[2], from.box[3])
  }
  async function apply() {
    setSaving(true)
    try {
      const sha256 = await dataUrlSha256(src)
      const message = sha256 ? await save(sha256, box) : '원본 그림을 다시 열어 주세요.'
      if (message) setProblem(message)
      else onClose()
    } catch {
      setProblem('바닥 경계를 저장하지 못했습니다.')
    } finally {
      setSaving(false)
    }
  }

  return <>
    <svg aria-hidden="true" className="mk-room-doodle-overlay mk-room-boundary" width={display[0]} height={display[1]}
      viewBox={`0 0 ${size[0]} ${size[1]}`} onPointerMove={move} onLostPointerCapture={() => { drag.current = null }}>
      {projection && <polygon points={projection.map(([u, v]) => `${x + w * u},${y + h * v}`).join(' ')}
        vectorEffect="non-scaling-stroke" onPointerDown={event => {
          if (saving || event.button !== 0 || !event.currentTarget.ownerSVGElement) return
          drag.current = { x: event.clientX, y: event.clientY, box }
          event.currentTarget.ownerSVGElement.setPointerCapture(event.pointerId)
        }} />}
    </svg>
    <div className="mk-room-boundary-controls">
      <fieldset disabled={saving}>
        <legend>마름모를 그림의 바닥에 맞추세요.</legend>
        <label>왼쪽 <input type="number" min={0} max={size[0] - w} value={x} onChange={event => adjust(event.currentTarget.valueAsNumber || 0, y, w, h)} /></label>
        <label>위 <input type="number" min={0} max={size[1] - h} value={y} onChange={event => adjust(x, event.currentTarget.valueAsNumber || 0, w, h)} /></label>
        <label>너비 <input type="number" min={1} max={size[0]} value={w} onChange={event => adjust(x, y, event.currentTarget.valueAsNumber || 1, h)} /></label>
        <label>높이 <input type="number" min={1} max={size[1]} value={h} onChange={event => adjust(x, y, w, event.currentTarget.valueAsNumber || 1)} /></label>
        <Button variant="primary" disabled={saving || !projection} onClick={() => void apply()}>{saving ? '적용 중' : '경계 적용'}</Button>
        <Button variant="text" disabled={saving} onClick={onClose}>취소</Button>
      </fieldset>
      {problem && <p role="alert">{problem}</p>}
    </div>
  </>
}
