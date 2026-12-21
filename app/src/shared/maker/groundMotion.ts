import type { MapSettings } from './map'
import { bakeGroundMotion, type RoomImage, type RoomTiles } from './roomGround'
import type { GroundMotion } from './groundMotionBlocks'

export type { GroundMotion } from './groundMotionBlocks'

export function renderGroundMotion(settings: MapSettings, map: Parameters<typeof bakeGroundMotion>[1],
  sets: readonly (RoomTiles & { name: string })[], materials?: Readonly<Record<string, RoomImage>>,
  base?: RoomImage): { image: RoomImage; motion: GroundMotion } | null {
  return bakeGroundMotion(settings, map, sets, materials, base).value
}
