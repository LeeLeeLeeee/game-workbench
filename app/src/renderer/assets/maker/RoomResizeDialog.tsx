import { RoomPicks } from './RoomPicks'
import { useEffect, useId, useRef, useState } from 'react'
import { baseWalkTerrain, isRoomSize, mapTerrainName, roomDimensionLabel } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPlacement } from '../../../shared/maker/room'
import { resizeRoom, roomResizeSteps, type RoomResizeReceipt } from '../../../shared/maker/roomResize'
import type { RoomWallSets } from '../../../shared/maker/roomWalls'
import { Button } from '../../ui'

/** How many placed things (props, characters, items, exits) a resize moves; lists that lose entries are left to the review. */
function movedCount(before: RoomPlacement, after: RoomPlacement): number {
  const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1]
  const count = <T,>(was: readonly T[], now: readonly T[], at: (entry: T) => Point): number =>
    was.length === now.length ? was.filter((entry, index) => !same(at(entry), at(now[index]))).length : 0
  return count(before.props, after.props, (prop) => [prop.x, prop.y]) + count(before.actors, after.actors, (actor) => actor.at)
    + count(before.items ?? [], after.items ?? [], (item) => item.at) + count(before.exits, after.exits, (exit) => exit.cell)
}

const anchors = ['왼쪽 위', '위', '오른쪽 위', '왼쪽', '가운데', '오른쪽', '왼쪽 아래', '아래', '오른쪽 아래']

export function RoomResizeNotice({ size, changes, pending = false, folded = false }: {
  size: Point; changes: NonNullable<RoomPlacement['resizeChanges']>; pending?: boolean
  /** One line that opens, so that it does not push the room down. */
  folded?: boolean
}) {
  if (folded) return <details className="room-resize-folded">
    <summary>{pending && '크기 변경 · 게임에 넣기 전 · '}게임 데이터에서 옮길 칸 좌표 {changes.length}건</summary>
    <RoomResizeNotice size={size} changes={changes} />
  </details>
  return <div className="room-resize-notice">
    {pending && <p><strong>크기 변경 · 게임에 넣기 전</strong></p>}
    <p className="caption">게임 데이터의 칸 좌표 · 아래 순서로 옮기기 (0부터)</p>
    <ol>
      {roomResizeSteps(size, changes).map(({ change, before }, index) => {
        const describe = (axis: number) => {
          const amount = change.added[axis]
          if ('anchor' in change) {
            const offset = Math.trunc(amount * change.anchor[axis] / 2)
            if (amount >= 0) return offset ? `${offset}칸 이동` : '그대로'
            const first = -offset, last = before[axis] + amount - offset - 1
            const range = (start: number, end: number) => start === end ? `${start}번` : `${start}–${end}번`
            const cut = [first > 0 ? range(0, first - 1) : '', last < before[axis] - 1 ? range(last + 1, before[axis] - 1) : '']
              .filter(Boolean).join(', ')
            return `${cut} 삭제, ${range(first, last)} ${offset ? `${offset}칸 이동` : '그대로'}`
          }
          if (change.edge && amount) {
            const last = change.edge === 'right' || change.edge === 'bottom', length = before[axis]
            const gone = amount > 0 ? '' : amount === -1 ? `${last ? length - 1 : 0}번 삭제, ` : last ? `${length + amount}–${length - 1}번 삭제, ` : `0–${-amount - 1}번 삭제, `
            const by = `${amount > 0 ? '+' : ''}${amount}칸 이동`
            return gone + (last ? `${length - 1}번의 문과 벽만 ${by}` : `0번의 문과 벽은 그대로, 나머지 ${by}`)
          }
          const start = change.split[axis]
          if (amount > 0) return `${start}번부터 +${amount}칸 이동`
          if (amount < 0) return `${start}–${start - amount - 1}번 삭제, 그 뒤 ${amount}칸 이동`
          return '그대로'
        }
        const label = 'anchor' in change ? anchors[change.anchor[1] * 3 + change.anchor[0]] : change.edge || change.added.some((amount, axis) => amount && change.split[axis] !== Math.floor(Math.min(before[axis], before[axis] + amount) / 2)) ? '가장자리' : '가운데 줄'
        return <li className="caption" key={index}>{label} · 가로 {describe(0)} · 세로 {describe(1)}</li>
      })}
    </ol>
  </div>
}

export function RoomResizeHistory({ entries, busy, onAcknowledge }: {
  entries: RoomResizeReceipt[]; busy: boolean; onAcknowledge: (id: string) => void
}) {
  const acknowledged = entries.filter((entry) => entry.acknowledged)
  return <section className="room-resize-history" aria-label="게임에 넣은 방의 좌표 이동">
    {entries.filter((entry) => !entry.acknowledged).map((entry) => <div key={entry.id}>
      <h2>{entry.size.join('×')}칸 방의 좌표 이동</h2>
      <RoomResizeNotice size={entry.size} changes={entry.changes} />
      <Button disabled={busy} onClick={() => onAcknowledge(entry.id)}>좌표 옮김 확인</Button>
    </div>)}
    {acknowledged.length > 0 && <details>
      <summary>확인한 좌표 이동 {acknowledged.length}건</summary>
      {acknowledged.map((entry) => <div key={entry.id}>
        <h2>{entry.size.join('×')}칸 방</h2>
        <RoomResizeNotice size={entry.size} changes={entry.changes} />
      </div>)}
    </details>}
  </section>
}

function cutRange(values: readonly number[]): string {
  const ranges: string[] = []
  for (let start = 0, end = 0; start < values.length; start = end + 1) {
    end = start
    while (values[end + 1] === values[end] + 1) end++
    ranges.push(start === end ? `${values[start]}번` : `${values[start]}–${values[end]}번`)
  }
  return ranges.join(', ')
}

export function RoomResizeDialog({ map, wallSets, footprints, propName, problem, onApply, onClose }: {
  map: RoomPlacement; wallSets: RoomWallSets; footprints: Readonly<Record<string, Point>>
  propName: (name: string) => string; problem: string; onApply: (map: RoomPlacement, keptPropCount: number) => boolean; onClose: () => void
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
  const option = mode === 'middle' ? { mode } as const : { mode, anchor: [anchor % 3, Math.floor(anchor / 3)] as Point, terrain: fill }
  const moved = review || !isRoomSize(size) || unchanged ? 0 : movedCount(map, resizeRoom(map, size, option, wallSets, footprints, propName).placement)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="mk-manage-dialog room-publish-dialog" aria-labelledby={titleId} onClose={onClose}>
    <form onSubmit={(event) => {
      event.preventDefault()
      if (!isRoomSize(size) || unchanged) return
      const next = review ?? resizeRoom(map, size, option, wallSets, footprints, propName)
      if (!review && (next.terrainCut.count || next.removed.size || next.propsToMove.length)) {
        setReview(next)
        return
      }
      if (next.propsToMove.length) return
      if (onApply(next.placement, next.propsKept.length)) dialog.current?.close()
    }}>
      <h2 id={titleId}>방 크기 바꾸기</h2>
      {isRoomSize(size) && <p className="caption">{roomDimensionLabel({ ...map, size })}</p>}
      {review?.propsToMove.length ? <>
        <p role="alert">경계에 걸린 소품 있음</p>
        <strong>먼저 옮길 소품</strong>
        <ul className="room-resize-removed">{review.propsToMove.map(({name, cell}, i) =>
          <li key={i}>{propName(name)} ({cell.join(', ')})</li>)}</ul>
      </> : null}
      {review && (review.removed.size > 0 || review.terrainCut.count > 0) ? <>
        <strong>지울 것</strong>
        <div className="room-resize-removed">
          {review.terrainCut.count > 0 && <p className="caption">
            지형 {review.terrainCut.count}칸 · {[
              review.terrainCut.columns.length ? `가로 ${cutRange(review.terrainCut.columns)} 열` : '',
              review.terrainCut.rows.length ? `세로 ${cutRange(review.terrainCut.rows)} 행` : ''
            ].filter(Boolean).join('과 ')}
          </p>}
          {[...review.removed].map(([kind, entries]) => <details key={kind}>
            <summary>{kind} {entries.length}개</summary>
            <ul>{entries.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
          </details>)}
        </div>
        {review.removed.has('벽') && <p className="caption">잘린 벽은 「방 둘레에 벽 두르기」로 다시 두름</p>}
      </> : null}
      {review && review.propsKept.length > 0 && <details className="room-resize-removed">
        <summary>남는 소품 {review.propsKept.length}개</summary>
        <ul>{review.propsKept.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
      </details>}
      {!review && <>
        <label>가로 칸 수 <input type="number" min={8} max={128} required value={cols} onChange={(event) => setCols(event.target.value)} /></label>
        <label>세로 칸 수 <input type="number" min={8} max={128} required value={rows} onChange={(event) => setRows(event.target.value)} /></label>
        <div className="room-pick-line"><span>크기를 바꾸는 방식</span><RoomPicks label="크기를 바꾸는 방식" value={mode} disabled={false}
          picks={[{ value: 'middle', label: '가운데 줄 늘이기' }, { value: 'edge', label: '가장자리에 더하기' }]} onPick={(value) => setMode(value === 'edge' ? 'edge' : 'middle')} /></div>
        {moved > 0 && <p className="caption" role="status">배치 {moved}개 이동</p>}
        {mode === 'middle' ? null : <>
          <div className="room-pick-line room-anchor"><span>기준점</span><RoomPicks label="기준점" value={String(anchor)} disabled={false}
            picks={anchors.map((label, index) => ({ value: String(index), label }))} onPick={(value) => setAnchor(Number(value))} /></div>
          {grows && <div className="room-pick-line"><span>새 칸의 지형</span><RoomPicks label="새 칸의 지형" value={fill} disabled={false} onPick={setFill}
            picks={map.terrains.map((terrain, index) => ({ value: terrain.id, label: mapTerrainName(terrain, index), color: terrain.color }))} /></div>}
        </>}
      </>}
      {problem && <p className="caption" role="alert">{problem}</p>}
      <div className="mk-manage-footer">
        <Button type="button" onClick={() => review ? setReview(null) : dialog.current?.close()}>{review ? '크기 다시 고르기' : '취소'}</Button>
        {review?.propsToMove.length ? <Button type="button" onClick={() => dialog.current?.close()}>방 편집으로 돌아가기</Button> : null}
        <Button type="submit" disabled={!isRoomSize(size) || unchanged || !!review?.propsToMove.length}>
          {review?.removed.size || review?.terrainCut.count ? '지우고 크기 바꾸기' : '크기 바꾸기'}
        </Button>
      </div>
    </form>
  </dialog>
}
