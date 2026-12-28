import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseGameMake, parseSpec } from '../shared/maker/files'
import { DEFAULT_GAME_MAKE, DEFAULT_TILE_SIZE, hasOddQuarterTileSize, QUARTER_TILE_SIZE_MESSAGE, type CameraView, type GameMakeFile } from '../shared/maker/kinds'
import type { Result } from '../shared/maker/result'
import { CHAR_NAME } from '../shared/maker/spec'
import type { MakerActionResult } from '../shared/types'
import { writeJsonAtomic } from './infra/jsonStore'

export function makeDir(game: string): string {
  return resolve(game, 'art', 'make')
}

export function productionAssetDir(game: string, name: string): string {
  if (!CHAR_NAME.test(name)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
  return join(makeDir(game), name)
}

/** Parsed file, null when missing. Unreadable JSON or a wrong shape throws with `<name>: <reason>`. */
export function readProductionFile<T>(file: string, name: string, parse: (v: unknown) => Result<T>, onRead?: (bytes: Buffer) => void): T | null {
  if (!existsSync(file)) return null
  let raw: unknown
  let bytes: Buffer
  try {
    bytes = readFileSync(file)
    raw = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new Error(`${name}: JSON으로 읽을 수 없습니다.`)
  }
  const r = parse(raw)
  if (!r.ok) throw new Error(`${name}: ${r.problems.map((p) => p.message).join(' ')}`)
  onRead?.(bytes)
  return r.value
}

export function readSpec(game: string, name: string) {
  return readProductionFile(join(productionAssetDir(game, name), 'spec.json'), 'spec.json', parseSpec)
}

export function productionSettings(game: string) {
  const path = join(makeDir(game), '_game.json')
  return {
    readGame: () => readProductionFile(path, '_game.json', parseGameMake),
    writeGame: (file: GameMakeFile) => writeJsonAtomic(path, file)
  }
}

export function getGameMake(store: Pick<ReturnType<typeof productionSettings>, 'readGame'>): GameMakeFile {
  return store.readGame() ?? DEFAULT_GAME_MAKE
}

/** New settings must have an even quarter tile size. The reader also accepts old odd sizes. */
export function saveGameMake(store: ReturnType<typeof productionSettings>, view: CameraView, tileSize?: number, heightRatio?: number | null, floorThickness?: number, smoothHeight?: number | null): MakerActionResult {
  try {
    const { characterHeightRatio, floorThickness: previousThickness, smoothHeight: previousHeight, ...current } = getGameMake(store)
    const thickness = floorThickness === undefined ? previousThickness : floorThickness
    const ratio = heightRatio === undefined ? characterHeightRatio : heightRatio
    const smooth = smoothHeight === undefined ? previousHeight : smoothHeight
    const file = parseGameMake({ ...current, version: 1, view, ...(tileSize === undefined ? {} : { tileSize }), ...(ratio == null ? {} : { characterHeightRatio: ratio }),
      ...(smooth == null ? {} : { smoothHeight: smooth }),
      ...(thickness === undefined || thickness === 0 ? {} : { floorThickness: thickness }) })
    if (!file.ok) return file
    if (hasOddQuarterTileSize(file.value.view, file.value.tileSize ?? DEFAULT_TILE_SIZE)) {
      return { ok: false, problems: [{ field: 'tileSize', message: QUARTER_TILE_SIZE_MESSAGE }] }
    }
    store.writeGame(file.value)
    return { ok: true }
  } catch (error) {
    return { ok: false, problems: [{ field: 'file', message: error instanceof Error ? error.message : String(error) }] }
  }
}
