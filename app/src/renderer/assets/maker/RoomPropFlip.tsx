import { useEffect, useMemo, useRef, useState } from 'react'
import type { MapProp } from '../../../shared/maker/map'
import { placedFootprint } from '../../../shared/maker/propFootprint'
import { roomPropFoot, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { Button } from '../../ui'
import { compareFlips, pendingFlips } from './propFlip'

interface Props {
  map: RoomPlacement
  room: RoomSnapshot
  disabled: boolean
  change: (next: RoomPlacement) => boolean
}

export function RoomPropFlip({ map, room, disabled, change }: Props) {
  const [dismissed, setDismissed] = useState('')
  const [open, setOpen] = useState(false)
  const indexes = useMemo(() => pendingFlips(map, room.props), [map.props, map.view, room.props])
  const pending = indexes.join()
  if (!pending || dismissed === pending) return null
  return <>
    <div className="room-flip-note" role="status">
      <strong>뒤집은 소품 {indexes.length}개의 막는 칸이 그림과 다릅니다.</strong>
      <span>저장한 길은 그대로입니다.</span>
      <Button disabled={disabled} onClick={() => setOpen(true)}>자리 비교</Button>
      <Button onClick={() => setDismissed(pending)}>닫기</Button>
    </div>
    {open && <Compare map={map} room={room} indexes={indexes} disabled={disabled} change={change} close={() => setOpen(false)} />}
  </>
}

function Compare({ map, room, indexes, disabled, change, close }: Props & { indexes: number[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const [page, setPage] = useState(0)
  const index = indexes[Math.min(page, indexes.length - 1)]
  const one = useMemo(() => compareFlips(map, [index], room), [map, index, room])
  const all = useMemo(() => indexes.length > 1 ? compareFlips(map, indexes, room) : null, [map, indexes, room])
  const before = map.props[index], after = one.next.props[index]
  const art = room.props[before.name], name = art.displayName || before.name
  const url = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = art.image.width
    canvas.height = art.image.height
    canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(art.image.data), canvas.width, canvas.height), 0, 0)
    return canvas.toDataURL()
  }, [art.image])
  const half = map.tileSize / 2
  const shape = (p: MapProp) => {
    const [w, h] = placedFootprint(p, art.footprint)
    const [x, y] = roomPropFoot(map, [p.x, p.y], [w, h])
    const a = (p.x - p.y + map.size[1]) * half, b = (p.x + p.y) * half / 2
    const point = (u: number, v: number) => `${a + (u - v) * half} ${b + (u + v) * half / 2}`
    const grid = Array.from({ length: w }, (_, u) => 'M' + point(u, 0) + `l${-h * half} ${h * half / 2}`).join('')
      + Array.from({ length: h }, (_, v) => 'M' + point(0, v) + `l${w * half} ${w * half / 2}`).join('')
    const rect = (u: number, v: number, width: number, height: number) =>
      [point(u, v), point(u + width, v), point(u + width, v + height), point(u, v + height)].join(' ')
    return { w, h, x, y, grid, path: rect(0, 0, w, h), rect }
  }
  const old = shape(before), fit = shape(after), shift = fit.x - old.x
  const [ox, oy] = before.offset ?? [0, 0], scale = before.scale ?? 1
  const dx = ox + art.anchor[0] * scale, dy = oy - art.anchor[1] * scale
  const radius = Math.max((old.w + old.h) * half / 2, dx, art.image.width * scale - dx) + half
  const top = Math.min(dy, -(old.w + old.h) * half / 2) - half
  const bottom = Math.max(0, dy + art.image.height * scale) + half
  const box = [Math.min(old.x, fit.x) - radius, old.y + top, radius * 2 + Math.abs(shift), bottom - top].join(' ')
  const issues = ({ problem, warning, blocked }: typeof one) => <>
    <span className="room-flip-issue">{problem || warning}</span>
    {!problem && <span className="room-flip-count">새로 막히는 칸 {blocked}개</span>}
  </>
  const apply = (next: RoomPlacement) => {
    if (!change(next)) return
    if (!all || next === all.next) close()
    else setPage(Math.min(page, indexes.length - 2))
  }
  return <dialog className="mk-manage-dialog room-flip" aria-label="막는 칸 비교" ref={dialog} onClose={close}>
    <header><strong>{name} · 막는 칸 비교 ({before.x}, {before.y})</strong>
      {all && <><Button disabled={!page} onClick={() => setPage(page - 1)}>이전</Button>{page + 1} / {indexes.length}
        <Button disabled={page === indexes.length - 1} onClick={() => setPage(page + 1)}>다음</Button></>}
      <Button onClick={close}>닫기</Button></header>
    <section>{[old, fit].map(p => <div key={p.w} style={{ color: p === old ? '#ffc478' : '#8edaff' }}>
      {p === old ? '저장한 자리' : '그림에 맞춘 자리'}　{p.w} × {p.h}
      <svg viewBox={box} aria-hidden="true">
        <image href={url} width={art.image.width} height={art.image.height} transform={`translate(${p.x + dx} ${p.y + dy}) scale(${-scale} ${scale})`} />
        <polygon points={p.path} fill="currentColor" fillOpacity=".24" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <path d={p.grid} fill="none" stroke="currentColor" opacity=".45" vectorEffect="non-scaling-stroke" />
        {p === fit && [...one.overlaps].map(([key, [x, y]]) =>
          <polygon key={key} points={fit.rect(x - after.x, y - after.y, 1, 1)} fill="#ff4343" fillOpacity=".8" stroke="#ff9393" />)}
        {p === fit && <polygon points={old.path} fill="none" stroke="#ffcf80" strokeOpacity=".75" strokeDasharray="5 4" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>)}</section>
    <p>{shift ? `${name} 그림이 ${shift < 0 ? '왼쪽' : '오른쪽'}으로 ${Math.abs(shift)}px 움직입니다.` : '그림의 중심은 그대로입니다.'} 점선은 원래 자리입니다.</p>
    <p>{issues(one)}</p>
    {all && <p>모두 맞출 때 · {issues(all)}</p>}
    <footer><span>한 번에 되돌릴 수 있습니다.</span>
      <Button disabled={disabled} onClick={() => apply({ ...map, props: map.props.map((p, i) => i === index ? { ...p, swapFootprint: false } : p) })}>그대로 두기</Button>
      <Button disabled={disabled || !!one.problem} onClick={() => apply(one.next)}>그림에 맞추기</Button>
      {all && <Button disabled={disabled || !!all.problem} onClick={() => apply(all.next)}>모두 그림에 맞추기</Button>}</footer>
  </dialog>
}
