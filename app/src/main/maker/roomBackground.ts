import type { GameEntry } from '../../shared/contracts/shell'
import type { RoomPictureFrom, RoomPictureImport } from '../../shared/maker/room'
import { isRecord } from '../../shared/validators'
import { registrationJson } from '../assets/registrationOutput'
import { readBackgrounds } from '../aixel/library'
import { readAixelBundle } from '../assets/aixelBundle'
import { importRoomPicture } from './roomEditor'

/** Read only the labels for the room editor, without decoding every layer PNG in the library. */
export function roomBackgroundLayers(folder: string) {
  try {
    const asset = registrationJson(folder, 'asset.json')
    if (!isRecord(asset) || !Array.isArray(asset.layers)) return []
    return asset.layers.flatMap((row: unknown) =>
      isRecord(row) && typeof row.id === 'string' && typeof row.name === 'string' && row.name.trim()
        ? [{ id: row.id, name: row.name }] : [])
  } catch {
    return []
  }
}

/** A background sent from aixel, copied into the room after its bundle is checked. */
export function importRoomBackground(game: Pick<GameEntry, 'id' | 'path' | 'aixelLibrary'>, name: string, assetId: string,
  view?: Extract<RoomPictureFrom, { background: string }>): RoomPictureImport {
  try {
    const found = readBackgrounds(game).find(({ source }) => source.assetId === assetId)
    if (!found) throw new Error('라이브러리에서 이 배경을 찾을 수 없습니다. aixel에서 다시 보내세요.')
    const bundle = readAixelBundle(found.folder)
    if (bundle.kind !== 'background') throw new Error('배경 묶음이 아닙니다.')
    return importRoomPicture(game.path, name, { bytes: bundle.picture, pixel: bundle.pixel,
      ...(bundle.layers && { depth: { layers: bundle.layers, assetId, exportVersion: bundle.source.exportVersion,
        screenHeight: view?.screenHeight ?? bundle.height, roomHeight: view?.roomHeight, skySpeed: view?.skySpeed } }) })
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}
