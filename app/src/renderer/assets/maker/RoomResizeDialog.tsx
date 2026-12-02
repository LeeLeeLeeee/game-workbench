import { useEffect, useId, useRef, useState } from 'react'
import { baseWalkTerrain, isRoomSize, mapTerrainName } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPlacement } from '../../../shared/maker/room'
import { resizeRoom, roomResizeSteps } from '../../../shared/maker/roomResize'
import type { RoomWallSets } from '../../../shared/maker/roomWalls'
import { Button } from '../../ui'

const anchors = ['왼쪽 위', '위', '오른쪽 위', '왼쪽', '가운데', '오른쪽', '왼쪽 아래', '아래', '오른쪽 아래']

export function RoomResizeNotice({ size, changes }: { size: Point; changes: NonNullable<RoomPlacement['resizeChanges']> }) {
  return <div className="room-resize-notice">
    <p className="caption">게임 데이터에 따로 적은 칸 좌표가 있으면 아래 이동을 순서대로 적용하세요. 좌표는 0부터 셉니다.</p>
    <ol>
      {roomResizeSteps(size, changes).map(({ change, before }, index) => {
        const describe = (axis: number) => {
          const amount = change.added[axis]
          if ('anchor' in change) {
            const offset = Math.trunc(amount * change.anchor[axis] / 2)
            if (amount >= 0) return `${offset}칸 이동`
            const first = -offset, last = before[axis] + amount - offset - 1
            const range = (start: number, end: number) => start === end ? `${start}번` : `${start}–${end}번`
            const cut = [first > 0 ? range(0, first - 1) : '', last < before[axis] - 1 ? range(last + 1, before[axis] - 1) : '']
              .filter(Boolean).join(', ')
            return `${cut} 삭제, ${range(first, last)} ${offset ? `${offset}칸 이동` : '그대로'}`
          }
          const start = change.split[axis]
          if (amount > 0) return `${start}번부터 +${amount}칸 이동`
          if (amount < 0) return `${start}–${start - amount - 1}번 삭제, 그 뒤 ${amount}칸 이동`
          return '그대로'
        }
        const label = 'anchor' in change ? anchors[change.anchor[1] * 3 + change.anchor[0]] : '가운데 줄'
        return <li className="caption" key={index}>{label} · 가로 {describe(0)} · 세로 {describe(1)}</li>
      })}
    </ol>
  </div>
}

export function RoomResizeDialog({ map, wallSets, footprints, problem, onApply, onClose }: {
  map: RoomPlacement; wallSets: RoomWallSets; footprints: Readonly<Record<string, Point>>
  problem: string; onApply: (map: RoomPlacement) => boolean; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [cols, setCols] = useState(String(map.size[0]))
  const [rows, setRows] = useState(String(map.size[1]))
  const [mode, setMode] = useState<'middle' | 'edge'>('middle')
  const [anchor, setAnchor] = useState(4)
  const [fill, setFill] = useState(() => (baseWalkTerrain(map.terrain, map.terrains) ?? map.terrains[0]).id)
  const [review, setReview] = useState<ReturnType<typeof resizeRoom> | null>(null)
  const size: Point = [Number(cols), Number(rows)]
  const unchanged = size.every((length, axis) => length === map.size[axis])
  const grows = size.some((length, axis) => length > map.size[axis])
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="mk-manage-dialog room-publish-dialog" aria-labelledby={titleId} onClose={onClose}>
    <form onSubmit={(event) => {
      event.preventDefault()
      if (!isRoomSize(size) || unchanged) return
      const next = review ?? resizeRoom(map, size, mode === 'middle' ? { mode } : {
        mode, anchor: [anchor % 3, Math.floor(anchor / 3)], terrain: fill
      }, wallSets, footprints)
      if (!review && next.removed.size) {
        setReview(next)
        return
      }
      if (onApply(next.placement)) dialog.current?.close()
    }}>
      <h2 id={titleId}>방 크기 바꾸기</h2>
      {review ? <>
        <p>{review.removed.has('프롭 일부') ? '아래 칸이 지워지고 일부 프롭이 차지하던 칸이 잘립니다.' : '아래 배치가 지워집니다.'}</p>
        <div className="room-resize-removed">
          {[...review.removed].map(([kind, entries]) => <details key={kind}>
            <summary>{kind} {entries.length}개</summary>
            <ul>{entries.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
          </details>)}
        </div>
        {review.removed.has('벽') && <p className="caption">잘린 자리에 벽이 필요하면 편집 화면에서 ‘방 둘레에 벽 두르기’를 누르세요.</p>}
      </> : <>
        <label>가로 칸 수 <input type="number" min={8} max={128} required value={cols} onChange={(event) => setCols(event.target.value)} /></label>
        <label>세로 칸 수 <input type="number" min={8} max={128} required value={rows} onChange={(event) => setRows(event.target.value)} /></label>
        <label>크기를 바꾸는 방식 <select value={mode} onChange={(event) => setMode(event.target.value === 'edge' ? 'edge' : 'middle')}>
          <option value="middle">가운데 줄 늘이기</option>
          <option value="edge">가장자리에 더하기</option>
        </select></label>
        {mode === 'middle' ? <p className="caption">가운데에서 줄을 복사하거나 지웁니다. 프롭, 출구, 캐릭터는 한 개씩 옮깁니다.</p> : <>
          <label>기준점 <select value={anchor} onChange={(event) => setAnchor(Number(event.target.value))}>
            {anchors.map((label, index) => <option key={label} value={index}>{label}</option>)}
          </select></label>
          {grows && <label>새 칸의 지형 <select value={fill} onChange={(event) => setFill(event.target.value)}>
            {map.terrains.map((terrain, index) => <option key={terrain.id} value={terrain.id}>{mapTerrainName(terrain, index)}</option>)}
          </select></label>}
        </>}
      </>}
      {problem && <p className="caption" role="alert">{problem}</p>}
      <div className="mk-manage-footer">
        <Button type="button" onClick={() => review ? setReview(null) : dialog.current?.close()}>{review ? '크기 다시 고르기' : '취소'}</Button>
        <Button type="submit" disabled={!isRoomSize(size) || unchanged}>{review ? '지우고 크기 바꾸기' : '크기 바꾸기'}</Button>
      </div>
    </form>
  </dialog>
}
