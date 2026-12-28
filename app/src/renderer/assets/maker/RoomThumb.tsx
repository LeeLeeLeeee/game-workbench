import type { RoomImage } from '../../../shared/maker/roomGround'
import type { RoomItem, RoomSnapshot } from '../../../shared/maker/room'
import { useRoomCanvas } from './RoomPictures'

export type RoomAsset = { kind: RoomItem['kind']; name: string }
export function roomAssetName(room: Pick<RoomSnapshot, 'props' | 'items' | 'effects' | 'actors'>, { kind, name }: RoomAsset): string {
  return (kind === 'prop' ? room.props[name] : kind === 'item' ? room.items?.[name] : kind === 'effect' ? room.effects?.[name] : room.actors[name])?.displayName || name
}

/** A registered picture drawn whole inside a fixed square, in whole pixels where it fits. */
export function RoomThumb({ image, size, mirrored, display }: { display?: 'smooth'; image: RoomImage; size: number; mirrored?: boolean }) {
  const fit = Math.min(size / image.width, size / image.height)
  const scale = fit >= 1 ? Math.floor(fit) : fit
  const smooth = (display ?? image.display) === 'smooth'
  const bitmap = useRoomCanvas(image, smooth, image.width * scale, image.height * scale)
  return <span className="room-thumb" style={{ width: size, height: size }}>
    <canvas {...bitmap} aria-hidden="true"
      style={{ imageRendering: smooth ? 'auto' : undefined, width: image.width * scale, height: image.height * scale, transform: mirrored ? 'scaleX(-1)' : undefined }} />
  </span>
}
