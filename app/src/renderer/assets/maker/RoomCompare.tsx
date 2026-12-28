import { Button } from '../../ui'
import { useMemo, useState } from 'react'
import { roomPictureOrder, type MapPicture } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { roomFrame, roomPreview, roomPreviewBounds, roomRenderPlacement, roomSprites, roomWallSprites, type RoomPictureImage, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { registeredRoomGround, renderRoomGround } from '../../../shared/maker/roomGround'
import { scaleRoomSprite, type RoomLight } from '../../../shared/maker/roomLight'
import { useEffectClock } from '../effects/effectClock'
import { ComparisonDivider } from './ComparisonDivider'
import { overviewPicture } from './pictureEdit'
import { RoomBitmap, RoomPictureBitmap } from './RoomPictures'

const roomOrigin: Point = [0, 0]
const noLights: readonly RoomLight[] = []

/** Draw the floor and placements from the registered pictures the editor has loaded. */
function roomPicture(room: RoomSnapshot, map: RoomPlacement) {
  const settings = { ...room.settings, size: map.size }
  const sets = map.tilesets.flatMap(({ name, upper, lower }) => room.tiles[name] ? [{ ...room.tiles[name], upper, lower }] : [])
  const drawn = renderRoomGround(settings, map, sets, undefined, room.materials).image
  const registered = map.view === 'side' || (!map.tilesets.length && !map.terrains.some(({ material }) => material))
    ? registeredRoomGround(settings, map, room.originalGround, drawn) : null
  const ground = registered ?? drawn
  const sprites = roomSprites(map, room.props, room.actors, undefined, roomWallSprites(map, room.wallSets, ground.floor), room.items, room.effects)
  const frame = roomFrame(ground, roomRenderPlacement(map, room.heightFaceColors), sprites, room.wallSets)
  // Keep the original composite for pixel art. In mixed rooms each layer needs its own sampling.
  if (!ground.display && !frame.sprites.some(({ prop }) => prop.display)) return roomPreview(frame.ground, frame.sprites)
  const layers = frame.sprites.map(({ prop, x, y, width, height }) => ({
    image: prop.display ? prop.image : scaleRoomSprite(prop.image, width, height),
    display: prop.display, x, y, width, height
  }))
  return { layers, ground: frame.ground, display: ground.display, geometry: roomPreviewBounds(frame.ground, frame.sprites) }
}

/** One side: the room pictures behind and in front of the floor and what stands on it, as the stage stacks them. */
function Side({ room, map, pictures, drawn, left, top, width, zoom }: {
  room: RoomSnapshot; map: RoomPlacement; pictures: Record<string, RoomPictureImage | null>; drawn: ReturnType<typeof roomPicture>
  left: number; top: number; width: number; zoom: number
}) {
  const clock = useEffectClock()
  // Pixel layers share the original composite's rounded dimensions, even at fractional zoom.
  const [w, h] = drawn.geometry.size
  const pixelZoom: Point = [Math.round(w * zoom) / w, Math.round(h * zoom) / h]
  const layer = (name: MapPicture['layer']) => <div className="room-compare-pictures" style={{ left: left * zoom, top: top * zoom }}>
    {roomPictureOrder(map.pictures ?? []).filter((picture) => picture.layer === name).map((picture) => {
      const source = pictures[picture.id]
      return source && <RoomPictureBitmap key={picture.id} picture={overviewPicture(picture)} source={source} flow={picture.prop ? room.props[picture.prop] : undefined}
        camera={roomOrigin} span={[-left, width - left]} lights={noLights} brightness={100} lighting={0} opacity={1} zoom={zoom} clock={clock} playing={false} />
    })}
  </div>
  return <>
    {layer('back')}
    {'image' in drawn
      ? <RoomBitmap image={drawn.image} at={[left - drawn.geometry.origin[0], top - drawn.geometry.origin[1]]} zoom={zoom} />
      : <>
        <RoomBitmap image={drawn.ground} display={drawn.display} at={[left, top]} zoom={zoom} />
        {drawn.layers.map(({ image, display, x, y, width, height }, i) =>
          <RoomBitmap key={i} image={image} display={display} at={[left + x, top + y]} size={[width, height]} zoom={zoom} joined={!display && pixelZoom} />)}
      </>}
    {layer('front')}
  </>
}

/** 「N판과 견주기」: the saved version on the left of the line, the room as it is now on the right. */
export function RoomCompare({ room, before, after, beforePictures, pictures, beforeLabel, zoom }: {
  room: RoomSnapshot; before: RoomPlacement; after: RoomPlacement; pictures: Record<string, RoomPictureImage>; beforeLabel: string; zoom: number
  /** The pictures as they were in that version: a file can be written over under the same name. */
  beforePictures: Record<string, RoomPictureImage | null>
}) {
  const [split, setSplit] = useState(50)
  const [opacity, setOpacity] = useState(50)
  const [overlay, setOverlay] = useState(false)
  const sameSize = before.size.every((length, axis) => length === after.size[axis])
  const overlapping = overlay && sameSize
  const old = useMemo(() => roomPicture(room, before), [room, before])
  const now = useMemo(() => roomPicture(room, after), [room, after])
  const unread = (before.pictures ?? []).filter(({ id }) => !beforePictures[id]).length
  // Both pictures share the room's top-left corner, wherever tall sprites pushed their own edges.
  const left = Math.max(old.geometry.origin[0], now.geometry.origin[0])
  const top = Math.max(old.geometry.origin[1], now.geometry.origin[1])
  const width = left + Math.max(old.geometry.size[0] - old.geometry.origin[0], now.geometry.size[0] - now.geometry.origin[0])
  const height = top + Math.max(old.geometry.size[1] - old.geometry.origin[1], now.geometry.size[1] - now.geometry.origin[1])
  return <div className="room-compare" role="group" aria-label={`${beforeLabel}과 지금 방 견주기`}>
    {sameSize && <div className="room-compare-controls">
      <div className="room-seg" role="group" aria-label="방 견주기 방식">
        <Button variant="segment" aria-pressed={!overlapping} onClick={() => setOverlay(false)}>밀어 보기</Button>
        <Button variant="segment" aria-pressed={overlapping} onClick={() => setOverlay(true)}>겹쳐 보기</Button>
      </div>
      {overlapping && <label>지금 방 불투명도
        <input type="range" min="0" max="100" value={opacity} onChange={(event) => setOpacity(event.currentTarget.valueAsNumber)} />
        <span aria-hidden="true">{opacity}%</span>
      </label>}
    </div>}
    <div className="room-compare-scroll">
      <div className="room-compare-box" style={{ width: width * zoom, height: height * zoom }}>
        <div className="room-compare-layer" style={{ clipPath: overlapping ? undefined : `inset(0 ${100 - split}% 0 0)` }}>
          <Side room={room} map={before} pictures={beforePictures} drawn={old} left={left} top={top} width={width} zoom={zoom} />
        </div>
        <div className="room-compare-layer" style={overlapping ? { opacity: opacity / 100 } : { clipPath: `inset(0 0 0 ${split}%)` }}>
          <Side room={room} map={after} pictures={pictures} drawn={now} left={left} top={top} width={width} zoom={zoom} />
        </div>
        <span className="room-stage-note room-compare-before">{beforeLabel}{unread > 0 && ` · 방 그림 ${unread}장 읽기 실패`}</span>
        <span className="room-stage-note room-compare-after">지금</span>
        {!overlapping && <ComparisonDivider split={split} setSplit={setSplit} leftLabel={beforeLabel} />}
      </div>
    </div>
  </div>
}
