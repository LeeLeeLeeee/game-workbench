import { PNG } from 'pngjs'
import { DISPLAY_EDGE } from '../../shared/display'
import { addonApi } from '../gym/playAddon'
import { sha256 } from '../infra/jsonStore'
import { registrationBytes } from './registrationOutput'

const magic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
export const PICTURE_API = 1
export const pictureLoaderOldMessage = '게임의 Godot 애드온이 방 그림을 그릴 수 없습니다. 앱의 애드온으로 바꾼 뒤 다시 넣으세요.'
export const pictureLoaderApi = (text: string): number => addonApi(text, 'PICTURE_API')
export const roomPictureLoader = 'addons/workbench_play/map.gd'

export function readRoomPicture(bytes: Buffer | null | undefined, path: string) {
  if (!bytes) throw new Error(`방 그림을 찾을 수 없습니다: ${path}`)
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(magic) || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error(`방 그림을 PNG로 읽을 수 없습니다: ${path}`)
  }
  for (const size of [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]) {
    if (size < 1 || size > DISPLAY_EDGE) throw new Error(`방 그림 한 변은 1–${DISPLAY_EDGE}px이어야 합니다: ${path}`)
  }
  try {
    const { width, height, data } = PNG.sync.read(bytes)
    return { image: { width, height, data: new Uint8Array(data) }, hash: sha256(bytes) }
  } catch {
    throw new Error(`방 그림을 PNG로 읽을 수 없습니다: ${path}`)
  }
}

export function roomPictureAddonOutdated(game: string): boolean {
  try { return pictureLoaderApi(registrationBytes(game, roomPictureLoader)?.toString('utf8') ?? '') < PICTURE_API }
  catch { return true }
}
