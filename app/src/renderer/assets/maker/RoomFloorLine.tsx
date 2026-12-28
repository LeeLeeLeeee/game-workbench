import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { MapPicture } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPictureImage, RoomPlacement } from '../../../shared/maker/room'
import type { RoomWallSets } from '../../../shared/maker/roomWalls'
import { Button } from '../../ui'
import { alignPicture, alignTerrain, coveredTop } from './floorLine'

export function RoomFloorLine({ board, room, picture, name, floor, labelX, sender, initialY, zoom, walls, footprints, sources, screen, onApply, onClose }: {
  board: HTMLDivElement; room: RoomPlacement; picture: MapPicture; name: string; floor: number; labelX: number; sender: string; initialY?: number
  zoom: number; walls: RoomWallSets; footprints: Readonly<Record<string, Point>>
  sources: Record<string, RoomPictureImage>; screen: Point
  onApply: (next: RoomPlacement) => void; onClose: () => void
}) {
  const height = room.tileSize * room.size[1]
  // A suggested line can lie outside the room. Its real distance is what has to be moved.
  // The library and PNG may finish loading after the tool opens. Never overwrite a dragged line.
  const [manual, setLine] = useState<number>()
  const first = initialY ?? floor
  const line = manual ?? first
  const clamp = (y: number) => Math.max(Math.min(0, first), Math.min(Math.max(height, first), y))
  const [terrain, setTerrain] = useState(false)
  const start = useRef(0)
  const diff = floor - line
  const cells = Math.abs(diff) / room.tileSize
  const rows = -Math.sign(diff) * Math.round(cells)
  const left = Math.abs(diff + rows * room.tileSize)
  const moved = useMemo(() => terrain && rows ? alignTerrain(room, rows, walls, footprints) : undefined,
    [room, rows, walls, footprints, terrain])
  const gap = !terrain && diff > 0 && !coveredTop(room, picture, sources, screen, picture.at[1] + diff)
  const image = sources[picture.id]?.image
  const bare = !terrain && diff < 0 && !!image && room.terrains.some(({ id, draw }) => draw === false && room.terrain[room.size[1] - 1].includes(id)) &&
    picture.at[1] + diff + (picture.crop?.[3] ?? image.height) / (picture.resolution ?? 1) < height
  const problem = terrain && rows && !moved ? '가장자리가 잘려요. 배경 그림을 옮겨 주세요.' : ''
  return <div className="room-depth-actions room-floor-actions">
    <strong title="카메라가 움직여도 이 겹은 바닥 지형과 함께 움직여 캐릭터가 딛는 자리에 그대로 맞습니다.">{name} · 방과 같은 속도</strong>
    <label>옮길 대상 <select value={terrain ? 'terrain' : 'picture'} onChange={event => setTerrain(event.target.value === 'terrain')}>
      <option value="picture">배경 그림{diff ? ' ' + (diff > 0 ? '↓ ' : '↑ ') + Math.abs(diff) + 'px' : ''}</option>
      <option value="terrain">바닥 지형{rows ? ' ' + (rows > 0 ? '↓ ' : '↑ ') + Math.abs(rows) + '칸' : ''}</option>
    </select></label>
    <strong role="status">{Number(cells.toFixed(2))}칸 차이 · {Math.abs(diff)}px</strong>
    <Button disabled={terrain ? !moved : !diff} onClick={() => {
      onApply(moved ?? alignPicture(room, picture, diff))
      onClose()
    }}>맞추기</Button>
    <Button onClick={onClose}>취소</Button>
    {initialY !== undefined && line !== first && <Button onClick={() => setLine(undefined)}>{sender} 선으로</Button>}
    <span>{problem || (terrain ? '놓은 것과 통행도 이동' + (left ? ' · ' + left + 'px 남음' : '') : '그림에서 서는 선을 끌어 보세요 · ↑↓ 1px')}</span>
    {gap && <span role="status">그림을 내리면 위쪽이 빌 수 있어요. 게임 화면으로 확인하세요.</span>}
    {bare && <span role="status">그림을 올리면 아래쪽이 빌 수 있어요. 게임 화면으로 확인하세요.</span>}
    {createPortal(<>
      <div className="room-floor-base" style={{ top: floor * zoom }}><b style={{ left: labelX, ...(diff < 0 && { top: 'auto', bottom: 2 }) }}>실제 바닥</b></div>
      <button className="room-floor-line" type="button" style={{ top: line * zoom }}
        onPointerDown={event => {
          event.stopPropagation()
          start.current = event.clientY - line * zoom
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) setLine(clamp(Math.round((event.clientY - start.current) / zoom)))
        }}
        onKeyDown={event => {
          if (event.key === 'Escape') return onClose()
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          event.stopPropagation()
          setLine(clamp(line + (event.key === 'ArrowDown' ? 1 : -1)))
        }}><b style={{ left: labelX, ...(diff < 0 && { top: '50%', bottom: 'auto' }) }}>↕ {initialY !== undefined && line === first ? sender + '에서 정한 선' : '서는 선'}</b></button>
    </>, board)}
  </div>
}
