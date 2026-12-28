import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { DISPLAY_EDGE } from '../../shared/display'
import type { EditableMap } from '../../shared/maker/map'
import { wallFormat } from '../../shared/maker/wall'
import { addonApi, supportsRoomPictures, supportsRoomValues } from '../gym/playAddon'
import { sha256 } from '../infra/jsonStore'
import { readMapCompatibility } from '../maker/mapCompatibility'
import { registeredDirectory } from './registeredDirectory'
import { registrationBytes } from './registrationOutput'

const magic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
export const pictureLoaderOldMessage = '게임의 Godot 애드온이 방 그림을 그릴 수 없습니다. 앱의 애드온으로 바꾼 뒤 다시 넣으세요.'
export const valuesLoaderOldMessage = '게임의 Godot 애드온이 이 방에 정한 값(빈 곳의 색, 방 그림, 문, 바뀌는 소품, 차례로 나오는 적, 덮치기, 대화, 높은 단의 옆면)을 읽을 수 없습니다. 앱의 애드온으로 바꾼 뒤 다시 넣으세요.'
export const timedPropsOldMessage = '시간에 따라 소품이 바뀌려면 새 실행 애드온이 필요합니다.'
export const propLightOldMessage = '소품이 바뀔 때 빛을 켜거나 끄려면 새 실행 애드온이 필요합니다.'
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

export const ownPictureLoaderMessage = '게임의 방 로더가 이 방 형식의 그림을 지원하는지 확인할 수 없습니다. 게임의 로더와 workbench-map.json을 확인하세요.'

export function checkRoomPictureLoader(game: string, version: number): { problem?: string; evidence: Map<string, string> } {
  const evidence = new Map<string, string>()
  const compatibility = readMapCompatibility(game, evidence)
  if (compatibility.ownRoomLoader) {
    const supported = compatibility.maps.includes(version) && compatibility.ownRoomLoader.features.includes('pictures')
    return { evidence, ...(supported ? {} : { problem: ownPictureLoaderMessage }) }
  }
  try {
    const loader = registrationBytes(game, roomPictureLoader)
    if (loader && supportsRoomPictures(loader.toString('utf8'))) {
      evidence.set(roomPictureLoader, sha256(loader))
      return { evidence }
    }
  } catch { /* A missing or unreadable add-on cannot draw room pictures. */ }
  return { evidence, problem: pictureLoaderOldMessage }
}

const usesRoomValues = (map: Pick<EditableMap, 'backdrop' | 'pictures' | 'exits' | 'props' | 'actors'>): boolean =>
  map.exits.some(({ tall, opens }) => tall && opens) || map.props.some(({ timedChange, change = timedChange }) => change) || map.actors.some(({ spawn, talk }) => spawn || talk) || map.backdrop !== undefined || !!map.pictures?.some(({ lit, repeat, crop, prop, parallax = 1 }) =>
    lit !== undefined || repeat || crop || prop || parallax > 1)

/** Whether the sides of raised floors use a box wall. map.json lists only the sets placed as walls. */
function boxFaces(game: string, name: string): boolean {
  try {
    return wallFormat(JSON.parse(readFileSync(join(registeredDirectory(game, name), 'wall.json'), 'utf8'))) === 'quarter-box'
  } catch { return false } // A missing or unreadable set is refused on its own.
}

/** A game with its own room loader decides for itself what it draws. */
export function roomValuesProblem(game: string, map: EditableMap): string | undefined {
  const dim = map.pictures?.some(picture => picture.brightness !== undefined)
  const lunge = map.actors.some(actor => actor.lunge)
  const faces = map.version === 3 && (!map.heightFaces || boxFaces(game, map.heightFaces))
  if (!faces && !lunge && !dim && !usesRoomValues(map)) return undefined
  const switched = map.props.some(prop => (prop.change ?? prop.timedChange)?.light)
  const own = readMapCompatibility(game).ownRoomLoader
  const timed = map.props.some(p => !p.change && p.timedChange)
  if (own && timed && !own.features.includes('timedProps')) return '게임의 방 로더가 시간에 따른 소품 변화를 지원하는지 확인할 수 없습니다.'
  if (own) return switched && !own.features.includes('propLight') ? '게임의 방 로더가 소품의 빛 전환을 지원하는지 확인할 수 없습니다.' : undefined
  const loader = registrationBytes(game, roomPictureLoader)?.toString('utf8') ?? ''
  if (timed && addonApi(loader, 'TIMED_PROPS_API') < 1) return timedPropsOldMessage
  if (switched && addonApi(loader, 'PROP_LIGHT_API') < 1) return propLightOldMessage
  return supportsRoomValues(loader, faces ? 4 : lunge ? 3 : dim ? 2 : 1) ? undefined : valuesLoaderOldMessage
}

export function roomPictureAddonOutdated(game: string, version: number): boolean {
  return !!checkRoomPictureLoader(game, version).problem
}
