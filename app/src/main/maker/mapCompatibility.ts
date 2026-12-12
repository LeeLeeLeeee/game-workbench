import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isRecord } from '../../shared/validators'
import type { MapCompatibility } from '../../shared/maker/mapCompatibility'
import { resolveInside } from '../infra/pathGuard'

/** The room versions the app's own loader (addons/workbench_play/map.gd) opens. */
export const PLAY_ADDON_MAPS = [2, 3]

const marker = (game: string) => resolveInside(game, 'workbench-map.json', { label: 'workbench-map.json' })

/** The app's add-on carries the room loader: Godot's 해 보기 and the game's start room open rooms with it. */
function hasRoomLoader(game: string): boolean {
  try { return existsSync(join(game, 'addons/workbench_play/map.gd')) } catch { return false }
}

export function readMapCompatibility(game: string): MapCompatibility {
  const roomLoader = hasRoomLoader(game) ? { roomLoader: true as const } : {}
  try {
    const data: unknown = JSON.parse(readFileSync(marker(game), 'utf8'))
    if (isRecord(data) && data.version === 1 && Array.isArray(data.maps) &&
        data.maps.every((version: unknown) => typeof version === 'number' && Number.isSafeInteger(version) && version > 0)) {
      return { maps: data.maps, ...roomLoader }
    }
    return { maps: [], problem: 'workbench-map.json의 version 또는 maps 형식이 올바르지 않습니다.', ...roomLoader }
  } catch (error) {
    // W60d: no marker beside the app's add-on reads like registration's missing marker, without the code handoff.
    if (isRecord(error) && error.code === 'ENOENT') return { maps: [], missing: true, ...roomLoader }
    return { maps: [], problem: error instanceof SyntaxError
      ? 'workbench-map.json을 JSON으로 읽을 수 없습니다.'
      : '게임 폴더의 workbench-map.json을 열 수 없습니다.', ...roomLoader }
  }
}

/**
 * W60d: a game the app makes is marked with the room versions its add-on opens. An existing game added to the app gets
 * `maps: []` when the app first puts the add-on in (W60d review 1): its own code may not open rooms yet, so the code
 * handoff stays, as before. A marker already there is the game's own and stays. False when nothing was written.
 */
export function writeMapCompatibility(game: string, maps: number[] = PLAY_ADDON_MAPS): boolean {
  try {
    writeFileSync(marker(game), `${JSON.stringify({ version: 1, maps })}\n`, { flag: 'wx' })
    return true
  } catch {
    return false
  }
}
