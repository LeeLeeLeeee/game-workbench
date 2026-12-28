import type { RoomImage } from '../../../shared/maker/roomGround'
import type { RoomItem, RoomSnapshot } from '../../../shared/maker/room'

export type RoomAsset = { kind: RoomItem['kind']; name: string }
export function roomAssetName(room: Pick<RoomSnapshot, 'props' | 'items' | 'effects' | 'actors'>, { kind, name }: RoomAsset): string {
  return (kind === 'prop' ? room.props[name] : kind === 'item' ? room.items?.[name] : kind === 'effect' ? room.effects?.[name] : room.actors[name])?.displayName || name
}

/** A registered picture drawn whole inside a fixed square, in whole pixels where it fits. */
export function RoomThumb({ image, size, mirrored, display }: { display?: 'smooth'; image: RoomImage; size: number; mirrored?: boolean }) {
  const fit = Math.min(size / image.width, size / image.height)
  const scale = fit >= 1 ? Math.floor(fit) : fit
  return <span className="room-thumb" style={{ width: size, height: size }}>
    <canvas aria-hidden="true" width={image.width} height={image.height}
      style={{ imageRendering: display === 'smooth' ? 'auto' : undefined, width: image.width * scale, height: image.height * scale, transform: mirrored ? 'scaleX(-1)' : undefined }}
      ref={(canvas) => {
        canvas?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
      }} />
  </span>
}
