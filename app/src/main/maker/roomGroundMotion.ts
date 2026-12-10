import { PNG } from 'pngjs'
import type { MapGroundMotion, MapSettings, MapV2 } from '../../shared/maker/map'
import type { RoomSnapshot } from '../../shared/maker/room'
import type { RoomImage } from '../../shared/maker/roomGround'

export type GroundMotionSet = RoomSnapshot['tiles'][string] & { name: string }
export type GroundMotionOutput = { image: RoomImage; motion: MapGroundMotion } | null

/**
 * M41 G2b: the one place room saving and Godot scenes ask for the baked water blocks.
 * G2a's `renderGroundMotion` (shared/maker/groundMotion.ts) plugs in here when the two branches meet;
 * until then a room never gets `ground.motion`, exactly like a room without moving tilesets.
 */
export function roomGroundMotion(_settings: MapSettings, _map: Pick<MapV2, 'terrain' | 'terrains' | 'seed' | 'pictures'>,
  _sets: readonly GroundMotionSet[], _materials?: Readonly<Record<string, RoomImage>>, _base?: RoomImage): GroundMotionOutput {
  return null
}

/** Byte-identical with the Python writer: zlib level 6, Z_RLE, no PNG filter (G2a twin test). */
export function groundMotionPng(image: RoomImage): Buffer {
  return PNG.sync.write({ width: image.width, height: image.height, data: Buffer.from(image.data) } as PNG,
    { filterType: 0, deflateLevel: 6, deflateStrategy: 3 })
}
