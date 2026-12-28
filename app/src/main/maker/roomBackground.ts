import type { GameEntry } from '../../shared/contracts/shell'
import type { RoomPictureFrom, RoomPictureImport, RoomSnapshot } from '../../shared/maker/room'
import { isRecord } from '../../shared/validators'
import { registrationJson } from '../assets/registrationOutput'
import { sha256 } from '../infra/jsonStore'
import { readBackgrounds } from '../aixel/library'
import { readAixelBundle } from '../assets/aixelBundle'
import { importRoomPicture } from './roomEditor'

/** Read the labels and optional standing lines for the room editor, without decoding every layer PNG in the library. */
export function roomBackgroundLayers(folder: string) {
  try {
    const asset = registrationJson(folder, 'asset.json')
    if (!isRecord(asset) || !Array.isArray(asset.layers)) return []
    return asset.layers.flatMap((row: unknown) =>
      isRecord(row) && typeof row.id === 'string' && typeof row.name === 'string' && row.name.trim()
        ? [{ id: row.id, name: row.name, ...(typeof row.standingY === 'number' && Number.isInteger(row.standingY) &&
            row.standingY >= 0 && { standingY: row.standingY }) }] : [])
  } catch {
    return []
  }
}

function singleSource({ source, name }: { source: { libraryId: string; assetId: string; exportVersion: number }; name: string }) {
  const { libraryId, assetId, exportVersion } = source
  return { libraryId, assetId, exportVersion, name }
}

/** Identify old copies in memory only. A missing library or an ambiguous match must never block opening a room. */
export function identifyRoomBackgrounds(game: Pick<GameEntry, 'id' | 'aixelLibrary' | 'aixelExtraLibraries'>, room: RoomSnapshot) {
  const copies = room.placement.pictures?.filter(row => !row.background && !row.singleBackground && !row.prop &&
    /^background(?:-[0-9]+)?$/.test(row.id) && room.pictures?.[row.id])
  if (!copies?.length) return
  const sent = readBackgrounds(game)
  for (const hash of new Set(copies.map(row => room.pictures![row.id].hash))) {
    const matches = sent.filter(row => row.files['background.png'] === hash &&
      (room.placement.view !== 'side' || !roomBackgroundLayers(row.folder).length))
    // The library only retains the latest version. A later identical export may be another asset.
    const sentAt = Date.parse(matches[0]?.exportedAt ?? '')
    const images = copies.filter(row => room.pictures![row.id].hash === hash)
    for (const row of images) {
      const image = room.pictures![row.id]
      if (matches.length > 1 || (image.copiedAt !== undefined && sentAt > Math.ceil(image.copiedAt))) image.chooseBackground = true
    }
    if (matches.length !== 1) continue
    try {
      const bundle = readAixelBundle(matches[0].folder)
      if (bundle.kind !== 'background' || (bundle.layers && room.placement.view === 'side') || sha256(bundle.picture) !== hash) continue
      for (const row of images) {
        if (!room.pictures![row.id].chooseBackground) row.singleBackground = singleSource(bundle)
      }
    } catch {
      // A stale or incomplete export is not evidence of the picture's origin.
    }
  }
}

/** A background sent from aixel, copied into the room after its bundle is checked. */
export function importRoomBackground(game: Pick<GameEntry, 'id' | 'path' | 'aixelLibrary' | 'aixelExtraLibraries'>, name: string, assetId: string,
  view?: Extract<RoomPictureFrom, { background: string }>): RoomPictureImport {
  try {
    const found = readBackgrounds(game).find(({ source }) => source.assetId === assetId)
    if (!found) throw new Error('라이브러리에서 이 배경을 찾을 수 없습니다. aixel에서 다시 보내세요.')
    const bundle = readAixelBundle(found.folder)
    if (bundle.kind !== 'background') throw new Error('배경 묶음이 아닙니다.')
    const result = importRoomPicture(game.path, name, { bytes: bundle.picture, pixel: bundle.pixel,
      ...(bundle.layers && { depth: { layers: bundle.layers, assetId, exportVersion: bundle.source.exportVersion,
        screenHeight: view?.screenHeight ?? bundle.height, roomHeight: view?.roomHeight, skySpeed: view?.skySpeed } }) })
    if (result.ok && !result.layers) result.picture.singleBackground = singleSource(bundle)
    return result
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
}
