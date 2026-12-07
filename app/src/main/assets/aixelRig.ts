import { isRecord } from '../workbench'
import { CHARACTER_RIG, readImage, rigPartNames, type OutputRole } from './registrationOutput'

export const AIXEL_BASE_PNG = '기준그림.png'
const recompose = '06-parts/recompose.png'

export function aixelRigRole(path: string): OutputRole | undefined {
  if (path === CHARACTER_RIG) return 'rig'
  if (path === recompose) return 'output'
  if (/^06-parts\/parts\/[^/]+\.json$/.test(path)) return 'part'
  if (/^06-parts\/layers\/[^/]+\.png$/.test(path)) return 'layer'
}

function readJson(bytes: Buffer | null, path: string): unknown {
  if (!bytes) throw new Error(`리그 파일을 찾을 수 없습니다. ${path}`)
  try { return JSON.parse(bytes.toString('utf8')) }
  catch { throw new Error(`리그 JSON을 읽을 수 없습니다. ${path}`) }
}

function rigPaths(rig: unknown) {
  const parts = rigPartNames(rig)
  const slots = isRecord(rig) && Array.isArray(rig.slots) ? rig.slots : []
  if (!parts.length || slots.filter((slot: unknown) => isRecord(slot) && slot.part !== null).length !== parts.length ||
      new Set(parts.map(part => part.normalize('NFC').toLowerCase())).size !== parts.length) {
    throw new Error(`${CHARACTER_RIG}의 부위 이름과 중복을 확인하세요.`)
  }
  return [CHARACTER_RIG, recompose, ...parts.flatMap(name => {
    const part = name.normalize('NFC')
    return [`06-parts/parts/${part}.json`, `06-parts/layers/${part}.png`]
  })]
}

/** Paths referenced by an installed rig. A legacy game rig may lack the exported composite. */
export function aixelRigPaths(bytes: Buffer) {
  return rigPaths(readJson(bytes, CHARACTER_RIG))
}

export function readAixelRigSet(read: (path: string) => Buffer | null): string[] {
  const rig = readJson(read(CHARACTER_RIG), CHARACTER_RIG)
  if (!isRecord(rig) || rig.version !== 1 || rig.base !== `../${AIXEL_BASE_PNG}` ||
      !Array.isArray(rig.canvas) || rig.canvas.length !== 2) {
    throw new Error(`${CHARACTER_RIG}의 형식 판, 기준 그림 경로와 캔버스를 확인하세요.`)
  }
  const paths = rigPaths(rig)
  const base = readImage(read(AIXEL_BASE_PNG), AIXEL_BASE_PNG)
  if (rig.canvas[0] !== base.width || rig.canvas[1] !== base.height) {
    throw new Error(`${CHARACTER_RIG}의 캔버스 크기가 ${AIXEL_BASE_PNG}와 다릅니다.`)
  }
  for (const path of paths.slice(1)) {
    if (aixelRigRole(path) === 'part') {
      const part = readJson(read(path), path)
      const at = isRecord(part) ? part.at : null
      const rows = isRecord(part) ? part.rows : null
      const first = Array.isArray(rows) ? rows[0] : null
      if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isSafeInteger) ||
          !Array.isArray(rows) || typeof first !== 'string' || !first.length ||
          !rows.every((row: unknown) => typeof row === 'string' && row.length === first.length)) {
        throw new Error(`리그 부위의 좌표와 픽셀 줄을 확인하세요. ${path}`)
      }
      continue
    }
    const png = readImage(read(path), path)
    if (png.width !== base.width || png.height !== base.height) {
      throw new Error(`리그 캔버스와 PNG 크기가 다릅니다. ${path}`)
    }
    if (path === recompose && !png.data.equals(base.data)) {
      throw new Error(`${recompose}의 픽셀이 ${AIXEL_BASE_PNG}와 다릅니다.`)
    }
  }
  return paths
}
