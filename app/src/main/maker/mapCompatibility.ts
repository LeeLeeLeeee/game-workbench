import { readFileSync } from 'node:fs'
import { isRecord } from '../../shared/validators'
import type { MapCompatibility } from '../../shared/maker/mapCompatibility'
import { resolveInside } from '../infra/pathGuard'

export function readMapCompatibility(game: string): MapCompatibility {
  try {
    const file = resolveInside(game, 'workbench-map.json', { label: 'workbench-map.json' })
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (isRecord(data) && data.version === 1 && Array.isArray(data.maps) &&
        data.maps.every((version: unknown) => typeof version === 'number' && Number.isSafeInteger(version) && version > 0)) {
      return { maps: data.maps }
    }
    return { maps: [], problem: 'workbench-map.json의 version 또는 maps 형식이 올바르지 않습니다.' }
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') return { maps: [], missing: true }
    return { maps: [], problem: error instanceof SyntaxError
      ? 'workbench-map.json을 JSON으로 읽을 수 없습니다.'
      : '게임 폴더의 workbench-map.json을 열 수 없습니다.' }
  }
}
