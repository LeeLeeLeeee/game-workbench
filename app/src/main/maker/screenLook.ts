import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GameEntry } from '../../shared/contracts/shell'
import { gameFont } from '../../shared/gameFonts'
import { FONT_FOLDER, isUiName, UI_FOLDER, type GameScreenLook, type UiSet } from '../../shared/screenUi'
import { isRecord } from '../../shared/validators'
import { readUiInterfaces, type LibraryBundle } from '../aixel/library'
import { readAixelBundle } from '../assets/aixelBundle'
import { readUiSet } from '../assets/uiParts'
import { jsonBytes } from '../infra/jsonStore'
import { directoryExists, resolveInside } from '../infra/pathGuard'

/** Where a UI set in the game came from; the picture files beside it are the game's own from then on. */
const ORIGIN = '.workbench-ui.json'
const BASIC = { folder: 'basic', name: '기본 UI 한 벌' }

type Game = Pick<GameEntry, 'id' | 'path' | 'aixelLibrary' | 'aixelExtraLibraries'>
const errorText = (error: unknown): string => error instanceof Error ? error.message : String(error)
const picturesOf = (pictures: Map<string, Buffer>): Record<string, string> =>
  Object.fromEntries([...pictures].map(([file, bytes]) => [file, `data:image/png;base64,${bytes.toString('base64')}`]))
const readFolder = (folder: string) => readUiSet(readFileSync(join(folder, 'asset.json')), (file) => readFileSync(join(folder, file)))

/** One folder for each version, so a set that is in use, or edited in the game, is never written over. */
const aixelFolder = (assetId: string, version: number): string => `ui-${assetId.slice(0, 8)}-${version}`

function originOf(dir: string) {
  let origin: unknown
  try { origin = JSON.parse(readFileSync(join(dir, ORIGIN), 'utf8')) } catch { /* A set made by hand has none. */ }
  return isRecord(origin) ? origin : {}
}

function gameSet(game: string, folder: string): UiSet {
  const dir = resolveInside(game, `${UI_FOLDER}/${folder}`)
  const { pictures, ...set } = readFolder(dir)
  const from = originOf(dir)
  return { key: `game:${folder}`, name: typeof from.name === 'string' ? from.name : folder, folder, ...set, images: picturesOf(pictures),
    ...(typeof from.assetId === 'string' && typeof from.exportVersion === 'number' ? { aixel: { assetId: from.assetId, exportVersion: from.exportVersion } } : {}) }
}

/** The UI sets the game screen can use: those in the game first, then the app's own and new ones from aixel. */
export function readScreenLook(game: Game, basic: string): GameScreenLook {
  const problems: string[] = []
  const attempt = (name: string, read: () => UiSet): UiSet[] => {
    try { return [read()] } catch (error) {
      problems.push(`${name}: ${errorText(error)}`)
      return []
    }
  }
  const root = resolveInside(game.path, UI_FOLDER)
  const folders = existsSync(root) ? readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isUiName(entry.name) && existsSync(join(root, entry.name, 'asset.json'))).map(({ name }) => name).sort() : []
  const sets = folders.flatMap((folder) => attempt(folder, () => gameSet(game.path, folder)))
  if (!folders.includes(BASIC.folder)) sets.push(...attempt(BASIC.name, () => {
    const { pictures, ...set } = readFolder(basic)
    return { key: 'basic', name: BASIC.name, folder: null, ...set, images: picturesOf(pictures) }
  }))
  for (const { source, name, folder } of readUiInterfaces(game)) {
    if (folders.includes(aixelFolder(source.assetId, source.exportVersion))) continue
    sets.push(...attempt(name, () => {
      const bundle = uiBundle(folder)
      return { key: `aixel:${source.assetId}`, name, folder: null, parts: bundle.parts, ...(bundle.display && { display: bundle.display }), images: picturesOf(bundle.inputs),
        aixel: { assetId: source.assetId, exportVersion: source.exportVersion } }
    }))
  }
  return { sets, problems }
}

function uiBundle(folder: string) {
  const bundle = readAixelBundle(folder)
  if (bundle.kind !== 'ui') throw new Error('UI 묶음이 아닙니다.')
  return bundle
}

/** Written beside its place and moved in whole; a folder that is already there stays as it is. */
function putFolder(game: string, place: string, files: ReadonlyMap<string, Buffer>): void {
  const target = resolveInside(game, place)
  if (directoryExists(target)) return
  const work = resolveInside(game, `${place.slice(0, place.lastIndexOf('/'))}/.new-${randomUUID()}`)
  mkdirSync(work, { recursive: true })
  try {
    for (const [file, bytes] of files) writeFileSync(join(work, file), bytes, { flag: 'wx' })
    renameSync(work, target)
  } finally { rmSync(work, { recursive: true, force: true }) }
}

/** Copies a set of readScreenLook into the game when it is not there yet and says its folder. */
export function installUiSet(game: Game, basic: string, key: string): string {
  if (key.startsWith('game:')) return gameSet(game.path, key.slice('game:'.length)).folder!
  if (key === 'basic') {
    const { pictures } = readFolder(basic)
    putFolder(game.path, `${UI_FOLDER}/${BASIC.folder}`, new Map([...pictures, ['asset.json', readFileSync(join(basic, 'asset.json'))],
      [ORIGIN, jsonBytes({ version: 1, name: BASIC.name })]]))
    return BASIC.folder
  }
  const found: LibraryBundle | undefined = readUiInterfaces(game).find(({ source }) => key === `aixel:${source.assetId}`)
  if (!found) throw new Error('라이브러리에서 이 UI를 찾을 수 없습니다. aixel에서 다시 보내세요.')
  const { source: { assetId, exportVersion }, name } = found
  const bundle = uiBundle(found.folder)
  const folder = aixelFolder(assetId, exportVersion)
  const target = resolveInside(game.path, `${UI_FOLDER}/${folder}`)
  if (directoryExists(target)) {
    const from = originOf(target)
    if (from.libraryId === bundle.source.libraryId && from.assetId === assetId && from.exportVersion === exportVersion) return folder
    throw new Error('이 폴더에는 출처가 다른 UI 한 벌이 있습니다.')
  }
  putFolder(game.path, `${UI_FOLDER}/${folder}`, new Map([...bundle.inputs, ['asset.json', bundle.layout],
    [ORIGIN, jsonBytes({ version: 1, name, libraryId: bundle.source.libraryId, assetId, exportVersion })]]))
  return folder
}

/**
 * Copies a font with its licence into the game. font.json carries the licence too: a finished game keeps the *.json
 * files the app's export preset names, and Godot leaves OFL.txt out.
 */
export function installFont(game: string, fonts: string, id: string): void {
  const font = gameFont(id)
  if (!font) throw new Error('앱에 없는 글꼴입니다.')
  const licence = readFileSync(join(fonts, id, 'OFL.txt'))
  const { name, file, px, version, source, copyright } = font
  putFolder(game, `${FONT_FOLDER}/${id}`, new Map([[file, readFileSync(join(fonts, id, file))], ['OFL.txt', licence],
    ['font.json', jsonBytes({ version: 1, id, name, file, px, fontVersion: version, source, copyright, license: licence.toString('utf8') })]]))
}
