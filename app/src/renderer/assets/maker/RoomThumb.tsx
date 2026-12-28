import type { RoomImage } from '../../../shared/maker/roomGround'
import type { RoomItem, RoomSnapshot } from '../../../shared/maker/room'
import { useRoomCanvas } from './RoomPictures'

export type RoomAsset = { kind: RoomItem['kind']; name: string }
export function roomAssetName(room: Pick<RoomSnapshot, 'props' | 'items' | 'effects' | 'actors'>, { kind, name }: RoomAsset): string {
  return (kind === 'prop' ? room.props[name] : kind === 'item' ? room.items?.[name] : kind === 'effect' ? room.effects?.[name] : room.actors[name])?.displayName || name
}

/** A registered picture drawn whole inside a fixed square, in whole pixels where it fits. */
export function RoomThumb({ image, size, mirrored, display, bounds }: { bounds?: RoomSnapshot['actors'][string]['visibleBounds']; display?: 'smooth'; image: RoomImage; size: number; mirrored?: boolean }) {
  const fit = size / Math.max(image.width, image.height)
  const scale = bounds ? size / Math.max(bounds.right - bounds.left, bounds.height) : fit >= 1 ? Math.floor(fit) : fit
  const offset = bounds && { position: 'absolute' as const, left: (size - (bounds.left + bounds.right) * scale) / 2,
    top: (size - (2 * (bounds.top ?? 0) + bounds.height) * scale) / 2 }
  const smooth = (display ?? image.display) === 'smooth'
  const bitmap = useRoomCanvas(image, smooth, image.width * scale, image.height * scale)
  return <span className="room-thumb" style={{ width: size, height: size, position: bounds ? 'relative' : undefined }}>
    <canvas {...bitmap} aria-hidden="true"
      style={{ ...offset, imageRendering: smooth ? 'auto' : undefined, width: image.width * scale, height: image.height * scale, transform: mirrored ? 'scaleX(-1)' : undefined }} />
  </span>
}
