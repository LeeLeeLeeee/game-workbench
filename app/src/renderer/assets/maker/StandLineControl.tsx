import { useMemo, useRef, useState, type PointerEvent } from 'react'
import type { MapProp } from '../../../shared/maker/map'
import { roomActorFoot, standSurface, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { Button } from '../../ui'
import { RoomBitmap } from './RoomPictures'
import { lineOff, suggestedLine, topGap, type StandLine } from './standLine'
import './stand-line.css'

interface Props {
  map: RoomPlacement
  room: RoomSnapshot
  prop: MapProp
  disabled: boolean
  set: (line?: StandLine) => void
}

export function StandLineControl({ map, room, prop, disabled, set }: Props) {
  const art = room.props[prop.name]
  const { image, display } = art
  const { width, height } = image
  const scale = prop.scale ?? 1
  const flip = prop.facing === 'left'
  const suggested = useMemo(() => suggestedLine(image), [image])
  const difference = Math.round(standSurface(map, prop, art, suggested)[2] - prop.y * map.tileSize)
  const slack = Math.max(3, Math.ceil(map.tileSize / 4))
  const off = useMemo(() => !!prop.standLine && lineOff(image, prop.standLine, Math.ceil(slack / scale)), [image, prop.standLine, slack, scale])
  const warn = off || (!prop.standLine && Math.abs(difference) >= slack)
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, edit] = useState<StandLine | null>(null)
  const [left, right, y] = draft ?? prop.standLine ?? suggested
  const from = flip ? width - right : left
  const to = flip ? width - left : right
  const actor = map.actors.find(a => a.tag === 'player')
  const hero = actor && room.actors[actor.asset]
  const foot = actor && hero && roomActorFoot(map, actor.asset, hero.anchor)
  const ratio = (actor?.scale ?? 1) / scale
  const above = (foot?.[1] ?? 0) * ratio
  const zoom = Math.min(10, 432 / width, 352 / (height + above))
  const stage = useRef<HTMLDivElement>(null)
  const place = (e: PointerEvent<HTMLButtonElement>, part: number) => {
    if (!stage.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const rect = stage.current.getBoundingClientRect()
    const u = Math.round((e.clientX - rect.left) / zoom)
    const x = flip ? width - u : u
    const v = Math.round((e.clientY - rect.top) / zoom)
    if (part === 0) return edit([Math.max(0, Math.min(right - 1, x)), right, y])
    if (part === 1) return edit([left, Math.min(width, Math.max(left + 1, x)), y])
    edit([left, right, Math.max(0, Math.min(height, v))])
  }
  const drag = (part: number) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => e.currentTarget.setPointerCapture(e.pointerId),
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => place(e, part)
  })
  const gap = (x: number) => {
    const d = topGap(image, flip ? width - 1 - x : x, y, scale)
    if (d === null) return '그림 없음'
    if (d === 0) return '맞음'
    return Math.abs(d) + (d > 0 ? 'px 뜸' : 'px 잠김')
  }
  const open = () => {
    edit(off ? suggested : prop.standLine ?? suggested)
    dialog.current?.showModal()
  }
  const save = (line?: StandLine) => {
    dialog.current?.close()
    set(line)
  }
  return <>
    <div className="room-popup-row">
      {warn && <span>{off ? '밟는 선이 그림에서 벗어남' : `칸과 그림 ${Math.abs(difference)}px 차이`}</span>}
      <Button disabled={disabled} onClick={open}>{warn ? '그림에 맞추기' : '밟는 선'}</Button>
    </div>
    <dialog className="stand-editor" ref={dialog} onClose={() => edit(null)}>
      {draft && <>
        <strong>밟는 선</strong>
        <div className="stand-body">
          <div className="stand-preview">
            <div ref={stage} style={{ width: width * zoom, height: height * zoom, marginTop: above * zoom }}>
              <div style={{ position: 'absolute', inset: 0, transform: flip ? 'scaleX(-1)' : undefined }}>
                <RoomBitmap image={image} at={[0, 0]} zoom={zoom} display={display} />
              </div>
              {hero && foot && <RoomBitmap image={hero.image} display={hero.display} zoom={zoom * ratio}
                at={[(from + to) / 2 / ratio - foot[0], y / ratio - foot[1]]} />}
              <button className="stand-bar" aria-label="높이" style={{ left: from * zoom, top: y * zoom, width: (to - from) * zoom }} {...drag(2)} />
              <button className="stand-end" aria-label="왼쪽 끝" style={{ left: from * zoom, top: y * zoom }} {...drag(flip ? 1 : 0)} />
              <button className="stand-end" aria-label="오른쪽 끝" style={{ left: to * zoom, top: y * zoom }} {...drag(flip ? 0 : 1)} />
            </div>
          </div>
          <div className="stand-values">
            <span>위에서 <b>{Math.round(y * scale)}px</b></span>
            <span>너비 <b>{Math.round((to - from) * scale)}px</b></span>
            <span>왼쪽 <b>{gap(from)}</b></span>
            <span>오른쪽 <b>{gap(to - 1)}</b></span>
            <Button onClick={() => edit(suggested)}>그림에 맞추기</Button>
            <Button onClick={() => save()} disabled={!prop.standLine}>칸 윗면으로</Button>
          </div>
        </div>
        <div className="stand-actions">
          <span>밟는 선을 저장한 방은 이전 앱에서 열 수 없습니다.</span>
          <Button onClick={() => dialog.current?.close()}>취소</Button>
          <Button onClick={() => save(draft)}>적용</Button>
        </div>
      </>}
    </dialog>
  </>
}
