import { useMemo, useState } from 'react'
import { Button } from '../../ui'
import { mapCanvas, mapCellPosition, mapTileHeight, type MapPicture } from '../../../shared/maker/map'
import { repaintEdges } from '../../../shared/maker/roomRepaint'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPlacement, roomPreview } from '../../../shared/maker/room'
import type { RoomImage } from '../../../shared/maker/roomGround'
import { cropRoomPicture } from '../../../shared/maker/roomLight'
import { RoomBitmap, roomPictureRect } from './RoomPictures'
import './room-repaint.css'

export function RoomRepaintCompare({ map, picture, before, after, backdrop, overlay, brush }: {
  map: RoomPlacement; picture: MapPicture; before: RoomImage; after: RoomImage; backdrop: string
  overlay: ReturnType<typeof roomPreview>; brush: (point: Point) => void
}) {
  const [split, setSplit] = useState(45)
  const [props, setProps] = useState(false)
  const [edges, setEdges] = useState(false)
  const [index, setIndex] = useState(0)
  const { cells, path } = useMemo(() => repaintEdges(map, picture, before, after), [map, picture, before, after])
  const images = useMemo(() => [before, after].map(image => cropRoomPicture(image, picture.crop)), [before, after, picture])
  const { x, y, width, height } = roomPictureRect(picture, before, [0, 0])
  const [mw, mh] = mapCanvas(map), [dx, dy] = overlay.geometry.origin
  const w = map.tileSize, h = mapTileHeight(map)
  const point = cells[index] ?? cells[0]
  const [px, py] = point ? mapCellPosition(map, ...point) : [0, 0]
  const shape = map.view === 'quarter' ? `0,${h/2} ${w/2},0 ${w},${h/2} ${w/2},${h}` : `0,0 ${w},0 ${w},${h} 0,${h}`
  const bitmap = (i: number) => <RoomBitmap image={images[i]} at={[x, y]} zoom={1} size={[width, height]} display={picture.display === 'smooth' ? 'smooth' : undefined} />
  return <>
    <div className="repaint-row">
      {['기존 배경', '밀어 보기', '새 배경'].map((label, i) =>
        <Button key={label} pressed={i === (split === 100 ? 0 : split === 0 ? 2 : 1)}
          onClick={() => setSplit([100, 45, 0][i])}>{label}</Button>)}
      <span />
      <label><input type="checkbox" checked={props} onChange={e => setProps(e.target.checked)} /> 소품과 인물</label>
      <label><input type="checkbox" checked={edges} onChange={e => setEdges(e.target.checked)} /> 통행 경계</label>
    </div>
    <div className="repaint-stage">
      <svg style={{ background: backdrop }} viewBox={`0 0 ${mw} ${mh}`}>
        <foreignObject width={mw} height={mh}>
          <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 ${100-split}% 0 0)` }}>{bitmap(0)}</div>
          <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${split}%)` }}>{bitmap(1)}</div>
          {props && <RoomBitmap image={overlay.image} at={[-dx, -dy]} zoom={1} />}
        </foreignObject>
        {edges && <path d={path} fill="none" stroke="#70ff9e" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
        {point && <polygon transform={`translate(${px} ${py})`} points={shape} />}
        {split > 0 && split < 100 && <path d={`M${mw*split/100} 0v${mh}`} stroke="white" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      </svg>
      <input type="range" min="0" max="100" aria-label="기존 배경과 새 배경 비교" value={split} onChange={e => setSplit(+e.target.value)}
        style={{ width: `calc(min(100%, 100cqh * ${mw/mh}) + 28px)` }} />
    </div>
    {point && <div className="repaint-check">
      <div><strong>위험 칸이 길처럼 보여요</strong>
        <div className="repaint-row"><Button aria-label="이전 칸" disabled={!index} onClick={() => setIndex(index-1)}>‹</Button>
          {index+1} / {cells.length}<Button aria-label="다음 칸" disabled={index+1 >= cells.length} onClick={() => setIndex(index+1)}>›</Button></div>
        <Button onClick={() => brush(point)}>통행 붓으로 보기</Button>
      </div>
      {['기존', '새 배경'].map((label, i) => <div key={label}><svg style={{ background: backdrop }} viewBox={`${px-2*w} ${py+h/2-w} ${5*w} ${2*w}`}>
        <foreignObject width={mw} height={mh}>{bitmap(i)}</foreignObject>
        <polygon transform={`translate(${px} ${py})`} points={shape} />
      </svg><b>{label}</b></div>)}
    </div>}
  </>
}
