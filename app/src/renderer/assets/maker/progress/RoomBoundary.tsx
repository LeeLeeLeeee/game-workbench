import { useEffect, useState, type CSSProperties, type PointerEvent } from 'react'
import type { Point } from '../../../../shared/maker/projection'
import { Button } from '../../../ui'
import { arrowKeys, drag, StageNumber } from '../../character/pointer'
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
  const [x, y, w, h] = box

  function adjust(x: number, y: number, width: number, height: number) {
    const w = Math.max(1, Math.min(size[0], Math.round(width)))
    const h = Math.max(1, Math.min(size[1], Math.round(height)))
    setBox([Math.max(0, Math.min(size[0] - w, Math.round(x))), Math.max(0, Math.min(size[1] - h, Math.round(y))), w, h])
    setProblem('')
  }
  /** Moves the sides a corner touches (every corner of the floor lies on one or two sides of its box). */
  const stretch = ([u, v]: Point, dx: number, dy: number, from: Box): void => {
    let [left, top] = from, right = left + from[2], bottom = top + from[3]
    if (u === 0) left = Math.max(0, Math.min(right - 1, left + dx))
    if (u === 1) right = Math.max(left + 1, Math.min(size[0], right + dx))
    if (v === 0) top = Math.max(0, Math.min(bottom - 1, top + dy))
    if (v === 1) bottom = Math.max(top + 1, Math.min(size[1], bottom + dy))
    adjust(left, top, right - left, bottom - top)
  }
  const pull = (event: PointerEvent, go: (dx: number, dy: number, from: Box) => void): void => {
    if (saving) return
    const by = [size[0] / display[0], size[1] / display[1]]
    drag(event, { move: (dx, dy) => go(dx * by[0], dy * by[1], box), end: (_at, cancelled) => { if (cancelled) setBox(box) } })
  }
  const shift = (dx: number, dy: number, from: Box): void => adjust(from[0] + dx, from[1] + dy, from[2], from[3])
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

  const at = (u: number, v: number): CSSProperties => ({ left: (x + w * u) * display[0] / size[0], top: (y + h * v) * display[1] / size[1] })

  return <>
    <svg aria-hidden="true" className="mk-room-doodle-overlay mk-room-boundary" width={display[0]} height={display[1]}
      viewBox={`0 0 ${size[0]} ${size[1]}`}>
      {projection && <polygon points={projection.map(([u, v]) => `${x + w * u},${y + h * v}`).join(' ')}
        vectorEffect="non-scaling-stroke" onPointerDown={event => pull(event, shift)} />}
    </svg>
    {projection && <div className="mk-room-boundary-knobs" style={{ width: display[0], height: display[1] }}>
      <span style={at(.5, .5)}><button type="button" className="ss-knob" disabled={saving} aria-label={`바닥 자리 ${x}, ${y}`} onPointerDown={event => pull(event, shift)} onKeyDown={arrowKeys((dx, dy) => shift(dx, dy, box))} />
        <b>왼쪽<StageNumber text={`${x}`} value={x} label="바닥 왼쪽" onValue={value => adjust(value, y, w, h)} />위<StageNumber text={`${y}`} value={y} label="바닥 위" onValue={value => adjust(x, value, w, h)} /></b></span>
      {projection.map((corner, index) => <span key={index} style={at(...corner)}><button type="button" className="ss-knob" disabled={saving} aria-label={`바닥 꼭짓점 ${index + 1}`} title="끌어서 바닥 크기 맞추기"
        onPointerDown={event => pull(event, (dx, dy, from) => stretch(corner, dx, dy, from))} onKeyDown={arrowKeys((dx, dy) => stretch(corner, dx, dy, box))} />
        <b>너비<StageNumber text={`${w}`} value={w} label="바닥 너비" onValue={value => adjust(x, y, value, h)} />높이<StageNumber text={`${h}`} value={h} label="바닥 높이" onValue={value => adjust(x, y, w, value)} /></b></span>)}
    </div>}
    <div className="mk-room-boundary-controls">
      <fieldset disabled={saving}>
        <legend>마름모를 옮기고 꼭짓점을 끌어 그림의 바닥에 맞추세요.</legend>
        <Button variant="primary" disabled={saving || !projection} onClick={() => void apply()}>{saving ? '적용 중' : '경계 적용'}</Button>
        <Button variant="text" disabled={saving} onClick={onClose}>취소</Button>
      </fieldset>
      {problem && <p role="alert">{problem}</p>}
    </div>
  </>
}
