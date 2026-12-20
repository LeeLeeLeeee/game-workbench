import { Button } from '../../ui'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { roomFrame, roomPreview, roomRenderPlacement, roomSprites, roomWallSprites, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { registeredRoomGround, renderRoomGround, type RoomImage } from '../../../shared/maker/roomGround'
import { ComparisonDivider } from './ComparisonDivider'

/** The whole room as one picture, drawn from the registered tiles and pictures the editor has loaded. */
function roomPicture(room: RoomSnapshot, map: RoomPlacement) {
  const settings = { ...room.settings, size: map.size }
  const sets = map.tilesets.flatMap(({ name, upper, lower }) => room.tiles[name] ? [{ ...room.tiles[name], upper, lower }] : [])
  const drawn = renderRoomGround(settings, map, sets, undefined, room.materials).image
  const registered = map.view === 'side' || (!map.tilesets.length && !map.terrains.some(({ material }) => material))
    ? registeredRoomGround(settings, map, room.originalGround, drawn) : null
  const ground = registered ?? drawn
  const sprites = roomSprites(map, room.props, room.actors, undefined, roomWallSprites(map, room.wallSets, ground.floor), room.items)
  const frame = roomFrame(ground, roomRenderPlacement(map, room.heightFaceColors), sprites, room.wallSets)
  return roomPreview(frame.ground, frame.sprites)
}

function Picture({ image, left, top, zoom }: { image: RoomImage; left: number; top: number; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  }, [image])
  return <canvas ref={canvas} width={image.width} height={image.height}
    style={{ left: left * zoom, top: top * zoom, width: image.width * zoom, height: image.height * zoom }} />
}

/** 「N판과 견주기」: the saved version on the left of the line, the room as it is now on the right. */
export function RoomCompare({ room, before, after, beforeLabel, zoom }: {
  room: RoomSnapshot; before: RoomPlacement; after: RoomPlacement; beforeLabel: string; zoom: number
}) {
  const [split, setSplit] = useState(50)
  const [opacity, setOpacity] = useState(50)
  const [overlay, setOverlay] = useState(false)
  const sameSize = before.size.every((length, axis) => length === after.size[axis])
  const overlapping = overlay && sameSize
  const old = useMemo(() => roomPicture(room, before), [room, before])
  const now = useMemo(() => roomPicture(room, after), [room, after])
  // Both pictures share the room's top-left corner, wherever tall sprites pushed their own edges.
  const left = Math.max(old.geometry.origin[0], now.geometry.origin[0])
  const top = Math.max(old.geometry.origin[1], now.geometry.origin[1])
  const width = left + Math.max(old.image.width - old.geometry.origin[0], now.image.width - now.geometry.origin[0])
  const height = top + Math.max(old.image.height - old.geometry.origin[1], now.image.height - now.geometry.origin[1])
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
          <Picture image={old.image} left={left - old.geometry.origin[0]} top={top - old.geometry.origin[1]} zoom={zoom} />
        </div>
        <div className="room-compare-layer" style={overlapping ? { opacity: opacity / 100 } : { clipPath: `inset(0 0 0 ${split}%)` }}>
          <Picture image={now.image} left={left - now.geometry.origin[0]} top={top - now.geometry.origin[1]} zoom={zoom} />
        </div>
        <span className="room-stage-note room-compare-before">{beforeLabel}</span>
        <span className="room-stage-note room-compare-after">지금</span>
        {!overlapping && <ComparisonDivider split={split} setSplit={setSplit} leftLabel={beforeLabel} />}
      </div>
    </div>
  </div>
}
