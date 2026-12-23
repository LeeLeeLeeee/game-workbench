import { useLayoutEffect, useMemo, useRef } from 'react'
import { displayRect, MAX_RESOLUTION, pictureAt } from '../../../shared/display'
import type { MapPicture } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPictureImage } from '../../../shared/maker/room'
import { lightRoomPicture, mixRoomLight, type RoomLight } from '../../../shared/maker/roomLight'
import { Button } from '../../ui'
import { drawSmooth } from '../../gym/drawSmooth'

export function roomPictureRect(picture: MapPicture, image: RoomPictureImage['image'], camera: Point) {
  const { x, y } = pictureAt({ x: picture.at[0], y: picture.at[1] }, { x: camera[0], y: camera[1] }, picture)
  return displayRect({ ...image, anchor: { x: 0, y: 0 }, resolution: picture.resolution }, { x: x - camera[0], y: y - camera[1] })
}

export function RoomPictureBitmap({ picture, source, camera, lights, brightness, lighting, opacity, zoom }: {
  picture: MapPicture; source: RoomPictureImage; camera: Point; lights: readonly RoomLight[]; brightness: number; lighting: number; opacity: number; zoom: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { image } = source
  const { x, y, width, height } = roomPictureRect(picture, image, camera)
  const left = Math.floor(x), top = Math.floor(y)
  const columns = Math.ceil(x - left + width), rows = Math.ceil(y - top + height)
  const { lit: receives, resolution } = picture
  const roomX = x + camera[0], roomY = y + camera[1]
  const lit = useMemo(() => lightRoomPicture(image, { lit: receives, resolution }, [roomX, roomY], lights, brightness),
    [image, receives, resolution, roomX, roomY, lights, brightness])
  const bitmap = useMemo(() => {
    const pixels = mixRoomLight(image, lit, lighting)
    return new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height)
  }, [image, lit, lighting])
  const smooth = picture.display === 'smooth'
  const sourceCanvas = useMemo(() => {
    if (!smooth) return undefined
    const source = new OffscreenCanvas(image.width, image.height)
    source.getContext('2d')?.putImageData(bitmap, 0, 0)
    return source
  }, [smooth, bitmap, image.width, image.height])
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    if (!sourceCanvas) {
      ctx.putImageData(bitmap, 0, 0)
      return
    }
    ctx.clearRect(0, 0, columns, rows)
    drawSmooth(ctx, sourceCanvas, { x: 0, y: 0, width: image.width, height: image.height },
      { x: x - left, y: y - top, width, height })
  }, [bitmap, sourceCanvas, x, y, left, top, width, height, columns, rows, image.width, image.height])
  return <canvas ref={canvas} aria-hidden="true" width={columns} height={rows} className="room-bitmap"
    data-picture={picture.id} style={{ opacity, left: left * zoom, top: top * zoom, width: columns * zoom, height: rows * zoom }} />
}

export function RoomPictureFields({ picture, source, disabled, onChange, onRemove }: {
  picture: MapPicture; source: RoomPictureImage | undefined; disabled: boolean
  onChange: (picture: MapPicture) => void; onRemove: () => void
}) {
  const { display, resolution, parallax, ...placement } = picture
  const size = source && roomPictureRect(picture, source.image, [0, 0])
  return <fieldset className="room-links room-picture-fields" disabled={disabled}>
    <legend>{picture.id}</legend>
    {([0, 1] as const).map((axis) => <label key={axis}>{axis === 0 ? '왼쪽 X' : '위쪽 Y'}
      <input type="number" step="1" value={picture.at[axis]} onChange={({ currentTarget }) => {
        if (!Number.isInteger(currentTarget.valueAsNumber)) return
        const at: Point = [...picture.at]
        at[axis] = currentTarget.valueAsNumber
        onChange({ ...picture, at })
      }} />
    </label>)}
    <label>그림 층 <select value={picture.layer} onChange={({ currentTarget }) => {
      if (currentTarget.value === 'back') onChange({ ...picture, layer: 'back' })
      else {
        const { parallax: _, ...front } = picture
        onChange({ ...front, layer: 'front' })
      }
    }}>
      <option value="back">배경</option><option value="front">전경</option>
    </select></label>
    <label>그림 순서 <select value={picture.order} onChange={({ currentTarget }) => onChange({ ...picture, order: Number(currentTarget.value) })}>
      {[0, 1, 2, 3].map((order) => <option key={order} value={order}>{order}</option>)}
    </select></label>
    <label>표시 방식 <select value={display ?? 'pixel'} onChange={({ currentTarget }) =>
      onChange(currentTarget.value === 'smooth' ? { ...picture, display: 'smooth' } :
        { ...placement, ...(parallax !== undefined && { parallax }) })}>
      <option value="pixel">픽셀</option><option value="smooth">매끄러움</option>
    </select></label>
    {display === 'smooth' && <label>게임 1px당 그림 px <input type="number" min="1" max={MAX_RESOLUTION} step="any"
      value={resolution ?? 1} onChange={({ currentTarget }) => {
        const value = currentTarget.valueAsNumber
        if (value >= 1 && value <= MAX_RESOLUTION) onChange({ ...picture, resolution: value === 1 ? undefined : value })
      }} /></label>}
    {size && <p>게임에서 {Number(size.width.toFixed(2))}×{Number(size.height.toFixed(2))} px</p>}
    {picture.layer === 'back' && <label>패럴랙스 <input type="number" min="0" max="1" step="any"
      value={parallax ?? 1} title="0 화면 고정 · 1 방과 함께" onChange={({ currentTarget }) => {
        const value = currentTarget.valueAsNumber
        if (value >= 0 && value <= 1) onChange({ ...picture, parallax: value === 1 ? undefined : value })
      }} /></label>}
    <Button onClick={onRemove}>방에서 그림 빼기</Button>
  </fieldset>
}
