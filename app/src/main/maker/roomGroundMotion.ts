import { PNG } from 'pngjs'
import { renderGroundMotion } from '../../shared/maker/groundMotion'
import type { MapGroundMotion, MapSettings, MapV2 } from '../../shared/maker/map'
import type { RoomSnapshot } from '../../shared/maker/room'
import type { RoomImage } from '../../shared/maker/roomGround'

export type GroundMotionSet = RoomSnapshot['tiles'][string] & { name: string }
export type GroundMotionOutput = { image: RoomImage; motion: MapGroundMotion } | null

export function roomGroundMotion(settings: MapSettings, map: Pick<MapV2, 'terrain' | 'terrains' | 'seed' | 'pictures'>,
  sets: readonly GroundMotionSet[], materials?: Readonly<Record<string, RoomImage>>, base?: RoomImage): GroundMotionOutput {
  return renderGroundMotion(settings, map, sets, materials, base)
}

/** Byte-identical with the Python writer: zlib level 6, Z_RLE, no PNG filter (G2a twin test). */
export function groundMotionPng(image: RoomImage): Buffer {
  return PNG.sync.write({ width: image.width, height: image.height, data: Buffer.from(image.data) } as PNG,
    { filterType: 0, deflateLevel: 6, deflateStrategy: 3 })
}
