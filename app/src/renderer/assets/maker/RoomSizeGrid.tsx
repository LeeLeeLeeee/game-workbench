import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Point } from '../../../shared/maker/projection'
import { arrowKeys, drag, StageNumber } from '../character/pointer'
import './room-size-grid.css'

const LEAST = 8, MOST = 128
/** What the room fills when it is not being pulled; the box leaves room to pull it larger. */
const REST = { width: 150, height: 96 }, BOX = { width: 232, height: 148 }
const cells = (value: number): number => Math.max(LEAST, Math.min(MOST, Math.round(value)))

/** A room's size as its grid: the right edge, the bottom edge and their corner are pulled, or a number is typed. */
export function RoomSizeGrid({ size, onSize, before }: {
  size: Point
  /** `held` while an edge is being pulled. */
  onSize: (size: Point, held: boolean) => void
  /** The room as it is, dashed where it will lie in the new one. */
  before?: { size: Point; at: Point }
}) {
  const [held, setHeld] = useState<number | null>(null)
  const [cols, rows] = size
  const rest = Math.min(REST.width / cols, REST.height / rows)
  // The scale stays while an edge is held, unless the room would leave the box.
  const scale = held === null ? rest : Math.min(held, BOX.width / cols, BOX.height / rows)
  const pull = (event: ReactPointerEvent, across: number, down: number): void => {
    let next = size
    drag(event, {
      move: (dx, dy) => { next = [across ? cells(cols + dx / rest) : cols, down ? cells(rows + dy / rest) : rows]; setHeld(rest); onSize(next, true) },
      end: (_at, cancelled) => { setHeld(null); onSize(cancelled ? size : next, false) }
    })
  }
  const edge = (name: string, text: string, across: number, down: number) => <button type="button" className="room-size-edge" data-edge={across && down ? 'both' : across ? 'cols' : 'rows'}
    aria-label={`${name} ${text}`} title="끌어서 크기 바꾸기" onPointerDown={(event) => pull(event, across, down)}
    onKeyDown={arrowKeys((dx, dy) => { if ((across && dx) || (down && dy)) onSize([cells(cols + dx * across), cells(rows + dy * down)], false) })} />
  return <div className="room-size">
    <div className="room-size-box" style={{ width: BOX.width, height: BOX.height }}>
      <div className="room-size-grid" style={{ width: cols * scale, height: rows * scale, backgroundSize: `${scale}px ${scale}px` }} data-fine={scale < 3 || undefined}>
        {before && <i style={{ left: before.at[0] * scale, top: before.at[1] * scale, width: before.size[0] * scale, height: before.size[1] * scale }} />}
        {edge('가로', `${cols}칸`, 1, 0)}{edge('세로', `${rows}칸`, 0, 1)}{edge('가로와 세로', `${cols}×${rows}칸`, 1, 1)}
      </div>
    </div>
    <p><StageNumber text={`${cols}칸`} value={cols} label="가로 칸 수" onValue={(value) => onSize([cells(value), rows], false)} />×<StageNumber text={`${rows}칸`} value={rows} label="세로 칸 수" onValue={(value) => onSize([cols, cells(value)], false)} /></p>
  </div>
}
